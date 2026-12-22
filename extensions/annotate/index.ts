import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { type ExtensionAPI, type ExtensionContext, getAgentDir } from "@earendil-works/pi-coding-agent";
import type net from "node:net";
import { backupKeyName, type Dictation, keyName, readKey, startDictation } from "./dictate.ts";
import { connectHub, readMessages, writeMessage } from "./hub-link.ts";
import {
	type AnnotateServer,
	type DictateRequest,
	type PageState,
	type ReplyRequest,
	type ReplyResult,
	startServer,
	toolFieldsFile,
} from "./server.ts";
import { addMessage, type Command, type ContextSizes, describeContext, measure, type SessionInfo } from "./session-info.ts";
import { collectTurn, formatReply, hasText, lastTurn, type ToolProgress, type Turn } from "./turn.ts";

const root = path.dirname(fileURLToPath(import.meta.url));
const chromeProfile = path.join(
	process.env.XDG_DATA_HOME || path.join(homedir(), ".local", "share"),
	"pi-annotate",
	"chrome",
);
/** A page that has not connected this long after launch counts as not opening. */
const launchGraceMs = 10_000;
/** Shortest interval between live turn updates sent to the hub while the agent works. */
const progressIntervalMs = 200;

interface NiriWindow {
	id: number;
	title?: string;
	pid?: number;
	workspace_id?: number;
	is_focused?: boolean;
}

interface NiriWorkspace {
	id: number;
	idx: number;
	output?: string;
}

/** Process IDs of this process's ancestors, read from Linux's `/proc`. */
function ancestors(): Set<number> {
	const pids = new Set<number>();
	let pid = process.ppid;
	while (pid > 1 && !pids.has(pid)) {
		pids.add(pid);
		try {
			const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
			// The command name may contain spaces, so fields are counted after its closing parenthesis.
			pid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
		} catch {
			break;
		}
	}
	return pids;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Annotate the last agent turn in a browser window and reply from there. */
export default function annotate(pi: ExtensionAPI) {
	let auto = true;
	let server: Promise<AnnotateServer> | undefined;
	let context: ExtensionContext | undefined;
	let turn: Turn | undefined;
	let launchedAt = 0;
	let dictation: Dictation | undefined;
	/** The niri window of the terminal running this session, seen when a prompt is submitted. */
	let terminalWindow: number | undefined;
	let notification: ChildProcess | undefined;
	/** Connection to the session hub, when it runs. The hub then owns the window. */
	let hub: net.Socket | undefined;
	let connecting: Promise<net.Socket | undefined> | undefined;
	/** The assistant message being streamed, and progress of tools without a result message yet. */
	let streaming: unknown;
	const tools = new Map<string, ToolProgress>();
	let progressTimer: NodeJS.Timeout | undefined;
	let lastProgress = "";
	/** Estimated size of each kind of context in the latest request and the messages since. */
	let sizes: ContextSizes = {};
	let info: SessionInfo | undefined;
	/** The bundled CLM's context budget in tokens, when it has one. */
	let budget: number | undefined;
	// Distinguishes this session's window from others for compositor focus.
	const tag = randomBytes(2).toString("hex");

	function title(ctx: ExtensionContext): string {
		const name = pi.getSessionName() || path.basename(ctx.cwd);
		return `Pi annotate · ${name} · ${tag}`;
	}

	function ensureServer(): Promise<AnnotateServer> {
		server ??= startServer({
			root,
			onReply,
			onDictate,
			onDisconnect: cancelDictation,
			fieldsFile: toolFieldsFile(),
		}).catch((error) => {
			server = undefined;
			throw error;
		});
		return server;
	}

	function insertInEditor(ctx: ExtensionContext, text: string) {
		const draft = ctx.ui.getEditorText();
		ctx.ui.setEditorText(draft.trim() ? `${draft.trimEnd()}\n\n${text}` : text);
	}

	/** Live transcription for the page; the transcript streams back as `dictation` events. */
	/** End dictation silently: the page cancelled it, replaced it, or is gone. */
	function cancelDictation() {
		const cancelled = dictation;
		dictation = undefined;
		cancelled?.cancel();
	}

	function onDictate(request: DictateRequest): ReplyResult {
		if (request.action === "stop") dictation?.stop();
		if (request.action === "cancel") cancelDictation();
		if (request.action !== "start") return { status: 200, message: "" };
		const key = readKey(getAgentDir());
		if (!key)
			return { status: 503, message: `Set ${keyName} in the environment or in ${path.join(getAgentDir(), ".env")}.` };
		cancelDictation();
		const emit = (data: unknown) => server?.then((page) => page.emit("dictation", data));
		const current: Dictation = startDictation({
			key,
			backupKey: readKey(getAgentDir(), backupKeyName),
			keyterms: request.keyterms,
			onText: (text) => emit({ text }),
			onNotice: (notice) => emit({ notice }),
			onEnd: (error) => {
				if (dictation !== current) return;
				dictation = undefined;
				emit({ done: true, error });
			},
		});
		dictation = current;
		return { status: 200, message: "Listening." };
	}

	function onReply(request: ReplyRequest): ReplyResult {
		if (!context) return { status: 503, message: "Pi is not ready." };
		if (!turn || request.turnId !== turn.id)
			return { status: 409, message: "This turn already has a reply." };
		const text = formatReply(request.annotations, request.reply);
		if (!text) return { status: 400, message: "Nothing to send." };
		return deliver(text, request.action);
	}

	/** Send a reply to the agent, or place it in the editor when asked or when Pi is busy. */
	function deliver(text: string, action: "send" | "editor"): ReplyResult {
		const ctx = context;
		if (!ctx) return { status: 503, message: "Pi is not ready." };
		if (action === "editor") {
			insertInEditor(ctx, text);
			return { status: 200, message: "Placed in Pi's editor." };
		}
		if (!ctx.isIdle()) {
			insertInEditor(ctx, text);
			ctx.ui.notify("Annotated reply placed in the editor because Pi is busy.", "info");
			return { status: 202, message: "Pi is busy, so the reply was placed in its editor." };
		}
		turn = undefined;
		// Expand /skill:name, prompt templates, and extension commands, as Pi's editor does.
		pi.sendUserMessage(text, { expandPromptTemplates: true });
		return { status: 200, message: "Sent." };
	}

	/** Update what the page's session bar shows. Pi walks the session for this, so live updates reuse the result. */
	function refreshInfo(ctx: ExtensionContext): SessionInfo {
		const manager = ctx.sessionManager;
		const first = manager.getEntries().find((entry) => entry.type === "message" && entry.message.role === "user");
		const content = first?.type === "message" && first.message.role === "user" ? first.message.content : "";
		const text = typeof content === "string" ? content : content.map((part) => (part.type === "text" ? part.text : "")).join(" ");
		info = {
			cwd: ctx.cwd,
			id: manager.getSessionId(),
			name: pi.getSessionName(),
			firstMessage: text.trim().replace(/\s+/g, " ").slice(0, 200),
			model: ctx.model?.id,
			started: manager.getHeader()?.timestamp,
			context: describeContext(ctx.getContextUsage(), sizes, budget),
		};
		return info;
	}

	/** Skills and prompt templates; Pi's built-in commands work only in its terminal. */
	function commands(): Command[] {
		return pi
			.getCommands()
			.filter((command) => command.source !== "extension")
			.map(({ name, description }) => ({ name, description }));
	}

	/** Session fields the hub shows. */
	function describe(ctx: ExtensionContext) {
		return {
			name: pi.getSessionName() ?? "",
			cwd: ctx.cwd,
			terminalWindow,
			info: refreshInfo(ctx),
			commands: commands(),
		};
	}

	/** The same fields for this session's own page. */
	const pageFields = (ctx: ExtensionContext) => ({ title: title(ctx), session: refreshInfo(ctx), commands: commands() });

	/** Connect to the session hub when it runs. Called again at each turn, so a restarted hub is found. */
	function connect(ctx: ExtensionContext): Promise<net.Socket | undefined> {
		if (hub && !hub.destroyed) return Promise.resolve(hub);
		connecting ??= connectHub()
			.then((socket) => {
				if (!socket) return undefined;
				hub = socket;
				// A new hub has seen no progress yet.
				lastProgress = "";
				socket.on("error", () => {});
				socket.on("close", () => {
					if (hub === socket) hub = undefined;
				});
				readMessages(socket, (message) => {
					// The hub's Stop action; Pi quits once it is idle.
					if (message.type === "stop") return (context ?? ctx).shutdown();
					if (message.type !== "deliver" || typeof message.text !== "string") return;
					const action = message.action === "editor" ? "editor" : "send";
					const result = deliver(message.text, action);
					writeMessage(socket, { type: "result", requestId: message.requestId, ...result });
				});
				const sessionId = ctx.sessionManager.getSessionId();
				// A turn still waiting from before the hub (re)started joins its queue.
				const waiting = Boolean(turn?.blocks.length) && ctx.isIdle();
				writeMessage(socket, { type: "hello", sessionId, ...describe(ctx), turn: waiting ? turn : undefined, waiting, working: !ctx.isIdle() });
				return socket;
			})
			.finally(() => (connecting = undefined));
		return connecting;
	}

	function launch(url: string, ctx: ExtensionContext) {
		const fail = (error: Error) =>
			ctx.ui.notify(`Annotate could not open a browser: ${error.message}. Open ${url}`, "warning");
		const detached = (command: string, args: string[], onError: (error: Error) => void) => {
			const child = spawn(command, args, { detached: true, stdio: "ignore" });
			child.on("error", onError);
			child.unref();
		};
		launchedAt = Date.now();
		const custom = process.env.PI_ANNOTATE_BROWSER;
		if (custom) return detached(custom, [url], fail);
		fs.mkdirSync(chromeProfile, { recursive: true });
		const args = [
			`--user-data-dir=${chromeProfile}`,
			`--app=${url}`,
			"--no-first-run",
			"--no-default-browser-check",
			...(process.env.WAYLAND_DISPLAY ? ["--ozone-platform=wayland"] : []),
		];
		detached("google-chrome-stable", args, () => detached("xdg-open", [url], fail));
	}

	/** Query niri, when it is the compositor. */
	async function niri<T>(what: "windows" | "workspaces"): Promise<T | undefined> {
		if (!process.env.NIRI_SOCKET) return undefined;
		const result = await pi.exec("niri", ["msg", "-j", what], { timeout: 2000 });
		return result.code === 0 ? (JSON.parse(result.stdout) as T) : undefined;
	}

	const niriAction = (...args: string[]) => pi.exec("niri", ["msg", "action", ...args], { timeout: 2000 });

	/** Remember the focused window when it belongs to this session's terminal. */
	async function rememberTerminal() {
		const focused = (await niri<NiriWindow[]>("windows"))?.find((window) => window.is_focused);
		if (focused?.pid && ancestors().has(focused.pid)) terminalWindow = focused.id;
	}

	async function findWindow(windowTitle: string): Promise<NiriWindow | undefined> {
		return (await niri<NiriWindow[]>("windows"))?.find((window) => window.title === windowTitle);
	}

	async function focus(windowTitle: string) {
		const window = await findWindow(windowTitle);
		if (window) await niriAction("focus-window", "--id", String(window.id));
	}

	/**
	 * Move a new window, which niri opens unfocused on the current workspace, to the
	 * terminal's workspace, then mark it urgent for the focus hotkey.
	 */
	async function place(windowTitle: string) {
		let window: NiriWindow | undefined;
		for (let attempt = 0; attempt < 20 && !window; attempt++) {
			window = await findWindow(windowTitle);
			if (!window) await sleep(500);
		}
		if (!window) return;
		const terminal = (await niri<NiriWindow[]>("windows"))?.find((candidate) => candidate.id === terminalWindow);
		if (terminal && terminal.workspace_id !== window.workspace_id) {
			const workspaces = (await niri<NiriWorkspace[]>("workspaces")) ?? [];
			const target = workspaces.find((workspace) => workspace.id === terminal.workspace_id);
			const current = workspaces.find((workspace) => workspace.id === window.workspace_id);
			// A workspace index refers to the window's own monitor, so other monitors are left alone.
			if (target && target.output === current?.output)
				await niriAction("move-window-to-workspace", "--window-id", String(window.id), "--focus", "false", String(target.idx));
		}
		await niriAction("set-window-urgent", "--id", String(window.id));
	}

	/** Desktop notification whose Open action focuses the window, or shows the turn in the hub. */
	function notifyFinished(ctx: ExtensionContext, windowTitle: string) {
		notification?.kill();
		const name = pi.getSessionName() || path.basename(ctx.cwd);
		const child = spawn("notify-send", ["--app-name=Pi", "--action=open=Open annotate", "Pi finished", name], {
			stdio: ["ignore", "pipe", "ignore"],
		});
		notification = child;
		child.on("error", () => {});
		child.on("exit", () => {
			if (notification === child) notification = undefined;
		});
		child.stdout?.on("data", (data: Buffer) => {
			if (data.toString().trim() !== "open") return;
			if (hub) writeMessage(hub, { type: "show", ...describe(ctx) });
			else focus(windowTitle).catch(() => {});
		});
		child.unref();
	}

	/** Show the turn. `raise` focuses the window; otherwise it opens unfocused with a notification. */
	async function show(ctx: ExtensionContext, state: PageState, raise: boolean) {
		const page = await ensureServer();
		page.publish(state);
		if (!raise) notifyFinished(ctx, state.title);
		if (page.clients() > 0) {
			if (raise) await focus(state.title).catch(() => {});
			return;
		}
		if (Date.now() - launchedAt <= launchGraceMs) return;
		launch(page.url, ctx);
		await place(state.title).catch(() => {});
		if (raise) await focus(state.title).catch(() => {});
	}

	/** Send the turn so far to the hub, at most once per interval, so its window shows the agent working. */
	function scheduleProgress() {
		if (progressTimer || !hub) return;
		progressTimer = setTimeout(() => {
			progressTimer = undefined;
			if (!hub || !context) return;
			const live = collectTurn(context.sessionManager.getBranch(), { streaming, tools });
			const message = live && JSON.stringify({ live, info });
			if (!message || message === lastProgress) return;
			lastProgress = message;
			writeMessage(hub, { type: "progress", turn: live, info });
		}, progressIntervalMs);
	}

	function resetProgress() {
		clearTimeout(progressTimer);
		progressTimer = undefined;
		lastProgress = "";
		streaming = undefined;
		tools.clear();
	}

	pi.on("message_start", (event) => {
		if (event.message.role === "assistant") streaming = event.message;
		scheduleProgress();
	});
	// Pi stores the finished message after `message_end`; `collectTurn` skips it once the branch holds it.
	pi.on("message_update", (event) => {
		streaming = event.message;
		scheduleProgress();
	});
	pi.on("message_end", (event) => {
		if (event.message.role === "assistant") streaming = event.message;
		addMessage(sizes, event.message);
		scheduleProgress();
	});
	// The request as sent, after other extensions changed it; later messages are added as they end.
	pi.on("context_with_system", (event, ctx) => {
		sizes = measure(event.messages);
		refreshInfo(ctx);
		scheduleProgress();
	});
	pi.on("turn_end", (_event, ctx) => {
		refreshInfo(ctx);
		scheduleProgress();
	});
	const remeasure = (ctx: ExtensionContext) => {
		sizes = measure(ctx.sessionManager.buildSessionProjection().messages);
	};
	// These can happen between turns, when no other message would update the hub.
	const contextReplaced = (_event: unknown, ctx: ExtensionContext) => {
		remeasure(ctx);
		if (hub) writeMessage(hub, { type: "info", ...describe(ctx) });
	};
	// CLM announces its budget when a session starts, perhaps after this extension's hello, and when it changes.
	pi.events.on("pi-clm:budget", (value) => {
		const next = typeof value === "number" ? value : undefined;
		if (next === budget) return;
		budget = next;
		if (hub && context) writeMessage(hub, { type: "info", ...describe(context) });
	});
	pi.on("session_compact", contextReplaced);
	pi.on("session_tree", contextReplaced);
	pi.on("tool_execution_start", (event) => {
		tools.set(event.toolCallId, {});
		scheduleProgress();
	});
	pi.on("tool_execution_update", (event) => {
		tools.set(event.toolCallId, { partial: event.partialResult });
		scheduleProgress();
	});
	pi.on("tool_execution_end", (event) => {
		tools.set(event.toolCallId, { result: event.result, isError: event.isError });
		scheduleProgress();
	});

	pi.on("session_start", async (_event, ctx) => {
		context = ctx;
		remeasure(ctx);
		// A resumed session's last turn still waits for a reply; the hub shows and queues it.
		const latest = lastTurn(ctx.sessionManager.getBranch());
		turn = hasText(latest) ? latest : undefined;
		await rememberTerminal().catch(() => {});
		await connect(ctx);
	});

	pi.on("agent_start", async (_event, ctx) => {
		turn = undefined;
		context = ctx;
		resetProgress();
		notification?.kill();
		// A prompt submitted in the terminal leaves it focused; a reply from the page does not.
		await rememberTerminal().catch(() => {});
		const linked = await connect(ctx);
		if (linked) writeMessage(linked, { type: "working", ...describe(ctx) });
		// The page closes itself while the agent works, so the next turn opens a new window.
		launchedAt = 0;
		if (server) (await server).publish({ state: "working", ...pageFields(ctx) });
	});

	pi.on("agent_settled", async (event, ctx) => {
		context = ctx;
		resetProgress();
		if (!ctx.hasUI) return;
		const latest = lastTurn(ctx.sessionManager.getBranch());
		const linked = await connect(ctx);
		if (linked) {
			// The hub queues the turn; a turn-end only notifies, and the hub's keys open the window.
			const waiting = hasText(latest) && !event.aborted;
			turn = waiting ? latest : undefined;
			writeMessage(linked, { type: "turn", ...describe(ctx), turn: waiting ? latest : undefined, waiting });
			if (waiting) notifyFinished(ctx, title(ctx));
			return;
		}
		if (!hasText(latest)) return;
		turn = latest;
		const state: PageState = { state: "turn", ...pageFields(ctx), turn: latest };
		try {
			if (auto && !event.aborted) await show(ctx, state, false);
			else if (server) (await server).publish(state);
		} catch (error) {
			ctx.ui.notify(`Annotate failed: ${error instanceof Error ? error.message : String(error)}`, "warning");
		}
	});

	pi.on("session_shutdown", async () => {
		cancelDictation();
		resetProgress();
		notification?.kill();
		hub?.end();
		hub = undefined;
		const closing = server;
		server = undefined;
		context = undefined;
		turn = undefined;
		if (closing) await (await closing).close();
	});

	pi.registerCommand("annotate", {
		description:
			"Annotate the last agent turn in a browser window; `new` dictates a new message there; `auto on|off` sets opening after each turn",
		getArgumentCompletions: (prefix) => {
			const items = ["new", "auto on", "auto off"].filter((value) => value.startsWith(prefix));
			return items.length ? items.map((value) => ({ value, label: value })) : null;
		},
		handler: async (args, ctx) => {
			context = ctx;
			const words = args.trim().split(/\s+/).filter(Boolean);
			if (words[0] === "auto") {
				if (words[1] === "on" || words[1] === "off") auto = words[1] === "on";
				ctx.ui.notify(`Annotate opens after each turn: ${auto ? "on" : "off"}.`, "info");
				return;
			}
			if (words.length === 1 && words[0] === "new") {
				// An empty turn: replies must name its ID, and it has nothing to annotate.
				turn = { id: `new-${randomBytes(4).toString("hex")}`, start: "", blocks: [] };
				const linked = await connect(ctx);
				if (linked) {
					writeMessage(linked, { type: "show", ...describe(ctx), compose: turn.id });
					return;
				}
				launchedAt = 0;
				await show(ctx, { state: "compose", ...pageFields(ctx), id: turn.id }, true);
				return;
			}
			if (words.length) {
				ctx.ui.notify("Usage: /annotate [new | auto on|off]", "warning");
				return;
			}
			const latest = lastTurn(ctx.sessionManager.getBranch());
			if (!hasText(latest)) {
				ctx.ui.notify("The last turn has no text to annotate. Use /annotate new to write a new message.", "warning");
				return;
			}
			turn = latest;
			const linked = await connect(ctx);
			if (linked) {
				writeMessage(linked, { type: "show", ...describe(ctx), turn: latest, waiting: true });
				return;
			}
			launchedAt = 0;
			await show(ctx, { state: "turn", ...pageFields(ctx), turn: latest }, true);
		},
	});
}

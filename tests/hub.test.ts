import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test, { type TestContext } from "node:test";
import { createEventBus, type ExtensionAPI, type SessionEntry } from "@earendil-works/pi-coding-agent";
import { WebSocketServer } from "ws";
import annotate from "../extensions/annotate/index.ts";
import { connectHub, readMessages, writeMessage } from "../extensions/annotate/hub-link.ts";
import { alertsFile, createAlerts } from "../hub/alerts.ts";
import { createRemote, deriveKeys, protocolVersion, remoteFile, seal, unseal } from "../hub/remote.ts";
import { devFolders, listProjects, scanSessions } from "../hub/sessions.ts";

const hubMain = fileURLToPath(new URL("../hub/main.ts", import.meta.url));

function temporary(t: TestContext, prefix: string) {
	const directory = fs.mkdtempSync(path.join(tmpdir(), prefix));
	t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
	return directory;
}

async function waitFor<T>(read: () => T | undefined | Promise<T | undefined>, timeout = 8000): Promise<T> {
	const end = Date.now() + timeout;
	for (;;) {
		const value = await read();
		if (value !== undefined) return value;
		if (Date.now() > end) throw new Error("timed out");
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
}

function writeSession(sessionDir: string, cwd: string, id: string, lines: object[]) {
	const folder = path.join(sessionDir, `--${cwd.replaceAll("/", "-")}--`);
	fs.mkdirSync(folder, { recursive: true });
	const entries = [{ type: "session", version: 3, id, timestamp: "", cwd }, ...lines];
	fs.writeFileSync(path.join(folder, `t_${id}.jsonl`), entries.map((entry) => JSON.stringify(entry)).join("\n"));
}

test("projects come from sessions, the dev folder, and added folders", (t) => {
	const root = temporary(t, "pi-hub-projects-");
	const sessionDir = path.join(root, "sessions");
	const devRoot = path.join(root, "dev");
	const used = path.join(devRoot, "utils", "used");
	fs.mkdirSync(used, { recursive: true });
	fs.mkdirSync(path.join(devRoot, "class", "unused"), { recursive: true });
	const added = path.join(root, "notes");
	fs.mkdirSync(added);
	writeSession(sessionDir, used, "s1", [
		{ type: "message", message: { role: "user", content: [{ type: "text", text: "Fix  the\nbug" }] } },
		{ type: "session_info", name: "Bug fix" },
	]);
	writeSession(sessionDir, path.join(root, "gone"), "s2", []);

	const sessions = scanSessions(sessionDir);
	assert.deepEqual(
		sessions.map(({ id, name, firstMessage }) => ({ id, name, firstMessage })).sort((a, b) => a.id.localeCompare(b.id)),
		[
			{ id: "s1", name: "Bug fix", firstMessage: "Fix the bug" },
			{ id: "s2", name: undefined, firstMessage: "" },
		],
	);
	const projects = listProjects(sessions, [...devFolders(devRoot), added]);
	assert.deepEqual(
		projects.map((project) => [project.name, project.sessions.map((session) => session.id)]),
		[
			["used", ["s1"]],
			["notes", []],
			["unused", []],
		],
		"sessions in missing folders are left out; projects with sessions come first",
	);
});

function fakePi(sessionId: string, cwd: string, turnId = "a1") {
	const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
	const commands = new Map<string, { handler: (args: string, ctx: unknown) => Promise<void> }>();
	const sent: string[] = [];
	const pi = {
		events: createEventBus(),
		on: (name: string, handler: (event: unknown, ctx: unknown) => unknown) => handlers.set(name, handler),
		registerCommand: (name: string, command: { handler: (args: string, ctx: unknown) => Promise<void> }) =>
			commands.set(name, command),
		exec: async () => ({ code: 1, stdout: "", stderr: "", killed: false, truncated: false }),
		getSessionName: () => undefined,
		getCommands: () => [{ name: "skill:review-work", source: "skill" }],
		sendUserMessage: (text: string) => sent.push(text),
	};
	annotate(pi as unknown as ExtensionAPI);
	const shutdowns: number[] = [];
	const ctx = {
		hasUI: true,
		shutdown: () => shutdowns.push(Date.now()),
		cwd,
		isIdle: () => true,
		sessionManager: {
			getBranch: () => [
				{ type: "message", id: "u1", message: { role: "user", content: "question" } },
				{ type: "message", id: turnId, message: { role: "assistant", content: [{ type: "text", text: "Answer." }] } },
			] as unknown as SessionEntry[],
			getSessionId: () => sessionId,
			getEntries: () => [],
			getHeader: () => null,
			buildSessionProjection: () => ({ messages: [] }),
		},
		getContextUsage: () => ({ tokens: 10, contextWindow: 100, percent: 10 }),
		ui: { notify: () => {}, getEditorText: () => "", setEditorText: () => {} },
	};
	return { handlers, commands, sent, ctx, shutdowns };
}

function hubCommand(socketPath: string, name: string) {
	return new Promise<unknown>(async (resolve, reject) => {
		const socket = await connectHub(socketPath);
		if (!socket) return reject(new Error("hub not running"));
		readMessages(socket, (message) => {
			if (message.type === "done") resolve(message.error);
		});
		writeMessage(socket, { type: "command", name });
	});
}

function latestState(url: string) {
	const states: { state: string; [key: string]: unknown }[] = [];
	const request = http.get(new URL("events", url), (response) => {
		response.setEncoding("utf8");
		response.on("data", (chunk: string) => {
			for (const line of chunk.split("\n"))
				if (line.startsWith("data: ")) states.push(JSON.parse(line.slice("data: ".length)));
		});
	});
	return { states, close: () => request.destroy() };
}

function post(url: string, route: string, value: unknown) {
	return new Promise<{ status: number; body: string }>((resolve, reject) => {
		const target = new URL(route, url);
		const outgoing = http.request(
			target,
			{ method: "POST", headers: { "Content-Type": "application/json", Origin: target.origin } },
			(response) => {
				let body = "";
				response.setEncoding("utf8");
				response.on("data", (chunk) => (body += chunk));
				response.on("end", () => resolve({ status: response.statusCode ?? 0, body }));
			},
		);
		outgoing.on("error", reject);
		outgoing.end(JSON.stringify(value));
	});
}

/** Run a hub with its files in a temporary folder, and make the fake Pis connect to it. */
async function startHub(t: TestContext, prepare?: (root: string) => void, extraEnv: NodeJS.ProcessEnv = {}) {
	const root = temporary(t, "pi-hub-");
	const socketPath = path.join(root, "hub.sock");
	const record = path.join(root, "url");
	const browser = path.join(root, "browser");
	fs.writeFileSync(browser, `#!/bin/sh\nfor a; do case "$a" in --app=*) printf %s "\${a#--app=}" > "${record}";; esac; done\n`, {
		mode: 0o755,
	});
	const env: NodeJS.ProcessEnv = {
		...process.env,
		PI_HUB_SOCKET: socketPath,
		PI_HUB_BROWSER: browser,
		PI_CODING_AGENT_DIR: path.join(root, "agent"),
		PI_HUB_DEV_ROOT: path.join(root, "dev"),
		PI_HUB_TRAY: "0",
		XDG_DATA_HOME: path.join(root, "data"),
		PATH: `${root}:${process.env.PATH}`,
	};
	delete env.NIRI_SOCKET;
	delete env.GEMINI_API_KEY;
	delete env.OPENROUTER_API_KEY;
	Object.assign(env, extraEnv);
	// ytf is optional; a stub keeps the real one out of the test.
	fs.writeFileSync(path.join(root, "ytf"), "#!/bin/sh\n", { mode: 0o755 });
	// A stub keeps the test's session files out of the user's trash.
	fs.writeFileSync(path.join(root, "trash"), '#!/bin/sh\n[ "$1" = -- ] && shift\nrm -f -- "$@"\n', { mode: 0o755 });
	writeSession(path.join(root, "agent", "sessions"), root, "stored-1", []);
	prepare?.(root);
	const hub: ChildProcess = spawn(process.execPath, [hubMain], { env, stdio: "ignore" });
	t.after(() => hub.kill());
	await waitFor(() => (fs.existsSync(socketPath) ? true : undefined));

	const previous = process.env.PI_HUB_SOCKET;
	process.env.PI_HUB_SOCKET = socketPath;
	t.after(() => {
		if (previous === undefined) delete process.env.PI_HUB_SOCKET;
		else process.env.PI_HUB_SOCKET = previous;
	});
	return { root, socketPath, record };
}

test("the hub queues a finished turn, shows it on the next key, and delivers the reply", async (t) => {
	const { root, socketPath, record } = await startHub(t);
	const { handlers, sent, ctx, shutdowns } = fakePi("session-1", root);
	t.after(() => handlers.get("session_shutdown")?.({}, ctx));
	// A resumed session reports its last turn when it connects, without a new turn end.
	await handlers.get("session_start")!({}, ctx);
	const second = fakePi("session-2", root, "b1");
	t.after(() => second.handlers.get("session_shutdown")?.({}, second.ctx));
	await second.handlers.get("session_start")!({}, second.ctx);

	// With the hub closed, the next key only opens it, like the toggle key.
	assert.equal(await hubCommand(socketPath, "next"), "");
	const url = await waitFor(() => (fs.existsSync(record) ? fs.readFileSync(record, "utf8") : undefined));
	const stream = latestState(url);
	t.after(() => stream.close());
	assert.equal((await waitFor(() => stream.states.at(-1))).state, "manager");

	assert.equal(await hubCommand(socketPath, "next"), "");
	const shown = await waitFor(() => stream.states.find((state) => state.state === "turn"));
	assert.equal(shown.hub, true);
	assert.equal((shown.turn as { id: string }).id, "a1");
	assert.equal((shown.session as { id: string }).id, "session-1");
	assert.deepEqual(shown.commands, [{ name: "skill:review-work" }]);
	// Compacting between turns updates the session bar.
	ctx.getContextUsage = () => ({ tokens: 5, contextWindow: 100, percent: 5 });
	handlers.get("session_compact")!({}, ctx);
	await waitFor(() => {
		const session = stream.states.at(-1)?.session as { context?: { tokens: number } } | undefined;
		return session?.context?.tokens === 5 ? true : undefined;
	});

	const reply = await post(url, "reply", { turnId: "a1", action: "send", reply: "Thanks.", annotations: [] });
	assert.deepEqual([reply.status, reply.body], [200, "Sent."]);
	assert.deepEqual(sent, ["Thanks."]);
	const following = await waitFor(() => {
		const latest = stream.states.at(-1);
		return latest?.state === "turn" && (latest.turn as { id: string }).id === "b1" ? latest : undefined;
	});
	assert.ok(following, "sending shows the next waiting turn");
	// While the agent works, the hub window shows the turn as it happens.
	await second.handlers.get("agent_start")!({}, second.ctx);
	const streaming = { role: "assistant", content: [{ type: "toolCall", id: "c1", name: "bash", arguments: { command: "ls" } }] };
	second.handlers.get("message_update")!({ message: streaming }, second.ctx);
	second.handlers.get("tool_execution_start")!({ toolCallId: "c1" }, second.ctx);
	const progress = await waitFor(() => {
		const latest = stream.states.at(-1);
		return latest?.state === "working" && latest.turn ? (latest.turn as { blocks: unknown[] }) : undefined;
	});
	// The fake branch has no new user message, so the live turn also holds the stored answer.
	assert.deepEqual(progress.blocks.at(-1), {
		kind: "tool",
		name: "bash",
		input: { command: "ls" },
		output: {},
		isError: false,
		running: true,
	});
	await second.handlers.get("session_shutdown")!({}, second.ctx);
	assert.equal((await post(url, "reply", { turnId: "a1", action: "send", reply: "Again.", annotations: [] })).status, 409);

	const seen = stream.states.length;
	assert.equal(await hubCommand(socketPath, "manager"), "");
	const manager = await waitFor(() => stream.states.slice(seen).find((state) => state.state === "manager"));
	const projects = manager.projects as { path: string; sessions: { id: string; status: string }[] }[];
	assert.deepEqual(
		projects.find((project) => project.path === root)?.sessions.map(({ id, status }) => [id, status]),
		[["session-1", "idle"], ["stored-1", "stopped"]],
	);

	const deleted = await post(url, "action", { action: "delete", id: "stored-1" });
	assert.equal(deleted.status, 200, deleted.body);
	assert.deepEqual(scanSessions(path.join(root, "agent", "sessions")), [], "the stored session file is gone");
	assert.equal((await post(url, "action", { action: "delete", id: "stored-1" })).status, 404);
	assert.equal(
		(await post(url, "action", { action: "delete", id: "session-1" })).status,
		409,
		"a session running outside the hub is not deleted",
	);

	// A waiting turn leaves the queue when its session is stopped.
	await handlers.get("agent_settled")!({ aborted: false }, ctx);
	assert.equal((await post(url, "action", { action: "stop", id: "stored-1" })).status, 404);
	assert.equal((await post(url, "action", { action: "stop", id: "session-1" })).status, 200);
	await waitFor(() => (shutdowns.length ? true : undefined));
	assert.equal(await hubCommand(socketPath, "next"), "");
	const empty = await waitFor(() => stream.states.find((state) => state.notice === "No turns are waiting for a reply."));
	assert.ok(empty, "the stopped session is not in the queue");
	assert.equal(await hubCommand(socketPath, "terminal"), "", "the terminal key without a session shows a notice");
});

test("a finished turn alerts the phone once, without its content", async (t) => {
	const alerts: { url?: string; click?: string | string[]; body: string }[] = [];
	const ntfy = http.createServer((request, response) => {
		let body = "";
		request.on("data", (chunk) => (body += chunk));
		request.on("end", () => {
			alerts.push({ url: request.url, click: request.headers.click, body });
			response.end();
		});
	});
	await new Promise<void>((resolve) => ntfy.listen(0, "127.0.0.1", resolve));
	t.after(() => {
		ntfy.closeAllConnections();
		ntfy.close();
	});
	const { port } = ntfy.address() as { port: number };
	let topic = "";
	const { root, socketPath } = await startHub(t, (root) => {
		const file = alertsFile(path.join(root, "data", "pi-hub"));
		topic = new URL(createAlerts(file, `http://127.0.0.1:${port}`)).pathname;
		assert.equal(fs.statSync(file).mode & 0o777, 0o600);
	});
	const { handlers, ctx } = fakePi("session-1", root);
	t.after(() => handlers.get("session_shutdown")?.({}, ctx));
	// Connecting reports a turn that was waiting already, which is not news.
	await handlers.get("session_start")!({}, ctx);
	assert.equal(await hubCommand(socketPath, "manager"), "");
	assert.equal(alerts.length, 0);

	await handlers.get("agent_settled")!({ aborted: false }, ctx);
	await waitFor(() => alerts[0]);
	assert.deepEqual(alerts, [{ url: topic, click: "stuff://pi", body: "Pi is waiting for you." }]);
});

/** Pair a phone with a hub through a fake relay. */
async function startPhone(t: TestContext, extraEnv?: NodeJS.ProcessEnv) {
	const received: string[] = [];
	const tokens = new Set<string | undefined>();
	let stream: http.ServerResponse | undefined;
	const relay = http.createServer((request, response) => {
		tokens.add(request.headers.authorization);
		if (request.method === "GET") {
			response.writeHead(200, { "Content-Type": "text/event-stream" });
			response.write(":\n\n");
			stream = response;
			return;
		}
		let body = "";
		request.setEncoding("utf8");
		request.on("data", (chunk) => (body += chunk));
		request.on("end", () => {
			received.push(JSON.parse(body).data);
			response.writeHead(204).end();
		});
	});
	await new Promise<void>((resolve) => relay.listen(0, "127.0.0.1", resolve));
	t.after(() => {
		relay.closeAllConnections();
		relay.close();
	});
	const { port } = relay.address() as { port: number };
	let secret = "";
	const { root, socketPath, record } = await startHub(t, (root) => {
		const file = remoteFile(path.join(root, "data", "pi-hub"));
		secret = createRemote(file, `http://127.0.0.1:${port}/ignored`).secret;
		assert.equal(fs.statSync(file).mode & 0o777, 0o600);
		// Sessions the hub starts stay fake.
		fs.writeFileSync(path.join(root, "tmux"), "#!/bin/sh\n", { mode: 0o755 });
	}, extraEnv);
	const keys = await deriveKeys(secret);
	const { handlers, sent, ctx } = fakePi("session-1", root);
	t.after(() => handlers.get("session_shutdown")?.({}, ctx));
	await handlers.get("session_start")!({}, ctx);
	const connected = await waitFor(() => stream);

	const messages = () => Promise.all(received.map((data) => unseal(keys.toPhone, data)));
	const push = (data: string) => connected.write(`data: ${data}\n\n`);
	const ask = async (message: object) => {
		const id = crypto.randomUUID();
		push(await seal(keys.toHub, { ...message, id }));
		return waitFor(async () => (await messages()).find((answer) => answer.request === id));
	};
	/** The next update of a watch that fits. */
	const update = (watch: string, fits: (message: Record<string, unknown>) => boolean) =>
		waitFor(async () => (await messages()).find((message) => message.type === "state" && message.watch === watch && fits(message)));
	return { ask, ctx, handlers, keys, messages, push, received, record, root, secret, sent, socketPath, tokens, update };
}

test("a paired phone lists waiting turns, reads one, and replies through the relay", async (t) => {
	const { ask, keys, messages, push, received, secret, sent, tokens, update } = await startPhone(t);

	const [listed] = await waitFor(async () => {
		const list = (await ask({ type: "sync" })).sessions as { id: string; status: string; turnId?: string }[];
		return list[0]?.status === "waiting" ? list : undefined;
	});
	assert.deepEqual([listed.id, listed.turnId], ["session-1", "a1"]);
	assert.equal((await ask({ type: "watch", watch: "w1", session: "session-1" })).status, 200);
	const shown = await update("w1", ({ n }) => n === 1);
	assert.deepEqual([shown.state, shown.open, shown.turn, shown.length], ["turn", "a1", "a1", 1]);
	assert.deepEqual(shown.blocks, [{ index: 0, block: { kind: "text", text: "Answer." } }]);
	assert.deepEqual(shown.commands, [{ name: "skill:review-work" }]);
	assert.equal((await ask({ type: "watch", watch: "w2", session: "unknown" })).status, 404);

	// Refused: a message made with another key, and one that is too old.
	const other = await deriveKeys(Buffer.alloc(32).toString("base64url"));
	push(await seal(other.toHub, { type: "reply", turnId: "a1", reply: "Forged." }));
	push(await seal(keys.toHub, { type: "reply", turnId: "a1", reply: "Old.", at: Date.now() - 6 * 60_000 }));

	const id = crypto.randomUUID();
	const reply = await seal(keys.toHub, { type: "reply", turnId: "a1", reply: "From the phone.", id });
	push(reply);
	push(reply);
	const answer = await waitFor(async () => (await messages()).find((message) => message.request === id));
	assert.deepEqual([answer.status, answer.message], [200, "Sent."]);
	assert.equal((await ask({ type: "reply", turnId: "a1", reply: "Again." })).status, 409);
	assert.deepEqual(sent, ["From the phone."], "a repeated message is delivered once");
	assert.deepEqual([...tokens], [`Bearer ${keys.token}`]);
	assert.ok(!received.some((data) => data.includes(secret)));
});

test("a phone follows a turn live, and manages sessions without changing the hub window", async (t) => {
	const { ask, ctx, handlers, record, root, socketPath, sent, update } = await startPhone(t);
	assert.equal((await ask({ type: "sync" })).version, protocolVersion);
	await hubCommand(socketPath, "manager");
	const url = await waitFor(() => (fs.existsSync(record) ? fs.readFileSync(record, "utf8") : undefined));
	const page = latestState(url);
	t.after(() => page.close());
	await waitFor(() => page.states.at(-1));

	await ask({ type: "watch", watch: "w1", session: "session-1" });
	await handlers.get("agent_start")!({}, ctx);
	assert.equal((await update("w1", ({ state }) => state === "working")).open, undefined, "a working session takes no reply");
	const command = { type: "toolCall", id: "c1", name: "bash", arguments: { command: "ls" } };
	handlers.get("message_update")!({ message: { role: "assistant", content: [command] } }, ctx);
	handlers.get("tool_execution_start")!({ toolCallId: "c1" }, ctx);
	type Change = { index: number; block: { kind: string; input?: Record<string, string | null>; running?: boolean } };
	const tool = (value: string | null) => (message: Record<string, unknown>) =>
		(message.blocks as Change[]).some(({ block }) => block.input?.command === value && block.running === true);
	await update("w1", tool(null));
	assert.equal((await ask({ type: "field", tool: "bash", side: "input", field: "command", shown: true })).status, 200);
	const chosen = await update("w1", tool("ls"));
	assert.equal((chosen.blocks as Change[]).length, 1, "only the changed block is sent");
	assert.equal(chosen.info, undefined);
	assert.equal((await ask({ type: "field", tool: "bash", side: "input", field: "timeout", shown: true })).status, 200);
	assert.equal((await ask({ type: "field", tool: "bash", side: "input", field: "timeout", shown: false })).status, 200);
	const kept = JSON.parse(await (await fetch(new URL("fields", url))).text());
	assert.deepEqual(kept.bash.input, ["command"], "the other choice is kept");
	assert.equal((await ask({ type: "field", tool: "bash", side: "sideways", field: "command", shown: true })).status, 400);

	assert.deepEqual((({ status, n }) => [status, n])(await ask({ type: "renew", watch: "w1" })), [200, chosen.n]);
	assert.equal((await ask({ type: "renew", watch: "unknown" })).status, 404);

	type Project = { path: string; sessions: { id: string; status: string }[] };
	const statuses = async () => {
		const projects = (await ask({ type: "projects" })).projects as Project[];
		const sessions = projects.find((project) => project.path === root)?.sessions ?? [];
		return Object.fromEntries(sessions.map(({ id, status }) => [id, status]));
	};
	assert.deepEqual(await statuses(), { "session-1": "working", "stored-1": "stopped" });
	assert.equal((await ask({ type: "action", action: "open", session: "stored-1" })).session, "stored-1");
	assert.equal((await statuses())["stored-1"], "working");

	const { session } = await ask({ type: "action", action: "new", folder: root });
	await ask({ type: "watch", watch: "w2", session });
	const compose = await update("w2", ({ state }) => state === "compose");
	assert.equal(compose.open, `new-${session}`);
	assert.equal((await ask({ type: "reply", turnId: compose.open, reply: "Start here." })).status, 200);
	assert.equal((await update("w2", ({ state }) => state === "working")).open, undefined);
	assert.deepEqual(sent, [], "it went to the new session");

	assert.equal((await ask({ type: "action", action: "stop", session })).status, 200);
	await update("w2", ({ state }) => state === "gone");
	assert.equal((await ask({ type: "action", action: "delete", session: "stored-1" })).status, 200);
	assert.deepEqual(await statuses(), { "session-1": "working" });
	assert.equal((await ask({ type: "action", action: "delete", session: "session-1" })).status, 409);
	assert.equal((await ask({ type: "action", action: "manager" })).status, 400);
	assert.deepEqual([...new Set(page.states.flatMap(({ state }) => state ?? []))], ["manager"], "the hub window keeps its own view");
});

test("a phone comments on a turn, and dictates with its own microphone", async (t) => {
	const gemini = new WebSocketServer({ port: 0, host: "127.0.0.1" });
	t.after(() => gemini.close());
	await new Promise((resolve) => gemini.once("listening", resolve));
	const heard: Buffer[] = [];
	let keyterms = "";
	gemini.on("connection", (socket) => {
		const content = (serverContent: unknown) => socket.send(JSON.stringify({ serverContent }));
		socket.on("message", (data) => {
			const message = JSON.parse(String(data));
			if (message.setup) {
				keyterms = JSON.stringify(message.setup);
				socket.send(JSON.stringify({ setupComplete: {} }));
			}
			const audio = message.realtimeInput?.audio;
			if (audio) {
				heard.push(Buffer.from(audio.data, "base64"));
				content({ interimInputTranscription: { text: "um hello" } });
			}
			if (message.realtimeInput?.activityEnd) content({ inputTranscription: { text: "Hello." } });
		});
	});
	const { port } = gemini.address() as { port: number };
	const { ask, keys, messages, push, sent } = await startPhone(t, {
		GEMINI_API_KEY: "secret",
		PI_HUB_GEMINI_URL: `ws://127.0.0.1:${port}/ws`,
	});
	const dictate = (action: string, extra = {}) => ask({ type: "dictate", action, dictation: "d1", ...extra });
	const progress = (find: (message: Record<string, unknown>) => boolean) =>
		waitFor(async () => (await messages()).find((message) => message.type === "dictation" && find(message)));

	assert.equal((await dictate("start", { keyterms: ["dist/config.js"] })).status, 200);
	const chunks = Array.from({ length: 5 }, (_, index) => Buffer.alloc(3200, index + 1));
	for (const chunk of chunks) {
		push(await seal(keys.toHub, { type: "dictate", action: "audio", dictation: "d1", audio: chunk.toString("base64") }));
	}
	await progress(({ text, done }) => text === "um hello" && !done);
	await waitFor(() => (heard.length === chunks.length ? true : undefined));
	assert.deepEqual(Buffer.concat(heard), Buffer.concat(chunks), "the audio arrives whole and in order");
	assert.ok(keyterms.includes("dist/config.js"));
	assert.equal((await dictate("stop")).status, 200);
	assert.equal((await progress(({ done }) => done === true)).text, "Hello.");
	assert.equal((await dictate("stop")).status, 404, "it has ended");
	assert.equal((await dictate("start", { keyterms: ["x".repeat(61)] })).status, 400);

	const annotations = [{ quote: "Answer.", comment: "Hello." }];
	assert.equal((await ask({ type: "reply", turnId: "a1", reply: "", annotations: [{ quote: 1 }] })).status, 400);
	assert.equal((await ask({ type: "reply", turnId: "a1", reply: "Thanks.", annotations })).status, 200);
	assert.deepEqual(sent, ["> Answer.\n\nHello.\n\n---\n\nThanks."]);
});

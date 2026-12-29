import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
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
import { changedFiles, listFolder, searchFiles } from "../hub/browse.ts";
import { findFiles, partSize, readableFolders, readFilePart } from "../hub/files.ts";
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

test("a phone reads files inside project folders only, and no secrets", async (t) => {
	const home = temporary(t, "pi-hub-files-");
	const project = path.join(home, "dev", "app");
	fs.mkdirSync(path.join(project, ".git"), { recursive: true });
	fs.mkdirSync(`${project}-other`);
	const write = (name: string, content: string | Buffer) => fs.writeFileSync(path.join(project, name), content);
	const read = (name: string, offset?: unknown, projects = [project]) =>
		readFilePart({ file: path.resolve(project, name), offset, projects, home });
	const status = async (...args: Parameters<typeof read>) => (await read(...args)).status;

	const long = "é".repeat(partSize);
	write("long.txt", long);
	const parts: Buffer[] = [];
	for (let offset = 0; offset < long.length * 2; ) {
		const part = await read("long.txt", offset);
		assert.ok(part.status === 200 && part.kind === "text" && part.size === long.length * 2);
		parts.push(Buffer.from(part.data, "base64"));
		offset += parts.at(-1)!.length;
	}
	assert.equal(parts.length, 2);
	assert.equal(Buffer.concat(parts).toString(), long);

	write("empty.txt", "");
	assert.partialDeepStrictEqual(await read("empty.txt"), { status: 200, kind: "text", size: 0, data: "" });
	write("shot.png", Buffer.from([0x89, 0x50, 0]));
	assert.partialDeepStrictEqual(await read("shot.png"), { kind: "image", mime: "image/png", size: 3 });
	write("program", Buffer.from([1, 0, 2]));
	assert.partialDeepStrictEqual(await read("program"), { kind: "binary", size: 3, data: "" });

	for (const name of [".env", ".env.local", ".git/config", "server.pem", "credentials.json", ".npmrc"]) {
		write(name, "secret");
		assert.equal(await status(name), 403, name);
	}
	write(".env.example", "KEY=");
	assert.equal(await status(".env.example"), 200);

	fs.writeFileSync(path.join(home, "outside.txt"), "outside");
	fs.writeFileSync(path.join(`${project}-other`, "file.txt"), "outside");
	fs.symlinkSync(path.join(home, "outside.txt"), path.join(project, "link.txt"));
	fs.symlinkSync(path.join(project, ".env"), path.join(project, "settings.txt"));
	fs.symlinkSync(path.join(project, "empty.txt"), path.join(project, "inside.txt"));
	assert.equal(await status("link.txt"), 403);
	assert.equal(await status("settings.txt"), 403);
	assert.equal(await status("inside.txt"), 200);
	assert.equal(await status("../../outside.txt"), 403);
	assert.equal(await status("../app-other/file.txt"), 403);
	// A session that ran in the home folder makes it a project, but not one to read from.
	assert.equal(await status("../../outside.txt", 0, [home, path.dirname(home), "/"]), 403);
	assert.equal(await status("missing.txt"), 404);
	assert.equal(await status("."), 400);
	assert.equal(await status("empty.txt", -1), 400);
	assert.equal((await readFilePart({ file: "empty.txt", projects: [project], home })).status, 400);

	const { ask, root } = await startPhone(t);
	fs.writeFileSync(path.join(root, "notes.md"), "# Notes");
	const answer = await ask({ type: "file", path: path.join(root, "notes.md") });
	assert.equal(Buffer.from(String(answer.data), "base64").toString(), "# Notes");
	assert.equal((await ask({ type: "file", path: "/etc/hostname" })).status, 403);
});

test("a phone browses, searches, and sees Git changes in project folders only", async (t) => {
	const home = temporary(t, "pi-hub-browse-");
	const repo = path.join(home, "dev", "repo");
	const project = path.join(repo, "app");
	const write = (name: string, content = "x") => {
		const file = path.join(project, name);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, content);
	};
	const git = (...args: string[]) =>
		execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd: repo, stdio: "pipe" });
	for (const name of ["src/main.ts", "src/file10.ts", "src/file2.ts", "docs/main/notes.md", "old.ts", "moved.ts", ".env"]) write(name);
	write(".gitignore", "build/\n");
	write("build/main.js");
	fs.writeFileSync(path.join(repo, "above.ts"), "x");
	fs.writeFileSync(path.join(home, "private.txt"), "x");
	fs.symlinkSync(path.join(home, "private.txt"), path.join(project, "main-link.txt"));
	fs.symlinkSync(home, path.join(project, "up"));

	const access = (name = ".", projects = [project]) => ({ folder: path.resolve(project, name), projects, home });
	const list = async (name?: string) => {
		const result = await listFolder(access(name));
		assert.ok(result.status === 200, JSON.stringify(result));
		return result.entries.map((entry) => entry.name + (entry.folder ? "/" : ""));
	};
	const search = async (query: string) => {
		const result = await searchFiles({ ...access(), query });
		assert.ok(result.status === 200, JSON.stringify(result));
		return result.files;
	};
	assert.deepEqual(await changedFiles(access()), { status: 200 }, "no Git repository");

	git("init", "-q");
	git("add", "-f", ".");
	git("commit", "-qm", "start");
	assert.deepEqual(await list(), ["build/", "docs/", "src/", ".gitignore", "moved.ts", "old.ts"]);
	assert.deepEqual(await list("src"), ["file2.ts", "file10.ts", "main.ts"]);
	assert.deepEqual(await list("build"), ["main.js"], "ignored files can still be browsed");

	assert.deepEqual(await search("MAIN"), ["src/main.ts", "docs/main/notes.md"]);
	assert.deepEqual(await search("src 10"), ["src/file10.ts"]);
	assert.deepEqual(await search("env"), []);
	assert.deepEqual(await search("--help"), []);
	assert.equal((await searchFiles({ ...access(), query: " " })).status, 400);

	assert.partialDeepStrictEqual(await changedFiles(access()), { files: [], more: false });
	write("src/main.ts", "changed");
	write("new folder/añadido.ts");
	write(".env", "changed");
	write("build/other.js");
	fs.writeFileSync(path.join(repo, "above.ts"), "changed");
	fs.rmSync(path.join(project, "old.ts"));
	git("mv", "app/moved.ts", "app/renamed.ts");
	const changes = await changedFiles(access());
	assert.ok(changes.status === 200);
	assert.deepEqual(
		Object.fromEntries(changes.files!.map((file) => [file.path, file.change])),
		{ "src/main.ts": "changed", "new folder/añadido.ts": "new", "old.ts": "deleted", "moved.ts": "deleted", "renamed.ts": "new" },
	);

	for (const browse of [listFolder, changedFiles, (options: ReturnType<typeof access>) => searchFiles({ ...options, query: "x" })]) {
		assert.equal((await browse(access("up"))).status, 403);
		assert.equal((await browse(access(".."))).status, 403);
		assert.equal((await browse(access("../nowhere"))).status, 403);
		assert.equal((await browse(access("../.git", [repo]))).status, 403);
		assert.equal((await browse(access(home, [home]))).status, 403, "home never counts as a project");
		assert.equal((await browse(access("nowhere"))).status, 404);
		assert.equal((await browse(access("src/main.ts"))).status, 400);
		assert.equal((await browse({ ...access(), folder: "src" })).status, 400);
	}

	const { ask, root } = await startPhone(t);
	fs.writeFileSync(path.join(root, "notes.md"), "# Notes");
	const listed = (await ask({ type: "folder", path: root })).entries as { name: string }[];
	assert.ok(listed.some(({ name }) => name === "notes.md"));
	assert.deepEqual((await ask({ type: "search", path: root, query: "notes" })).files, ["notes.md"]);
	assert.equal((await ask({ type: "changes", path: root })).status, 200);
	assert.equal((await ask({ type: "folder", path: "/etc" })).status, 403);
});

test("files a turn names become links the phone can open", async (t) => {
	const base = temporary(t, "pi-hub-links-");
	const home = path.join(base, "home");
	const cwd = path.join(home, "dev", "app");
	const temp = path.join(base, "tmp");
	const write = (file: string) => {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, "x");
		return file;
	};
	const main = write(path.join(cwd, "src/main.ts"));
	const route = write(path.join(cwd, "join/[token]/+page.svelte"));
	const spaced = write(path.join(cwd, "my notes.md"));
	const shot = write(path.join(temp, "shot.png"));
	const unnamed = write(path.join(temp, "other.png"));
	write(path.join(cwd, ".env"));
	write(path.join(home, "private.txt"));
	fs.symlinkSync(path.join(home, "private.txt"), path.join(temp, "link.txt"));
	const mentioned = new Set<string>();
	const folders = readableFolders([cwd, home], home);
	const find = (text: string) => findFiles(text, { cwd, home, folders, temp, mentioned });

	for (const text of ["See src/main.ts.", "`src/main.ts:12`", "src/main.ts:12:const a", "(src/main.ts:3-9)", "**src/main.ts**", "[main](src/main.ts#L4)", '"src/main.ts",'])
		assert.deepEqual(find(text), { "src/main.ts": main }, text);
	assert.deepEqual(find("~/dev/app/src/main.ts"), { "~/dev/app/src/main.ts": main });
	assert.deepEqual(find("In join/[token]/+page.svelte, and `my notes.md`"), { "join/[token]/+page.svelte": route, "my notes.md": spaced });
	assert.deepEqual(find(`src missing.ts .env ~/private.txt ${temp}/link.txt https://a.b/src/main.ts 1.5 e.g.`), {});

	const read = (file: string) => readFilePart({ file, projects: [cwd, home], home, mentioned });
	assert.equal((await read(shot)).status, 403);
	assert.deepEqual(find(`![shot](${shot})`), { [shot]: shot });
	assert.equal((await read(shot)).status, 200);
	assert.equal((await read(unnamed)).status, 403, "only the named file is readable");

	// A file named before it exists is linked once the turn ends.
	const { ask, ctx, handlers, root, update } = await startPhone(t);
	// The hub may still be registering the session.
	await waitFor(async () => (await ask({ type: "watch", watch: "w1", session: "session-1" })).status === 200 || undefined);
	await handlers.get("agent_start")!({}, ctx);
	type Change = { block: { text?: string; files?: Record<string, string> } };
	const files = (message: Record<string, unknown>) => (message.blocks as Change[] | undefined)?.map(({ block }) => block.files);
	const say = (text: string) =>
		handlers.get("message_update")!({ message: { role: "assistant", content: [{ type: "text", text }] } }, ctx);
	say("Making later.md.");
	const early = await update("w1", ({ blocks }) => (blocks as Change[] | undefined)?.some(({ block }) => block.text === "Making later.md.") ?? false);
	assert.deepEqual(files(early), [undefined]);
	write(path.join(root, "later.md"));
	say("Making later.md. Done.");
	await update("w1", (message) => files(message)?.[0]?.["later.md"] === path.join(root, "later.md"));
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

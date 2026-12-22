import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test, { type TestContext } from "node:test";
import {
	createEventBus,
	DefaultResourceLoader,
	type ExtensionAPI,
	type SessionEntry,
	SettingsManager,
} from "@earendil-works/pi-coding-agent";
import annotate from "../extensions/annotate/index.ts";
import { describeContext, measure } from "../extensions/annotate/session-info.ts";
import { startServer } from "../extensions/annotate/server.ts";
import { collectTurn, formatReply, hasText, lastTurn } from "../extensions/annotate/turn.ts";

const extensionRoot = fileURLToPath(new URL("../extensions/annotate/", import.meta.url));
// These tests cover the extension without a session hub, even when one runs on this machine.
process.env.PI_HUB_SOCKET = path.join(tmpdir(), "pi-annotate-test-no-hub.sock");

function message(id: string, value: object): SessionEntry {
	return { type: "message", id, parentId: null, timestamp: "", message: value } as unknown as SessionEntry;
}

const branch = [
	message("u1", { role: "user", content: "earlier" }),
	message("a1", { role: "assistant", content: [{ type: "text", text: "earlier reply" }] }),
	message("u2", { role: "user", content: "question" }),
	message("a2", {
		role: "assistant",
		content: [
			{ type: "thinking", thinking: "plan" },
			{ type: "text", text: "Let me check." },
			{ type: "toolCall", id: "c1", name: "bash", arguments: { command: "ls" } },
		],
	}),
	message("r1", {
		role: "toolResult",
		toolCallId: "c1",
		toolName: "bash",
		content: [{ type: "text", text: "file.txt" }],
		isError: false,
	}),
	message("a3", { role: "assistant", content: [{ type: "text", text: "Found **file.txt**." }] }),
];

test("the last turn holds the agent's messages after the last user message", () => {
	assert.deepEqual(lastTurn(branch), {
		id: "a3",
		start: "u2",
		blocks: [
			{ kind: "thinking", text: "plan" },
			{ kind: "text", text: "Let me check." },
			{ kind: "tool", name: "bash", input: { command: "ls" }, output: { content: "file.txt" }, isError: false },
			{ kind: "text", text: "Found **file.txt**." },
		],
	});
	assert.equal(lastTurn(branch.slice(0, 3)), undefined);
	const toolsOnly = lastTurn([
		message("u", { role: "user", content: "q" }),
		message("a", { role: "assistant", content: [{ type: "toolCall", id: "c", name: "read", arguments: {} }] }),
	]);
	assert.equal(hasText(toolsOnly), false);
});

test("a turn in progress includes the streaming message and running tools", () => {
	const entries = branch.slice(0, 3);
	const streaming = {
		role: "assistant",
		content: [
			{ type: "text", text: "Reading." },
			{ type: "toolCall", id: "c2", name: "read", arguments: { path: "a.md", limit: 5 } },
			{ type: "toolCall", id: "c3", name: "edit", arguments: { path: "b.md" } },
		],
	};
	const tools = new Map([
		["c2", { partial: { content: [{ type: "text" as const, text: "so far" }] } }],
		["c3", { result: { content: [{ type: "text" as const, text: "Edited." }], details: { diff: "+x", line: 3 } }, isError: false }],
	]);
	const live = collectTurn(entries as SessionEntry[], { streaming, tools });
	assert.equal(live?.start, "u2");
	assert.deepEqual(live?.blocks, [
		{ kind: "text", text: "Reading." },
		{ kind: "tool", name: "read", input: { path: "a.md", limit: "5" }, output: { content: "so far" }, isError: false, running: true },
		{ kind: "tool", name: "edit", input: { path: "b.md" }, output: { content: "Edited.", diff: "+x", line: "3" }, isError: false },
	]);
	// Once stored, the same message object is not shown twice.
	const stored = [...entries, message("a9", streaming)];
	assert.equal(collectTurn(stored, { streaming })?.blocks.length, 3);
});

test("the reply quotes each excerpt before its comment, then a rule and the reply", () => {
	assert.equal(
		formatReply(
			[
				{ quote: " first line\n\nsecond line ", comment: " Why? " },
				{ quote: "bare quote", comment: "" },
				{ quote: "  ", comment: "ignored without a quote" },
			],
			" Thanks. ",
		),
		"> first line\n>\n> second line\n\nWhy?\n\n> bare quote\n\n---\n\nThanks.",
	);
	assert.equal(formatReply([], " Only a reply. "), "Only a reply.");
	assert.equal(formatReply([], "  "), "");
});

function request(url: string, options: http.RequestOptions = {}, body?: string) {
	return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
		const outgoing = http.request(url, options, (response) => {
			let text = "";
			response.setEncoding("utf8");
			response.on("data", (chunk) => (text += chunk));
			response.on("end", () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: text }));
		});
		outgoing.on("error", reject);
		outgoing.end(body);
	});
}

function post(url: string, value: unknown, origin = new URL(url).origin) {
	return request(
		new URL("reply", url).href,
		{ method: "POST", headers: { "Content-Type": "application/json", Origin: origin } },
		JSON.stringify(value),
	);
}

test("the server requires its token, host and origin", async (t) => {
	const replies: unknown[] = [];
	const server = await startServer({
		root: extensionRoot,
		onReply: (reply) => {
			replies.push(reply);
			return { status: 200, message: "Sent." };
		},
	});
	t.after(() => server.close());
	const url = new URL(server.url);

	const page = await request(server.url);
	assert.equal(page.status, 200);
	assert.match(String(page.headers["content-security-policy"]), /script-src 'self'/);
	assert.equal((await request(`${url.origin}/wrong-token/`)).status, 404);
	assert.equal((await request(`${server.url}../../etc/passwd`)).status, 404);
	assert.equal((await request(server.url, { headers: { Host: "evil.example" } })).status, 421);

	const valid = { turnId: "t", action: "send", reply: "hi", annotations: [{ quote: "q", comment: "c" }] };
	assert.equal((await post(server.url, valid, "http://evil.example")).status, 403);
	assert.equal((await post(server.url, { ...valid, action: "run" })).status, 400);
	assert.equal(replies.length, 0);
	const accepted = await post(server.url, valid);
	assert.deepEqual([accepted.status, accepted.body], [200, "Sent."]);
	assert.deepEqual(replies, [valid]);

	const dictate = (value: unknown, origin?: string) =>
		request(
			new URL("dictate", server.url).href,
			{ method: "POST", headers: { "Content-Type": "application/json", Origin: origin ?? url.origin } },
			JSON.stringify(value),
		);
	assert.equal((await dictate({ action: "stop" }, "http://evil.example")).status, 403);
	assert.equal((await dictate({ action: "start", keyterms: ["x".repeat(61)] })).status, 400);
	assert.equal((await dictate({ action: "start", keyterms: [] })).status, 501, "no dictation handler");
});

test("the server keeps each tool's shown fields in its file", async (t) => {
	const directory = fs.mkdtempSync(path.join(tmpdir(), "pi-annotate-fields-"));
	t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
	const fieldsFile = path.join(directory, "nested", "tool-fields.json");
	const server = await startServer({ root: extensionRoot, onReply: () => ({ status: 200, message: "" }), fieldsFile });
	t.after(() => server.close());
	const url = new URL(server.url);
	const save = (value: unknown, origin = url.origin) =>
		request(
			new URL("fields", server.url).href,
			{ method: "POST", headers: { "Content-Type": "application/json", Origin: origin } },
			JSON.stringify(value),
		);
	assert.deepEqual(JSON.parse((await request(new URL("fields", server.url).href)).body), {});
	assert.equal((await save({ tool: "bash", side: "input", fields: ["command"] }, "http://evil.example")).status, 403);
	assert.equal((await save({ tool: "bash", side: "middle", fields: [] })).status, 400);
	assert.equal((await save({ tool: "bash", side: "input", fields: ["command", "command"] })).status, 200);
	assert.equal((await save({ tool: "bash", side: "output", fields: ["content"] })).status, 200);
	const expected = { bash: { input: ["command"], output: ["content"] } };
	assert.deepEqual(JSON.parse(fs.readFileSync(fieldsFile, "utf8")), expected);
	assert.deepEqual(JSON.parse((await request(new URL("fields", server.url).href)).body), expected);
});

test("the server streams the current and published states", async (t) => {
	const server = await startServer({ root: extensionRoot, onReply: () => ({ status: 200, message: "" }) });
	t.after(() => server.close());
	const received: string[] = [];
	const done = new Promise<void>((resolve) => {
		http.get(new URL("events", server.url), (response) => {
			response.setEncoding("utf8");
			response.on("data", (chunk: string) => {
				received.push(chunk);
				if (received.length === 1) server.publish({ state: "working", title: "T" });
				else resolve();
			});
		});
	});
	await done;
	assert.equal(server.clients(), 1);
	assert.deepEqual(
		received.map((chunk) => JSON.parse(chunk.replace(/^data: /, "")).state),
		["idle", "working"],
	);
});

async function waitFor<T>(read: () => T | undefined, timeout = 5000): Promise<T> {
	const end = Date.now() + timeout;
	for (;;) {
		const value = read();
		if (value !== undefined) return value;
		if (Date.now() > end) throw new Error("timed out");
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
}

function fakePi() {
	const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
	const commands = new Map<string, { handler: (args: string, ctx: unknown) => Promise<void> }>();
	const sent: string[] = [];
	const sentOptions: unknown[] = [];
	const events = createEventBus();
	const pi = {
		events,
		on: (name: string, handler: (event: unknown, ctx: unknown) => unknown) => handlers.set(name, handler),
		registerCommand: (name: string, command: { handler: (args: string, ctx: unknown) => Promise<void> }) =>
			commands.set(name, command),
		exec: async () => ({ code: 1, stdout: "", stderr: "", killed: false, truncated: false }),
		getSessionName: () => undefined,
		getCommands: () => [
			{ name: "skill:review-work", description: "Review.", source: "skill", sourceInfo: {} },
			{ name: "annotate", source: "extension", sourceInfo: {} },
		],
		sendUserMessage: (text: string, options?: unknown) => {
			sent.push(text);
			sentOptions.push(options);
		},
	};
	annotate(pi as unknown as ExtensionAPI);
	return { handlers, commands, sent, sentOptions, events };
}

function fakeContext(entries: SessionEntry[]) {
	const state = { idle: true, editor: "draft", notices: [] as string[] };
	const ctx = {
		hasUI: true,
		cwd: "/work/project",
		isIdle: () => state.idle,
		model: { id: "test-model" },
		getContextUsage: () => ({ tokens: 400, contextWindow: 1000, percent: 40 }),
		sessionManager: {
			getBranch: () => entries,
			getEntries: () => entries,
			getSessionId: () => "session-1",
			getHeader: () => ({ timestamp: "2026-01-02T03:04:05.000Z" }),
			buildSessionProjection: () => ({ messages: [] }),
		},
		ui: {
			notify: (text: string) => state.notices.push(text),
			getEditorText: () => state.editor,
			setEditorText: (text: string) => (state.editor = text),
		},
	};
	return { ctx, state };
}

function recordingBrowser(t: TestContext) {
	const directory = fs.mkdtempSync(path.join(tmpdir(), "pi-annotate-"));
	t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
	const record = path.join(directory, "url");
	const browser = path.join(directory, "browser");
	fs.writeFileSync(browser, `#!/bin/sh\nprintf %s "$1" > "${record}"\n`, { mode: 0o755 });
	const previous = process.env.PI_ANNOTATE_BROWSER;
	process.env.PI_ANNOTATE_BROWSER = browser;
	t.after(() => {
		if (previous === undefined) delete process.env.PI_ANNOTATE_BROWSER;
		else process.env.PI_ANNOTATE_BROWSER = previous;
	});
	return () => (fs.existsSync(record) ? fs.readFileSync(record, "utf8") || undefined : undefined);
}

test("a settled turn opens the page, and a reply from it reaches Pi", async (t) => {
	const browserUrl = recordingBrowser(t);
	const { handlers, sent } = fakePi();
	const { ctx, state } = fakeContext(branch);
	t.after(() => handlers.get("session_shutdown")?.({}, ctx));
	const settled = handlers.get("agent_settled")!;

	await settled({ aborted: true }, ctx);
	await new Promise((resolve) => setTimeout(resolve, 200));
	assert.equal(browserUrl(), undefined, "an aborted turn opens nothing");

	await settled({ aborted: false }, ctx);
	const url = await waitFor(browserUrl);
	const annotations = [{ quote: "file.txt", comment: "Open it." }];
	const reply = await post(url, { turnId: "a3", action: "send", reply: "", annotations });
	assert.deepEqual([reply.status, reply.body], [200, "Sent."]);
	assert.deepEqual(sent, ["> file.txt\n\nOpen it."]);
	assert.equal((await post(url, { turnId: "a3", action: "send", reply: "again", annotations: [] })).status, 409);

	state.idle = false;
	await settled({ aborted: false }, ctx);
	const busy = await post(url, { turnId: "a3", action: "send", reply: "Later.", annotations: [] });
	assert.equal(busy.status, 202);
	assert.equal(state.editor, "draft\n\nLater.");
	assert.equal(sent.length, 1);
});

/** The first state the page's event stream sends. */
function firstState(url: string): Promise<{ state: string; id?: string; session?: unknown; commands?: unknown }> {
	return new Promise((resolve, reject) => {
		http
			.get(new URL("events", url), (response) => {
				response.setEncoding("utf8");
				response.once("data", (chunk: string) => {
					response.destroy();
					resolve(JSON.parse(chunk.replace(/^data: /, "")));
				});
			})
			.on("error", reject);
	});
}

test("/annotate new opens a page for a new message in a fresh session", async (t) => {
	const browserUrl = recordingBrowser(t);
	const { handlers, commands, sent } = fakePi();
	const { ctx } = fakeContext([]);
	t.after(() => handlers.get("session_shutdown")?.({}, ctx));

	await commands.get("annotate")!.handler("new", ctx);
	const url = await waitFor(browserUrl);
	const state = await firstState(url);
	assert.equal(state.state, "compose");
	assert.ok(state.id);
	const reply = await post(url, { turnId: state.id, action: "send", reply: "Build it.", annotations: [] });
	assert.deepEqual([reply.status, reply.body], [200, "Sent."]);
	assert.deepEqual(sent, ["Build it."]);
	assert.equal((await post(url, { turnId: state.id, action: "send", reply: "again", annotations: [] })).status, 409);
});

test("a reply that starts with /skill:name is sent for Pi to expand", async (t) => {
	const browserUrl = recordingBrowser(t);
	const { handlers, sent, sentOptions } = fakePi();
	const { ctx } = fakeContext(branch);
	t.after(() => handlers.get("session_shutdown")?.({}, ctx));

	await handlers.get("agent_settled")!({ aborted: false }, ctx);
	const url = await waitFor(browserUrl);
	const text = "/skill:review-work Check it.";
	const reply = await post(url, { turnId: "a3", action: "send", reply: text, annotations: [] });
	assert.equal(reply.status, 200);
	assert.deepEqual(sent, [text]);
	assert.deepEqual(sentOptions, [{ expandPromptTemplates: true }]);
});

test("context sizes are split by kind and scaled to Pi's total", () => {
	const text = (length: number) => "x".repeat(length);
	const messages = [
		{ role: "system", content: "", sections: { preamble: text(40), project_context: text(80), skills: text(20), gone: null } },
		{ role: "user", content: text(40) },
		{ role: "assistant", content: [{ type: "thinking", thinking: text(8) }, { type: "text", text: text(12) }] },
		{ role: "toolResult", content: [{ type: "text", text: text(200) }] },
	] as unknown as Parameters<typeof measure>[0];
	const sizes = measure(messages);
	assert.deepEqual(sizes, {
		"System prompt": 10,
		"Instruction files": 20,
		"Skill list": 5,
		"Your messages": 10,
		Thinking: 2,
		"Agent replies": 3,
		"Tool calls and results": 50,
	});
	const context = describeContext({ tokens: 200, contextWindow: 1000, percent: 20 }, sizes);
	assert.deepEqual(context?.parts[0], { name: "System prompt", tokens: 20 });
	assert.equal(context?.parts.reduce((sum, part) => sum + part.tokens, 0), 200);
	// Right after compaction Pi has no total, so the estimates stay unscaled.
	assert.deepEqual(describeContext({ tokens: null, contextWindow: 1000, percent: null }, { Thinking: 2 }), {
		tokens: null,
		window: 1000,
		parts: [{ name: "Thinking", tokens: 2 }],
	});
	// CLM's budget is the limit only when it is below the model's window.
	const usage = { tokens: 200, contextWindow: 1000, percent: 20 };
	assert.equal(describeContext(usage, sizes, 500)?.budget, 500);
	assert.equal(describeContext(usage, sizes, 2000)?.budget, undefined);
});

test("the page receives the session details and the skills and prompts", async (t) => {
	const browserUrl = recordingBrowser(t);
	const { handlers, events } = fakePi();
	const { ctx } = fakeContext(branch);
	t.after(() => handlers.get("session_shutdown")?.({}, ctx));
	events.emit("pi-clm:budget", 800);
	handlers.get("context_with_system")!({ messages: [{ role: "user", content: "question" }] }, ctx);
	await handlers.get("agent_settled")!({ aborted: false }, ctx);
	const state = await firstState(await waitFor(browserUrl));
	assert.deepEqual(state.commands, [{ name: "skill:review-work", description: "Review." }], "no extension commands");
	assert.deepEqual(state.session, {
		cwd: "/work/project",
		id: "session-1",
		firstMessage: "earlier",
		model: "test-model",
		started: "2026-01-02T03:04:05.000Z",
		context: { tokens: 400, window: 1000, budget: 800, parts: [{ name: "Your messages", tokens: 400 }] },
	});
});

test("Pi loads the annotate extension with zero errors", async (t) => {
	const directory = fs.mkdtempSync(path.join(tmpdir(), "pi-annotate-load-"));
	t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
	const loader = new DefaultResourceLoader({
		cwd: directory,
		agentDir: directory,
		settingsManager: SettingsManager.create(directory, directory, { projectTrusted: false }),
		noExtensions: true,
		noSkills: true,
		noPromptTemplates: true,
		noThemes: true,
		additionalExtensionPaths: [extensionRoot],
	});
	await loader.reload();
	const result = loader.getExtensions();
	assert.deepEqual(result.errors, []);
	assert.equal(result.extensions.length, 1);
	assert.ok(result.extensions[0].commands.has("annotate"));
	assert.ok(result.extensions[0].handlers.has("agent_settled"));
});

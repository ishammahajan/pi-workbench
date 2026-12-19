import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { WebSocketServer } from "ws";
import { backupModel, keyName, model, readKey, startDictation } from "../extensions/annotate/dictate.ts";

test("the Gemini key comes from the environment, then the profile's .env", (t) => {
	const directory = fs.mkdtempSync(path.join(tmpdir(), "pi-annotate-key-"));
	const previous = process.env[keyName];
	t.after(() => {
		fs.rmSync(directory, { recursive: true, force: true });
		if (previous === undefined) delete process.env[keyName];
		else process.env[keyName] = previous;
	});
	delete process.env[keyName];
	assert.equal(readKey(directory), undefined);
	fs.writeFileSync(path.join(directory, ".env"), `# comment\n${keyName}="from-file"\n`);
	assert.equal(readKey(directory), "from-file");
	assert.equal(process.env[keyName], undefined, "the file is not loaded into the environment");
	process.env[keyName] = "from-env";
	assert.equal(readKey(directory), "from-env");
});

test("dictation streams audio to Gemini and reports interim and final text", async (t) => {
	const server = new WebSocketServer({ port: 0 });
	t.after(() => server.close());
	await new Promise((resolve) => server.once("listening", resolve));
	const port = (server.address() as { port: number }).port;

	const seen = { url: "", messages: [] as Record<string, any>[], bytes: 0 };
	server.on("connection", (socket, request) => {
		seen.url = request.url ?? "";
		const content = (serverContent: unknown) => socket.send(JSON.stringify({ serverContent }));
		socket.on("message", (data) => {
			const message = JSON.parse(String(data));
			seen.messages.push(message);
			if (message.setup) socket.send(JSON.stringify({ setupComplete: {} }));
			const audio = message.realtimeInput?.audio;
			if (audio) {
				if (!seen.bytes) {
					content({ interimInputTranscription: { text: "Um, hello" } });
					content({ interimInputTranscription: { text: "Hello there. Delete that." } });
				}
				seen.bytes += Buffer.from(audio.data, "base64").length;
			}
			if (message.realtimeInput?.activityEnd) content({ inputTranscription: { text: "General Kenobi." } });
		});
	});

	const texts: string[] = [];
	const ended = new Promise<string | undefined>((resolve) => {
		const dictation = startDictation({
			key: "secret",
			keyterms: ["dist/config.js"],
			url: `ws://127.0.0.1:${port}/ws`,
			// One second of silence at 16 kHz, 16-bit mono.
			record: () => spawn(process.execPath, ["-e", "process.stdout.write(Buffer.alloc(32000)); setInterval(() => {}, 1000)"]),
			onText: (text) => {
				texts.push(text);
				if (text.endsWith("Delete that.")) dictation.stop();
			},
			onEnd: resolve,
		});
	});
	assert.equal(await ended, undefined);
	assert.equal(new URL(seen.url, "ws://x").searchParams.get("key"), "secret");
	const setup = seen.messages[0]?.setup;
	assert.equal(setup.model, `models/${model}`);
	assert.deepEqual(setup.generationConfig.responseModalities, ["TEXT"]);
	assert.deepEqual(setup.inputAudioTranscription, {
		languageCodes: ["en-IN", "hi-IN"],
		customVocabulary: ["dist/config.js"],
		mode: "SMART",
	});
	assert.equal(setup.realtimeInputConfig.automaticActivityDetection.disabled, true);
	assert.ok(seen.messages[1]?.realtimeInput?.activityStart, "activity starts before audio");
	assert.ok(seen.bytes > 0);
	assert.deepEqual(texts, ["Um, hello", "Hello there. Delete that.", "General Kenobi."]);
});

test("a failed connection ends dictation with an error", async () => {
	const error = await new Promise<string | undefined>((resolve) =>
		startDictation({
			key: "k",
			keyterms: [],
			url: "ws://127.0.0.1:9/",
			record: () => spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]),
			onText: () => {},
			onEnd: resolve,
		}),
	);
	assert.match(error ?? "", /Gemini/);
});

test("when Gemini fails, dictation continues live with the OpenRouter Scribe backup and a notice", async (t) => {
	// Gemini sends interim text, then drops the connection abnormally.
	const gemini = new WebSocketServer({ port: 0 });
	const scribe = new WebSocketServer({ port: 0 });
	t.after(() => {
		gemini.close();
		scribe.close();
	});
	await Promise.all([gemini, scribe].map((server) => new Promise((resolve) => server.once("listening", resolve))));
	const port = (server: WebSocketServer) => (server.address() as { port: number }).port;
	gemini.on("connection", (socket) => {
		socket.on("message", (data) => {
			const message = JSON.parse(String(data));
			if (message.setup) socket.send(JSON.stringify({ setupComplete: {} }));
			if (message.realtimeInput?.audio) {
				socket.send(JSON.stringify({ serverContent: { interimInputTranscription: { text: "From Gemini." } } }));
				socket.close(1011, "internal error");
			}
		});
	});

	const seen = { url: "", authorization: "", chunks: [] as Record<string, any>[] };
	scribe.on("connection", (socket, request) => {
		seen.url = request.url ?? "";
		seen.authorization = request.headers.authorization ?? "";
		const reply = (message: unknown) => socket.send(JSON.stringify(message));
		reply({ message_type: "session_started" });
		socket.on("message", (data) => {
			const chunk = JSON.parse(String(data));
			seen.chunks.push(chunk);
			if (seen.chunks.length === 1) {
				reply({ message_type: "partial_transcript", text: "First" });
				reply({ message_type: "committed_transcript", text: "First segment." });
				reply({ message_type: "partial_transcript", text: "Second" });
			}
			if (chunk.commit) reply({ message_type: "committed_transcript", text: "Second segment." });
		});
	});

	const notices: string[] = [];
	const texts: string[] = [];
	const error = await new Promise<string | undefined>((resolve) => {
		const dictation = startDictation({
			key: "k",
			backupKey: "backup-secret",
			keyterms: ["dist/config.js"],
			url: `ws://127.0.0.1:${port(gemini)}/`,
			backupUrl: `ws://127.0.0.1:${port(scribe)}/realtime`,
			// Audio keeps arriving, 100 ms every 100 ms.
			record: () =>
				spawn(process.execPath, ["-e", "setInterval(() => process.stdout.write(Buffer.alloc(3200)), 100)"]),
			onText: (text) => {
				texts.push(text);
				if (text.endsWith("Second")) dictation.stop();
			},
			onNotice: (notice) => notices.push(notice),
			onEnd: resolve,
		});
	});
	assert.equal(error, undefined);
	assert.equal(notices.length, 1);
	assert.match(notices[0] ?? "", /Gemini closed the connection \(1011.*OpenRouter backup/);
	assert.deepEqual(texts, [
		"From Gemini.",
		"From Gemini. First",
		"From Gemini. First segment.",
		"From Gemini. First segment. Second",
		"From Gemini. First segment. Second segment.",
	]);
	const url = new URL(seen.url, "ws://x");
	assert.equal(url.searchParams.get("model"), backupModel);
	assert.equal(url.searchParams.get("audio_format"), "pcm_16000");
	assert.equal(url.searchParams.get("commit_strategy"), "vad");
	assert.equal(seen.authorization, "Bearer backup-secret");
	assert.equal(seen.chunks[0]?.message_type, "input_audio_chunk");
	assert.equal(seen.chunks[0]?.sample_rate, 16000);
	assert.ok(!("keyterms" in (seen.chunks[0] ?? {})), "OpenRouter refuses key terms for Scribe");
	const last = seen.chunks.at(-1);
	assert.equal(last?.commit, true, "stopping commits the last segment");
});

test("a Gemini failure without a backup key ends dictation with the Gemini error", async () => {
	const notices: string[] = [];
	const error = await new Promise<string | undefined>((resolve) =>
		startDictation({
			key: "k",
			keyterms: [],
			url: "ws://127.0.0.1:9/",
			record: () => spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]),
			onText: () => {},
			onNotice: (notice) => notices.push(notice),
			onEnd: resolve,
		}),
	);
	assert.match(error ?? "", /Gemini/);
	assert.deepEqual(notices, []);
});

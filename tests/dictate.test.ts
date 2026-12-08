import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { WebSocketServer } from "ws";
import { keyName, model, readKey, startDictation } from "../extensions/annotate/dictate.ts";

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

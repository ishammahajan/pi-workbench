import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { WebSocketServer } from "ws";
import { joinSegments, keyName, readKey, startDictation } from "../extensions/annotate/dictate.ts";

test("segments after a pause continue the sentence unless it ended", () => {
	assert.equal(
		joinSegments(["So the build", "Fails on", "API calls.", "Next one?", "I think", "Maybe", ""]),
		"So the build fails on API calls. Next one? I think maybe",
	);
});

test("the Deepgram key comes from the environment, then the profile's .env", (t) => {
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

test("dictation streams audio to Deepgram and reports interim and final text", async (t) => {
	const server = new WebSocketServer({ port: 0, handleProtocols: (protocols) => [...protocols][0] });
	t.after(() => server.close());
	await new Promise((resolve) => server.once("listening", resolve));
	const port = (server.address() as { port: number }).port;

	const seen = { url: "", protocols: "", bytes: 0 };
	server.on("connection", (socket, request) => {
		seen.url = request.url ?? "";
		seen.protocols = String(request.headers["sec-websocket-protocol"]);
		const result = (transcript: string, isFinal: boolean) =>
			socket.send(JSON.stringify({ type: "Results", is_final: isFinal, channel: { alternatives: [{ transcript }] } }));
		socket.on("message", (data, isBinary) => {
			if (isBinary) {
				if (!seen.bytes) {
					result("hello", false);
					result("hello there", true);
					result("general", false);
				}
				seen.bytes += (data as Buffer).length;
			} else if (JSON.parse(String(data)).type === "CloseStream") {
				result("general kenobi", true);
				socket.close(1000);
			}
		});
	});

	const texts: string[] = [];
	const ended = new Promise<string | undefined>((resolve) => {
		const dictation = startDictation({
			key: "secret",
			keyterms: ["dist/config.js"],
			url: `ws://127.0.0.1:${port}/v1/listen`,
			// One second of silence at 16 kHz, 16-bit mono.
			record: () => spawn(process.execPath, ["-e", "process.stdout.write(Buffer.alloc(32000)); setInterval(() => {}, 1000)"]),
			onText: (text) => {
				texts.push(text);
				if (text === "hello there general") dictation.stop();
			},
			onEnd: resolve,
		});
	});
	assert.equal(await ended, undefined);
	const query = new URL(seen.url, "ws://x").searchParams;
	assert.equal(query.get("model"), "nova-3");
	assert.equal(query.get("language"), "multi");
	assert.equal(query.get("endpointing"), "100");
	assert.deepEqual(query.getAll("language_hint"), ["en", "hi"]);
	assert.equal(query.get("sample_rate"), "16000");
	assert.deepEqual(query.getAll("keyterm"), ["dist/config.js"]);
	assert.equal(seen.protocols, "token, secret");
	assert.ok(seen.bytes > 0);
	assert.deepEqual(texts, ["hello", "hello there", "hello there general", "hello there general kenobi"]);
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
	assert.match(error ?? "", /Deepgram/);
});

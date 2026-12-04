import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

/** Environment variable, or `.env` entry in the Pi profile directory, holding the key. */
export const keyName = "DEEPGRAM_API_KEY";
const sampleRate = 16_000;
/** Most key terms sent to Deepgram, and the longest one. */
export const maxKeyterms = 50;
export const maxKeytermLength = 60;
/** Dictation stops by itself after this long. */
const maxDurationMs = 5 * 60_000;

/**
 * Read the Deepgram key from the environment, then from `<agentDir>/.env`.
 * The file is parsed, not loaded, so the key stays out of `process.env` and the
 * agent's child processes.
 */
export function readKey(agentDir: string): string | undefined {
	if (process.env[keyName]) return process.env[keyName];
	try {
		return parseEnv(fs.readFileSync(path.join(agentDir, ".env"), "utf8"))[keyName] || undefined;
	} catch {
		return undefined;
	}
}

export interface Dictation {
	/** Finish: transcribe the audio already sent, then end. */
	stop(): void;
	/** End at once, discarding the transcript. */
	cancel(): void;
}

export interface DictationOptions {
	key: string;
	keyterms: readonly string[];
	/** The transcript so far: final segments followed by the current interim one. */
	onText(text: string): void;
	/** Called once, with an error message when dictation failed. */
	onEnd(error?: string): void;
	/** Raw 16-bit mono PCM source; defaults to `pw-record`. Replaceable for tests. */
	record?: () => ChildProcess;
	/** Deepgram endpoint; replaceable for tests. */
	url?: string;
}

/**
 * Join transcript segments. Deepgram capitalizes the first word after each pause, so a
 * segment that continues a sentence starts lowercase. Words in capitals, such as "I"
 * or "API", keep their case.
 */
export function joinSegments(segments: readonly string[]): string {
	let text = "";
	for (const segment of segments) {
		if (!segment) continue;
		const continues = text && !/[.?!]["')\]]*$/.test(text);
		const piece = continues ? segment.replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase()) : segment;
		text = text ? `${text} ${piece}` : piece;
	}
	return text;
}

function listenUrl(base: string, keyterms: readonly string[]): string {
	const url = new URL(base);
	for (const [name, value] of Object.entries({
		model: "nova-3",
		// Code-switching across Nova-3's languages, including Hindi; key terms still apply.
		language: "multi",
		// Deepgram recommends 100 ms of silence before a segment ends for code-switching.
		endpointing: "100",
		encoding: "linear16",
		sample_rate: String(sampleRate),
		channels: "1",
		interim_results: "true",
		smart_format: "true",
	})) {
		url.searchParams.set(name, value);
	}
	// Hints bias language detection toward English and Hindi without restricting it.
	for (const hint of ["en", "hi"]) url.searchParams.append("language_hint", hint);
	for (const term of keyterms) url.searchParams.append("keyterm", term);
	return url.href;
}

const pwRecord = () =>
	spawn("pw-record", ["--rate", String(sampleRate), "--channels", "1", "--format", "s16", "--raw", "-"], {
		stdio: ["ignore", "pipe", "ignore"],
	});

/** Record the microphone and stream it to Deepgram Nova-3 for live transcription. */
export function startDictation(options: DictationOptions): Dictation {
	const finals: string[] = [];
	let interim = "";
	let ended = false;
	let cancelled = false;
	const socket = new WebSocket(listenUrl(options.url ?? "wss://api.deepgram.com/v1/listen", options.keyterms), [
		"token",
		options.key,
	]);
	socket.binaryType = "arraybuffer";
	const recorder = (options.record ?? pwRecord)();
	const pending: Buffer[] = [];
	const limit = setTimeout(() => dictation.stop(), maxDurationMs);
	limit.unref();

	function end(error?: string) {
		if (ended) return;
		ended = true;
		clearTimeout(limit);
		recorder.kill();
		if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) socket.close();
		options.onEnd(error);
	}

	const text = () => joinSegments([...finals, interim]);

	recorder.on("error", (error) => end(`Could not record audio: ${error.message}`));
	recorder.stdout?.on("data", (chunk: Buffer) => {
		if (socket.readyState === WebSocket.OPEN) socket.send(chunk);
		else if (socket.readyState === WebSocket.CONNECTING) pending.push(chunk);
	});
	socket.addEventListener("open", () => {
		for (const chunk of pending.splice(0)) socket.send(chunk);
	});
	socket.addEventListener("message", (event) => {
		if (cancelled || typeof event.data !== "string") return;
		let message: {
			type?: string;
			is_final?: boolean;
			channel?: { alternatives?: { transcript?: string }[] };
		};
		try {
			message = JSON.parse(event.data);
		} catch {
			return;
		}
		if (message.type !== "Results") return;
		const transcript = message.channel?.alternatives?.[0]?.transcript?.trim() ?? "";
		if (message.is_final) {
			if (transcript) finals.push(transcript);
			interim = "";
		} else interim = transcript;
		options.onText(text());
	});
	socket.addEventListener("error", () => end("Deepgram connection failed. Check the key and network."));
	socket.addEventListener("close", (event) => {
		if (event.code === 1000 || cancelled) end();
		else end(`Deepgram closed the connection (${event.code}${event.reason ? `: ${event.reason}` : ""}).`);
	});

	const dictation: Dictation = {
		stop() {
			if (ended) return;
			recorder.kill();
			// Deepgram sends the remaining final results, then closes normally.
			if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "CloseStream" }));
			else end();
		},
		cancel() {
			cancelled = true;
			end();
		},
	};
	return dictation;
}

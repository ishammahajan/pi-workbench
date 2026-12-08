import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

/** Environment variable, or `.env` entry in the Pi profile directory, holding the key. */
export const keyName = "GEMINI_API_KEY";
/** Gemini's live transcription model; `gemini-4-live` sends no interim text. */
export const model = "gemini-3.5-transcribe-live";
const sampleRate = 16_000;
/** 100 ms of 16-bit mono audio per message, as Google recommends. */
const chunkBytes = sampleRate * 2 * 0.1;
/** Most key terms sent to Gemini, and the longest one. Google advises at most 100. */
export const maxKeyterms = 50;
export const maxKeytermLength = 60;
/** Dictation stops by itself after this long; Gemini sessions last at most 10 minutes. */
const maxDurationMs = 5 * 60_000;
/** How long to wait for the final transcript after stopping. */
const finalTimeoutMs = 10_000;

/**
 * Read the Gemini key from the environment, then from `<agentDir>/.env`.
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
	/** Finish: wait for the final, cleaned-up transcript, then end. */
	stop(): void;
	/** End at once, discarding the transcript. */
	cancel(): void;
}

export interface DictationOptions {
	key: string;
	keyterms: readonly string[];
	/** The whole transcript so far; each call replaces the previous text. */
	onText(text: string): void;
	/** Called once, with an error message when dictation failed. */
	onEnd(error?: string): void;
	/** Raw 16-bit mono PCM source; defaults to `pw-record`. Replaceable for tests. */
	record?: () => ChildProcess;
	/** Gemini Live endpoint without the key; replaceable for tests. */
	url?: string;
}

const liveUrl =
	"wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

/** The first message of a session. */
export function setupMessage(keyterms: readonly string[]) {
	return {
		setup: {
			model: `models/${model}`,
			generationConfig: { responseModalities: ["TEXT"] },
			inputAudioTranscription: {
				// Hints only; Gemini still detects and switches languages on its own.
				languageCodes: ["en-IN", "hi-IN"],
				customVocabulary: [...keyterms],
				// Removes filler words and applies spoken edits such as "delete that".
				mode: "SMART",
			},
			// One activity spans the whole dictation, so SMART mode sees all of it.
			realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
		},
	};
}

const pwRecord = () =>
	spawn("pw-record", ["--rate", String(sampleRate), "--channels", "1", "--format", "s16", "--raw", "-"], {
		stdio: ["ignore", "pipe", "ignore"],
	});

/** Record the microphone and stream it to Gemini for live transcription. */
export function startDictation(options: DictationOptions): Dictation {
	let text = "";
	let ready = false;
	let stopping = false;
	let ended = false;
	let cancelled = false;
	const url = new URL(options.url ?? liveUrl);
	url.searchParams.set("key", options.key);
	const socket = new WebSocket(url);
	socket.binaryType = "arraybuffer";
	const recorder = (options.record ?? pwRecord)();
	let buffered = Buffer.alloc(0);
	const limit = setTimeout(() => dictation.stop(), maxDurationMs);
	limit.unref();
	let finalTimer: NodeJS.Timeout | undefined;

	function end(error?: string) {
		if (ended) return;
		ended = true;
		clearTimeout(limit);
		clearTimeout(finalTimer);
		recorder.kill();
		if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) socket.close();
		options.onEnd(error);
	}

	const send = (message: unknown) => socket.send(JSON.stringify(message));

	/** Send whole 100 ms chunks once the session is set up; keep the rest. */
	function flush(all = false) {
		while (ready && buffered.length && (all || buffered.length >= chunkBytes)) {
			const chunk = buffered.subarray(0, chunkBytes);
			buffered = buffered.subarray(chunk.length);
			send({ realtimeInput: { audio: { data: chunk.toString("base64"), mimeType: `audio/pcm;rate=${sampleRate}` } } });
		}
	}

	function finish() {
		flush(true);
		send({ realtimeInput: { activityEnd: {} } });
		finalTimer = setTimeout(() => end("Gemini did not send the final transcript."), finalTimeoutMs);
	}

	recorder.on("error", (error) => end(`Could not record audio: ${error.message}`));
	recorder.stdout?.on("data", (chunk: Buffer) => {
		if (stopping) return;
		buffered = Buffer.concat([buffered, chunk]);
		flush();
	});
	socket.addEventListener("open", () => send(setupMessage(options.keyterms)));
	socket.addEventListener("message", (event) => {
		if (cancelled) return;
		let message: {
			setupComplete?: unknown;
			serverContent?: { interimInputTranscription?: { text?: string }; inputTranscription?: { text?: string } };
		};
		try {
			const data = typeof event.data === "string" ? event.data : new TextDecoder().decode(event.data);
			message = JSON.parse(data);
		} catch {
			return;
		}
		if (message.setupComplete) {
			ready = true;
			send({ realtimeInput: { activityStart: {} } });
			if (stopping) finish();
			else flush();
			return;
		}
		const content = message.serverContent;
		// In SMART mode both carry the whole transcript; the final one includes the cleanup.
		const final = content?.inputTranscription;
		const interim = content?.interimInputTranscription;
		if (final) {
			text = final.text?.trim() ?? "";
			options.onText(text);
			if (stopping) end();
		} else if (interim && !stopping) {
			text = interim.text?.trim() ?? "";
			options.onText(text);
		}
	});
	socket.addEventListener("error", () => end("Gemini connection failed. Check the key and network."));
	socket.addEventListener("close", (event) => {
		if (event.code === 1000 || cancelled) end();
		else end(`Gemini closed the connection (${event.code}${event.reason ? `: ${event.reason}` : ""}).`);
	});

	const dictation: Dictation = {
		stop() {
			if (ended || stopping) return;
			stopping = true;
			recorder.kill();
			if (ready) finish();
			else if (socket.readyState !== WebSocket.CONNECTING) end();
		},
		cancel() {
			cancelled = true;
			end();
		},
	};
	return dictation;
}

import { spawn } from "node:child_process";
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
/** Key for the backup transcription used when Gemini fails, read like the Gemini key. */
export const backupKeyName = "OPENROUTER_API_KEY";
/** Live transcription model for the backup, chosen by the user after testing; it takes no key terms. */
export const backupModel = "elevenlabs/scribe-v3-live";
const backupUrl = "wss://openrouter.ai/api/alpha/realtime";
/** Scribe error message types, which arrive before the connection closes. */
const scribeErrors = new Set([
	"error",
	"auth_error",
	"quota_exceeded",
	"transcriber_error",
	"input_error",
	"invalid_request",
	"commit_throttled",
	"unaccepted_terms",
	"rate_limited",
	"queue_overflow",
	"resource_exhausted",
	"session_time_limit_exceeded",
	"chunk_size_exceeded",
	"insufficient_audio_activity",
]);

/**
 * Read a key, by default the Gemini key, from the environment, then from
 * `<agentDir>/.env`. The file is parsed, not loaded, so the key stays out of
 * `process.env` and the agent's child processes.
 */
export function readKey(agentDir: string, name = keyName): string | undefined {
	if (process.env[name]) return process.env[name];
	try {
		return parseEnv(fs.readFileSync(path.join(agentDir, ".env"), "utf8"))[name] || undefined;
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

/** Where the audio comes from: a recorder process, or audio sent by the phone. */
export interface Recorder {
	stdout: { on(event: "data", listener: (chunk: Buffer) => void): unknown } | null;
	on(event: "error", listener: (error: Error) => void): unknown;
	kill(): unknown;
}

export interface DictationOptions {
	key: string;
	/** OpenRouter key; when set, a Gemini failure switches to the OpenRouter backup. */
	backupKey?: string;
	keyterms: readonly string[];
	/** The whole transcript so far; each call replaces the previous text. */
	onText(text: string): void;
	/** A message for the user, such as the switch to the backup. */
	onNotice?(message: string): void;
	/** Called once, with an error message when dictation failed. */
	onEnd(error?: string): void;
	/** Raw 16-bit mono PCM source; defaults to `pw-record`. */
	record?: () => Recorder;
	/** Gemini Live endpoint without the key; replaceable for tests. */
	url?: string;
	/** OpenRouter realtime endpoint without query parameters; replaceable for tests. */
	backupUrl?: string;
}

/** The OpenRouter Scribe session URL: 16 kHz PCM, a segment committed at each pause. */
export function backupSessionUrl(base = backupUrl): URL {
	const url = new URL(base);
	url.searchParams.set("model", backupModel);
	url.searchParams.set("audio_format", `pcm_${sampleRate}`);
	url.searchParams.set("commit_strategy", "vad");
	return url;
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

const pwRecord = (): Recorder =>
	spawn("pw-record", ["--rate", String(sampleRate), "--channels", "1", "--format", "s16", "--raw", "-"], {
		stdio: ["ignore", "pipe", "ignore"],
	});

/**
 * Record the microphone and stream it to Gemini for live transcription. When
 * Gemini fails before the stop and a backup key is set, Gemini's text so far is
 * kept and the rest of the dictation streams to ElevenLabs Scribe through
 * OpenRouter. Audio Gemini already received but had not transcribed is lost.
 */
export function startDictation(options: DictationOptions): Dictation {
	let text = "";
	let ready = false;
	let stopping = false;
	let ended = false;
	let cancelled = false;
	/** The Scribe session once Gemini failed; Gemini events are then ignored. */
	let backup: WebSocket | undefined;
	/** Gemini's text when it failed, then Scribe's settled segments and current partial. */
	let geminiText = "";
	const segments: string[] = [];
	let partial = "";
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
		for (const open of [socket, backup])
			if (open?.readyState === WebSocket.CONNECTING || open?.readyState === WebSocket.OPEN) open.close();
		options.onEnd(error);
	}

	/**
	 * Gemini failed. Before the stop, switch to the backup when there is one;
	 * otherwise end with the error, keeping Gemini's last text on the page.
	 */
	function fail(error: string) {
		if (ended || backup) return;
		if (!options.backupKey || stopping) return end(error);
		geminiText = text;
		if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) socket.close();
		options.onNotice?.(`${error} Switched to the OpenRouter backup (ElevenLabs Scribe).`);
		startBackup();
	}

	function backupText() {
		return [geminiText, ...segments, partial].filter(Boolean).join(" ");
	}

	function startBackup() {
		// Node's WebSocket accepts headers; the browser-style global type omits them.
		const init = { headers: { Authorization: `Bearer ${options.backupKey}` } } as unknown as string[];
		const session = new WebSocket(backupSessionUrl(options.backupUrl), init);
		backup = session;
		session.addEventListener("open", () => {
			// Audio Gemini never received, such as all of it when the connection failed.
			const unsent = buffered.length > 0;
			sendBackupAudio(buffered);
			buffered = Buffer.alloc(0);
			if (stopping) finishBackup(unsent);
		});
		session.addEventListener("message", (event) => {
			if (cancelled) return;
			let message: { message_type?: string; text?: string; error?: string; message?: string };
			try {
				message = JSON.parse(typeof event.data === "string" ? event.data : new TextDecoder().decode(event.data));
			} catch {
				return;
			}
			const type = message.message_type ?? "";
			if (type === "partial_transcript") {
				if (stopping) return;
				partial = message.text?.trim() ?? "";
				options.onText(backupText());
			} else if (type === "committed_transcript") {
				const segment = message.text?.trim();
				if (segment) segments.push(segment);
				partial = "";
				options.onText(backupText());
				if (stopping) end();
			} else if (scribeErrors.has(type)) {
				const detail = message.error ?? message.message;
				end(`The OpenRouter backup failed (${type}${detail ? `: ${detail}` : ""}).`);
			}
		});
		session.addEventListener("error", () => end("The OpenRouter backup connection failed. Check the key and network."));
		session.addEventListener("close", (event) => {
			if (cancelled || (stopping && !partial)) end();
			else end(`The OpenRouter backup closed the connection (${event.code}${event.reason ? `: ${event.reason}` : ""}).`);
		});
	}

	/** Send audio to Scribe in 100 ms chunks. */
	function sendBackupAudio(audio: Buffer, commit = false) {
		for (let start = 0; start < audio.length || (commit && start === 0); start += chunkBytes) {
			const chunk = audio.subarray(start, start + chunkBytes);
			const last = start + chunkBytes >= audio.length;
			backup?.send(
				JSON.stringify({
					message_type: "input_audio_chunk",
					audio_base_64: chunk.toString("base64"),
					commit: commit && last,
					sample_rate: sampleRate,
				}),
			);
		}
	}

	/** Commit Scribe's last segment and wait for it; with nothing pending, end now. */
	function finishBackup(unsent = false) {
		if (!partial && !unsent) return end();
		sendBackupAudio(Buffer.alloc(0), true);
		finalTimer = setTimeout(() => end("The OpenRouter backup did not send the final transcript."), finalTimeoutMs);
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
		finalTimer = setTimeout(() => fail("Gemini did not send the final transcript."), finalTimeoutMs);
	}

	recorder.on("error", (error) => end(`Could not record audio: ${error.message}`));
	recorder.stdout?.on("data", (chunk: Buffer) => {
		if (stopping) return;
		if (backup?.readyState === WebSocket.OPEN) return sendBackupAudio(chunk);
		buffered = Buffer.concat([buffered, chunk]);
		if (!backup) flush();
	});
	socket.addEventListener("open", () => send(setupMessage(options.keyterms)));
	socket.addEventListener("message", (event) => {
		if (cancelled || backup) return;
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
	socket.addEventListener("error", () => fail("Gemini connection failed. Check the key and network."));
	socket.addEventListener("close", (event) => {
		if (backup) return;
		if (event.code === 1000 || cancelled) end();
		else fail(`Gemini closed the connection (${event.code}${event.reason ? `: ${event.reason}` : ""}).`);
	});

	const dictation: Dictation = {
		stop() {
			if (ended || stopping) return;
			stopping = true;
			recorder.kill();
			if (backup) {
				if (backup.readyState === WebSocket.OPEN) finishBackup();
			} else if (ready) finish();
			else if (socket.readyState !== WebSocket.CONNECTING) end();
		},
		cancel() {
			cancelled = true;
			end();
		},
	};
	return dictation;
}

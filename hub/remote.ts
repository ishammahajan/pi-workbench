import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * The link to a phone through a relay (the Stuff app). The hub connects out, so nothing
 * on this machine listens on the network. Messages are encrypted with keys derived from
 * a secret that only the hub and the paired phone hold; the relay passes them on unread.
 *
 * The phone's half of this protocol is `src/lib/pi-link.ts` in the Stuff repository.
 */
export interface RemoteConfig {
	/** The relay's origin, such as `https://stuff.example`. */
	origin: string;
	/** 32 random bytes as base64url. */
	secret: string;
}

/**
 * Raised with every change that the other half must know about. The phone's half has the
 * same number and compares them on connecting, so an outdated half is named instead of
 * quietly ignoring what it does not know.
 */
export const protocolVersion = 2;

/** Messages older than this, or this far in the future, are refused. */
const maxAgeMs = 5 * 60_000;
/** The relay writes at least every 25 s, so a longer silence means a dead connection. */
const silenceMs = 60_000;
const maxRetryMs = 60_000;

export const remoteFile = (dataDir: string) => path.join(dataDir, "remote.json");

export function readRemote(file: string): RemoteConfig | undefined {
	try {
		const { origin, secret } = JSON.parse(fs.readFileSync(file, "utf8"));
		return typeof origin === "string" && typeof secret === "string" ? { origin, secret } : undefined;
	} catch {
		return undefined;
	}
}

/** Make a pairing with a new secret and store it, readable by this user only. */
export function createRemote(file: string, address: string): RemoteConfig {
	const url = new URL(address);
	const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
	if (url.protocol !== "https:" && !(local && url.protocol === "http:")) throw new Error("The address must use https.");
	const config = { origin: url.origin, secret: randomBytes(32).toString("base64url") };
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.rmSync(file, { force: true });
	fs.writeFileSync(file, `${JSON.stringify(config)}\n`, { mode: 0o600 });
	return config;
}

/** The link the phone opens. Browsers never send the part after `#` to the server. */
export const pairingLink = (config: RemoteConfig) => `${config.origin}/pi#${config.secret}`;

/** Keys for each direction, and the token that identifies this hub to the relay. */
export async function deriveKeys(secret: string) {
	const base = await crypto.subtle.importKey("raw", Buffer.from(secret, "base64url"), "HKDF", false, [
		"deriveKey",
		"deriveBits",
	]);
	const hkdf = (info: string) => ({
		name: "HKDF",
		hash: "SHA-256",
		salt: new Uint8Array(),
		info: new TextEncoder().encode(info),
	});
	const key = (info: string) =>
		crypto.subtle.deriveKey(hkdf(info), base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
	return {
		toHub: await key("pi-link to hub"),
		toPhone: await key("pi-link to phone"),
		token: Buffer.from(await crypto.subtle.deriveBits(hkdf("pi-link hub token"), base, 256)).toString("base64url"),
	};
}

/** Encrypt a message as base64 of the IV followed by the ciphertext, stamped with an ID and the time. */
export async function seal(key: CryptoKey, message: object): Promise<string> {
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const plain = new TextEncoder().encode(JSON.stringify({ id: randomUUID(), at: Date.now(), ...message }));
	const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
	return Buffer.concat([iv, Buffer.from(sealed)]).toString("base64");
}

/** Reverse `seal`. Throws when the message was altered or made with another key. */
export async function unseal(key: CryptoKey, data: string): Promise<Record<string, unknown>> {
	const bytes = Buffer.from(data, "base64");
	const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12) }, key, bytes.subarray(12));
	return JSON.parse(new TextDecoder().decode(plain));
}

export interface Remote {
	/** Send a message to every connected phone; the relay drops it when there is none. Resolves once sent or failed. */
	send(message: object): Promise<void>;
	close(): void;
}

/** Stay connected to the relay and answer the phone's requests until closed. */
export function startRemote(options: {
	config: RemoteConfig;
	/** Answer one request from the phone; the answer goes back under the request's ID, if there is one. */
	onRequest(message: Record<string, unknown>): Promise<object | undefined> | object | undefined;
	log(...values: unknown[]): void;
}): Remote {
	const { config, log } = options;
	const url = `${config.origin}/api/pi/hub`;
	const keys = deriveKeys(config.secret);
	const closing = new AbortController();
	/** IDs of recent requests, so a request the relay repeats runs once. */
	const seen = new Map<string, number>();
	// One message at a time, so an older session list never arrives after a newer one.
	let queue: Promise<void> = Promise.resolve();
	// Decrypted one at a time, so audio from the phone stays in order.
	let opening: Promise<unknown> = Promise.resolve();

	function send(message: object) {
		queue = queue.then(async () => {
			if (closing.signal.aborted) return;
			try {
				const { token, toPhone } = await keys;
				const response = await fetch(url, {
					method: "POST",
					headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
					body: JSON.stringify({ data: await seal(toPhone, message) }),
					signal: AbortSignal.any([closing.signal, AbortSignal.timeout(15_000)]),
				});
				// 401 means no phone is paired yet.
				if (!response.ok && response.status !== 401) log("remote send failed:", response.status);
			} catch (error) {
				if (!closing.signal.aborted) log("remote send failed:", error instanceof Error ? error.message : error);
			}
		});
		return queue;
	}

	async function receive(data: string) {
		let message: Record<string, unknown>;
		try {
			const opened = opening.then(async () => unseal((await keys).toHub, data));
			opening = opened.catch(() => {});
			message = await opened;
		} catch {
			return log("remote message refused: wrong key");
		}
		const { id, at } = message;
		const now = Date.now();
		if (typeof id !== "string" || typeof at !== "number" || Math.abs(now - at) > maxAgeMs)
			return log("remote message refused: too old, or the clocks differ");
		for (const [old, expires] of seen) if (expires < now) seen.delete(old);
		if (seen.has(id)) return log("remote message refused: repeated");
		// A message stamped in the future stays valid for up to twice the limit.
		seen.set(id, now + 2 * maxAgeMs);
		let answer: object | undefined;
		try {
			answer = await options.onRequest(message);
		} catch (error) {
			answer = { status: 500, message: error instanceof Error ? error.message : "The hub failed." };
		}
		if (answer) void send({ type: "result", request: id, ...answer });
	}

	/** Read the relay's event stream until it ends. Returns the response status. */
	async function listen(onOpen: () => void): Promise<number> {
		const silence = new AbortController();
		let timer = setTimeout(() => silence.abort(), silenceMs);
		try {
			const response = await fetch(url, {
				headers: { Authorization: `Bearer ${(await keys).token}`, Accept: "text/event-stream" },
				signal: AbortSignal.any([closing.signal, silence.signal]),
			});
			if (!response.ok || !response.body) {
				await response.body?.cancel();
				return response.status;
			}
			onOpen();
			const decoder = new TextDecoder();
			let buffer = "";
			for await (const chunk of response.body) {
				clearTimeout(timer);
				timer = setTimeout(() => silence.abort(), silenceMs);
				buffer += decoder.decode(chunk as Uint8Array, { stream: true });
				const lines = buffer.split("\n");
				buffer = lines.pop() ?? "";
				for (const line of lines) if (line.startsWith("data: ")) void receive(line.slice("data: ".length));
			}
			return response.status;
		} finally {
			clearTimeout(timer);
		}
	}

	(async () => {
		let retry = 1000;
		let last = "";
		while (!closing.signal.aborted) {
			let state: string;
			try {
				const status = await listen(() => {
					retry = 1000;
					last = "";
					log("remote connected:", config.origin);
				});
				state = status === 401 ? "waiting for a phone to pair" : `ended (${status})`;
				// Pairing happens while the user watches, so notice it soon.
				if (status === 401) retry = 5000;
			} catch (error) {
				state = `unreachable: ${error instanceof Error ? error.message : error}`;
			}
			if (closing.signal.aborted) return;
			if (state !== last) log("remote", state);
			last = state;
			await new Promise((resolve) => setTimeout(resolve, retry).unref());
			retry = Math.min(retry * 2, maxRetryMs);
		}
	})();

	return { send, close: () => closing.abort() };
}

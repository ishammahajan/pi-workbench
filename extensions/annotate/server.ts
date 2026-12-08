import { randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { maxKeytermLength, maxKeyterms } from "./dictate.ts";
import type { Annotation, Turn } from "./turn.ts";

/** A project in the session hub's manager view. */
export interface ManagerProject {
	path: string;
	name: string;
	sessions: {
		id: string;
		name?: string;
		firstMessage: string;
		modified: number;
		/** `waiting` has a turn waiting for a reply. */
		status: "stopped" | "idle" | "working" | "waiting";
	}[];
}

/**
 * What the page shows. `hub` marks the session hub's shared window, which stays open
 * between turns instead of closing itself.
 */
export type PageState = { title: string; hub?: boolean; notice?: string } & (
	| { state: "idle" }
	| { state: "working" }
	| { state: "turn"; turn: Turn }
	/** A new message with no turn to annotate, dictated from the start. `id` plays the turn ID's role. */
	| { state: "compose"; id: string }
	| { state: "manager"; projects: ManagerProject[] }
);

export interface ReplyRequest {
	turnId: string;
	annotations: Annotation[];
	reply: string;
	action: "send" | "editor";
}

export interface ReplyResult {
	status: number;
	message: string;
}

export type DictateRequest =
	| { action: "start"; keyterms: string[] }
	| { action: "stop" }
	| { action: "cancel" };

export interface AnnotateServer {
	/** Page URL, including the access token. */
	url: string;
	publish(state: PageState): void;
	/** Send a named event to connected pages without changing the page state. */
	emit(event: string, data: unknown): void;
	/** Number of connected pages. */
	clients(): number;
	close(): Promise<void>;
}

const files: Record<string, [file: string, type: string]> = {
	"": ["page.html", "text/html; charset=utf-8"],
	"page.js": ["page.js", "text/javascript; charset=utf-8"],
	"page.css": ["page.css", "text/css; charset=utf-8"],
	"vendor/marked.esm.js": ["vendor/marked.esm.js", "text/javascript; charset=utf-8"],
};

const securityHeaders = {
	"Content-Security-Policy":
		"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
	"X-Content-Type-Options": "nosniff",
	"Referrer-Policy": "no-referrer",
	"Cache-Control": "no-store",
};

const maxBody = 1_000_000;
const maxAnnotations = 500;

function parseReply(value: unknown): ReplyRequest | undefined {
	if (!value || typeof value !== "object") return undefined;
	const { turnId, annotations, reply, action } = value as Record<string, unknown>;
	if (typeof turnId !== "string" || typeof reply !== "string") return undefined;
	if (action !== "send" && action !== "editor") return undefined;
	if (!Array.isArray(annotations) || annotations.length > maxAnnotations) return undefined;
	const checked: Annotation[] = [];
	for (const annotation of annotations) {
		if (!annotation || typeof annotation !== "object") return undefined;
		const { quote, comment } = annotation as Record<string, unknown>;
		if (typeof quote !== "string" || typeof comment !== "string") return undefined;
		checked.push({ quote, comment });
	}
	return { turnId, annotations: checked, reply, action };
}

function parseDictate(value: unknown): DictateRequest | undefined {
	if (!value || typeof value !== "object") return undefined;
	const { action, keyterms } = value as Record<string, unknown>;
	if (action === "stop" || action === "cancel") return { action };
	if (action !== "start" || !Array.isArray(keyterms) || keyterms.length > maxKeyterms) return undefined;
	if (!keyterms.every((term) => typeof term === "string" && term.length <= maxKeytermLength)) return undefined;
	return { action, keyterms };
}

function sameToken(candidate: string, token: string): boolean {
	const a = Buffer.from(candidate);
	const b = Buffer.from(token);
	return a.length === b.length && timingSafeEqual(a, b);
}

/** Serve the annotation page on a random loopback port behind a random token. */
export async function startServer(options: {
	root: string;
	onReply(request: ReplyRequest): Promise<ReplyResult> | ReplyResult;
	onDictate?(request: DictateRequest): ReplyResult;
	/** Manager actions posted to `action`; only the session hub handles them. */
	onAction?(value: unknown): Promise<ReplyResult | undefined> | ReplyResult | undefined;
	/** Called when the last connected page disconnects. */
	onDisconnect?(): void;
	/** Text before the random token in the URL path. It becomes part of Chrome's app ID. */
	tokenPrefix?: string;
}): Promise<AnnotateServer> {
	const token = `${options.tokenPrefix ?? ""}${randomBytes(16).toString("hex")}`;
	const content = new Map(
		Object.entries(files).map(([route, [file, type]]) => [
			route,
			{ body: fs.readFileSync(path.join(options.root, file)), type },
		]),
	);
	const streams = new Set<http.ServerResponse>();
	let current: PageState = { state: "idle", title: "Pi annotate" };
	let origin = "";

	function send(response: http.ServerResponse, status: number, body: string | Buffer, type = "text/plain; charset=utf-8") {
		response.writeHead(status, { ...securityHeaders, "Content-Type": type });
		response.end(body);
	}

	const server = http.createServer((request, response) => {
		if (request.headers.host !== origin.slice("http://".length)) return send(response, 421, "Wrong host");
		const url = new URL(request.url ?? "/", origin);
		const [, candidate = "", ...rest] = url.pathname.split("/");
		if (!sameToken(candidate, token)) return send(response, 404, "Not found");
		const route = rest.join("/");

		if (request.method === "GET" && route === "events") {
			response.writeHead(200, {
				...securityHeaders,
				"Content-Type": "text/event-stream; charset=utf-8",
				Connection: "keep-alive",
			});
			response.write(`data: ${JSON.stringify(current)}\n\n`);
			streams.add(response);
			request.on("close", () => {
				streams.delete(response);
				if (!streams.size) options.onDisconnect?.();
			});
			return;
		}
		if (request.method === "GET" && content.has(route)) {
			const file = content.get(route)!;
			return send(response, 200, file.body, file.type);
		}
		const handlers: Record<string, (value: unknown) => Promise<ReplyResult | undefined> | ReplyResult | undefined> = {
			reply: (value) => {
				const parsed = parseReply(value);
				return parsed && options.onReply(parsed);
			},
			dictate: (value) => {
				const parsed = parseDictate(value);
				if (!parsed) return undefined;
				return options.onDictate?.(parsed) ?? { status: 501, message: "Dictation is unavailable." };
			},
			action: (value) => options.onAction?.(value) ?? { status: 404, message: "Not found" },
		};
		const handler = request.method === "POST" ? handlers[route] : undefined;
		if (handler) {
			if (request.headers.origin !== origin) return send(response, 403, "Wrong origin");
			if (!request.headers["content-type"]?.startsWith("application/json"))
				return send(response, 415, "Expected JSON");
			const chunks: Buffer[] = [];
			let size = 0;
			request.on("data", (chunk: Buffer) => {
				size += chunk.length;
				if (size > maxBody) {
					send(response, 413, "Reply too large");
					request.destroy();
				} else chunks.push(chunk);
			});
			request.on("end", async () => {
				if (response.headersSent) return;
				let body: unknown;
				try {
					body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
				} catch {
					return send(response, 400, "Malformed request");
				}
				try {
					const result = await handler(body);
					if (!result) return send(response, 400, "Malformed request");
					send(response, result.status, result.message);
				} catch (error) {
					send(response, 500, error instanceof Error ? error.message : "Reply failed");
				}
			});
			return;
		}
		send(response, 404, "Not found");
	});

	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => resolve());
	});
	origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	const keepAlive = setInterval(() => {
		for (const stream of streams) stream.write(": keep-alive\n\n");
	}, 25_000);
	keepAlive.unref();

	return {
		url: `${origin}/${token}/`,
		publish(state) {
			current = state;
			const message = `data: ${JSON.stringify(state)}\n\n`;
			for (const stream of streams) stream.write(message);
		},
		emit(event, data) {
			const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
			for (const stream of streams) stream.write(message);
		},
		clients: () => streams.size,
		async close() {
			clearInterval(keepAlive);
			for (const stream of streams) stream.end();
			streams.clear();
			server.closeAllConnections();
			await new Promise<void>((resolve) => server.close(() => resolve()));
		},
	};
}

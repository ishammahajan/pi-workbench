import type { SessionEntry } from "@earendil-works/pi-coding-agent";

/**
 * Named fields of a tool's input or output, each shown as text: strings as they
 * are, other values as formatted JSON.
 */
export type Fields = Record<string, string>;

/** One displayed part of an agent turn. Only `text` blocks are annotatable. */
export type Block =
	| { kind: "text"; text: string }
	| { kind: "thinking"; text: string }
	| { kind: "tool"; name: string; input: Fields; output: Fields; isError: boolean; running?: boolean };

export interface Turn {
	/** Entry ID of the turn's last message; identifies the turn a reply answers. */
	id: string;
	/** Entry ID of the user message the turn answers, shared by its live and final views. */
	start: string;
	blocks: Block[];
}

export interface Annotation {
	quote: string;
	comment: string;
}

/** A tool's result content and details, as in a tool result message or a partial result. */
interface ToolResultLike {
	content?: readonly ({ type: "text"; text: string } | { type: "image"; mimeType: string } | { type: string })[];
	details?: unknown;
}

/** Progress of a tool that has started but whose result message is not yet in the session. */
export interface ToolProgress {
	partial?: ToolResultLike;
	result?: ToolResultLike;
	isError?: boolean;
}

/** Longest field value shown in the page. */
export const toolTextLimit = 20_000;

function clip(text: string): string {
	return text.length > toolTextLimit
		? `${text.slice(0, toolTextLimit)}\n… (${text.length - toolTextLimit} more characters)`
		: text;
}

const show = (value: unknown): string =>
	clip(typeof value === "string" ? value : (JSON.stringify(value, null, 2) ?? String(value)));

/** A tool's arguments as fields. */
export function inputFields(args: unknown): Fields {
	if (!args || typeof args !== "object" || Array.isArray(args)) return args === undefined ? {} : { arguments: show(args) };
	return Object.fromEntries(Object.entries(args).map(([key, value]) => [key, show(value)]));
}

/** A tool's result as fields: its text as `content`, then each key of its details. */
export function outputFields(result: ToolResultLike): Fields {
	const text = (result.content ?? [])
		.map((part) =>
			part.type === "text" && "text" in part ? part.text : `[${"mimeType" in part ? part.mimeType : part.type}]`,
		)
		.join("\n");
	const fields: Fields = { content: clip(text) };
	const details = result.details;
	if (details && typeof details === "object" && !Array.isArray(details)) {
		for (const [key, value] of Object.entries(details))
			if (value !== undefined) fields[key in fields ? `details.${key}` : key] = show(value);
	} else if (details !== undefined && details !== null) fields.details = show(details);
	return fields;
}

/**
 * Collect the agent messages after the last user message in `entries`. `streaming`
 * is an assistant message still arriving; `tools` holds progress of running tools.
 */
export function collectTurn(
	entries: readonly SessionEntry[],
	live: { streaming?: unknown; tools?: ReadonlyMap<string, ToolProgress> } = {},
): Turn | undefined {
	const messages: { id: string; message: any }[] = [];
	for (const entry of entries) if (entry.type === "message") messages.push({ id: entry.id, message: entry.message });
	// Pi stores the finished message object itself, so a stored one is not added twice.
	if (live.streaming && !messages.some(({ message }) => message === live.streaming)) messages.push({ id: "streaming", message: live.streaming });
	let begin = messages.length;
	while (begin > 0 && messages[begin - 1].message.role !== "user") begin--;
	const start = begin > 0 ? messages[begin - 1].id : "";
	const blocks: Block[] = [];
	const tools = new Map<string, Extract<Block, { kind: "tool" }>>();
	let id: string | undefined;
	for (const { id: entryId, message } of messages.slice(begin)) {
		if (message.role === "assistant") {
			id = entryId;
			for (const part of message.content ?? []) {
				if (part.type === "text" && part.text.trim()) {
					blocks.push({ kind: "text", text: part.text });
				} else if (part.type === "thinking" && part.thinking.trim()) {
					blocks.push({ kind: "thinking", text: part.thinking });
				} else if (part.type === "toolCall") {
					const tool = {
						kind: "tool" as const,
						name: part.name,
						input: inputFields(part.arguments),
						output: {},
						isError: false,
					};
					tools.set(part.id, tool);
					blocks.push(tool);
				}
			}
		} else if (message.role === "toolResult") {
			id = entryId;
			const tool = tools.get(message.toolCallId);
			if (!tool) continue;
			tool.output = outputFields(message);
			tool.isError = message.isError;
			tools.delete(message.toolCallId);
		}
	}
	// Tools without a result message yet: a finished result, else the latest partial one.
	for (const [callId, tool] of tools) {
		const progress = live.tools?.get(callId);
		if (!progress) continue;
		if (progress.result) {
			tool.output = outputFields(progress.result);
			tool.isError = Boolean(progress.isError);
		} else {
			tool.running = true;
			if (progress.partial) tool.output = outputFields(progress.partial);
		}
	}
	return id ? { id, start, blocks } : undefined;
}

/** Collect the agent messages after the last user message on the branch. */
export function lastTurn(branch: readonly SessionEntry[]): Turn | undefined {
	return collectTurn(branch);
}

export function hasText(turn: Turn | undefined): turn is Turn {
	return Boolean(turn?.blocks.some((block) => block.kind === "text"));
}

/** Compose the user message: quoted excerpts with comments, a rule, then the general reply. */
export function formatReply(annotations: readonly Annotation[], reply: string): string {
	const sections = annotations
		.filter((annotation) => annotation.quote.trim())
		.map((annotation) => {
			const quote = annotation.quote
				.trim()
				.split(/\r?\n/)
				.map((line) => (line.trim() ? `> ${line.trimEnd()}` : ">"))
				.join("\n");
			const comment = annotation.comment.trim();
			return comment ? `${quote}\n\n${comment}` : quote;
		});
	const general = reply.trim();
	if (general && sections.length) sections.push("---");
	if (general) sections.push(general);
	return sections.join("\n\n");
}

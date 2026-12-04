import type { SessionEntry } from "@earendil-works/pi-coding-agent";

/** One displayed part of an agent turn. Only `text` blocks are annotatable. */
export type Block =
	| { kind: "text"; text: string }
	| { kind: "thinking"; text: string }
	| { kind: "tool"; name: string; input: string; output: string; isError: boolean };

export interface Turn {
	/** Entry ID of the turn's last message; identifies the turn a reply answers. */
	id: string;
	blocks: Block[];
}

export interface Annotation {
	quote: string;
	comment: string;
}

/** Longest tool input or output shown in the page. */
export const toolTextLimit = 20_000;

function clip(text: string): string {
	return text.length > toolTextLimit
		? `${text.slice(0, toolTextLimit)}\n… (${text.length - toolTextLimit} more characters)`
		: text;
}

/** Collect the agent messages after the last user message on the branch. */
export function lastTurn(branch: readonly SessionEntry[]): Turn | undefined {
	let start = branch.length;
	while (start > 0) {
		const entry = branch[start - 1];
		if (entry.type === "message" && entry.message.role === "user") break;
		start--;
	}
	const blocks: Block[] = [];
	const tools = new Map<string, Extract<Block, { kind: "tool" }>>();
	let id: string | undefined;
	for (const entry of branch.slice(start)) {
		if (entry.type !== "message") continue;
		const message = entry.message;
		if (message.role === "assistant") {
			id = entry.id;
			for (const part of message.content) {
				if (part.type === "text" && part.text.trim()) {
					blocks.push({ kind: "text", text: part.text });
				} else if (part.type === "thinking" && part.thinking.trim()) {
					blocks.push({ kind: "thinking", text: part.thinking });
				} else if (part.type === "toolCall") {
					const tool = {
						kind: "tool" as const,
						name: part.name,
						input: clip(JSON.stringify(part.arguments, null, 2)),
						output: "",
						isError: false,
					};
					tools.set(part.id, tool);
					blocks.push(tool);
				}
			}
		} else if (message.role === "toolResult") {
			id = entry.id;
			const tool = tools.get(message.toolCallId);
			if (!tool) continue;
			tool.output = clip(
				message.content
					.map((part) => (part.type === "text" ? part.text : `[${part.mimeType} image]`))
					.join("\n"),
			);
			tool.isError = message.isError;
		}
	}
	return id ? { id, blocks } : undefined;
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

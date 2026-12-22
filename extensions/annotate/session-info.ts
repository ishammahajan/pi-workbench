import { type ContextUsage, estimateTokens } from "@earendil-works/pi-coding-agent";

/** A skill or prompt template the reply can start with, without its leading slash. */
export interface Command {
	name: string;
	description?: string;
}

/** What the page's session bar shows. Everything but the folder may be unknown. */
export interface SessionInfo {
	cwd: string;
	id?: string;
	name?: string;
	firstMessage?: string;
	model?: string;
	/** When the session was created, as an ISO date. */
	started?: string;
	context?: {
		/** Tokens in use, or null when Pi does not know yet, such as right after compaction. */
		tokens: number | null;
		/** The model's context window. */
		window: number;
		/** The bundled CLM's budget, when it is smaller than the window. */
		budget?: number;
		/** Estimated tokens by kind, in the order of `contextParts`; empty before the first request. */
		parts: { name: ContextPart; tokens: number }[];
	};
}

/** Kinds of context, in the order the page shows them. */
export const contextParts = [
	"System prompt",
	"Instruction files",
	"Skill list",
	"Tool definitions",
	"Your messages",
	"Agent replies",
	"Thinking",
	"Tool calls and results",
	"Notes and summaries",
] as const;
export type ContextPart = (typeof contextParts)[number];
export type ContextSizes = Partial<Record<ContextPart, number>>;

type Message = Parameters<typeof estimateTokens>[0];

/** Pi's own estimate: four characters for each token. */
const textTokens = (text: string) => Math.ceil(text.length / 4);

/** Add one message's estimated tokens to the sizes. */
export function addMessage(sizes: ContextSizes, message: Message) {
	const add = (part: ContextPart, tokens: number) => {
		if (tokens) sizes[part] = (sizes[part] ?? 0) + tokens;
	};
	if (message.role === "system") {
		// Pi stores the prompt as named sections, which tell instruction files and skills apart.
		for (const [name, text] of Object.entries(message.sections ?? {})) {
			const part = name === "project_context" ? "Instruction files" : name === "skills" ? "Skill list" : "System prompt";
			add(part, textTokens(text ?? ""));
		}
		add("Tool definitions", message.toolsAdded ? textTokens(JSON.stringify(message.toolsAdded)) : 0);
		add("System prompt", estimateTokens({ ...message, sections: undefined, toolsAdded: undefined }));
	} else if (message.role === "assistant") {
		for (const part of message.content) {
			if (part.type === "text") add("Agent replies", textTokens(part.text));
			else if (part.type === "thinking") add("Thinking", textTokens(part.thinking));
			else if (part.type === "toolCall") add("Tool calls and results", textTokens(part.name + JSON.stringify(part.arguments)));
		}
	} else if (message.role === "user") add("Your messages", estimateTokens(message));
	else if (message.role === "toolResult" || message.role === "bashExecution")
		add("Tool calls and results", estimateTokens(message));
	else add("Notes and summaries", estimateTokens(message));
}

export function measure(messages: readonly Message[]): ContextSizes {
	const sizes: ContextSizes = {};
	for (const message of messages) addMessage(sizes, message);
	return sizes;
}

/**
 * Combine Pi's total with the estimated sizes. The sizes are scaled to add up to the
 * total, which comes from the provider's token count and is more accurate.
 */
export function describeContext(
	usage: ContextUsage | undefined,
	sizes: ContextSizes,
	budget?: number,
): SessionInfo["context"] {
	if (!usage) return undefined;
	const sum = Object.values(sizes).reduce((total, size) => total + size, 0);
	const scale = usage.tokens && sum ? usage.tokens / sum : 1;
	const parts = contextParts
		.filter((name) => sizes[name])
		.map((name) => ({ name, tokens: Math.round((sizes[name] ?? 0) * scale) }));
	const limit = budget && budget < usage.contextWindow ? { budget } : {};
	return { tokens: usage.tokens, window: usage.contextWindow, ...limit, parts };
}

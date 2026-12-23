import type { ToolFields } from "../extensions/annotate/server.ts";
import type { Command, SessionInfo } from "../extensions/annotate/session-info.ts";
import type { Block, Fields, Turn } from "../extensions/annotate/turn.ts";

/** What a phone shows of one session. */
export interface SessionView {
	state: "idle" | "working" | "turn" | "compose";
	/** ID a reply must name; without it the session takes no reply now. */
	open?: string;
	turn?: Turn;
	info: SessionInfo;
	commands: Command[];
}

/** A tool field's text, or null when the field is not chosen, which keeps large values off the network. */
type PhoneFields = Record<string, string | null>;
type PhoneBlock =
	| Exclude<Block, { kind: "tool" }>
	| { kind: "tool"; name: string; isError: boolean; running?: boolean; input: PhoneFields; output: PhoneFields };

/** Shortest interval between updates to the phone. */
const intervalMs = 250;
/** The phone renews its watch every 30 s, so a longer silence means it is gone. */
const leaseMs = 90_000;

interface Watch {
	session: string;
	expires: number;
	/** Number of the last message, so the phone notices a lost one. */
	n: number;
	/** JSON of what the phone has, to send only what changed. */
	sent: { head: string; info: string; commands: string; blocks: string[] };
}

function phoneBlock(block: Block, fields: ToolFields): PhoneBlock {
	if (block.kind !== "tool") return block;
	const chosen = Object.hasOwn(fields, block.name) ? fields[block.name] : undefined;
	const pick = (values: Fields, names: readonly string[] = []): PhoneFields =>
		Object.fromEntries(Object.entries(values).map(([name, value]) => [name, names.includes(name) ? value : null]));
	return { ...block, input: pick(block.input, chosen?.input), output: pick(block.output, chosen?.output) };
}

/** Keeps phones up to date with the sessions they have open. */
export function createWatches(options: {
	view(session: string): SessionView | undefined;
	fields(): ToolFields;
	send(message: object): Promise<void>;
}) {
	const watches = new Map<string, Watch>();
	let changed = false;
	let running = false;

	/** The next message for a watch, or undefined when the phone has everything. */
	function update(id: string, watch: Watch, fields: ToolFields): object | undefined {
		const view = options.view(watch.session);
		if (!view) {
			watches.delete(id);
			return { type: "state", watch: id, n: ++watch.n, state: "gone" };
		}
		const { sent } = watch;
		const blocks = (view.turn?.blocks ?? []).map((block) => phoneBlock(block, fields));
		const head = { state: view.state, open: view.open, turn: view.turn?.id, length: blocks.length };
		const next = {
			head: JSON.stringify(head),
			info: JSON.stringify(view.info),
			commands: JSON.stringify(view.commands),
			blocks: blocks.map((block) => JSON.stringify(block)),
		};
		const newBlocks = blocks.map((block, index) => ({ index, block })).filter(({ index }) => next.blocks[index] !== sent.blocks[index]);
		if (next.head === sent.head && next.info === sent.info && next.commands === sent.commands && !newBlocks.length)
			return undefined;
		watch.sent = next;
		return {
			type: "state",
			watch: id,
			n: ++watch.n,
			...head,
			info: next.info === sent.info ? undefined : view.info,
			commands: next.commands === sent.commands ? undefined : view.commands,
			blocks: newBlocks,
		};
	}

	async function flush() {
		const now = Date.now();
		for (const [id, watch] of watches) if (watch.expires < now) watches.delete(id);
		if (!watches.size) return;
		const fields = options.fields();
		const messages = [...watches].map(([id, watch]) => update(id, watch, fields)).filter((message) => message !== undefined);
		await Promise.all(messages.map((message) => options.send(message)));
	}

	return {
		/** Start sending a session to the phone, all of it first. */
		start(id: string, session: string) {
			const sent = { head: "", info: "", commands: "", blocks: [] };
			watches.set(id, { session, expires: Date.now() + leaseMs, n: 0, sent });
			void flush();
		},
		/**
		 * Keep a watch going, and return the number of its last message, or undefined when it
		 * ended. Messages arrive in order, so a phone that has a lower number then missed one.
		 */
		renew(id: string): number | undefined {
			const watch = watches.get(id);
			if (watch) watch.expires = Date.now() + leaseMs;
			return watch?.n;
		},
		stop(id: string) {
			watches.delete(id);
		},
		/** Send what changed soon. Changes during a slow send go out together after it. */
		async changed() {
			changed = true;
			if (running) return;
			running = true;
			while (changed && watches.size) {
				await new Promise((resolve) => setTimeout(resolve, intervalMs));
				changed = false;
				await flush();
			}
			running = false;
		},
	};
}

// @ts-check
import { Marked } from "./vendor/marked.esm.js";

/** @param {string} text */
const escapeHtml = (text) =>
	text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

// Agent text is untrusted: show raw HTML as text. The page's CSP blocks scripts too.
const markdown = new Marked({ gfm: true, renderer: { html: ({ text }) => escapeHtml(text) } });

/** @param {string} id */
const element = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
const turnView = element("turn");
const list = element("annotations");
const status = element("status");
const result = element("result");
const hint = element("hint");
const commentButton = /** @type {HTMLButtonElement} */ (element("comment"));
const reply = /** @type {HTMLTextAreaElement} */ (element("reply"));
const buttons = /** @type {HTMLButtonElement[]} */ ([element("send"), element("to-editor")]);
const sessionBar = element("session");
const menu = element("commands");

const highlight = new Highlight();
const active = new Highlight();
CSS.highlights.set("annotation", highlight);
CSS.highlights.set("annotation-active", active);

/** @typedef {{ range: Range, quote: string, comment: HTMLTextAreaElement, unit?: HTMLElement }} Annotation */
/** @type {Annotation[]} */
let annotations = [];
/**
 * Selectable blocks in reading order: commentable text, and thinking or tool
 * `<details>` that open for inspection.
 * @type {HTMLElement[]}
 */
let units = [];
let current = -1;
/** @type {string | null} */
let turnId = null;
let waiting = true;
/** The session hub's shared window stays open between turns. */
let hub = false;
/** The view shows a turn still in progress, which takes no comments. */
let live = false;
/**
 * The rendered turn: the user message it answers and each block's JSON with its
 * node, so a live update replaces only the blocks that changed.
 * @type {{ start: string, blocks: { json: string, node: HTMLElement }[] } | null}
 */
let shown = null;
/**
 * Fields shown for each tool, by tool name, shared by every window through the server.
 * @type {Record<string, { input: string[], output: string[] }>}
 */
let toolFields = {};
/**
 * Skills and prompt templates the reply can start with.
 * @type {{ name: string, description?: string }[]}
 */
let commands = [];
/** @type {WeakMap<HTMLElement, any>} */
const toolBlocks = new WeakMap();

/** @param {string} text @param {boolean} [error] */
function showResult(text, error = false) {
	result.textContent = text;
	result.classList.toggle("error", error);
}

function updateControls() {
	for (const button of buttons) button.disabled = waiting || !turnId;
	hint.hidden = annotations.length > 0;
}

function clearDraft() {
	cancelDictation();
	annotations = [];
	highlight.clear();
	active.clear();
	list.replaceChildren();
	reply.value = "";
	closeMenu();
	updateControls();
}

/** @param {string} tag @param {string} [className] @param {string} [text] */
function make(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

/** @param {number} index */
function select(index) {
	if (!units[index]) return;
	units[current]?.classList.remove("current");
	current = index;
	units[current].classList.add("current");
	reveal(units[current]);
}

/** @param {HTMLElement} unit */
const isText = (unit) => !(unit instanceof HTMLDetailsElement);

/**
 * The next text unit in a direction, skipping thinking and tool blocks.
 * @param {1 | -1} direction
 */
function nextText(direction) {
	for (let index = current + direction; units[index]; index += direction) {
		if (isText(units[index])) return index;
	}
	return current;
}

/**
 * Scroll the least needed to keep a unit a margin inside the view, like Vim's
 * `scrolloff`. A unit taller than the view keeps its top at the margin.
 * @param {HTMLElement} unit
 */
function reveal(unit) {
	const view = turnView.getBoundingClientRect();
	const box = unit.getBoundingClientRect();
	const margin = view.height * 0.4;
	const above = view.top + margin - box.top;
	const below = box.bottom - (view.bottom - margin);
	if (above > 0) turnView.scrollTop -= above;
	else if (below > 0) turnView.scrollTop += Math.min(below, -above);
}

/** @param {number} index */
function commentOnUnit(index) {
	const unit = units[index];
	if (!unit || live) return;
	select(index);
	const existing = annotations.find((annotation) => annotation.unit === unit);
	if (existing) return existing.comment.focus();
	const range = document.createRange();
	range.selectNodeContents(unit);
	addAnnotation(range, unit);
}

/**
 * Comment on a text unit by voice, or stop when its comment is already listening.
 * @param {number} index
 */
function dictateOnUnit(index) {
	const unit = units[index];
	if (!unit || !isText(unit) || live) return;
	const listening = annotations.find((candidate) => candidate.unit === unit && dictating?.field === candidate.comment);
	if (listening) return stopDictation();
	commentOnUnit(index);
	const annotation = annotations.find((candidate) => candidate.unit === unit);
	if (annotation) dictate(annotation.comment, keyterms(unit));
}

/** @param {Node} node */
const isList = (node) => node instanceof Element && (node.tagName === "UL" || node.tagName === "OL");

/**
 * Wrap nodes in a commentable unit with its own comment button. The wrapper keeps
 * the button outside scrolling code blocks and tables.
 * @param {Node[]} nodes
 */
function wrapUnit(nodes) {
	const unit = make("div", "unit");
	nodes[0].parentNode?.insertBefore(unit, nodes[0]);
	unit.append(...nodes);
	// The label comes from CSS, so the button adds no text to quotes.
	const button = make("button", "unit-comment");
	button.setAttribute("type", "button");
	button.setAttribute("aria-label", "Comment on this block");
	button.title = "Comment on this block (l)";
	button.addEventListener("click", () => commentOnUnit(units.indexOf(unit)));
	const mic = make("button", "unit-dictate");
	mic.setAttribute("type", "button");
	mic.setAttribute("aria-label", "Dictate a comment on this block");
	mic.title = "Dictate a comment on this block (L); click again to stop";
	mic.addEventListener("click", () => dictateOnUnit(units.indexOf(unit)));
	unit.append(button, mic);
}

/**
 * Make each list item, at any depth, a unit of its own content; nested lists
 * follow as their own units.
 * @param {Element} list
 */
function markList(list) {
	for (const item of [...list.children]) {
		if (item.tagName !== "LI") continue;
		const own = [...item.childNodes].filter((node) => !isList(node));
		if (own.some((node) => node.textContent?.trim())) wrapUnit(own);
		for (const nested of [...item.children].filter(isList)) markList(nested);
	}
}

/**
 * Make each top-level element of a text section, and each list item, a unit.
 * @param {HTMLElement} section
 */
function markUnits(section) {
	for (const child of [...section.children]) {
		if (isList(child)) markList(child);
		else if (child.tagName !== "HR") wrapUnit([child]);
	}
}

/** @param {any} block */
function renderBlock(block) {
	if (block.kind === "text") {
		const section = make("section", "block text");
		section.dataset.annotatable = "";
		section.innerHTML = markdown.parse(block.text, { async: false });
		markUnits(section);
		return section;
	}
	const details = /** @type {HTMLDetailsElement} */ (
		make("details", `block unit ${block.kind}${block.isError ? " error" : ""}${block.running ? " running" : ""}`)
	);
	// Thinking and tools start open; a tool shows only the fields chosen for it.
	details.open = true;
	if (block.kind === "thinking") {
		details.append(make("summary", "", "Thinking"), make("pre", "", block.text));
	} else {
		toolBlocks.set(details, block);
		fillTool(details, block);
	}
	return details;
}

/**
 * Show a tool call: for its input and its output, the names of all fields as
 * toggles, then the chosen fields as key-value pairs.
 * @param {HTMLElement} details @param {any} block
 */
function fillTool(details, block) {
	const chosen = toolFields[block.name] ?? { input: [], output: [] };
	const state = block.running ? " (running…)" : block.isError ? " (error)" : "";
	const parts = [make("summary", "", `Tool: ${block.name}${state}`)];
	for (const side of /** @type {const} */ (["input", "output"])) {
		const fields = asFields(block[side], side);
		const names = Object.keys(fields);
		const selected = chosen[side] ?? [];
		const header = make("div", "field-names");
		header.append(make("h3", "", side === "input" ? "Input" : "Output"));
		if (!names.length) header.append(make("span", "placeholder", block.running && side === "output" ? "waiting…" : "none"));
		for (const name of names) {
			const toggle = make("button", "field-name", name);
			toggle.setAttribute("type", "button");
			toggle.setAttribute("aria-pressed", String(selected.includes(name)));
			toggle.title = `Show or hide ${side} field "${name}" for every ${block.name} call`;
			toggle.addEventListener("click", () => toggleField(block.name, side, name));
			header.append(toggle);
		}
		parts.push(header);
		const pairs = make("dl", "fields");
		for (const name of names.filter((candidate) => selected.includes(candidate)))
			pairs.append(make("dt", "", name), make("dd", "", fields[name]));
		if (pairs.childElementCount) parts.push(pairs);
	}
	details.replaceChildren(...parts);
}

/**
 * A tool's input or output as fields. An extension older than the page sends each as
 * one string: input as the arguments' JSON, output as the result text.
 * @param {unknown} value @param {"input" | "output"} side
 * @returns {Record<string, string>}
 */
function asFields(value, side) {
	if (value && typeof value === "object" && !Array.isArray(value)) return /** @type {Record<string, string>} */ (value);
	if (typeof value !== "string" || !value) return {};
	if (side === "output") return { content: value };
	try {
		const parsed = JSON.parse(value);
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
			return Object.fromEntries(
				Object.entries(parsed).map(([key, item]) => [key, typeof item === "string" ? item : JSON.stringify(item, null, 2)]),
			);
	} catch {
		// Clipped or not JSON.
	}
	return { arguments: value };
}

/**
 * Show or hide a field for every call of a tool, and remember the choice.
 * @param {string} tool @param {"input" | "output"} side @param {string} name
 */
async function toggleField(tool, side, name) {
	const chosen = toolFields[tool] ?? { input: [], output: [] };
	const selected = chosen[side] ?? [];
	const fields = selected.includes(name) ? selected.filter((field) => field !== name) : [...selected, name];
	applyToolFields({ ...toolFields, [tool]: { ...chosen, [side]: fields } });
	try {
		const response = await post("fields", { tool, side, fields });
		if (!response.ok) showResult(await response.text(), true);
	} catch (error) {
		showResult(`Could not save the field choice: ${error instanceof Error ? error.message : error}`, true);
	}
}

/**
 * Use new field choices and redraw every tool block.
 * @param {Record<string, { input: string[], output: string[] }>} fields
 */
function applyToolFields(fields) {
	toolFields = fields;
	for (const details of turnView.querySelectorAll("details.tool")) {
		const block = toolBlocks.get(/** @type {HTMLElement} */ (details));
		if (block) fillTool(/** @type {HTMLElement} */ (details), block);
	}
}

/**
 * Render a turn. A turn answering the same user message as the one shown, such as
 * the next live update or the finished turn, replaces only the changed blocks and
 * keeps scrolling, opened blocks, and the selection.
 * @param {any} turn
 * @returns {boolean} whether the view started afresh
 */
function renderTurn(turn) {
	const fresh = !shown || shown.start !== turn.start;
	if (fresh) shown = { start: turn.start, blocks: [] };
	const previous = /** @type {NonNullable<typeof shown>} */ (shown).blocks;
	const following = turnView.scrollHeight - turnView.scrollTop - turnView.clientHeight < 40;
	const selected = units[current];
	const blocks = turn.blocks.map((/** @type {any} */ block, /** @type {number} */ index) => {
		const json = JSON.stringify(block);
		const old = previous[index];
		if (old?.json === json) return old;
		const node = renderBlock(block);
		if (old && old.node instanceof HTMLDetailsElement && node instanceof HTMLDetailsElement) node.open = old.node.open;
		return { json, node };
	});
	if (fresh || blocks.some((block, index) => block !== previous[index]) || blocks.length !== previous.length)
		turnView.replaceChildren(...blocks.map((block) => block.node));
	/** @type {NonNullable<typeof shown>} */ (shown).blocks = blocks;
	units = /** @type {HTMLElement[]} */ ([...turnView.querySelectorAll(".unit")]);
	current = selected ? units.indexOf(selected) : -1;
	// A live turn follows its newest block unless scrolled away from the bottom.
	if (live && (fresh || following)) turnView.scrollTop = turnView.scrollHeight;
	else if (fresh) turnView.scrollTop = 0;
	return fresh;
}

/**
 * The hub's session manager: projects with their sessions, each opened or started
 * with a click or with `j`/`k` and `Enter`.
 * @param {any[]} projects
 */
function renderManager(projects) {
	units = [];
	current = -1;
	const header = make("section", "manager-add");
	const folder = /** @type {HTMLInputElement} */ (make("input"));
	folder.placeholder = "Add a project folder, such as ~/notes";
	folder.setAttribute("aria-label", "Project folder");
	folder.addEventListener("keydown", (event) => {
		if (event.key !== "Enter" || !folder.value.trim()) return;
		event.preventDefault();
		managerAction({ action: "add", folder: folder.value.trim() });
	});
	header.append(make("h2", "", "Projects"), folder);
	const sections = projects.map((project) => {
		const section = make("section", "project");
		const start = make("button", "entry new-session", `${project.name}  +  new session`);
		start.title = project.path;
		start.addEventListener("click", () => managerAction({ action: "new", folder: project.path }));
		units.push(start);
		section.append(start);
		for (const session of project.sessions.slice(0, 8)) {
			const label = session.name || session.firstMessage || session.id;
			const when = new Date(session.modified).toLocaleString();
			const entry = make("button", `entry session ${session.status}`);
			entry.append(make("span", "status-dot", session.status), make("span", "label", label), make("span", "when", when));
			entry.addEventListener("click", () => managerAction({ action: "open", id: session.id }));
			entry.dataset.session = session.id;
			entry.dataset.label = label;
			const remove = make("button", "delete-session", "Delete");
			remove.setAttribute("type", "button");
			remove.title = "Delete this session (d)";
			remove.addEventListener("click", () => deleteSession(entry));
			const row = make("div", "session-row");
			if (running(session.status)) {
				entry.dataset.running = "";
				const stop = make("button", "stop-session", "Stop");
				stop.setAttribute("type", "button");
				stop.title = "Stop this session so it leaves the queue (s)";
				stop.addEventListener("click", () => stopSession(entry));
				row.append(entry, stop, remove);
			} else row.append(entry, remove);
			units.push(entry);
			section.append(row);
		}
		return section;
	});
	turnView.replaceChildren(header, ...sections);
	select(0);
	turnView.focus({ preventScroll: true });
}

/** @param {string} status */
const running = (status) => status !== "stopped" && status !== "stopping";

/**
 * Stop a running session; its file stays, so it can be opened again.
 * @param {HTMLElement} entry
 */
function stopSession(entry) {
	const id = entry.dataset.session;
	if (id && entry.dataset.running !== undefined) managerAction({ action: "stop", id });
}

/**
 * Delete a session after confirmation. The hub stops it first when it runs it.
 * @param {HTMLElement} entry
 */
function deleteSession(entry) {
	const id = entry.dataset.session;
	if (!id || !confirm(`Delete the session "${entry.dataset.label}"? Its file moves to the trash when the trash command exists.`)) return;
	managerAction({ action: "delete", id });
}

/** @param {object} body */
async function managerAction(body) {
	try {
		const response = await post("action", body);
		const message = await response.text();
		if (!response.ok || message) showResult(message, !response.ok);
	} catch (error) {
		showResult(`Could not reach the hub: ${error instanceof Error ? error.message : error}`, true);
	}
}

/** Kinds of context in color order, as in `session-info.ts`. */
const partNames = [
	"System prompt",
	"Instruction files",
	"Skill list",
	"Tool definitions",
	"Your messages",
	"Agent replies",
	"Thinking",
	"Tool calls and results",
	"Notes and summaries",
];

/** @param {number} tokens */
const count = (tokens) => (tokens < 1000 ? String(tokens) : `${(tokens / 1000).toFixed(tokens < 10_000 ? 1 : 0)}k`);

/** The session details shown, so live updates redraw the bar only when they change. */
let shownSession = "";

/**
 * Show which session this is and what fills its context window.
 * @param {any} [session]
 */
function renderSession(session) {
	sessionBar.hidden = !session;
	const json = JSON.stringify(session) ?? "";
	if (!session || json === shownSession) return;
	shownSession = json;
	const line = make("div", "session-line");
	const name = make("strong", "session-name", session.name || session.firstMessage || "New session");
	name.title = session.firstMessage ? `First message: ${session.firstMessage}` : "";
	const folder = make("span", "", session.cwd.split("/").filter(Boolean).at(-1) ?? session.cwd);
	folder.title = session.cwd;
	line.append(name, folder);
	if (session.model) line.append(make("span", "", session.model));
	if (session.started)
		line.append(make("span", "", `started ${new Date(session.started).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`));
	if (session.id) {
		// Session IDs start with their creation time, so the end tells them apart.
		const id = make("span", "", `…${session.id.slice(-6)}`);
		id.title = `Session ${session.id}`;
		line.append(id);
	}
	const context = session.context;
	if (!context) return sessionBar.replaceChildren(line);
	const bar = make("div", "context-bar");
	const parts = make("div", "context-parts");
	const known = typeof context.tokens === "number";
	const limit = context.budget ?? context.window;
	const total = make(
		"span",
		"total",
		known
			? `${count(context.tokens)} of ${count(limit)} tokens (${Math.round((context.tokens / limit) * 100)}%)`
			: `${count(limit)} token limit; use is known after the next reply`,
	);
	total.title = context.budget
		? `The limit is pi-clm's budget. The model's context window is ${count(context.window)} tokens.`
		: "The limit is the model's context window.";
	parts.title = "Pi reports the total. The amount for each kind is an estimate from text length.";
	parts.append(total);
	for (const part of context.parts) {
		const color = `part-${partNames.indexOf(part.name)}`;
		const segment = make("span", color);
		segment.style.width = `${(part.tokens / limit) * 100}%`;
		segment.title = `${part.name}: about ${count(part.tokens)}`;
		bar.append(segment);
		const label = make("span");
		label.append(make("span", `swatch ${color}`), `${part.name} ~${count(part.tokens)}`);
		parts.append(label);
	}
	sessionBar.replaceChildren(line, bar, parts);
}

function closeMenu() {
	menu.hidden = true;
	menu.replaceChildren();
	reply.removeAttribute("aria-activedescendant");
}

/** @param {number} index */
function selectCommand(index) {
	const items = [...menu.children];
	const chosen = items[(index + items.length) % items.length];
	for (const item of items) item.setAttribute("aria-selected", String(item === chosen));
	chosen.scrollIntoView({ block: "nearest" });
	reply.setAttribute("aria-activedescendant", chosen.id);
}

/** @param {string} name */
function insertCommand(name) {
	reply.value = `/${name} `;
	closeMenu();
	reply.focus();
}

/**
 * List matching skills and prompts while the reply is only a slash and part of a name.
 * With comments, their quotes come first, so Pi would not run the command.
 */
function updateMenu() {
	closeMenu();
	const typed = /^\/(\S*)$/.exec(reply.value)?.[1].toLowerCase();
	if (typed === undefined || annotations.length) return;
	/** @param {{ name: string }} command */
	const starts = ({ name }) =>
		[name, name.replace(/^skill:/, "")].some((text) => text.toLowerCase().startsWith(typed));
	const matches = commands.filter((command) => command.name.toLowerCase().includes(typed));
	matches.sort((a, b) => Number(starts(b)) - Number(starts(a)));
	if (!matches.length) return;
	menu.append(
		...matches.map((command, index) => {
			const item = make("li");
			item.id = `command-${index}`;
			item.setAttribute("role", "option");
			item.dataset.name = command.name;
			item.title = command.description ?? "";
			item.append(make("code", "", `/${command.name}`), make("div", "description", command.description));
			// Keep the focus in the reply, whose loss closes the menu.
			item.addEventListener("mousedown", (event) => event.preventDefault());
			item.addEventListener("click", () => insertCommand(command.name));
			return item;
		}),
	);
	menu.hidden = false;
	selectCommand(0);
}

/**
 * Handle a key while the menu is open.
 * @param {KeyboardEvent} event
 * @returns {boolean} whether the menu used the key
 */
function menuKey(event) {
	if (menu.hidden || event.isComposing || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
	const items = /** @type {HTMLElement[]} */ ([...menu.children]);
	const index = items.findIndex((item) => item.getAttribute("aria-selected") === "true");
	if (event.key === "ArrowDown") selectCommand(index + 1);
	else if (event.key === "ArrowUp") selectCommand(index - 1);
	else if (event.key === "Enter" || event.key === "Tab") insertCommand(items[index].dataset.name ?? "");
	else if (event.key === "Escape") closeMenu();
	else return false;
	return true;
}

/** @param {any} state */
function render(state) {
	document.title = state.title;
	commands = state.commands ?? [];
	renderSession(state.session);
	hub = Boolean(state.hub);
	document.body.classList.toggle("manager", state.state === "manager");
	if (state.notice) showResult(state.notice);
	if (state.state !== "turn" && state.state !== "working") shown = null;
	if (state.state === "manager") {
		waiting = true;
		live = false;
		turnId = null;
		clearDraft();
		turnView.classList.remove("stale");
		renderManager(state.projects);
		status.textContent = "Sessions. j/k move, Enter opens, s stops, d deletes, Ctrl+Alt+Shift+N shows the next waiting turn.";
	} else if (state.state === "turn") {
		waiting = false;
		live = false;
		turnView.classList.remove("stale");
		if (state.turn.id !== turnId) {
			turnId = state.turn.id;
			clearDraft();
			showResult("");
			const fresh = renderTurn(state.turn);
			// Start on the first text block, as before thinking and tools were selectable.
			// A turn followed live starts on its last text block, near where it was watched.
			if (fresh) select(nextText(1));
			else if (current < 0) {
				current = units.length;
				select(nextText(-1));
			}
			turnView.focus({ preventScroll: true });
		}
		status.textContent = "Agent finished. Comment on the reply or answer below.";
	} else if (state.state === "compose") {
		waiting = false;
		live = false;
		shown = null;
		turnView.classList.remove("stale");
		if (state.id !== turnId) {
			turnId = state.id;
			clearDraft();
			showResult("");
			units = [];
			current = -1;
			turnView.replaceChildren(make("p", "placeholder", "New message. There is no turn to annotate."));
			updateControls();
			dictate(reply, []);
		}
		status.textContent = "Dictate a new message below.";
	} else if (state.state === "working") {
		// The window has nothing to answer while the agent works; the next turn opens a new one.
		// The hub's window stays and shows the next waiting turn instead.
		if (!hub) close();
		waiting = true;
		turnId = null;
		if (state.turn) {
			// The hub shows the turn as it happens.
			if (!live) clearDraft();
			live = true;
			turnView.classList.remove("stale");
			if (renderTurn(state.turn)) turnView.focus({ preventScroll: true });
		} else {
			live = false;
			turnView.classList.add("stale");
		}
		status.textContent = "Agent working…";
	} else {
		waiting = true;
		status.textContent = "Waiting for the agent to finish a turn.";
	}
	updateControls();
}

/** @returns {Range | null} */
function selectedRange() {
	const selection = getSelection();
	if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
	const range = selection.getRangeAt(0);
	/** @param {Node} node */
	const block = (node) =>
		(node instanceof Element ? node : node.parentElement)?.closest("[data-annotatable]");
	const start = block(range.startContainer);
	if (live || !start || start !== block(range.endContainer) || !turnView.contains(start)) return null;
	return range.toString().trim() ? range : null;
}

function placeCommentButton() {
	const range = selectedRange();
	commentButton.hidden = !range;
	if (!range) return;
	const box = range.getBoundingClientRect();
	commentButton.style.top = `${Math.min(box.bottom + 6, innerHeight - 40)}px`;
	commentButton.style.left = `${Math.max(box.right - commentButton.offsetWidth, 8)}px`;
}

/** @param {Range} range @param {HTMLElement} [unit] */
function addAnnotation(range, unit) {
	const quote = range.toString();
	const item = make("li");
	const shown = make("blockquote", "", quote.trim());
	shown.title = "Show in the reply";
	const comment = /** @type {HTMLTextAreaElement} */ (make("textarea"));
	comment.rows = 2;
	comment.placeholder = "Comment";
	comment.setAttribute("aria-label", "Comment on the quoted text");
	const remove = make("button", "remove", "×");
	remove.setAttribute("aria-label", "Remove comment");
	const row = make("div", "row");
	row.append(comment, remove);
	item.append(shown, row);

	/** @type {Annotation} */
	const annotation = { range, quote, comment, unit };
	annotations.push(annotation);
	highlight.add(range);
	const emphasize = () => {
		active.clear();
		active.add(range);
	};
	item.addEventListener("mouseenter", emphasize);
	item.addEventListener("focusin", emphasize);
	item.addEventListener("mouseleave", () => active.clear());
	item.addEventListener("focusout", () => active.clear());
	shown.addEventListener("click", () =>
		range.startContainer.parentElement?.scrollIntoView({ block: "center", behavior: "smooth" }),
	);
	remove.addEventListener("click", () => {
		if (dictating?.field === comment) cancelDictation();
		annotations = annotations.filter((candidate) => candidate !== annotation);
		highlight.delete(range);
		active.clear();
		item.remove();
		updateControls();
	});
	list.append(item);
	updateControls();
	comment.focus();
}

/** @param {"send" | "editor"} action */
async function submit(action) {
	if (waiting || !turnId) return;
	const body = {
		turnId,
		action,
		reply: reply.value,
		annotations: annotations.map(({ quote, comment }) => ({ quote, comment: comment.value })),
	};
	if (!body.reply.trim() && !body.annotations.length) {
		showResult("Add a comment or a reply first.", true);
		return;
	}
	for (const button of buttons) button.disabled = true;
	try {
		const response = await fetch("reply", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		});
		const message = await response.text();
		showResult(message, !response.ok);
		if (response.ok) {
			clearDraft();
			if (!hub) close();
		}
	} catch (error) {
		showResult(`Could not reach Pi: ${error instanceof Error ? error.message : error}`, true);
	}
	updateControls();
}

/** @param {string} route @param {unknown} body */
const post = (route, body) =>
	fetch(route, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/**
 * The field receiving live transcription, its text before dictation started, and
 * whether a stop is waiting for the final transcript. `backup` is set once Gemini
 * failed and the OpenRouter backup continues the transcription.
 * @type {{ field: HTMLTextAreaElement, before: string, stopping: boolean, backup: boolean } | null}
 */
let dictating = null;

/**
 * Code spans in the agent's text near the dictation, for Gemini to recognize as
 * key terms. Thinking and tool output render without `<code>`.
 * @param {Element} scope
 */
function keyterms(scope) {
	const terms = [...scope.querySelectorAll("code")].map((code) => code.textContent?.trim() ?? "");
	return [...new Set(terms)].filter((term) => term && term.length <= 60).slice(0, 50);
}

/** @param {HTMLTextAreaElement} field @param {string[]} terms */
async function dictate(field, terms) {
	if (dictating) return;
	closeMenu();
	dictating = { field, before: field.value, stopping: false, backup: false };
	field.readOnly = true;
	field.classList.add("listening");
	field.focus();
	showResult("Listening… L or H stops, Esc cancels.");
	try {
		const response = await post("dictate", { action: "start", keyterms: terms });
		if (!response.ok) endDictation(await response.text());
	} catch (error) {
		endDictation(`Could not reach Pi: ${error instanceof Error ? error.message : error}`);
	}
}

/** @param {string} [error] */
function endDictation(error) {
	if (!dictating) return;
	const backup = dictating.backup;
	dictating.field.readOnly = false;
	dictating.field.classList.remove("listening");
	dictating = null;
	if (error) showResult(error, true);
	else showResult(backup ? "Transcribed with the OpenRouter backup because Gemini failed." : "");
}

function stopDictation() {
	if (!dictating || dictating.stopping) return;
	dictating.stopping = true;
	showResult(
		dictating.backup ? "Finishing transcription with the OpenRouter backup…" : "Finishing transcription…",
	);
	post("dictate", { action: "stop" }).catch(() => endDictation("Could not reach Pi."));
}

function cancelDictation() {
	if (!dictating) return;
	dictating.field.value = dictating.before;
	endDictation();
	post("dictate", { action: "cancel" }).catch(() => {});
}

/** @param {MessageEvent} event */
function onDictation(event) {
	if (!dictating) return;
	const data = JSON.parse(event.data);
	if (typeof data.notice === "string") {
		dictating.backup = true;
		showResult(`${data.notice} L or H stops, Esc cancels.`);
	}
	if (typeof data.text === "string") {
		const before = dictating.before.trimEnd();
		dictating.field.value = before && data.text ? `${before} ${data.text}` : before || data.text;
	}
	if (data.done) endDictation(data.error);
}

commentButton.addEventListener("mousedown", (event) => event.preventDefault());
commentButton.addEventListener("click", () => {
	const range = selectedRange();
	commentButton.hidden = true;
	if (!range) return;
	const copy = range.cloneRange();
	// Clear the selection first: clearing it after focusing the comment drops the caret.
	getSelection()?.removeAllRanges();
	addAnnotation(copy);
});
document.addEventListener("selectionchange", placeCommentButton);
turnView.addEventListener("scroll", placeCommentButton);
reply.addEventListener("input", updateMenu);
reply.addEventListener("blur", closeMenu);
element("send").addEventListener("click", () => submit("send"));
element("to-editor").addEventListener("click", () => submit("editor"));
document.addEventListener("keydown", (event) => {
	if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
		event.preventDefault();
		submit("send");
		return;
	}
	const target = /** @type {HTMLElement} */ (event.target);
	if (dictating && target === dictating.field) {
		if ((event.key === "L" || event.key === "H") && !event.ctrlKey && !event.metaKey) stopDictation();
		else if (event.key === "Escape") cancelDictation();
		else if (event.key !== "Enter") return;
		// Enter waits until dictation ends, so a comment is not left listening.
		event.preventDefault();
		return;
	}
	if (target === reply && menuKey(event)) {
		event.preventDefault();
		return;
	}
	if (target instanceof HTMLTextAreaElement) {
		// Enter finishes a comment or the reply and returns to the blocks; Shift+Enter adds a line.
		const finishes = event.key === "Enter" && !event.shiftKey && !event.altKey && !event.isComposing;
		if (finishes && (list.contains(target) || target === reply)) {
			event.preventDefault();
			turnView.focus({ preventScroll: true });
		}
		return;
	}
	if (event.ctrlKey || event.metaKey || event.altKey || target.isContentEditable) return;
	if (document.body.classList.contains("manager")) {
		if (target instanceof HTMLInputElement) return;
		if (event.key === "j") select(current + 1);
		else if (event.key === "k") select(current - 1);
		else if (event.key === "Enter" || event.key === "l") units[current]?.click();
		else if (event.key === "d" && units[current]) deleteSession(units[current]);
		else if (event.key === "s" && units[current]) stopSession(units[current]);
		else return;
		event.preventDefault();
		return;
	}
	if (event.key === "j") select(current + 1);
	else if (event.key === "k") select(current - 1);
	else if (event.key === "J") select(nextText(1));
	else if (event.key === "K") select(nextText(-1));
	else if (event.key === "l") {
		const unit = units[current];
		if (unit && !isText(unit)) {
			const details = /** @type {HTMLDetailsElement} */ (unit);
			details.open = !details.open;
			reveal(details);
		} else commentOnUnit(current);
	} else if (event.key === "L") dictateOnUnit(current);
	else if (event.key === "h") reply.focus();
	else if (event.key === "H") dictate(reply, keyterms(turnView));
	else return;
	event.preventDefault();
});
// Open links outside this window so the turn stays in view.
turnView.addEventListener("click", (event) => {
	const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
	if (!link) return;
	event.preventDefault();
	open(/** @type {HTMLAnchorElement} */ (link).href, "_blank", "noopener");
});

const events = new EventSource("events");
events.addEventListener("message", (event) => render(JSON.parse(event.data)));
events.addEventListener("dictation", onDictation);
events.addEventListener("fields", (event) => applyToolFields(JSON.parse(event.data)));
fetch("fields")
	.then((response) => (response.ok ? response.json() : {}))
	.then(applyToolFields)
	.catch(() => {});
events.addEventListener("error", () => {
	status.textContent = "Disconnected from Pi. Retrying…";
});
updateControls();

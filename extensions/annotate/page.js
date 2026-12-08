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
	if (!unit) return;
	select(index);
	const existing = annotations.find((annotation) => annotation.unit === unit);
	if (existing) return existing.comment.focus();
	const range = document.createRange();
	range.selectNodeContents(unit);
	addAnnotation(range, unit);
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
	unit.append(button);
	units.push(unit);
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
	const details = make("details", `block unit ${block.kind}${block.isError ? " error" : ""}`);
	units.push(details);
	if (block.kind === "thinking") {
		details.append(make("summary", "", "Thinking"), make("pre", "", block.text));
	} else {
		details.append(
			make("summary", "", `Tool: ${block.name}${block.isError ? " (error)" : ""}`),
			make("h3", "", "Input"),
			make("pre", "", block.input),
			make("h3", "", "Output"),
			make("pre", "", block.output || "(no output)"),
		);
	}
	return details;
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
			units.push(entry);
			section.append(entry);
		}
		return section;
	});
	turnView.replaceChildren(header, ...sections);
	select(0);
	turnView.focus({ preventScroll: true });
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

/** @param {any} state */
function render(state) {
	document.title = state.title;
	hub = Boolean(state.hub);
	document.body.classList.toggle("manager", state.state === "manager");
	if (state.notice) showResult(state.notice);
	if (state.state === "manager") {
		waiting = true;
		turnId = null;
		clearDraft();
		turnView.classList.remove("stale");
		renderManager(state.projects);
		status.textContent = "Sessions. j/k move, Enter opens, Ctrl+Alt+Shift+N shows the next waiting turn.";
	} else if (state.state === "turn") {
		waiting = false;
		turnView.classList.remove("stale");
		if (state.turn.id !== turnId) {
			turnId = state.turn.id;
			clearDraft();
			showResult("");
			units = [];
			current = -1;
			turnView.replaceChildren(...state.turn.blocks.map(renderBlock));
			turnView.scrollTop = 0;
			// Start on the first text block, as before thinking and tools were selectable.
			select(nextText(1));
			turnView.focus({ preventScroll: true });
		}
		status.textContent = "Agent finished. Comment on the reply or answer below.";
	} else if (state.state === "compose") {
		waiting = false;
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
		turnView.classList.add("stale");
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
	if (!start || start !== block(range.endContainer) || !turnView.contains(start)) return null;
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
 * whether a stop is waiting for Gemini's final transcript.
 * @type {{ field: HTMLTextAreaElement, before: string, stopping: boolean } | null}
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
	dictating = { field, before: field.value, stopping: false };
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
	dictating.field.readOnly = false;
	dictating.field.classList.remove("listening");
	dictating = null;
	showResult(error ?? "", Boolean(error));
}

function stopDictation() {
	if (!dictating || dictating.stopping) return;
	dictating.stopping = true;
	showResult("Finishing transcription…");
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
	} else if (event.key === "L") {
		const unit = units[current];
		if (!unit || !isText(unit)) return;
		commentOnUnit(current);
		const annotation = annotations.find((candidate) => candidate.unit === unit);
		if (annotation) dictate(annotation.comment, keyterms(unit));
	}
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
events.addEventListener("error", () => {
	status.textContent = "Disconnected from Pi. Retrying…";
});
updateControls();

import { type ChildProcess, execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import net from "node:net";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
	backupKeyName,
	type Dictation,
	keyName,
	readKey,
	startDictation,
} from "../extensions/annotate/dictate.ts";
import { hubSocketPath, readMessages, writeMessage } from "../extensions/annotate/hub-link.ts";
import {
	type AnnotateServer,
	type DictateRequest,
	type ManagerProject,
	type PageState,
	parseDictate,
	parseReply,
	type ReplyRequest,
	type ReplyResult,
	startServer,
	toolFieldsFile,
} from "../extensions/annotate/server.ts";
import type { Command, SessionInfo } from "../extensions/annotate/session-info.ts";
import { formatReply, type Turn } from "../extensions/annotate/turn.ts";
import { alertsFile, readAlerts, sendAlert } from "./alerts.ts";
import { changedFiles, listFolder, searchFiles } from "./browse.ts";
import { findFiles, readableFolders, readFilePart } from "./files.ts";
import * as niri from "./niri.ts";
import { protocolVersion, type Remote, readRemote, remoteFile, startRemote } from "./remote.ts";
import { addFolder, devFolders, listProjects, readAddedFolders, scanSessions } from "./sessions.ts";
import { createWatches, type SessionView } from "./watches.ts";

const hubDir = path.dirname(fileURLToPath(import.meta.url));
const pageRoot = path.join(hubDir, "..", "extensions", "annotate");
const agentDir = process.env.PI_CODING_AGENT_DIR || path.join(homedir(), ".pi", "agent");
const sessionDir = path.join(agentDir, "sessions");
const dataDir = path.join(process.env.XDG_DATA_HOME || path.join(homedir(), ".local", "share"), "pi-hub");
const foldersFile = path.join(dataDir, "folders.json");
const devRoot = process.env.PI_HUB_DEV_ROOT || path.join(homedir(), "dev");
const chromeProfile = path.join(dataDir, "chrome");
const tmuxSocket = "pi-hub";
const tmuxConfig = path.join(hubDir, "tmux.conf");
const terminalClass = "com.pi.hub.terminal";
/** Chrome derives the app ID from the URL path, so the hub's token prefix identifies its window. */
const hubWindow = /^chrome-127\.0\.0\.1__hub[0-9a-f]{32}_-Default$/;
const terminalWindow = /^com\.pi\.hub\.terminal$/;

/** A Pi session the hub knows about: connected, or started by the hub and still starting. */
interface Session {
	id: string;
	cwd: string;
	name?: string;
	/** Details for the page's session bar, and commands for the reply; an older extension sends neither. */
	info?: SessionInfo;
	commands?: Command[];
	socket?: net.Socket;
	status: "starting" | "idle" | "working" | "waiting";
	turn?: Turn;
	/** The turn so far while the agent works, shown live. */
	live?: Turn;
	/** When the turn started waiting for a reply. */
	waitingSince?: number;
	/** ID a reply must name: the waiting turn's ID or a new message's ID. */
	open?: string;
	/** The view shows a new message to dictate, with this ID. */
	compose?: string;
	/** The niri window of a terminal outside the hub that runs this session. */
	terminalWindow?: number;
	/** Started by the hub in its tmux server. */
	tmux: boolean;
	/** A message for Pi written before it connected. */
	pending?: { text: string; action: "send" | "editor" };
	/** Asked to quit; it leaves the queue and is forgotten when it disconnects. */
	stopping?: boolean;
}

type View = { kind: "manager" } | { kind: "session"; id: string };

const sessions = new Map<string, Session>();
let view: View = { kind: "manager" };
let notice: string | undefined;
let page: AnnotateServer;
let dictation: Dictation | undefined;
let requestCounter = 0;
const pendingResults = new Map<number, (result: ReplyResult) => void>();

const log = (...values: unknown[]) => console.log(new Date().toISOString(), ...values);

function run(command: string, args: string[]): Promise<string> {
	return new Promise((resolve, reject) =>
		execFile(command, args, { timeout: 5000 }, (error, stdout) => (error ? reject(error) : resolve(stdout))),
	);
}

const tmux = (...args: string[]) => run("tmux", ["-L", tmuxSocket, "-f", tmuxConfig, ...args]);

function waiting(): Session[] {
	return [...sessions.values()]
		.filter((session) => session.status === "waiting" && !session.stopping)
		.sort((a, b) => (a.waitingSince ?? 0) - (b.waitingSince ?? 0));
}

function displayName(session: Session): string {
	return session.name || path.basename(session.cwd) || session.id.slice(0, 8);
}

function projects(): ManagerProject[] {
	const stored = scanSessions(sessionDir);
	const known = new Set(stored.map((session) => session.id));
	// Sessions Pi has not written to disk yet, such as a new one before its first reply.
	for (const session of sessions.values())
		if (!known.has(session.id))
			stored.unshift({ id: session.id, path: "", cwd: session.cwd, name: session.name, firstMessage: "", modified: Date.now() });
	const list = listProjects(stored, [...devFolders(devRoot), ...readAddedFolders(foldersFile)]);
	return list.map((project) => ({
		path: project.path,
		name: project.name,
		sessions: project.sessions.map((stored) => {
			const live = sessions.get(stored.id);
			const status = !live
				? "stopped"
				: live.stopping
					? "stopping"
					: live.status === "waiting"
						? "waiting"
						: live.status === "idle"
							? "idle"
							: "working";
			return {
				id: stored.id,
				name: live?.name ?? stored.name,
				firstMessage: stored.firstMessage,
				modified: stored.modified,
				status,
			};
		}),
	}));
}

/** The page state for the current view. */
function pageState(): PageState {
	const window = { hub: true, notice };
	if (view.kind === "manager") return { ...window, state: "manager", title: "Pi hub · Sessions", projects: projects() };
	const session = sessions.get(view.id);
	if (!session) return { ...window, state: "idle", title: "Pi hub" };
	const base = { ...window, session: sessionInfo(session), commands: session.commands };
	return { ...base, title: `Pi hub · ${displayName(session)}`, ...sessionState(session) };
}

function sessionInfo(session: Session): SessionInfo {
	return session.info ?? { id: session.id, name: session.name, cwd: session.cwd };
}

/** What the hub window and the phone show of a session. */
function sessionState(session: Session) {
	if (session.compose) return { state: "compose" as const, id: session.compose };
	if (session.status === "working" || session.status === "starting") return { state: "working" as const, turn: session.live };
	if (session.turn) return { state: "turn" as const, turn: session.turn };
	return { state: "idle" as const };
}

function publish() {
	page.publish(pageState());
	notice = undefined;
	updateTray();
	updatePhones();
}

let remote: Remote | undefined;
let phoneTimer: NodeJS.Timeout | undefined;
let phoneList = "";

/** Connect to the relay for the paired phone, or disconnect when the pairing is gone. */
function connectRemote() {
	remote?.close();
	const config = readRemote(remoteFile(dataDir));
	remote = config && startRemote({ config, onRequest: onPhoneRequest, log });
}

/** Temporary files that sessions named on the phone, which it may therefore read. */
const mentionedFiles = new Set<string>();
/** Listing the projects reads every session, too slow for each update of a live turn. */
const foldersMaxAgeMs = 10_000;
let phoneFolders = { at: 0, folders: [] as string[] };

function filesIn(text: string, cwd: string): Record<string, string> {
	if (Date.now() - phoneFolders.at > foldersMaxAgeMs) {
		const paths = projects().map((project) => project.path);
		phoneFolders = { at: Date.now(), folders: readableFolders(paths, homedir()) };
	}
	return findFiles(text, { cwd, home: homedir(), folders: phoneFolders.folders, temp: tmpdir(), mentioned: mentionedFiles });
}

/** Sessions open on the phone, kept up to date there. */
const watches = createWatches({
	view: phoneView,
	fields: () => page.fields(),
	files: filesIn,
	send: async (message) => remote?.send(message),
});

function phoneView(id: string): SessionView | undefined {
	const session = sessions.get(id);
	if (!session) return undefined;
	const shown = sessionState(session);
	return {
		state: shown.state,
		open: session.open,
		turn: "turn" in shown ? shown.turn : undefined,
		info: sessionInfo(session),
		commands: session.commands ?? [],
	};
}

/** Alert the phone that a turn is waiting, when alerts are on. */
function alertPhone() {
	const url = readAlerts(alertsFile(dataDir));
	if (url) sendAlert(url).catch((error) => log("phone alert failed:", error));
}

/** Newest sessions listed for each project, as many as the hub window shows. */
const phoneProjectSessions = 8;

/** Running sessions as the phone lists them: waiting ones first, oldest first. */
function phoneSessions() {
	const queue = waiting();
	const others = [...sessions.values()].filter((session) => !session.stopping && !queue.includes(session));
	return [...queue, ...others].map((session) => ({
		id: session.id,
		name: session.name || session.info?.firstMessage || "New session",
		folder: path.basename(session.cwd),
		status: session.status,
		waitingSince: session.status === "waiting" ? session.waitingSince : undefined,
		turnId: session.status === "waiting" ? session.open : undefined,
	}));
}

/** Send the phone the open session and the session list when they changed, once per burst of changes. */
function updatePhones() {
	void watches.changed();
	if (!remote || phoneTimer) return;
	phoneTimer = setTimeout(() => {
		phoneTimer = undefined;
		const list = phoneSessions();
		const json = JSON.stringify(list);
		if (json === phoneList) return;
		phoneList = json;
		remote?.send({ type: "sessions", sessions: list });
	}, 100);
}

/**
 * Answer the paired phone. It watches sessions of its own choice, so it never changes
 * which one the hub window shows.
 */
async function onPhoneRequest(message: Record<string, unknown>): Promise<object | undefined> {
	if (message.type === "sync") return { status: 200, version: protocolVersion, sessions: phoneSessions() };
	if (message.type === "watch" && typeof message.watch === "string" && typeof message.session === "string") {
		if (!sessions.has(message.session)) return { status: 404, message: "This session is not running." };
		watches.start(message.watch, message.session);
		return { status: 200 };
	}
	if (message.type === "renew" && typeof message.watch === "string") {
		const n = watches.renew(message.watch);
		return { status: n === undefined ? 404 : 200, n };
	}
	if (message.type === "unwatch" && typeof message.watch === "string") {
		watches.stop(message.watch);
		return undefined;
	}
	if (message.type === "projects")
		return {
			status: 200,
			projects: projects().map((project) => ({ ...project, sessions: project.sessions.slice(0, phoneProjectSessions) })),
		};
	// The message's own ID is in `id`, so the phone names the session in `session`.
	if (message.type === "action" && message.action !== "manager")
		return (await onAction({ ...message, id: message.session }, false)) ?? { status: 400, message: "The action is not valid." };
	if (message.type === "field") return onPhoneField(message) ?? { status: 400, message: "The field choice is not valid." };
	if (message.type === "reply") {
		const request = parseReply({ annotations: [], ...message, action: "send" });
		if (!request) return { status: 400, message: "The reply is not valid." };
		const { session, result } = await answerTurn(request);
		if (session && (viewing(session) || view.kind === "manager")) publish();
		return result;
	}
	if (message.type === "file")
		return readFilePart({
			file: message.path,
			offset: message.offset,
			projects: projects().map((project) => project.path),
			home: homedir(),
			mentioned: mentionedFiles,
		});
	if (message.type === "folder" || message.type === "search" || message.type === "changes") {
		const access = { folder: message.path, projects: projects().map((project) => project.path), home: homedir() };
		if (message.type === "folder") return listFolder(access);
		return message.type === "search" ? searchFiles({ ...access, query: message.query }) : changedFiles(access);
	}
	if (message.type === "dictate") return onPhoneDictate(message);
	return { status: 400, message: "The hub does not know this request. Reload Stuff, or update the hub." };
}

/** Show or hide one tool field. The phone may not know every chosen field, so it names only this one. */
function onPhoneField({ tool, side, field, shown }: Record<string, unknown>): ReplyResult | undefined {
	if (typeof tool !== "string" || (side !== "input" && side !== "output") || typeof field !== "string") return undefined;
	const all = page.fields();
	const chosen = Object.hasOwn(all, tool) ? (all[tool][side] ?? []) : [];
	const others = chosen.filter((name) => name !== field);
	return page.setFields({ tool, side, fields: shown === true ? [...others, field] : others });
}

let tray: ChildProcess | undefined;
let trayCount = -1;

/** Run the tray icon, restarting it if it exits; `PI_HUB_TRAY=0` turns it off. */
function startTray() {
	if (process.env.PI_HUB_TRAY === "0") return;
	const child = spawn(path.join(hubDir, "tray.py"), [], { stdio: ["pipe", "pipe", "inherit"] });
	tray = child;
	trayCount = -1;
	child.on("error", (error) => log("tray failed:", error.message));
	child.stdin?.on("error", () => {});
	child.stdout?.setEncoding("utf8").on("data", (data: string) => {
		for (const name of data.split("\n").filter(Boolean))
			onCommand(name).catch((error) => log("tray command failed:", error));
	});
	child.on("exit", (code) => {
		if (tray !== child) return;
		tray = undefined;
		log("tray exited:", code);
		if (code !== 0) setTimeout(startTray, 5000).unref();
	});
	updateTray();
}

/** Send the number of waiting turns to the tray icon when it changes. */
function updateTray() {
	const count = waiting().length;
	if (!tray?.stdin || count === trayCount) return;
	trayCount = count;
	tray.stdin.write(`${count}\n`);
}

function viewing(session: Session): boolean {
	return view.kind === "session" && view.id === session.id;
}

/** Turn YouTube off when the hub shows a window; `ytf` is optional. */
function youtubeOff() {
	const child = spawn("ytf", ["off"], { stdio: "ignore" });
	child.on("error", () => {});
}

let launching: Promise<niri.Window | undefined> | undefined;

/** Find the hub window, opening it when needed. */
async function hubWindowHandle(): Promise<niri.Window | undefined> {
	const compositor = Boolean(process.env.NIRI_SOCKET);
	const existing = compositor ? await niri.findWindow(hubWindow) : undefined;
	if (existing || (!compositor && page.clients() > 0)) return existing;
	launching ??= (async () => {
		fs.mkdirSync(chromeProfile, { recursive: true });
		const args = [
			`--user-data-dir=${chromeProfile}`,
			`--app=${page.url}`,
			"--no-first-run",
			"--no-default-browser-check",
			"--ozone-platform=wayland",
		];
		const child = spawn(process.env.PI_HUB_BROWSER || "google-chrome-stable", args, { detached: true, stdio: "ignore" });
		child.on("error", (error) => log("browser failed:", error.message));
		child.unref();
		return compositor ? niri.waitForWindow(hubWindow) : undefined;
	})().finally(() => (launching = undefined));
	return launching;
}

async function showHub() {
	publish();
	const window = await hubWindowHandle();
	if (!window) return;
	youtubeOff();
	const terminal = await niri.findWindow(terminalWindow);
	if (terminal) await niri.hide(terminal);
	await niri.show(window);
}

async function hideAll() {
	if (!process.env.NIRI_SOCKET) return;
	for (const pattern of [hubWindow, terminalWindow]) {
		const window = await niri.findWindow(pattern);
		if (window) await niri.hide(window);
	}
}

/** Show a session in the hub window. */
async function showSession(session: Session) {
	view = { kind: "session", id: session.id };
	await showHub();
}

/** Whether the hub window or the session terminal is on a visible workspace. */
async function hubOpen(): Promise<boolean> {
	if (!process.env.NIRI_SOCKET) return page.clients() > 0;
	for (const pattern of [hubWindow, terminalWindow]) {
		const window = await niri.findWindow(pattern);
		if (window && (await niri.isShown(window))) return true;
	}
	return false;
}

/**
 * Step through waiting turns, oldest first. `step` is 1 for next and -1 for previous.
 * With the hub closed, the key only opens it, as the toggle key does.
 */
async function stepQueue(step: 1 | -1) {
	if (!(await hubOpen())) return showHub();
	const queue = waiting();
	if (!queue.length) {
		notice = "No turns are waiting for a reply.";
		return showHub();
	}
	const position = view.kind === "session" ? queue.findIndex((session) => session.id === (view as { id: string }).id) : -1;
	const index = position < 0 ? (step === 1 ? 0 : queue.length - 1) : (position + step + queue.length) % queue.length;
	await showSession(queue[index]);
}

/** The focused window, when niri is the compositor. */
async function focusedWindow(): Promise<niri.Window | undefined> {
	if (!process.env.NIRI_SOCKET) return undefined;
	return (await niri.windows()).find((window) => window.is_focused);
}

async function toggleHub() {
	const focused = await focusedWindow();
	const ours = focused && (hubWindow.test(focused.app_id ?? "") || terminalWindow.test(focused.app_id ?? ""));
	if (ours) return hideAll();
	await showHub();
}

async function hasTmuxSession(id: string): Promise<boolean> {
	return tmux("has-session", "-t", `=${id}`).then(
		() => true,
		() => false,
	);
}

/** Show the terminal of the session the hub window shows, or return from it to the hub window. */
async function toggleTerminal() {
	const focused = await focusedWindow();
	const session = view.kind === "session" ? sessions.get(view.id) : undefined;
	if (focused && terminalWindow.test(focused.app_id ?? "")) return showHub();
	if (session?.terminalWindow !== undefined && focused?.id === session.terminalWindow) return showHub();
	if (!session) {
		notice = "Open a session first; the terminal key shows the session this window shows.";
		return showHub();
	}
	if (session.tmux && (await hasTmuxSession(session.id))) {
		let terminal = await niri.findWindow(terminalWindow);
		if (terminal) {
			// The hub's terminal is the tmux server's only client.
			const client = (await tmux("list-clients", "-F", "#{client_name}").catch(() => "")).split("\n")[0];
			if (client) await tmux("switch-client", "-c", client, "-t", `=${session.id}`).catch(() => {});
		}
		else {
			const child = spawn(
				"ghostty",
				[
					`--class=${terminalClass}`,
					"--gtk-single-instance=false",
					"--quit-after-last-window-closed=true",
					"-e",
					"tmux",
					"-L",
					tmuxSocket,
					"-f",
					tmuxConfig,
					"attach-session",
					"-t",
					`=${session.id}`,
				],
				{ detached: true, stdio: "ignore" },
			);
			child.on("error", (error) => log("terminal failed:", error.message));
			child.unref();
			terminal = await niri.waitForWindow(terminalWindow);
		}
		if (!terminal) return;
		youtubeOff();
		const hub = await niri.findWindow(hubWindow);
		if (hub) await niri.hide(hub);
		return niri.show(terminal);
	}
	if (session.terminalWindow !== undefined) {
		const hub = await niri.findWindow(hubWindow);
		if (hub) await niri.hide(hub);
		return niri.focus(session.terminalWindow).catch(() => {});
	}
	notice = "This session's terminal is unknown. Submit a prompt in it once so Pi can find its window.";
	await showHub();
}

/** Start Pi in the hub's tmux server: a new session with `id`, or a stored one from `file`. */
async function startPi(cwd: string, id: string, file?: string) {
	const command = file ? ["pi", "--session", file] : ["pi", "--session-id", id];
	await tmux("new-session", "-d", "-s", id, "-c", cwd, "-x", "200", "-y", "50", "--", ...command);
}

/** An action's result, with the session it started or found. */
type Opened = ReplyResult & { session?: string };

async function newSession(folder: string): Promise<Opened> {
	if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return { status: 400, message: "No such folder." };
	const id = randomUUID();
	const session: Session = { id, cwd: folder, status: "starting", tmux: true, compose: `new-${id}` };
	session.open = session.compose;
	sessions.set(id, session);
	await startPi(folder, id);
	return { status: 200, message: "Started.", session: id };
}

async function openSession(id: string): Promise<Opened> {
	if (sessions.has(id)) return { status: 200, message: "", session: id };
	const stored = scanSessions(sessionDir).find((session) => session.id === id);
	if (!stored) return { status: 404, message: "No such session." };
	const session: Session = { id, cwd: stored.cwd, name: stored.name, status: "starting", tmux: true };
	sessions.set(id, session);
	await startPi(stored.cwd, id, stored.path);
	return { status: 200, message: "Resumed.", session: id };
}

/** Move a session file to the trash with the `trash` command, as Pi's `/resume` does, or remove it. */
function removeSessionFile(file: string): Promise<void> {
	return new Promise((resolve, reject) =>
		execFile("trash", ["--", file], { timeout: 5000 }, () => {
			if (!fs.existsSync(file)) return resolve();
			fs.promises.unlink(file).then(resolve, reject);
		}),
	);
}

/** End a session the hub runs in tmux and wait for its Pi to exit. */
async function stopHubSession(live: Session) {
	await tmux("kill-session", "-t", `=${live.id}`).catch(() => {});
	await waitFor(() => !live.socket || live.socket.destroyed || live.socket.closed, 3000);
	sessions.delete(live.id);
	if (viewing(live)) view = { kind: "manager" };
}

/**
 * Stop a running session so it leaves the queue. The hub ends a session it runs; a
 * session in another terminal is asked to quit, which Pi does once its current run ends.
 */
async function stopSession(id: string): Promise<ReplyResult> {
	const live = sessions.get(id);
	if (!live) return { status: 404, message: "This session is not running." };
	if (live.tmux) {
		await stopHubSession(live);
		notice = `Stopped ${displayName(live)}.`;
	} else {
		if (!live.socket) return { status: 409, message: "This session is not connected. Quit Pi in its terminal." };
		writeMessage(live.socket, { type: "stop" });
		live.stopping = true;
		if (viewing(live)) view = { kind: "manager" };
		notice = `Asked ${displayName(live)} to quit; Pi quits when its current run ends.`;
	}
	publish();
	return { status: 200, message: "" };
}

/** Delete a stored session. A session the hub runs is stopped first; one running elsewhere is kept. */
async function deleteSession(id: string): Promise<ReplyResult> {
	const live = sessions.get(id);
	if (live && !live.tmux) return { status: 409, message: "This session runs in another terminal. Quit Pi there first." };
	// Pi must exit first, so it does not write the file again after the removal.
	if (live) await stopHubSession(live);
	const stored = scanSessions(sessionDir).find((session) => session.id === id);
	if (stored) await removeSessionFile(stored.path);
	else if (!live) return { status: 404, message: "No such session." };
	notice = `Deleted ${stored?.name || stored?.firstMessage.slice(0, 40) || id.slice(0, 8)}.`;
	publish();
	return { status: 200, message: "" };
}

async function waitFor(done: () => boolean, timeout: number) {
	const end = Date.now() + timeout;
	while (!done() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 50));
}

/** Run a manager action. `show` brings a session it opens to the hub window; the phone's actions don't. */
async function onAction(value: unknown, show = true): Promise<Opened | undefined> {
	if (!value || typeof value !== "object") return undefined;
	const { action, folder, id } = value as Record<string, unknown>;
	const opening =
		action === "new" && typeof folder === "string" && path.isAbsolute(folder)
			? newSession(folder)
			: action === "open" && typeof id === "string"
				? openSession(id)
				: undefined;
	if (opening) {
		const result = await opening;
		const session = result.session && sessions.get(result.session);
		if (session && show) await showSession(session);
		else if (session) publish();
		return result;
	}
	if (action === "delete" && typeof id === "string") return deleteSession(id);
	if (action === "stop" && typeof id === "string") return stopSession(id);
	if (action === "add" && typeof folder === "string") {
		const resolved = path.resolve(folder.replace(/^~(?=$|\/)/, homedir()));
		if (!fs.statSync(resolved, { throwIfNoEntry: false })?.isDirectory()) return { status: 400, message: "No such folder." };
		addFolder(foldersFile, resolved);
		publish();
		return { status: 200, message: "Added." };
	}
	if (action === "manager") {
		view = { kind: "manager" };
		publish();
		return { status: 200, message: "" };
	}
	return undefined;
}

/** Ask a session's Pi to send or place text, and wait for its answer. */
function deliver(session: Session, text: string, action: "send" | "editor"): Promise<ReplyResult> {
	if (!session.socket) {
		session.pending = { text, action };
		return Promise.resolve({ status: 200, message: "Pi is starting; it receives the message when ready." });
	}
	const requestId = ++requestCounter;
	writeMessage(session.socket, { type: "deliver", requestId, text, action });
	return new Promise((resolve) => {
		const timer = setTimeout(() => {
			pendingResults.delete(requestId);
			resolve({ status: 504, message: "Pi did not answer." });
		}, 5000);
		pendingResults.set(requestId, (result) => {
			clearTimeout(timer);
			resolve(result);
		});
	});
}

/** Deliver a reply to the turn it names, from the hub window or the phone. `session` is set once delivered. */
async function answerTurn(request: ReplyRequest): Promise<{ session?: Session; result: ReplyResult }> {
	const session = [...sessions.values()].find((candidate) => candidate.open === request.turnId);
	if (!session) return { result: { status: 409, message: "This turn already has a reply." } };
	const text = formatReply(request.annotations, request.reply);
	if (!text) return { result: { status: 400, message: "Nothing to send." } };
	// Closed before the delivery, so the window and the phone can't both answer the turn.
	session.open = undefined;
	const result = await deliver(session, text, request.action);
	if (result.status >= 300) {
		if (session.status !== "working") session.open ??= request.turnId;
		return { result };
	}
	session.compose = undefined;
	if (session.status === "waiting") session.status = "idle";
	updateTray();
	updatePhones();
	return { session, result };
}

async function onReply(request: ReplyRequest): Promise<ReplyResult> {
	const { session, result } = await answerTurn(request);
	if (!session) return result;
	if (request.action === "send" && result.status === 200) {
		const next = waiting()[0];
		if (next) {
			notice = `Sent to ${displayName(session)}.`;
			await showSession(next);
		} else {
			publish();
			await hideAll();
		}
	} else {
		notice = result.message;
		publish();
	}
	return result;
}

function cancelDictation() {
	const cancelled = dictation;
	dictation = undefined;
	cancelled?.cancel();
}

function onDictate(request: DictateRequest): ReplyResult {
	if (request.action === "stop") dictation?.stop();
	if (request.action === "cancel") cancelDictation();
	if (request.action !== "start") return { status: 200, message: "" };
	const key = readKey(agentDir);
	if (!key) return { status: 503, message: `Set ${keyName} in the hub's environment or in ${path.join(agentDir, ".env")}.` };
	cancelDictation();
	const current: Dictation = startDictation({
		key,
		backupKey: readKey(agentDir, backupKeyName),
		keyterms: request.keyterms,
		onText: (text) => page.emit("dictation", { text }),
		onNotice: (notice) => page.emit("dictation", { notice }),
		onEnd: (error) => {
			if (dictation !== current) return;
			dictation = undefined;
			page.emit("dictation", { done: true, error });
		},
	});
	dictation = current;
	return { status: 200, message: "Listening." };
}

/** The phone's dictation. Its audio comes from the phone, so it can run beside the window's. */
let phoneDictation: { id: string; dictation: Dictation; hear(audio: Buffer): void } | undefined;
/** The phone sends audio several times a second, so a longer silence means it is gone. */
const phoneSilenceMs = 30_000;

/** Start, feed, or end the phone's dictation. The text goes back in `dictation` messages. */
function onPhoneDictate(message: Record<string, unknown>): object | undefined {
	const id = message.dictation;
	if (typeof id !== "string") return { status: 400, message: "The dictation has no ID." };
	const active = phoneDictation?.id === id ? phoneDictation : undefined;
	if (message.action === "audio") {
		if (active && typeof message.audio === "string") active.hear(Buffer.from(message.audio, "base64"));
		else if (!active) void remote?.send({ type: "dictation", dictation: id, done: true, error: "The dictation ended early." });
		return undefined;
	}
	const request = parseDictate(message);
	if (!request) return { status: 400, message: "The dictation request is not valid." };
	if (request.action === "stop") active?.dictation.stop();
	if (request.action === "cancel") active?.dictation.cancel();
	if (request.action !== "start") return active ? { status: 200 } : { status: 404, message: "The dictation ended early." };
	const key = readKey(agentDir);
	if (!key) return { status: 503, message: `Set ${keyName} on the laptop to dictate.` };
	phoneDictation?.dictation.cancel();

	const audio = new EventEmitter();
	let text = "";
	let sending = false;
	/** Send the newest text. Text that changes during a send goes out once, after it. */
	async function sendText() {
		if (sending) return;
		sending = true;
		for (let sent = ""; sent !== text && phoneDictation?.id === id; ) {
			sent = text;
			await remote?.send({ type: "dictation", dictation: id, text });
		}
		sending = false;
	}
	const dictation = startDictation({
		key,
		backupKey: readKey(agentDir, backupKeyName),
		keyterms: request.keyterms,
		record: () => ({ stdout: audio, on: () => {}, kill: () => {} }),
		// Set by the tests.
		url: process.env.PI_HUB_GEMINI_URL,
		onText: (value) => {
			text = value;
			void sendText();
		},
		onNotice: (notice) => void remote?.send({ type: "dictation", dictation: id, notice }),
		onEnd: (error) => {
			clearTimeout(silence);
			if (phoneDictation?.id === id) phoneDictation = undefined;
			void remote?.send({ type: "dictation", dictation: id, text, done: true, error });
		},
	});
	const silence = setTimeout(() => dictation.stop(), phoneSilenceMs);
	phoneDictation = {
		id,
		dictation,
		hear(chunk) {
			silence.refresh();
			audio.emit("data", chunk);
		},
	};
	return { status: 200 };
}

/** Messages from a Pi session's annotate extension. */
function onPiMessage(socket: net.Socket, message: Record<string, unknown>, bound: { session?: Session }) {
	if (message.type === "hello" && typeof message.sessionId === "string") {
		const id = message.sessionId;
		const session: Session = sessions.get(id) ?? { id, cwd: "", status: "idle", tmux: false };
		session.socket?.destroy();
		session.socket = socket;
		session.cwd = typeof message.cwd === "string" ? message.cwd : session.cwd;
		bound.session = session;
		sessions.set(id, session);
		updateSession(session, message);
		if (message.working === true) session.status = "working";
		if (session.pending) {
			const { text, action } = session.pending;
			session.pending = undefined;
			deliver(session, text, action).then((result) => log("pending delivery:", result.status, result.message));
		}
		if (viewing(session) || view.kind === "manager") publish();
		return;
	}
	const session = bound.session;
	if (!session) return;
	if (message.type === "result" && typeof message.requestId === "number") {
		pendingResults.get(message.requestId)?.({
			status: Number(message.status) || 500,
			message: String(message.message ?? ""),
		});
		pendingResults.delete(message.requestId);
		return;
	}
	if (message.type === "progress" && message.turn && typeof message.turn === "object") {
		session.live = message.turn as Turn;
		if (message.info && typeof message.info === "object") session.info = message.info as SessionInfo;
		void watches.changed();
		if (viewing(session) && session.status === "working") publish();
		return;
	}
	if (message.type === "info") {
		updateSession(session, message);
		if (viewing(session)) publish();
		return;
	}
	if (message.type === "working") {
		session.status = "working";
		session.live = undefined;
		session.open = undefined;
		session.compose = undefined;
		updateSession(session, message);
		if (viewing(session) || view.kind === "manager") publish();
		return;
	}
	if (message.type === "turn") {
		session.live = undefined;
		updateSession(session, message);
		if (session.status === "waiting") alertPhone();
		if (viewing(session) || view.kind === "manager") publish();
		return;
	}
	if (message.type === "show") {
		updateSession(session, message);
		if (typeof message.compose === "string") {
			session.compose = message.compose;
			session.open = message.compose;
			updatePhones();
		}
		showSession(session).catch((error) => log("show failed:", error));
	}
}

/** Apply the session fields an extension reports with its messages. */
function updateSession(session: Session, message: Record<string, unknown>) {
	if (typeof message.name === "string") session.name = message.name || undefined;
	if (message.info && typeof message.info === "object") session.info = message.info as SessionInfo;
	if (Array.isArray(message.commands)) session.commands = message.commands as Command[];
	if (typeof message.terminalWindow === "number") session.terminalWindow = message.terminalWindow;
	if (message.turn && typeof message.turn === "object") session.turn = message.turn as Turn;
	if (typeof message.waiting === "boolean") {
		if (message.waiting && session.turn) {
			if (session.status !== "waiting") session.waitingSince = Date.now();
			session.status = "waiting";
			session.open = session.turn.id;
		} else session.status = "idle";
	}
	updateTray();
	updatePhones();
}

function onDisconnected(session: Session | undefined, socket: net.Socket) {
	if (!session || session.socket !== socket) return;
	sessions.delete(session.id);
	if (viewing(session)) view = { kind: "manager" };
	publish();
}

/** Commands from `pi-hub`, sent by the niri key bindings, and by hand for `remote`. */
async function onCommand(name: unknown): Promise<string> {
	log("command:", name);
	if (name === "next") await stepQueue(1);
	else if (name === "previous") await stepQueue(-1);
	else if (name === "manager") {
		view = { kind: "manager" };
		await showHub();
	} else if (name === "toggle") await toggleHub();
	else if (name === "terminal") await toggleTerminal();
	else if (name === "remote") connectRemote();
	else return `Unknown command: ${String(name)}`;
	return "";
}

async function main() {
	const socketPath = hubSocketPath();
	page = await startServer({
		root: pageRoot,
		tokenPrefix: "hub",
		fieldsFile: toolFieldsFile(),
		onReply,
		onDictate,
		onAction: (value) => onAction(value),
		onFields: () => void watches.changed(),
		onDisconnect: cancelDictation,
	});
	// Windows of an earlier hub point to a closed port.
	if (process.env.NIRI_SOCKET)
		for (const window of await niri.windows().catch(() => []))
			if (hubWindow.test(window.app_id ?? "")) await niri.close(window.id).catch(() => {});

	fs.rmSync(socketPath, { force: true });
	const server = net.createServer((socket) => {
		const bound: { session?: Session } = {};
		readMessages(socket, (message) => {
			if (message.type === "command") {
				onCommand(message.name)
					.then((error) => writeMessage(socket, { type: "done", error }))
					.catch((error) => writeMessage(socket, { type: "done", error: String(error) }))
					.finally(() => socket.end());
				return;
			}
			onPiMessage(socket, message, bound);
		});
		socket.on("error", () => {});
		socket.on("close", () => onDisconnected(bound.session, socket));
	});
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(socketPath, () => resolve());
	});
	fs.chmodSync(socketPath, 0o600);
	log(`Pi hub listening on ${socketPath}; page ${new URL(page.url).origin}`);
	startTray();
	connectRemote();

	const stop = async () => {
		remote?.close();
		const closing = tray;
		tray = undefined;
		closing?.kill();
		server.close();
		fs.rmSync(socketPath, { force: true });
		await page.close();
		process.exit(0);
	};
	process.on("SIGTERM", stop);
	process.on("SIGINT", stop);
}

await main();

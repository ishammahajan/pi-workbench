import fs from "node:fs";
import path from "node:path";

/** A Pi session file, summarized from its header and entries. */
export interface StoredSession {
	id: string;
	path: string;
	cwd: string;
	name?: string;
	/** Text of the first user message, shortened. */
	firstMessage: string;
	/** Last modification time in milliseconds. */
	modified: number;
}

export interface Project {
	path: string;
	name: string;
	/** Newest first. */
	sessions: StoredSession[];
}

const cache = new Map<string, { mtime: number; size: number; session: StoredSession | undefined }>();

function userText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.map((part) => (part && typeof part === "object" && part.type === "text" ? String(part.text ?? "") : ""))
		.join(" ");
}

/** Read one session file. Only the header, name, and first user message lines are parsed. */
function readSession(file: string, modified: number): StoredSession | undefined {
	const text = fs.readFileSync(file, "utf8");
	const lines = text.split("\n");
	let header: { type?: string; id?: string; cwd?: string };
	try {
		header = JSON.parse(lines[0]);
	} catch {
		return undefined;
	}
	if (header.type !== "session" || typeof header.id !== "string") return undefined;
	const session: StoredSession = { id: header.id, path: file, cwd: header.cwd ?? "", firstMessage: "", modified };
	for (const line of lines) {
		try {
			if (line.startsWith('{"type":"session_info"')) session.name = JSON.parse(line).name || undefined;
			else if (!session.firstMessage && line.includes('"role":"user"')) {
				const entry = JSON.parse(line);
				if (entry.type === "message" && entry.message?.role === "user")
					session.firstMessage = userText(entry.message.content).replace(/\s+/g, " ").trim().slice(0, 200);
			}
		} catch {
			// A line cut off by a concurrent write.
		}
	}
	return session;
}

/** All sessions stored under Pi's session directory, newest first. */
export function scanSessions(sessionDir: string): StoredSession[] {
	const sessions: StoredSession[] = [];
	let folders: string[] = [];
	try {
		folders = fs.readdirSync(sessionDir);
	} catch {
		return sessions;
	}
	for (const folder of folders) {
		let files: string[] = [];
		try {
			files = fs.readdirSync(path.join(sessionDir, folder)).filter((file) => file.endsWith(".jsonl"));
		} catch {
			continue;
		}
		for (const name of files) {
			const file = path.join(sessionDir, folder, name);
			try {
				const stat = fs.statSync(file);
				let cached = cache.get(file);
				if (!cached || cached.mtime !== stat.mtimeMs || cached.size !== stat.size) {
					cached = { mtime: stat.mtimeMs, size: stat.size, session: readSession(file, stat.mtimeMs) };
					cache.set(file, cached);
				}
				if (cached.session) sessions.push(cached.session);
			} catch {
				// Removed while scanning.
			}
		}
	}
	return sessions.sort((a, b) => b.modified - a.modified);
}

/** Folders two levels inside `devRoot`, such as `~/dev/utils/pi-workbench`. */
export function devFolders(devRoot: string): string[] {
	const folders: string[] = [];
	const children = (dir: string) => {
		try {
			return fs
				.readdirSync(dir, { withFileTypes: true })
				.filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
				.map((entry) => path.join(dir, entry.name));
		} catch {
			return [];
		}
	};
	for (const group of children(devRoot)) folders.push(...children(group));
	return folders;
}

/**
 * Projects: folders with sessions, folders inside the dev root, and folders added by
 * hand. Projects with recent sessions come first, then the rest by name.
 */
export function listProjects(sessions: readonly StoredSession[], folders: readonly string[]): Project[] {
	const projects = new Map<string, Project>();
	const add = (folder: string) => {
		if (!projects.has(folder)) projects.set(folder, { path: folder, name: path.basename(folder), sessions: [] });
		return projects.get(folder)!;
	};
	for (const session of sessions) if (session.cwd && fs.existsSync(session.cwd)) add(session.cwd).sessions.push(session);
	for (const folder of folders) add(folder);
	const latest = (project: Project) => project.sessions[0]?.modified ?? 0;
	return [...projects.values()].sort((a, b) => latest(b) - latest(a) || a.name.localeCompare(b.name));
}

/** Folders added by hand, kept in a JSON array. */
export function readAddedFolders(file: string): string[] {
	try {
		const value = JSON.parse(fs.readFileSync(file, "utf8"));
		return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
	} catch {
		return [];
	}
}

export function addFolder(file: string, folder: string): void {
	const folders = readAddedFolders(file);
	if (folders.includes(folder)) return;
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, `${JSON.stringify([...folders, folder], null, "\t")}\n`);
}

import { execFile } from "node:child_process";
import { realpathSync, statSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { contains, isSecret, readableFolders } from "./files.ts";

/** What the phone's file browser shows. Reading a file is in `files.ts`, with the same limits. */

const maxEntries = 1000;
const maxFound = 100;
const maxChanged = 500;
/** The phone waits 20 s for an answer. */
const timeoutMs = 10_000;

interface Access {
	folder: unknown;
	projects: readonly string[];
	home: string;
}

type Refusal = { status: 400 | 403 | 404 | 500; message: string };

export interface Entry {
	name: string;
	folder: boolean;
}

export interface ChangedFile {
	/** Relative to the folder that was asked for. */
	path: string;
	change: "new" | "changed" | "deleted";
}

/** What a path leads to, when the phone may open it. */
function openable(file: string, folders: readonly string[]): "file" | "folder" | undefined {
	try {
		const real = realpathSync(file);
		if (isSecret(file) || isSecret(real) || !folders.some((folder) => contains(folder, real))) return undefined;
		const stat = statSync(real);
		return stat.isFile() ? "file" : stat.isDirectory() ? "folder" : undefined;
	} catch {
		return undefined;
	}
}

/** Check a folder where its links lead, so a link can't reach outside a project. */
function openFolder({ folder, projects, home }: Access): { real: string; folders: string[] } | Refusal {
	if (typeof folder !== "string" || !path.isAbsolute(folder) || folder.includes("\0"))
		return { status: 400, message: "The folder path is not valid." };
	const folders = readableFolders(projects, home);
	let real: string;
	try {
		real = realpathSync(folder);
	} catch {
		// Says nothing about folders outside the projects.
		if (folders.some((project) => contains(project, path.resolve(folder))))
			return { status: 404, message: "This folder does not exist." };
		return { status: 403, message: "This folder is outside your project folders." };
	}
	if (!folders.some((project) => contains(project, real)))
		return { status: 403, message: "This folder is outside your project folders." };
	if (isSecret(path.resolve(folder)) || isSecret(real))
		return { status: 403, message: "This folder may hold secrets, so it stays on your laptop." };
	if (openable(real, folders) !== "folder") return { status: 400, message: "This is not a folder." };
	return { real, folders };
}

function run(command: string, args: string[], cwd: string): Promise<{ code: unknown; killed: boolean; stdout: string }> {
	return new Promise((resolve) =>
		execFile(command, args, { cwd, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 }, (error, stdout) =>
			resolve({ code: error ? error.code : 0, killed: error?.killed ?? false, stdout }),
		),
	);
}

/** List a folder, folders first. Entries the phone may not open are left out. */
export async function listFolder(access: Access): Promise<{ status: 200; entries: Entry[]; more: boolean } | Refusal> {
	const opened = openFolder(access);
	if ("status" in opened) return opened;
	const names = await readdir(opened.real).catch(() => undefined);
	if (!names) return { status: 403, message: "The hub can't read this folder." };
	const entries: Entry[] = [];
	for (const name of names) {
		const kind = openable(path.join(opened.real, name), opened.folders);
		if (kind) entries.push({ name, folder: kind === "folder" });
	}
	entries.sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, "en", { numeric: true }));
	return { status: 200, entries: entries.slice(0, maxEntries), more: entries.length > maxEntries };
}

/**
 * Find files below a folder whose path contains every word of the query. Files that Git
 * ignores are left out, also in repositories further down.
 */
export async function searchFiles(
	access: Access & { query: unknown },
): Promise<{ status: 200; files: string[]; more: boolean } | Refusal> {
	const opened = openFolder(access);
	if ("status" in opened) return opened;
	const words = typeof access.query === "string" ? access.query.toLowerCase().split(/\s+/).filter(Boolean) : [];
	if (!words.length) return { status: 400, message: "Type a part of a file name." };
	const args = ["--no-config", "--files", "--hidden", "--null", "--no-messages", "--no-require-git", "--glob", "!.git"];
	const { code, killed, stdout } = await run("rg", args, opened.real);
	if (code === "ENOENT") return { status: 500, message: "Install ripgrep (rg) on the laptop to search." };
	// 1 means no files, and 2 that some folders could not be read.
	if (killed || typeof code !== "number") return { status: 500, message: "This folder has too many files to search." };

	/** Matches in the file's own name come first, then those at its start, then shorter paths. */
	const rank = (file: string) => {
		const name = path.basename(file).toLowerCase();
		if (!words.every((word) => name.includes(word))) return 2;
		return name.startsWith(words[0]) ? 0 : 1;
	};
	const matches = stdout
		.split("\0")
		.filter((file) => file && words.every((word) => file.toLowerCase().includes(word)))
		.map((file) => ({ file, rank: rank(file) }))
		.sort((a, b) => a.rank - b.rank || a.file.length - b.file.length || a.file.localeCompare(b.file));
	const files: string[] = [];
	for (const { file } of matches) {
		if (openable(path.join(opened.real, file), opened.folders) !== "file") continue;
		if (files.length === maxFound) return { status: 200, files, more: true };
		files.push(file);
	}
	return { status: 200, files, more: false };
}

/** List the files below a folder that differ from the last commit. `files` is absent outside Git. */
export async function changedFiles(
	access: Access,
): Promise<{ status: 200; files?: ChangedFile[]; more?: boolean } | Refusal> {
	const opened = openFolder(access);
	if ("status" in opened) return opened;
	const { real, folders } = opened;
	const top = await run("git", ["rev-parse", "--show-toplevel"], real);
	if (top.code !== 0) return { status: 200 };
	const root = top.stdout.replace(/\n$/, "");
	// Reading must not take Git's lock from Pi, or start the program a repository sets as its monitor.
	const args = ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z"];
	const status = await run("git", [...args, "--no-renames", "--untracked-files=all", "--", "."], real);
	if (status.code !== 0) return { status: 500, message: "Git could not list the changes." };

	const files: ChangedFile[] = [];
	for (const line of status.stdout.split("\0")) {
		if (!line) continue;
		const code = line.slice(0, 2);
		// Git names files from the top of the repository, which may be above this folder.
		const file = path.join(root, line.slice(3));
		const kind = openable(file, folders);
		const deleted = code.includes("D") && !kind;
		if (deleted ? isSecret(file) : kind !== "file") continue;
		if (files.length === maxChanged) return { status: 200, files, more: true };
		const change = deleted ? "deleted" : code === "??" || code[0] === "A" ? "new" : "changed";
		files.push({ path: path.relative(real, file), change });
	}
	return { status: 200, files, more: false };
}

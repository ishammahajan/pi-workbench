import { constants, realpathSync, statSync } from "node:fs";
import { open, realpath } from "node:fs/promises";
import path from "node:path";

/** Bytes sent at once. A larger file takes several requests, so other messages pass in between. */
export const partSize = 512 * 1024;
/** An image is useful only as a whole, so a larger one is not sent. */
const maxImageSize = 20 * 1024 * 1024;

const imageTypes: Record<string, string> = {
	".avif": "image/avif",
	".bmp": "image/bmp",
	".gif": "image/gif",
	".heic": "image/heic",
	".ico": "image/x-icon",
	".jpeg": "image/jpeg",
	".jpg": "image/jpeg",
	".png": "image/png",
	".svg": "image/svg+xml",
	".webp": "image/webp",
};

/** Names of files and folders that often hold secrets, in lower case. */
const secretNames = [
	/^\.env(?!\.(example|sample|template)$)(\..*)?$/,
	/^\.(envrc|dev\.vars|netrc|npmrc|pypirc|pgpass|git-credentials|htpasswd)$/,
	/^\.(git|ssh|gnupg|aws|azure|gcloud|kube|docker)$/,
	/^id_(rsa|dsa|ecdsa|ed25519)/,
	/\.(pem|key|p8|p12|pfx|jks|keystore|kdbx|tfstate|tfvars|mobileprovision)$/,
	/^(auth|credentials?|secrets?|client_secret.*|service[-_]?account.*)(\.(json|ya?ml|toml|ini|txt))?$/,
];

export const isSecret = (file: string) =>
	file.split(path.sep).some((name) => secretNames.some((secret) => secret.test(name.toLowerCase())));

export const contains = (folder: string, file: string) => {
	const relative = path.relative(folder, file);
	return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
};

/**
 * The folders a phone may read, where links lead. `home` and the folders above it never
 * count as projects, even when a session ran there, because home also holds keys and credentials.
 */
export function readableFolders(projects: readonly string[], home: string): string[] {
	const real = (folder: string) => {
		try {
			return realpathSync(folder);
		} catch {
			return undefined;
		}
	};
	const realHome = real(home) ?? home;
	return projects.map(real).filter((folder) => folder !== undefined && !contains(folder, realHome)) as string[];
}

/** Most files linked in one block. */
const maxLinks = 200;

/** Parts of a text that may be file paths, without a line number after them. */
function possiblePaths(text: string): Set<string> {
	const names = new Set<string>();
	const add = (part: string) => {
		const name = part.replace(/(?::\d+(?:[-:].*)?|#L\d+.*)$/, "").replace(/[.,:;!?]+$/, "");
		if (name.length <= 1024 && /\/|\.\w+$/.test(name) && !name.includes("://")) names.add(name);
	};
	// Only a path in backticks can contain spaces.
	for (const [, code] of text.matchAll(/`([^`\n]+)`/g)) add(code);
	for (const [word] of text.matchAll(/[^\s`"'<>]+/g)) {
		// Brackets can surround a path or belong to it, as in `join/[token]/+page.svelte`.
		add(word.replace(/^[([{*,;|=]+|[)\]}*.,:;!?|]+$/g, ""));
		for (const part of word.split(/[()[\]{}*,;|=]+/)) add(part);
	}
	return names;
}

/**
 * The files a text names that the phone may read, by the name in the text. Relative names
 * start at `cwd`. A file in the `temp` folder, such as a screenshot, is readable only
 * because a session named it, so it is added to `mentioned`.
 */
export function findFiles(
	text: string,
	options: { cwd: string; home: string; folders: readonly string[]; temp: string; mentioned: Set<string> },
): Record<string, string> {
	const { cwd, home, folders, temp, mentioned } = options;
	const files: Record<string, string> = {};
	let count = 0;
	for (const name of possiblePaths(text)) {
		const file = name.startsWith("~/") ? path.join(home, name.slice(2)) : path.resolve(cwd, name);
		try {
			const real = realpathSync(file);
			if (isSecret(file) || isSecret(real) || !statSync(real).isFile()) continue;
			if (!folders.some((folder) => contains(folder, real))) {
				if (!contains(realpathSync(temp), real)) continue;
				mentioned.add(real);
			}
		} catch {
			continue;
		}
		files[name] = file;
		if (++count === maxLinks) break;
	}
	return files;
}

export interface FilePart {
	status: 200;
	/** `image` and `binary` come from the name and content; everything else is `text`. */
	kind: "text" | "image" | "binary";
	/** Media type of an image. */
	mime?: string;
	size: number;
	/** Modification time in milliseconds, to notice a change between parts. */
	modified: number;
	/** The bytes from the requested offset as base64; empty for a binary file. */
	data: string;
}

export type FileAnswer = FilePart | { status: 400 | 403 | 404 | 413; message: string };

/**
 * Read a part of a file inside one of the project folders, or of a file in `mentioned`;
 * see `readableFolders` and `findFiles`.
 */
export async function readFilePart(options: {
	file: unknown;
	offset?: unknown;
	projects: readonly string[];
	home: string;
	/** Real paths of files outside the projects that a session named. */
	mentioned?: ReadonlySet<string>;
}): Promise<FileAnswer> {
	const { file, offset = 0, home } = options;
	if (typeof file !== "string" || !path.isAbsolute(file) || file.includes("\0"))
		return { status: 400, message: "The file path is not valid." };
	if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0)
		return { status: 400, message: "The file position is not valid." };

	// Checked where the links lead, so a link can't reach outside a project.
	const real = await realpath(file).catch(() => undefined);
	const folders = readableFolders(options.projects, home);
	const mentioned = real !== undefined && options.mentioned?.has(real);
	if (!mentioned && !folders.some((folder) => contains(folder, real ?? path.resolve(file))))
		return { status: 403, message: "This file is outside your project folders." };
	if (isSecret(path.resolve(file)) || (real && isSecret(real)))
		return { status: 403, message: "This file may hold secrets, so it stays on your laptop." };
	if (!real) return { status: 404, message: "This file does not exist." };

	// Without O_NONBLOCK, opening a named pipe would wait for a writer.
	const handle = await open(real, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(() => undefined);
	if (!handle) return { status: 403, message: "The hub can't read this file." };
	try {
		const stat = await handle.stat();
		if (!stat.isFile()) return { status: 400, message: "This is not a file." };
		const { size, mtimeMs: modified } = stat;
		const mime = imageTypes[path.extname(real).toLowerCase()];
		if (mime && size > maxImageSize) return { status: 413, message: "This image is larger than 20 MB." };
		if (!mime) {
			const start = Buffer.alloc(8192);
			const { bytesRead } = await handle.read(start, 0, start.length, 0);
			// Text never has a zero byte. Git tells binary files apart in the same way.
			if (start.subarray(0, bytesRead).includes(0)) return { status: 200, kind: "binary", size, modified, data: "" };
		}
		const part = Buffer.alloc(Math.max(0, Math.min(partSize, size - offset)));
		const { bytesRead } = await handle.read(part, 0, part.length, offset);
		const data = part.subarray(0, bytesRead).toString("base64");
		return { status: 200, kind: mime ? "image" : "text", mime, size, modified, data };
	} finally {
		await handle.close();
	}
}

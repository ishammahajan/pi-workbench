#!/usr/bin/env node
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const checkout = fileURLToPath(new URL("../", import.meta.url));
const skillNames = ["design-solution", "review-work"];
/** Profile extension name and its source directory in the checkout. */
const extensionSources = {
	annotate: "extensions/annotate",
	// The patched pi-clm, imported with git subtree; see docs/decisions/009-bundled-clm.md.
	"pi-clm": "packages/pi-clm",
};
/** Development-only content left out of profile copies. */
const unpackedNames = new Set([".github", "__tests__", "node_modules"]);
const instructionNames = ["AGENTS.md", "APPEND_SYSTEM.md"];
export const claudeCodeCommit = "d5b5e04c314d3452d357174d16d10dda34daa2d2";
export const claudeCodePackage = `git:github.com/earendil-works/pi-claude-code@${claudeCodeCommit}`;
export const webAccessPackage = "npm:pi-web-access@0.48.0";

/** @param {unknown} entry @returns {string} */
function packageSource(entry) {
	if (typeof entry === "string") return entry;
	const source = /** @type {{ source?: unknown } | null} */ (entry)?.source;
	return typeof source === "string" ? source : "";
}

/** Earendil's provider from any git source form, at any ref. @param {string} source */
function isClaudeCode(source) {
	return /^(git:|https:\/\/)?github\.com\/earendil-works\/pi-claude-code(\.git)?($|@)/.test(source);
}

/** The replaced pi-claude-bridge provider (C23). @param {string} source */
function isClaudeBridge(source) {
	return source === "npm:pi-claude-bridge" || source.startsWith("npm:pi-claude-bridge@");
}

/** A pi-clm package entry from npm, git or a local path; Workbench bundles pi-clm instead.
 * @param {string} source
 */
function isClmPackage(source) {
	return (
		/^npm:@lolipopshock\/pi-clm($|@)/.test(source) ||
		/^(git:|https:\/\/)?github\.com\/lolipopshock\/pi-clm(\.git)?($|@)/.test(source) ||
		/(^|\/)pi-clm\/?$/.test(source)
	);
}

/** Remove pi-clm package entries so the bundled copy is the only one loaded.
 * @param {Record<string, unknown>} settings @returns {boolean} whether settings changed
 */
function removeClmPackages(settings) {
	if (!Array.isArray(settings.packages)) return false;
	const kept = settings.packages.filter((entry) => !isClmPackage(packageSource(entry)));
	if (kept.length === settings.packages.length) return false;
	settings.packages = kept;
	return true;
}

/** Remove pi-claude-bridge and add the Claude Code provider unless one is present.
 * @param {Record<string, unknown>} settings @returns {boolean} whether settings changed
 */
function ensureClaudeCode(settings) {
	const packages = Array.isArray(settings.packages) ? settings.packages : [];
	const kept = packages.filter((entry) => !isClaudeBridge(packageSource(entry)));
	const present = kept.some((entry) => isClaudeCode(packageSource(entry)));
	if (present && kept.length === packages.length && Array.isArray(settings.packages))
		return false;
	settings.packages = present ? kept : [...kept, claudeCodePackage];
	return true;
}

/** Add the web access package unless a version of it is present.
 * @param {Record<string, unknown>} settings @returns {boolean} whether settings changed
 */
function ensureWebAccess(settings) {
	const packages = Array.isArray(settings.packages) ? settings.packages : [];
	const present = packages.some((entry) =>
		/^npm:pi-web-access($|@)/.test(packageSource(entry)),
	);
	if (present) return false;
	settings.packages = [...packages, webAccessPackage];
	return true;
}

/** @param {string} root */
export function localProfile(root) {
	return path.join(root, ".pi-workbench", "agent");
}

/** @param {NodeJS.ProcessEnv} [env] */
export function globalDestination(env = process.env) {
	const configured = env.PI_CODING_AGENT_DIR;
	if (!configured) return path.join(homedir(), ".pi", "agent");
	return path.resolve(configured.replace(/^~(?=$|\/)/, homedir()));
}

/** Prepare the local trial profile. @param {string} root */
export function prepareProfile(root) {
	return refreshProfile(root, localProfile(root));
}

/** Refresh package-owned instructions, skills and extensions in a profile and add
 * missing defaults; retain login, settings, sessions and personal extensions.
 * @param {string} root @param {string} profile
 */
export function refreshProfile(root, profile) {
	fs.mkdirSync(profile, { recursive: true });
	for (const name of instructionNames) {
		fs.copyFileSync(
			path.join(root, "assets/global", name),
			path.join(profile, name),
		);
	}
	const settings = path.join(profile, "settings.json");
	if (!fs.existsSync(settings)) {
		const initial = JSON.parse(
			fs.readFileSync(path.join(root, "assets/global/settings.json"), "utf8"),
		);
		initial.skills = initial.skills.map(
			/** @param {string} pattern */ (pattern) =>
				pattern.replace(/^!~\//, `!${homedir()}/`),
		);
		ensureClaudeCode(initial);
		ensureWebAccess(initial);
		fs.writeFileSync(settings, `${JSON.stringify(initial, null, 2)}\n`);
	} else {
		try {
			const current = JSON.parse(fs.readFileSync(settings, "utf8"));
			if (
				current &&
				typeof current === "object" &&
				[
					ensureClaudeCode(current),
					ensureWebAccess(current),
					removeClmPackages(current),
				].some(Boolean)
			) {
				fs.writeFileSync(settings, `${JSON.stringify(current, null, 2)}\n`);
			}
		} catch {
			// Keep an unreadable settings file untouched; Pi surfaces the error.
		}
	}
	// The web access configuration is user-editable, so only an absent file is created.
	const webSearch = path.join(profile, "web-search.json");
	if (!fs.existsSync(webSearch))
		fs.copyFileSync(path.join(root, "assets/global/web-search.json"), webSearch);
	fs.mkdirSync(path.join(profile, "skills"), { recursive: true });
	for (const name of skillNames) {
		const destination = path.join(profile, "skills", name);
		fs.rmSync(destination, { recursive: true, force: true });
		fs.cpSync(path.join(root, "skills", name), destination, {
			recursive: true,
		});
	}
	// Package extensions share the profile's extensions/ directory with personal ones,
	// so profileExtensions() and an installed profile's discovery both load them.
	for (const [name, source] of Object.entries(extensionSources)) {
		const destination = path.join(profile, "extensions", name);
		fs.rmSync(destination, { recursive: true, force: true });
		fs.cpSync(path.join(root, source), destination, {
			recursive: true,
			filter: (from) => !unpackedNames.has(path.basename(from)),
		});
	}
	return profile;
}

/** Back up the whole old directory and replace it with the tested local profile.
 * Pi's managed installation (`bin/`, `install/`) is the harness, not profile
 * content, so it is carried over to keep the `pi` command working.
 * @param {string} root @param {string} destination
 */
export function installProfile(root, destination) {
	const target = path.resolve(destination);
	const source = localProfile(root);
	if (!fs.existsSync(source))
		throw new Error(`Missing local profile: ${source}`);
	fs.mkdirSync(path.dirname(target), { recursive: true });
	const backup = fs.existsSync(target)
		? `${target}.backup-${Date.now()}`
		: undefined;
	if (backup) fs.renameSync(target, backup);
	try {
		fs.cpSync(source, target, { recursive: true });
		if (backup && fs.existsSync(path.join(backup, "install", "managed-install.json"))) {
			for (const name of ["bin", "install"]) {
				const from = path.join(backup, name);
				// Keep relative links relative; resolved links would point into the backup.
				if (fs.existsSync(from))
					fs.cpSync(from, path.join(target, name), {
						recursive: true,
						verbatimSymlinks: true,
					});
			}
		}
		return { target, backup };
	} catch (error) {
		if (backup) {
			try {
				fs.rmSync(target, { recursive: true, force: true });
				fs.renameSync(backup, target);
			} catch (recoveryError) {
				throw new Error(
					`Install failed and restore failed. Your original profile remains at ${backup}`,
					{ cause: recoveryError },
				);
			}
		}
		throw error;
	}
}

/** @param {string[]} args */
function checkRunArguments(args) {
	const reserved = new Set([
		"--no-context-files",
		"-nc",
		"--extension",
		"-e",
		"--skill",
		"--prompt-template",
		"--theme",
		"--approve",
		"-a",
		"--system-prompt",
		"--append-system-prompt",
		"--session-dir",
	]);
	for (const argument of args) {
		if (argument === "--") break;
		if (reserved.has(argument.split("=")[0])) {
			throw new Error(
				`Workbench manages ${argument}; use ordinary Pi for a custom resource setup.`,
			);
		}
	}
}

/** Personal extensions in the profile, selected by Pi's discovery rule.
 * @param {string} profile @returns {string[]}
 */
export function profileExtensions(profile) {
	const directory = path.join(profile, "extensions");
	if (!fs.existsSync(directory)) return [];
	return fs
		.readdirSync(directory, { withFileTypes: true })
		.flatMap((entry) => {
			const entryPath = path.join(directory, entry.name);
			if (entry.isFile() && /\.(ts|js)$/.test(entry.name)) return [entryPath];
			if (
				entry.isDirectory() &&
				["index.ts", "index.js"].some((name) =>
					fs.existsSync(path.join(entryPath, name)),
				)
			)
				return [entryPath];
			return [];
		})
		.sort();
}

/** @param {string} profile @param {string[]} args @param {NodeJS.ProcessEnv} [env] */
export function launchOptions(profile, args, env = process.env) {
	checkRunArguments(args);
	/** @type {NodeJS.ProcessEnv} */
	const childEnv = { ...env, PI_CODING_AGENT_DIR: profile };
	for (const key of [
		"PI_CODING_AGENT_SESSION_DIR",
		"PI_SESSION_ID",
		"PI_SESSION_FILE",
		"PI_PROVIDER",
		"PI_MODEL",
		"PI_REASONING_LEVEL",
	]) {
		delete childEnv[key];
	}
	return {
		args: [
			"--no-approve",
			"--no-extensions",
			"--no-skills",
			"--no-prompt-templates",
			"--no-themes",
			"--extension",
			claudeCodePackage,
			"--extension",
			webAccessPackage,
			...profileExtensions(profile).flatMap((extension) => [
				"--extension",
				extension,
			]),
			...skillNames.flatMap((name) => [
				"--skill",
				path.join(profile, "skills", name),
			]),
			...args,
		],
		env: childEnv,
	};
}

async function main() {
	const [command = "run", ...rest] = process.argv.slice(2);
	if (command === "--help" || command === "-h") {
		console.log(
			"Usage: node scripts/pi-workbench.mjs [run [-- PI_ARGS...] | update | install]\n\nDefault: prepare .pi-workbench/agent and run Pi there.\nUpdate: refresh Workbench resources in PI_CODING_AGENT_DIR or ~/.pi/agent in place.\nInstall: confirm a whole-profile replacement of PI_CODING_AGENT_DIR or ~/.pi/agent.",
		);
		return;
	}
	if (command === "run") {
		const args = rest[0] === "--" ? rest.slice(1) : rest;
		checkRunArguments(args);
		const profile = prepareProfile(checkout);
		const options = launchOptions(profile, args, process.env);
		console.error(`Workbench profile: ${profile}`);
		const result = spawnSync("pi", options.args, {
			env: options.env,
			stdio: "inherit",
		});
		if (result.error) throw result.error;
		if (result.signal) process.kill(process.pid, result.signal);
		else process.exitCode = result.status ?? 1;
		return;
	}
	if (command === "update" && !rest.length) {
		const target = globalDestination();
		if (!fs.existsSync(path.join(target, "settings.json")))
			throw new Error(`No Pi profile at ${target}; use install for first adoption.`);
		refreshProfile(checkout, target);
		console.log(
			`Updated: ${target}\nRefreshed AGENTS.md, APPEND_SYSTEM.md, Workbench skills and extensions; added missing default packages and web-search.json.\nSessions, login, other settings and personal extensions are unchanged. Restart or /reload running Pi sessions.`,
		);
		return;
	}
	if (command !== "install" || rest.length)
		throw new Error("Use run, update, install, or --help.");
	const target = globalDestination();
	const source = localProfile(checkout);
	if (!fs.existsSync(source))
		throw new Error(`Missing local profile: ${source}`);
	console.log(
		`Source: ${source}\nDestination: ${target}\nThe entire destination will be backed up and replaced, including credentials and sessions.\nPi's own installation in bin/ and install/, if present, is copied into the new profile.\nClose all Pi sessions using either profile before continuing.`,
	);
	if (!process.stdin.isTTY || !process.stdout.isTTY)
		throw new Error(
			"Installation requires interactive confirmation in a terminal.",
		);
	const terminal = createInterface({
		input: process.stdin,
		output: process.stdout,
	});
	let answer;
	try {
		answer = await terminal.question('Type "replace" to install: ');
	} finally {
		terminal.close();
	}
	if (answer !== "replace") {
		console.log("Installation cancelled. Destination unchanged.");
		return;
	}
	const result = installProfile(checkout, target);
	console.log(
		`Installed: ${result.target}\nBackup: ${result.backup ?? "none (new destination)"}`,
	);
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	main().catch((error) => {
		console.error(`pi-workbench: ${error.message}`);
		process.exitCode = 1;
	});
}

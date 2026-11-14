#!/usr/bin/env node
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const checkout = fileURLToPath(new URL("../", import.meta.url));
const skillNames = ["design-solution", "review-work"];
const instructionNames = ["AGENTS.md", "APPEND_SYSTEM.md"];
export const clmPackage = "npm:@lolipopshock/pi-clm@1.0.0";
export const claudeBridgePackage = "npm:pi-claude-bridge@0.12.0";
const claudeBridgePrefix = "npm:pi-claude-bridge";

/** @param {unknown} packages */
function hasClaudeBridge(packages) {
	return (
		Array.isArray(packages) &&
		packages.some((entry) =>
			typeof entry === "string"
				? entry === claudeBridgePackage || entry.startsWith(`${claudeBridgePrefix}@`) || entry === claudeBridgePrefix
				: entry?.source === claudeBridgePackage ||
					typeof entry?.source === "string" &&
					(entry.source === claudeBridgePrefix ||
						entry.source.startsWith(`${claudeBridgePrefix}@`)),
		)
	);
}

/** @param {Record<string, unknown>} settings @returns {boolean} */
function ensureClaudeBridge(settings) {
	if (hasClaudeBridge(settings.packages)) return false;
	if (Array.isArray(settings.packages)) settings.packages.push(claudeBridgePackage);
	else settings.packages = [claudeBridgePackage];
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

/** Refresh package-owned instructions and skills; retain login, settings and sessions.
 * @param {string} root
 */
export function prepareProfile(root) {
	const profile = localProfile(root);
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
		ensureClaudeBridge(initial);
		fs.writeFileSync(settings, `${JSON.stringify(initial, null, 2)}\n`);
	} else {
		try {
			const current = JSON.parse(fs.readFileSync(settings, "utf8"));
			if (current && typeof current === "object" && ensureClaudeBridge(current)) {
				fs.writeFileSync(settings, `${JSON.stringify(current, null, 2)}\n`);
			}
		} catch {
			// Keep an unreadable settings file untouched; Pi surfaces the error.
		}
	}
	fs.mkdirSync(path.join(profile, "skills"), { recursive: true });
	for (const name of skillNames) {
		const destination = path.join(profile, "skills", name);
		fs.rmSync(destination, { recursive: true, force: true });
		fs.cpSync(path.join(root, "skills", name), destination, {
			recursive: true,
		});
	}
	return profile;
}

/** Back up the whole old directory and replace it with the tested local profile.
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

/** @param {string} profile @param {string[]} args @param {NodeJS.ProcessEnv} [env]
 * @param {{ clm?: boolean }} [options]
 */
export function launchOptions(profile, args, env = process.env, options = {}) {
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
			claudeBridgePackage,
			...(options.clm ? ["--extension", clmPackage] : []),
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
			"Usage: node scripts/pi-workbench.mjs [run [-- PI_ARGS...] | clm [-- PI_ARGS...] | install]\n\nDefault: prepare .pi-workbench/agent and run Pi there.\nCLM: trial the pinned context-management extension in the local profile.\nInstall: confirm a whole-profile replacement of PI_CODING_AGENT_DIR or ~/.pi/agent.",
		);
		return;
	}
	if (command === "run" || command === "clm") {
		const args = rest[0] === "--" ? rest.slice(1) : rest;
		checkRunArguments(args);
		const profile = prepareProfile(checkout);
		const options = launchOptions(profile, args, process.env, {
			clm: command === "clm",
		});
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
	if (command !== "install" || rest.length)
		throw new Error("Use run, clm, install, or --help.");
	const target = globalDestination();
	const source = localProfile(checkout);
	if (!fs.existsSync(source))
		throw new Error(`Missing local profile: ${source}`);
	console.log(
		`Source: ${source}\nDestination: ${target}\nThe entire destination will be backed up and replaced, including credentials and sessions.\nClose all Pi sessions using either profile before continuing.`,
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

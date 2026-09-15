#!/usr/bin/env node
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const checkout = fileURLToPath(new URL("../", import.meta.url));
const skillNames = ["design-solution", "review-work"];
const instructionNames = ["AGENTS.md", "APPEND_SYSTEM.md"];

/** @param {string} root */
export function localProfile(root) {
	return path.join(root, ".pi-workbench", "agent");
}

/** @param {string} entry */
function stat(entry) {
	return fs.lstatSync(entry, { throwIfNoEntry: false });
}

/** @param {string} entry */
function assertDirectory(entry) {
	const info = stat(entry);
	if (!info?.isDirectory() || info.isSymbolicLink()) {
		throw new Error(`Expected a real directory: ${entry}`);
	}
}

/** Reject links and special files before copying or refreshing a profile.
 * @param {string} directory
 */
function assertRegularTree(directory) {
	assertDirectory(directory);
	for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
		const location = path.join(directory, entry.name);
		if (entry.isDirectory()) assertRegularTree(location);
		else if (!entry.isFile())
			throw new Error(`Expected a regular file: ${location}`);
	}
}

/** @param {string} directory */
function validateProfile(directory) {
	assertRegularTree(directory);
	for (const name of [
		...instructionNames,
		...skillNames.map((name) => `skills/${name}/SKILL.md`),
	]) {
		if (!fs.readFileSync(path.join(directory, name), "utf8").trim()) {
			throw new Error(`Required profile file is empty: ${name}`);
		}
	}
	if (stat(path.join(directory, "AGENTS.override.md"))) {
		throw new Error(
			"Remove AGENTS.override.md so the required AGENTS.md is loaded.",
		);
	}
	const settings = JSON.parse(
		fs.readFileSync(path.join(directory, "settings.json"), "utf8"),
	);
	if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
		throw new Error("Profile settings.json must contain a JSON object.");
	}
}

/** Refresh package-owned instructions and skills; retain login, settings and sessions.
 * @param {string} root
 */
export function prepareProfile(root) {
	const container = path.dirname(localProfile(root));
	if (stat(container)) assertDirectory(container);
	else fs.mkdirSync(container, { mode: 0o700 });
	const profile = localProfile(root);
	if (stat(profile)) assertRegularTree(profile);
	else fs.mkdirSync(profile, { mode: 0o700 });
	for (const name of instructionNames) {
		fs.copyFileSync(
			path.join(root, "assets/global", name),
			path.join(profile, name),
		);
	}
	const settings = path.join(profile, "settings.json");
	if (!stat(settings)) {
		const initial = JSON.parse(
			fs.readFileSync(path.join(root, "assets/global/settings.json"), "utf8"),
		);
		// Pi's glob exclusions do not expand ~. Anchor them before copying the profile.
		initial.skills = initial.skills.map(
			/** @param {string} pattern */ (pattern) =>
				pattern.replace(/^!~\//, `!${homedir().replaceAll("\\", "/")}/`),
		);
		fs.writeFileSync(settings, `${JSON.stringify(initial, null, 2)}\n`, {
			mode: 0o600,
		});
	}
	fs.mkdirSync(path.join(profile, "skills"), { recursive: true });
	for (const name of skillNames) {
		const destination = path.join(profile, "skills", name);
		fs.rmSync(destination, { recursive: true, force: true });
		fs.cpSync(path.join(root, "skills", name), destination, {
			recursive: true,
		});
	}
	validateProfile(profile);
	return profile;
}

/** Resolve existing ancestors too, so path aliases cannot bypass overlap checks.
 * @param {string} entry
 * @returns {string}
 */
function canonicalPath(entry) {
	if (stat(entry)) return fs.realpathSync(entry);
	return path.join(canonicalPath(path.dirname(entry)), path.basename(entry));
}

/** @param {string} child @param {string} parent */
function isWithin(child, parent) {
	const relative = path.relative(parent, child);
	return (
		relative === "" ||
		(!relative.startsWith(`..${path.sep}`) &&
			relative !== ".." &&
			!path.isAbsolute(relative))
	);
}

/** @param {NodeJS.ProcessEnv} [env] */
export function globalDestination(env = process.env) {
	const configured = env.PI_CODING_AGENT_DIR;
	if (!configured) return path.join(homedir(), ".pi", "agent");
	return path.resolve(configured.replace(/^~(?=$|\/)/, homedir()));
}

/** Validate before prompting and again immediately before installation.
 * @param {string} root @param {string} destination
 */
export function checkDestination(root, destination) {
	const absolute = path.resolve(destination);
	if (stat(absolute)) assertDirectory(absolute);
	const target = canonicalPath(absolute);
	const sourceRoot = canonicalPath(root);
	if (
		isWithin(sourceRoot, target) ||
		isWithin(target, sourceRoot) ||
		isWithin(canonicalPath(homedir()), target)
	) {
		throw new Error(
			"Installation destination must be outside the checkout and must not contain your home directory.",
		);
	}
	return target;
}

/** Promote a snapshot of the tested profile, retaining the complete old directory.
 * @param {string} root @param {string} destination
 */
export function installProfile(root, destination) {
	const target = checkDestination(root, destination);
	const source = localProfile(root);
	assertDirectory(path.dirname(source));
	validateProfile(source);
	fs.mkdirSync(path.dirname(target), { recursive: true });
	const staging = fs.mkdtempSync(
		path.join(path.dirname(target), ".pi-workbench-stage-"),
	);
	const stagedProfile = path.join(staging, "agent");
	const backup = `${target}.backup-${Date.now()}-${randomUUID()}`;
	let backedUp = false;
	try {
		fs.cpSync(source, stagedProfile, {
			recursive: true,
			preserveTimestamps: true,
		});
		validateProfile(stagedProfile);
		if (stat(target)) {
			fs.renameSync(target, backup);
			backedUp = true;
		}
		try {
			fs.renameSync(stagedProfile, target);
		} catch (error) {
			if (backedUp) {
				try {
					fs.renameSync(backup, target);
				} catch (recoveryError) {
					throw new AggregateError(
						[error, recoveryError],
						`Restore failed. Your original profile remains at ${backup}`,
					);
				}
			}
			throw error;
		}
		return { target, backup: backedUp ? backup : undefined };
	} finally {
		fs.rmSync(staging, { recursive: true, force: true });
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
			"Usage: node scripts/pi-workbench.mjs [run [-- PI_ARGS...] | install]\n\nDefault: prepare .pi-workbench/agent and run Pi there.\nInstall: confirm a whole-profile replacement of PI_CODING_AGENT_DIR or ~/.pi/agent.\nClose Pi sessions using either profile before installing. Existing profiles are backed up.",
		);
		return;
	}
	if (command === "run") {
		const args = rest[0] === "--" ? rest.slice(1) : rest;
		checkRunArguments(args);
		const profile = prepareProfile(checkout);
		const options = launchOptions(profile, args);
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
		throw new Error("Use run, install, or --help.");
	const target = checkDestination(checkout, globalDestination());
	validateProfile(localProfile(checkout));
	console.log(
		`Source: ${localProfile(checkout)}\nDestination: ${target}\nThe entire destination will be backed up and replaced, including credentials and sessions.\nClose all Pi sessions using either profile before continuing.`,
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

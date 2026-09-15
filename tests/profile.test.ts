import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir, homedir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test, { type TestContext } from "node:test";
import {
	checkDestination,
	globalDestination,
	installProfile,
	launchOptions,
	localProfile,
	prepareProfile,
} from "../scripts/pi-workbench.mjs";

const checkout = fileURLToPath(new URL("../", import.meta.url));

function fixture(t: TestContext) {
	const directory = fs.mkdtempSync(path.join(tmpdir(), "pi-workbench-test-"));
	t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
	const root = path.join(directory, "checkout with spaces");
	fs.mkdirSync(root);
	for (const name of ["assets", "skills", "scripts"]) {
		fs.cpSync(path.join(checkout, name), path.join(root, name), {
			recursive: true,
		});
	}
	const target = path.join(directory, "old agent");
	fs.mkdirSync(target);
	fs.writeFileSync(
		path.join(target, "settings.json"),
		'{"packages":["old-harness"]}',
	);
	fs.writeFileSync(path.join(target, "auth.json"), "old credentials fixture");
	return { root, target, directory };
}

function read(directory: string, name: string) {
	return fs.readFileSync(path.join(directory, name), "utf8");
}

test("repeat preparation refreshes required assets and retains local profile data", (t) => {
	const { root, target } = fixture(t);
	const profile = prepareProfile(root);
	assert.deepEqual(JSON.parse(read(profile, "settings.json")).skills, [
		`!${homedir()}/.agents/skills/**`,
	]);
	fs.writeFileSync(
		path.join(profile, "auth.json"),
		"local credentials fixture",
	);
	fs.writeFileSync(
		path.join(profile, "settings.json"),
		'{"defaultModel":"chosen-model"}',
	);
	fs.mkdirSync(path.join(profile, "sessions"));
	fs.writeFileSync(
		path.join(profile, "sessions", "trial.jsonl"),
		"trial session fixture",
	);
	fs.writeFileSync(path.join(profile, "AGENTS.md"), "outdated");
	assert.equal(prepareProfile(root), profile);
	assert.equal(
		read(profile, "AGENTS.md"),
		read(root, "assets/global/AGENTS.md"),
	);
	assert.equal(
		read(profile, "APPEND_SYSTEM.md"),
		read(root, "assets/global/APPEND_SYSTEM.md"),
	);
	assert.equal(read(profile, "auth.json"), "local credentials fixture");
	assert.equal(read(profile, "sessions/trial.jsonl"), "trial session fixture");
	assert.equal(
		JSON.parse(read(profile, "settings.json")).defaultModel,
		"chosen-model",
	);
	assert.equal(read(target, "auth.json"), "old credentials fixture");
	assert.equal(fs.statSync(profile).mode & 0o777, 0o700);
});

test("installation promotes the tested snapshot and backs up the entire old profile", (t) => {
	const { root, target } = fixture(t);
	const profile = prepareProfile(root);
	fs.mkdirSync(path.join(target, "extensions"));
	fs.writeFileSync(path.join(target, "extensions", "old.js"), "old extension");
	fs.writeFileSync(path.join(profile, "auth.json"), "trial login fixture");
	fs.writeFileSync(
		path.join(root, "assets/global/AGENTS.md"),
		"untried source revision",
	);
	const result = installProfile(root, target);
	assert.ok(result.backup);
	assert.equal(read(result.backup, "auth.json"), "old credentials fixture");
	assert.equal(read(result.backup, "extensions/old.js"), "old extension");
	assert.equal(read(target, "AGENTS.md"), read(profile, "AGENTS.md"));
	assert.equal(read(target, "auth.json"), "trial login fixture");
	assert.ok(!fs.existsSync(path.join(target, "extensions")));
	assert.ok(!read(target, "settings.json").includes("old-harness"));
	assert.ok(fs.existsSync(profile));
	const second = installProfile(root, target);
	assert.ok(second.backup && second.backup !== result.backup);
	assert.ok(fs.existsSync(result.backup));
});

test("installation into a new directory needs no backup", (t) => {
	const { root, directory } = fixture(t);
	prepareProfile(root);
	const target = path.join(directory, "new-parent", "agent");
	assert.equal(installProfile(root, target).backup, undefined);
	assert.ok(fs.existsSync(path.join(target, "APPEND_SYSTEM.md")));
});

test("copy failure leaves the old profile intact; activation failure restores it", (t) => {
	const { root, target, directory } = fixture(t);
	prepareProfile(root);
	const copy = t.mock.method(fs, "cpSync", () => {
		throw new Error("copy failure");
	});
	assert.throws(() => installProfile(root, target), /copy failure/);
	copy.mock.restore();
	assert.equal(read(target, "auth.json"), "old credentials fixture");
	const rename = fs.renameSync;
	t.mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => {
		if (String(from).includes(".pi-workbench-stage-"))
			throw new Error("activation failure");
		return rename(from, to);
	});
	assert.throws(() => installProfile(root, target), /activation failure/);
	assert.equal(read(target, "auth.json"), "old credentials fixture");
	assert.ok(
		!fs
			.readdirSync(directory)
			.some((name) => name.includes("stage-") || name.includes("backup-")),
	);
});

test("failed recovery retains the original backup and reports its path", (t) => {
	const { root, target, directory } = fixture(t);
	prepareProfile(root);
	const rename = fs.renameSync;
	t.mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => {
		if (String(from) !== target) throw new Error("rename failure");
		return rename(from, to);
	});
	assert.throws(
		() => installProfile(root, target),
		/original profile remains at/,
	);
	const backup = fs
		.readdirSync(directory)
		.find((name) => name.startsWith("old agent.backup-"));
	assert.ok(backup);
	assert.equal(
		read(path.join(directory, backup), "auth.json"),
		"old credentials fixture",
	);
});

test("preflight rejects missing policy, overlapping destinations, and symlinked profiles", (t) => {
	const { root, target, directory } = fixture(t);
	const profile = prepareProfile(root);
	for (const unsafe of [
		root,
		directory,
		profile,
		path.join(root, "other"),
		homedir(),
		path.parse(root).root,
	]) {
		assert.throws(() => checkDestination(root, unsafe));
	}
	fs.symlinkSync(target, path.join(directory, "target-link"));
	assert.throws(
		() => checkDestination(root, path.join(directory, "target-link")),
		/real directory/,
	);
	fs.symlinkSync(root, path.join(directory, "checkout-link"));
	assert.throws(() =>
		checkDestination(root, path.join(directory, "checkout-link", "nested")),
	);
	fs.symlinkSync(
		path.join(target, "auth.json"),
		path.join(profile, "linked-auth"),
	);
	assert.throws(() => prepareProfile(root), /regular file/);
	assert.throws(() => installProfile(root, target), /regular file/);
	fs.unlinkSync(path.join(profile, "linked-auth"));
	fs.writeFileSync(path.join(profile, "AGENTS.override.md"), "override");
	assert.throws(() => installProfile(root, target), /AGENTS.override/);
	fs.unlinkSync(path.join(profile, "AGENTS.override.md"));
	const settings = read(profile, "settings.json");
	fs.writeFileSync(path.join(profile, "settings.json"), "{");
	assert.throws(() => installProfile(root, target), SyntaxError);
	fs.writeFileSync(path.join(profile, "settings.json"), settings);
	fs.unlinkSync(path.join(profile, "APPEND_SYSTEM.md"));
	assert.throws(() => installProfile(root, target));
	assert.equal(read(target, "auth.json"), "old credentials fixture");
	prepareProfile(root);
	const container = path.dirname(profile);
	const redirected = path.join(directory, "redirected-profile");
	fs.renameSync(container, redirected);
	fs.symlinkSync(redirected, container);
	assert.throws(() => installProfile(root, target), /real directory/);
});

test("launch options isolate discovery and inherited session paths while preserving credentials in the environment", () => {
	const env = {
		PI_CODING_AGENT_DIR: "/old",
		PI_CODING_AGENT_SESSION_DIR: "/old/sessions",
		PI_SESSION_FILE: "/old/session",
		ANTHROPIC_API_KEY: "fixture-key",
	};
	const result = launchOptions(
		"/trial",
		["--model", "chosen", "hello world"],
		env,
	);
	assert.equal(result.env.PI_CODING_AGENT_DIR, "/trial");
	assert.equal(result.env.PI_CODING_AGENT_SESSION_DIR, undefined);
	assert.equal(result.env.PI_SESSION_FILE, undefined);
	assert.equal(result.env.ANTHROPIC_API_KEY, "fixture-key");
	assert.equal(env.PI_CODING_AGENT_DIR, "/old");
	for (const flag of [
		"--no-approve",
		"--no-extensions",
		"--no-skills",
		"--no-prompt-templates",
		"--no-themes",
	])
		assert.ok(result.args.includes(flag));
	assert.deepEqual(result.args.slice(-3), ["--model", "chosen", "hello world"]);
	for (const flag of [
		"--no-context-files",
		"-nc",
		"-e",
		"--skill",
		"--approve",
		"--append-system-prompt",
		"--session-dir",
	]) {
		assert.throws(
			() => launchOptions("/trial", [flag, "value"]),
			/Workbench manages/,
		);
	}
	assert.doesNotThrow(() =>
		launchOptions("/trial", ["--", "--no-context-files"]),
	);
	assert.equal(
		globalDestination({ PI_CODING_AGENT_DIR: "~/custom-pi" }),
		path.join(homedir(), "custom-pi"),
	);
	assert.equal(globalDestination({}), path.join(homedir(), ".pi", "agent"));
});

test("Pi natively loads both files and only Workbench skills in trial and installed profiles", (t) => {
	const { root, target, directory } = fixture(t);
	const home = path.join(directory, "home");
	// The child uses a disposable HOME; seed its absolute shared-skill exclusion.
	const settings = JSON.parse(read(root, "assets/global/settings.json"));
	settings.skills = [`!${home}/.agents/skills/**`];
	fs.writeFileSync(
		path.join(root, "assets/global/settings.json"),
		JSON.stringify(settings),
	);
	const profile = prepareProfile(root);
	const cwd = path.join(directory, "project");
	fs.mkdirSync(path.join(home, ".agents/skills/conflict"), { recursive: true });
	fs.writeFileSync(
		path.join(home, ".agents/skills/conflict/SKILL.md"),
		"---\nname: conflict\ndescription: External skill fixture\n---\nConflict\n",
	);
	fs.mkdirSync(path.join(cwd, ".pi/extensions"), { recursive: true });
	fs.writeFileSync(
		path.join(cwd, ".pi/extensions/conflict.js"),
		'throw new Error("project extension loaded");',
	);
	fs.writeFileSync(
		path.join(cwd, ".pi/APPEND_SYSTEM.md"),
		"CONFLICTING PROJECT POLICY",
	);
	fs.writeFileSync(path.join(cwd, "AGENTS.md"), "Project guidance fixture");
	installProfile(root, target);
	const sdk = pathToFileURL(
		path.join(
			checkout,
			"node_modules/@earendil-works/pi-coding-agent/dist/index.js",
		),
	).href;
	const script = `
		import { DefaultResourceLoader, SettingsManager } from ${JSON.stringify(sdk)};
		const profile = process.env.PI_CODING_AGENT_DIR;
		const settingsManager = SettingsManager.create(process.cwd(), profile, { projectTrusted: false });
		const trial = process.env.TRIAL === "1";
		const loader = new DefaultResourceLoader({
			cwd: process.cwd(), agentDir: profile, settingsManager,
			noExtensions: trial, noSkills: trial, noPromptTemplates: trial, noThemes: trial,
			additionalSkillPaths: trial ? [profile + "/skills/design-solution", profile + "/skills/review-work"] : [],
		});
		await loader.reload();
		console.log(JSON.stringify({
			agents: loader.getAgentsFiles().agentsFiles,
			append: loader.getAppendSystemPrompt(),
			skills: loader.getSkills().skills.map(s => s.name).sort(),
			extensions: loader.getExtensions().extensions.length,
			errors: loader.getExtensions().errors,
		}));
	`;
	for (const trial of [true, false]) {
		const result = spawnSync(
			process.execPath,
			["--input-type=module", "-e", script],
			{
				cwd,
				encoding: "utf8",
				timeout: 30_000,
				env: {
					...process.env,
					HOME: home,
					PI_CODING_AGENT_DIR: trial ? profile : target,
					PI_OFFLINE: "1",
					TRIAL: trial ? "1" : "0",
				},
			},
		);
		assert.equal(result.status, 0, result.stderr);
		const loaded = JSON.parse(result.stdout);
		assert.deepEqual(
			loaded.skills,
			["design-solution", "review-work"],
			trial ? "trial skills" : "installed skills",
		);
		assert.equal(loaded.extensions, 0);
		assert.deepEqual(loaded.errors, []);
		assert.deepEqual(loaded.append, [read(profile, "APPEND_SYSTEM.md")]);
		assert.ok(
			loaded.agents.some(
				(entry: { content: string }) =>
					entry.content === read(profile, "AGENTS.md"),
			),
		);
		assert.ok(
			loaded.agents.some(
				(entry: { content: string }) =>
					entry.content === "Project guidance fixture",
			),
		);
	}
});

test("CLI defaults to local run, forwards Pi arguments and exit codes, and requires terminal confirmation", (t) => {
	const { root, target, directory } = fixture(t);
	const bin = path.join(directory, "bin");
	fs.mkdirSync(bin);
	fs.writeFileSync(
		path.join(bin, "pi"),
		`#!${process.execPath}\nconsole.log(JSON.stringify({args:process.argv.slice(2),profile:process.env.PI_CODING_AGENT_DIR,cwd:process.cwd()}));process.exit(7);\n`,
		{ mode: 0o755 },
	);
	const script = path.join(root, "scripts/pi-workbench.mjs");
	const options = {
		cwd: directory,
		encoding: "utf8" as const,
		env: {
			...process.env,
			PATH: `${bin}${path.delimiter}${process.env.PATH}`,
			PI_CODING_AGENT_DIR: target,
		},
	};
	const first = spawnSync(process.execPath, [script], options);
	assert.equal(first.status, 7, first.stderr);
	assert.equal(JSON.parse(first.stdout).profile, localProfile(root));
	assert.equal(JSON.parse(first.stdout).cwd, directory);
	const second = spawnSync(
		process.execPath,
		[script, "run", "--", "--model", "chosen", "a prompt with spaces"],
		options,
	);
	assert.deepEqual(JSON.parse(second.stdout).args.slice(-3), [
		"--model",
		"chosen",
		"a prompt with spaces",
	]);
	const install = spawnSync(process.execPath, [script, "install"], {
		...options,
		input: "replace\n",
	});
	assert.equal(install.status, 1);
	assert.match(install.stderr, /interactive confirmation/);
	assert.equal(read(target, "auth.json"), "old credentials fixture");
	const badArgs = spawnSync(
		process.execPath,
		[script, "install", "--yes"],
		options,
	);
	assert.equal(badArgs.status, 1);
});

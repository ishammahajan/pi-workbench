import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir, homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test, { type TestContext } from "node:test";
import {
	claudeBridgePackage,
	clmPackage,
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
	const root = path.join(directory, "checkout");
	fs.mkdirSync(root);
	for (const name of ["assets", "skills"]) {
		fs.cpSync(path.join(checkout, name), path.join(root, name), {
			recursive: true,
		});
	}
	const target = path.join(directory, "old-agent");
	fs.mkdirSync(target);
	fs.writeFileSync(path.join(target, "auth.json"), "old credentials fixture");
	return { root, target, directory };
}

function read(directory: string, name: string) {
	return fs.readFileSync(path.join(directory, name), "utf8");
}

test("preparation refreshes required assets and retains local profile data", (t) => {
	const { root } = fixture(t);
	const profile = prepareProfile(root);
	const fresh = JSON.parse(read(profile, "settings.json"));
	assert.deepEqual(fresh.skills, [`!${homedir()}/.agents/skills/**`]);
	assert.deepEqual(fresh.packages, [claudeBridgePackage]);
	fs.writeFileSync(profile + "/auth.json", "local credentials fixture");
	fs.writeFileSync(
		profile + "/settings.json",
		'{"defaultModel":"chosen-model"}',
	);
	fs.writeFileSync(profile + "/AGENTS.md", "outdated");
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
	const updated = JSON.parse(read(profile, "settings.json"));
	assert.equal(updated.defaultModel, "chosen-model");
	assert.deepEqual(updated.packages, [claudeBridgePackage]);
});

test("installation backs up the old profile and needs no backup for a new directory", (t) => {
	const { root, target, directory } = fixture(t);
	const profile = prepareProfile(root);
	fs.writeFileSync(path.join(profile, "auth.json"), "trial login fixture");
	const result = installProfile(root, target);
	assert.ok(result.backup);
	assert.equal(read(result.backup, "auth.json"), "old credentials fixture");
	assert.equal(read(target, "AGENTS.md"), read(profile, "AGENTS.md"));
	assert.equal(read(target, "auth.json"), "trial login fixture");
	const fresh = path.join(directory, "new-parent", "agent");
	assert.equal(installProfile(root, fresh).backup, undefined);
	assert.ok(fs.existsSync(path.join(fresh, "APPEND_SYSTEM.md")));
});

test("launch options isolate the trial profile while preserving credentials", () => {
	const env = {
		PI_CODING_AGENT_DIR: "/old",
		PI_CODING_AGENT_SESSION_DIR: "/old/sessions",
		PI_SESSION_FILE: "/old/session",
		ANTHROPIC_API_KEY: "fixture-key",
	};
	const result = launchOptions("/trial", ["--model", "chosen", "hello"], env);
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
	assert.deepEqual(result.args.slice(-3), ["--model", "chosen", "hello"]);
	assert.throws(() => launchOptions("/trial", ["--skill", "extra"]));
	assert.doesNotThrow(() => launchOptions("/trial", ["--", "--skill"]));
	assert.equal(
		globalDestination({ PI_CODING_AGENT_DIR: "~/custom-pi" }),
		path.join(homedir(), "custom-pi"),
	);
	assert.equal(globalDestination({}), path.join(homedir(), ".pi", "agent"));
	assert.equal(localProfile("/root"), "/root/.pi-workbench/agent");
	const bridgeIndex = result.args.indexOf("--extension");
	assert.equal(result.args[bridgeIndex + 1], claudeBridgePackage);
});

test("CLM launch keeps the default bridge and adds the pinned package", () => {
	const manifest = JSON.parse(read(checkout, "package.json"));
	assert.equal(
		clmPackage,
		`npm:@lolipopshock/pi-clm@${manifest.devDependencies["@lolipopshock/pi-clm"]}`,
	);
	assert.equal(
		claudeBridgePackage,
		`npm:pi-claude-bridge@${manifest.devDependencies["pi-claude-bridge"]}`,
	);
	const result = launchOptions("/trial", ["--continue"], {}, { clm: true });
	assert.ok(result.args.includes("--no-extensions"));
	const selections = result.args.flatMap((arg, index) =>
		arg === "--extension" ? [result.args[index + 1]] : [],
	);
	assert.deepEqual(selections, [claudeBridgePackage, clmPackage]);
	assert.equal(result.args.at(-1), "--continue");
	assert.equal(result.env.PI_CODING_AGENT_DIR, "/trial");
	assert.throws(() =>
		launchOptions("/trial", ["-e", "other"], {}, { clm: true }),
	);
});

test("launch loads personal extensions from the profile", (t) => {
	const { directory } = fixture(t);
	const profile = path.join(directory, "agent");
	const extensions = path.join(profile, "extensions");
	fs.mkdirSync(path.join(extensions, "multi"), { recursive: true });
	fs.mkdirSync(path.join(extensions, "empty"));
	fs.writeFileSync(path.join(extensions, "multi", "index.ts"), "");
	fs.writeFileSync(path.join(extensions, "single.ts"), "");
	fs.writeFileSync(path.join(extensions, "notes.md"), "");
	const result = launchOptions(profile, [], {}, { clm: true });
	const selections = result.args.flatMap((arg, index) =>
		arg === "--extension" ? [result.args[index + 1]] : [],
	);
	assert.deepEqual(selections, [
		claudeBridgePackage,
		clmPackage,
		path.join(extensions, "multi"),
		path.join(extensions, "single.ts"),
	]);
	assert.ok(result.args.includes("--no-extensions"));
});

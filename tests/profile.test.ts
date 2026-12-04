import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir, homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test, { type TestContext } from "node:test";
import {
	claudeCodeCommit,
	claudeCodePackage,
	globalDestination,
	installProfile,
	launchOptions,
	localProfile,
	prepareProfile,
	refreshProfile,
	webAccessPackage,
} from "../scripts/pi-workbench.mjs";

const checkout = fileURLToPath(new URL("../", import.meta.url));

function fixture(t: TestContext) {
	const directory = fs.mkdtempSync(path.join(tmpdir(), "pi-workbench-test-"));
	t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
	const root = path.join(directory, "checkout");
	fs.mkdirSync(root);
	for (const name of ["assets", "extensions", "packages", "skills"]) {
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
	assert.deepEqual(fresh.packages, [claudeCodePackage, webAccessPackage]);
	assert.equal(
		read(profile, "web-search.json"),
		read(root, "assets/global/web-search.json"),
	);
	fs.writeFileSync(profile + "/web-search.json", '{"exaApiKey":"chosen"}');
	fs.writeFileSync(profile + "/auth.json", "local credentials fixture");
	fs.writeFileSync(
		profile + "/settings.json",
		JSON.stringify({
			defaultModel: "chosen-model",
			// Separately installed pi-clm entries would duplicate the bundled copy.
			packages: [
				"npm:@lolipopshock/pi-clm@1.0.0",
				"git:github.com/lolipopshock/pi-clm@d7ab949",
				"../../dev/utils/pi-clm",
			],
		}),
	);
	fs.writeFileSync(profile + "/AGENTS.md", "outdated");
	const annotate = path.join(profile, "extensions", "annotate");
	fs.writeFileSync(path.join(annotate, "index.ts"), "outdated");
	fs.writeFileSync(path.join(profile, "extensions", "personal.ts"), "personal");
	assert.equal(prepareProfile(root), profile);
	assert.equal(
		read(annotate, "index.ts"),
		read(root, "extensions/annotate/index.ts"),
	);
	assert.equal(read(profile, "extensions/personal.ts"), "personal");
	assert.equal(
		read(profile, "extensions/pi-clm/steering/house-brief.md"),
		read(root, "packages/pi-clm/steering/house-brief.md"),
	);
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
	assert.deepEqual(updated.packages, [claudeCodePackage, webAccessPackage]);
	assert.equal(read(profile, "web-search.json"), '{"exaApiKey":"chosen"}');
});

test("preparation replaces the bridge and keeps other packages and a chosen ref", (t) => {
	const { root } = fixture(t);
	const profile = prepareProfile(root);
	const settings = path.join(profile, "settings.json");
	fs.writeFileSync(
		settings,
		JSON.stringify({
			packages: ["npm:pi-claude-bridge@0.12.0", { source: "npm:pi-claude-bridge" }, "npm:other@1.0.0"],
		}),
	);
	prepareProfile(root);
	assert.deepEqual(JSON.parse(read(profile, "settings.json")).packages, [
		"npm:other@1.0.0",
		claudeCodePackage,
		webAccessPackage,
	]);
	const chosen = { source: "https://github.com/earendil-works/pi-claude-code" };
	const unchanged = JSON.stringify({
		packages: [chosen, { source: "npm:pi-web-access@1.0.0" }],
	});
	fs.writeFileSync(settings, unchanged);
	prepareProfile(root);
	assert.equal(read(profile, "settings.json"), unchanged);
});

test("update refreshes an existing profile in place and keeps user data", (t) => {
	const { root, target } = fixture(t);
	fs.mkdirSync(path.join(target, "sessions", "project"), { recursive: true });
	fs.writeFileSync(path.join(target, "sessions", "project", "s.jsonl"), "session");
	fs.writeFileSync(path.join(target, "AGENTS.md"), "outdated");
	fs.writeFileSync(path.join(target, "web-search.json"), '{"workflow":"none"}');
	fs.writeFileSync(
		path.join(target, "settings.json"),
		JSON.stringify({ defaultModel: "chosen", packages: ["npm:other@1.0.0"] }),
	);
	assert.equal(refreshProfile(root, target), target);
	assert.equal(read(target, "sessions/project/s.jsonl"), "session");
	assert.equal(read(target, "auth.json"), "old credentials fixture");
	assert.equal(read(target, "web-search.json"), '{"workflow":"none"}');
	assert.equal(read(target, "AGENTS.md"), read(root, "assets/global/AGENTS.md"));
	assert.ok(fs.existsSync(path.join(target, "skills", "review-work", "SKILL.md")));
	assert.ok(fs.existsSync(path.join(target, "extensions", "annotate", "index.ts")));
	const settings = JSON.parse(read(target, "settings.json"));
	assert.equal(settings.defaultModel, "chosen");
	assert.deepEqual(settings.packages, [
		"npm:other@1.0.0",
		claudeCodePackage,
		webAccessPackage,
	]);
	assert.deepEqual(fs.readdirSync(path.dirname(target)).sort(), ["checkout", "old-agent"]);
});

test("installation backs up the old profile and needs no backup for a new directory", (t) => {
	const { root, target, directory } = fixture(t);
	const profile = prepareProfile(root);
	fs.writeFileSync(path.join(profile, "auth.json"), "trial login fixture");
	fs.mkdirSync(path.join(target, "bin"));
	const result = installProfile(root, target);
	assert.ok(result.backup);
	assert.equal(read(result.backup, "auth.json"), "old credentials fixture");
	assert.equal(read(target, "AGENTS.md"), read(profile, "AGENTS.md"));
	assert.equal(read(target, "auth.json"), "trial login fixture");
	assert.ok(!fs.existsSync(path.join(target, "bin")));
	const fresh = path.join(directory, "new-parent", "agent");
	assert.equal(installProfile(root, fresh).backup, undefined);
	assert.ok(fs.existsSync(path.join(fresh, "APPEND_SYSTEM.md")));
});

test("installation keeps Pi's managed installation with relative links", (t) => {
	const { root, target } = fixture(t);
	prepareProfile(root);
	const release = path.join(target, "install", "releases", "1.0.0");
	const link = path.join("install", "releases", "1.0.0", "node_modules", ".bin", "pi");
	fs.mkdirSync(path.join(release, "node_modules", ".bin"), { recursive: true });
	fs.writeFileSync(path.join(target, "install", "managed-install.json"), "{}");
	fs.writeFileSync(path.join(release, "cli.js"), "release fixture");
	fs.symlinkSync(path.join("..", "..", "cli.js"), path.join(target, link));
	fs.mkdirSync(path.join(target, "bin"));
	fs.writeFileSync(path.join(target, "bin", "pi"), "launcher fixture");
	const result = installProfile(root, target);
	assert.ok(result.backup);
	assert.equal(read(target, path.join("bin", "pi")), "launcher fixture");
	assert.equal(fs.readlinkSync(path.join(target, link)), path.join("..", "..", "cli.js"));
	assert.equal(read(target, link), "release fixture");
	assert.ok(!fs.existsSync(path.join(target, "auth.json")));
	assert.equal(read(result.backup, path.join("bin", "pi")), "launcher fixture");
	assert.equal(read(result.backup, link), "release fixture");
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
	const selections = result.args.flatMap((arg, index) =>
		arg === "--extension" ? [result.args[index + 1]] : [],
	);
	assert.deepEqual(selections, [claudeCodePackage, webAccessPackage]);
});

test("default packages match their development pins", () => {
	const manifest = JSON.parse(read(checkout, "package.json"));
	assert.equal(
		manifest.devDependencies["@earendil-works/pi-claude-code"],
		`github:earendil-works/pi-claude-code#${claudeCodeCommit}`,
	);
	assert.equal(
		webAccessPackage,
		`npm:pi-web-access@${manifest.devDependencies["pi-web-access"]}`,
	);
	assert.deepEqual(
		JSON.parse(read(checkout, "assets/global/settings.json")).packages,
		[claudeCodePackage, webAccessPackage],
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
	const result = launchOptions(profile, []);
	const selections = result.args.flatMap((arg, index) =>
		arg === "--extension" ? [result.args[index + 1]] : [],
	);
	assert.deepEqual(selections, [
		claudeCodePackage,
		webAccessPackage,
		path.join(extensions, "multi"),
		path.join(extensions, "single.ts"),
	]);
	assert.ok(result.args.includes("--no-extensions"));
});

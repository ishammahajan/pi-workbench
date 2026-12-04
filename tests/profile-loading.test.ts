import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
	DefaultResourceLoader,
	SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { prepareProfile } from "../scripts/pi-workbench.mjs";

const checkout = fileURLToPath(new URL("../", import.meta.url));

test("Pi loads native instructions, skills and the bundled CLM in an isolated profile", async (t) => {
	const directory = fs.mkdtempSync(path.join(tmpdir(), "pi-workbench-profile-"));
	t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
	const root = path.join(directory, "checkout");
	fs.mkdirSync(root);
	for (const name of ["assets", "extensions", "packages", "skills"]) {
		fs.cpSync(path.join(checkout, name), path.join(root, name), {
			recursive: true,
		});
	}
	const profile = prepareProfile(root);
	fs.mkdirSync(path.join(profile, "extensions"), { recursive: true });
	fs.writeFileSync(
		path.join(profile, "extensions", "unwanted.ts"),
		'throw new Error("Discovered extensions must not load");',
	);
	const settingsManager = SettingsManager.create(root, profile, {
		projectTrusted: false,
	});
	const loader = new DefaultResourceLoader({
		cwd: root,
		agentDir: profile,
		settingsManager,
		noExtensions: true,
		noSkills: true,
		noPromptTemplates: true,
		noThemes: true,
		additionalExtensionPaths: [path.join(profile, "extensions", "pi-clm")],
		additionalSkillPaths: ["design-solution", "review-work"].map((name) =>
			path.join(profile, "skills", name),
		),
	});
	await loader.reload();
	const result = loader.getExtensions();
	assert.deepEqual(result.errors, []);
	assert.equal(result.extensions.length, 1);
	assert.ok(result.extensions[0]?.commands.has("clm"));
	assert.equal(
		fs.existsSync(path.join(profile, "extensions", "pi-clm", "src", "__tests__")),
		false,
	);
	assert.ok(
		loader.getAgentsFiles().agentsFiles.some((file) =>
			file.path === path.join(profile, "AGENTS.md"),
		),
	);
	assert.ok(loader.getAppendSystemPrompt().includes(
		fs.readFileSync(path.join(profile, "APPEND_SYSTEM.md"), "utf8"),
	));
	assert.equal(loader.getSkills().skills.length, 2);
});

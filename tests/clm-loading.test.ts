import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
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
const require = createRequire(import.meta.url);

test("Pi 1.0 loads CLM explicitly in an isolated profile with native instructions", async (t) => {
	const directory = fs.mkdtempSync(path.join(tmpdir(), "pi-workbench-clm-"));
	t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
	const root = path.join(directory, "checkout");
	fs.mkdirSync(root);
	for (const name of ["assets", "skills"]) {
		fs.cpSync(path.join(checkout, name), path.join(root, name), {
			recursive: true,
		});
	}
	const profile = prepareProfile(root);
	fs.mkdirSync(path.join(profile, "extensions"));
	fs.writeFileSync(
		path.join(profile, "extensions", "unwanted.ts"),
		'throw new Error("Discovered extensions must not load");',
	);
	const settingsManager = SettingsManager.create(root, profile, {
		projectTrusted: false,
	});
	const extensionPath = require.resolve("@lolipopshock/pi-clm/index.ts");
	for (const clm of [false, true]) {
		const loader = new DefaultResourceLoader({
			cwd: root,
			agentDir: profile,
			settingsManager,
			noExtensions: true,
			noSkills: true,
			noPromptTemplates: true,
			noThemes: true,
			additionalExtensionPaths: clm ? [extensionPath] : [],
			additionalSkillPaths: ["design-solution", "review-work"].map((name) =>
				path.join(profile, "skills", name),
			),
		});
		await loader.reload();
		const result = loader.getExtensions();
		assert.deepEqual(result.errors, []);
		assert.equal(result.extensions.length, clm ? 1 : 0);
		if (clm) {
			assert.deepEqual([...result.extensions[0].commands.keys()], [
				"clm",
				"clm-compact",
			]);
			assert.deepEqual([...result.extensions[0].tools.keys()], [
				"live_context_annotate",
				"live_context_recall",
			]);
		}
		assert.ok(
			loader.getAgentsFiles().agentsFiles.some((file) =>
				file.path === path.join(profile, "AGENTS.md"),
			),
		);
		assert.ok(loader.getAppendSystemPrompt().includes(
			fs.readFileSync(path.join(profile, "APPEND_SYSTEM.md"), "utf8"),
		));
		assert.equal(loader.getSkills().skills.length, 2);
	}
});

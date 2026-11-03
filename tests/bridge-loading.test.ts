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
import { claudeBridgePackage, prepareProfile } from "../scripts/pi-workbench.mjs";

const checkout = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);

test("Pi 1.0 loads the default claude bridge explicitly with zero errors", async (t) => {
	const directory = fs.mkdtempSync(path.join(tmpdir(), "pi-workbench-bridge-"));
	t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
	const root = path.join(directory, "checkout");
	fs.mkdirSync(root);
	for (const name of ["assets", "skills"]) {
		fs.cpSync(path.join(checkout, name), path.join(root, name), {
			recursive: true,
		});
	}
	const profile = prepareProfile(root);
	const settings = JSON.parse(
		fs.readFileSync(path.join(profile, "settings.json"), "utf8"),
	);
	assert.ok(
		(settings.packages ?? []).includes(claudeBridgePackage),
		"trial settings must declare the default bridge package",
	);
	const settingsManager = SettingsManager.create(root, profile, {
		projectTrusted: false,
	});
	const extensionPath = require.resolve("pi-claude-bridge/src/index.ts");
	const loader = new DefaultResourceLoader({
		cwd: root,
		agentDir: profile,
		settingsManager,
		noExtensions: true,
		noSkills: true,
		noPromptTemplates: true,
		noThemes: true,
		additionalExtensionPaths: [extensionPath],
	});
	await loader.reload();
	const result = loader.getExtensions();
	assert.deepEqual(result.errors, []);
	assert.equal(result.extensions.length, 1);
});

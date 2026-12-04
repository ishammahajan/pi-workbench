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

test("Pi loads web access with only search, fetch and stored-content tools", async (t) => {
	const directory = fs.mkdtempSync(path.join(tmpdir(), "pi-workbench-web-"));
	t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
	const root = path.join(directory, "checkout");
	fs.mkdirSync(root);
	for (const name of ["assets", "extensions", "packages", "skills"]) {
		fs.cpSync(path.join(checkout, name), path.join(root, name), {
			recursive: true,
		});
	}
	const profile = prepareProfile(root);
	// The extension reads web-search.json from the profile, as under the launcher.
	const previous = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = profile;
	t.after(() => {
		if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = previous;
	});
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
		additionalExtensionPaths: [
			path.dirname(require.resolve("pi-web-access/package.json")),
		],
	});
	await loader.reload();
	const result = loader.getExtensions();
	assert.deepEqual(result.errors, []);
	assert.equal(result.extensions.length, 1);
	const [extension] = result.extensions;
	assert.deepEqual([...extension.tools.keys()].sort(), [
		"fetch_content",
		"get_search_content",
		"web_search",
	]);
	assert.deepEqual([...extension.commands.keys()], []);
});

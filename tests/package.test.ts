import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = fileURLToPath(new URL("../", import.meta.url));

test("the package includes native profile assets, launcher, and skills", () => {
	const manifest = JSON.parse(
		readFileSync(new URL("../package.json", import.meta.url), "utf8"),
	);
	const required = [
		"assets/global/AGENTS.md",
		"assets/global/APPEND_SYSTEM.md",
		"assets/global/settings.json",
		"assets/global/web-search.json",
		"extensions/annotate/index.ts",
		"extensions/annotate/vendor/marked.LICENSE",
		"hub/main.ts",
		"hub/niri.kdl",
		"hub/pi-hub.service",
		"hub/tray.py",
		"packages/pi-clm/index.ts",
		"packages/pi-clm/LICENSE",
		"packages/pi-clm/steering/house-brief.md",
		"scripts/pi-workbench.mjs",
		"README.md",
		"AGENTS.md",
		...manifest.pi.skills.map(
			(path: string) => `${path.replace(/^\.\//, "")}/SKILL.md`,
		),
	];
	for (const file of required) {
		assert.ok(
			existsSync(`${root}/${file}`),
			`missing package resource: ${file}`,
		);
	}
	assert.equal(manifest.pi.extensions, undefined);
});

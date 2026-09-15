import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = fileURLToPath(new URL("../", import.meta.url));

test("the package includes its declared resources and referenced policy", () => {
	const manifest = JSON.parse(
		readFileSync(new URL("../package.json", import.meta.url), "utf8"),
	);
	const output = execFileSync(
		"npm",
		["pack", "--dry-run", "--json", "--ignore-scripts"],
		{
			cwd: root,
			encoding: "utf8",
			timeout: 30_000,
		},
	);
	const [pack] = JSON.parse(output) as [{ files: { path: string }[] }];
	const files = new Set(pack.files.map((file) => file.path));
	const required = [
		"policy/system.md",
		"templates/global-AGENTS.md",
		"docs/intent/initial.md",
		"docs/intent/current.md",
		"docs/intent/changes.md",
		"README.md",
		"AGENTS.md",
		...manifest.pi.extensions.map((path: string) => path.replace(/^\.\//, "")),
		...manifest.pi.skills.map(
			(path: string) => `${path.replace(/^\.\//, "")}/SKILL.md`,
		),
	];
	for (const path of required) {
		assert.ok(files.has(path), `missing package resource: ${path}`);
	}
	assert.ok([...files].every((path) => !path.startsWith("node_modules/")));
});

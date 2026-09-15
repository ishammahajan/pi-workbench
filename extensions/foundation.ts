import { readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** Load the package policy once per extension load, including Pi reloads. */
export default function foundation(pi: ExtensionAPI): void {
	const policy = readFileSync(
		new URL("../policy/system.md", import.meta.url),
		"utf8",
	).trim();
	if (!policy) {
		throw new Error("pi-workbench: policy/system.md is empty.");
	}

	pi.on("before_agent_start", (event) => ({
		systemPrompt: `${event.systemPrompt}\n\n${policy}`,
	}));
}

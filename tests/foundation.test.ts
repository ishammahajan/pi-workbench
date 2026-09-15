import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import foundation from "../extensions/foundation.ts";

type PromptHandler = (event: { systemPrompt: string }) => {
	systemPrompt: string;
};

function loadHandler(): PromptHandler {
	let handler: PromptHandler | undefined;
	foundation({
		on(event: string, callback: unknown) {
			assert.equal(event, "before_agent_start");
			assert.equal(handler, undefined, "register exactly one hook");
			assert.equal(typeof callback, "function");
			handler = callback as PromptHandler;
		},
	} as ExtensionAPI);
	assert.ok(handler);
	return handler;
}

const policy = readFileSync(
	new URL("../policy/system.md", import.meta.url),
	"utf8",
).trim();

test("append the shipped policy while preserving the supplied prompt", () => {
	const handler = loadHandler();
	const systemPrompt = "Pi defaults\nGlobal context\nOther extension guidance";
	assert.ok(policy.length > 0);
	assert.deepEqual(handler({ systemPrompt }), {
		systemPrompt: `${systemPrompt}\n\n${policy}`,
	});
});

test("each call uses Pi's current prompt without retaining the previous turn", () => {
	const handler = loadHandler();
	const first = handler({ systemPrompt: "First prompt" });
	const second = handler({ systemPrompt: "Updated prompt" });
	assert.equal(second.systemPrompt, `Updated prompt\n\n${policy}`);
	assert.deepEqual(handler({ systemPrompt: "First prompt" }), first);
});

import { execFile } from "node:child_process";

/** Helpers for niri windows, placed the way `ytf` places its window. */

export interface Window {
	id: number;
	app_id?: string;
	title?: string;
	pid?: number;
	workspace_id?: number;
	is_focused?: boolean;
	is_floating?: boolean;
	layout?: { window_size?: [number, number] };
}

interface Workspace {
	id: number;
	idx: number;
	output?: string;
	is_active?: boolean;
	is_focused?: boolean;
}

/** Fraction of the screen's area a shown window covers, at the screen's aspect ratio. */
const area = 0.75;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function run(command: string, args: string[], timeout = 3000): Promise<string> {
	return new Promise((resolve, reject) => {
		execFile(command, args, { timeout }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
	});
}

async function query<T>(what: string): Promise<T> {
	return JSON.parse(await run("niri", ["msg", "-j", what])) as T;
}

const action = (...args: string[]) => run("niri", ["msg", "action", ...args]);

export const windows = () => query<Window[]>("windows");

export async function findWindow(appId: RegExp): Promise<Window | undefined> {
	return (await windows()).find((window) => appId.test(window.app_id ?? ""));
}

export async function waitForWindow(appId: RegExp, timeout = 10_000): Promise<Window | undefined> {
	const end = Date.now() + timeout;
	for (;;) {
		const window = await findWindow(appId);
		if (window || Date.now() > end) return window;
		await sleep(100);
	}
}

/** Whether the window is on its monitor's visible workspace. */
export async function isShown(window: Window): Promise<boolean> {
	const workspaces = await query<Workspace[]>("workspaces");
	return Boolean(workspaces.find((workspace) => workspace.id === window.workspace_id)?.is_active);
}

/** Bring a window to the focused workspace, floating, sized to 75% of the screen's area, centered, and focused. */
export async function show(window: Window): Promise<void> {
	const workspaces = await query<Workspace[]>("workspaces");
	const focused = workspaces.find((workspace) => workspace.is_focused);
	if (focused && window.workspace_id !== focused.id)
		await action("move-window-to-workspace", "--window-id", String(window.id), "--focus", "false", String(focused.idx));
	if (!window.is_floating) await action("toggle-window-floating", "--id", String(window.id));
	const output = await query<{ logical?: { width: number; height: number } }>("focused-output");
	if (output.logical) {
		const scale = Math.sqrt(area);
		const width = Math.round(output.logical.width * scale);
		const height = Math.round(output.logical.height * scale);
		await action("set-window-width", "--id", String(window.id), String(width));
		await action("set-window-height", "--id", String(window.id), String(height));
		// The client acknowledges a resize later; center once the new size has landed.
		for (let attempt = 0; attempt < 20; attempt++) {
			const size = (await windows()).find((candidate) => candidate.id === window.id)?.layout?.window_size;
			if (!size || Math.abs(size[1] - height) <= 2) break;
			await sleep(50);
		}
	}
	await action("center-window", "--id", String(window.id));
	await action("focus-window", "--id", String(window.id));
}

/** Park a window on the bottom workspace of its monitor, which niri keeps empty. */
export async function hide(window: Window): Promise<void> {
	if (!(await isShown(window))) return;
	const workspaces = await query<Workspace[]>("workspaces");
	const output = workspaces.find((workspace) => workspace.id === window.workspace_id)?.output;
	const last = Math.max(...workspaces.filter((workspace) => workspace.output === output).map((workspace) => workspace.idx));
	await action("move-window-to-workspace", "--window-id", String(window.id), "--focus", "false", String(last));
}

export const focus = (id: number) => action("focus-window", "--id", String(id));

export const close = (id: number) => action("close-window", "--id", String(id));

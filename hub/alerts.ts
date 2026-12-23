import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Phone alerts through ntfy, whose iPhone app can receive a push that a sideloaded app can't.
 * Anyone who knows the topic can read and send its alerts, so an alert never says what
 * Pi wrote, and the topic is random.
 */
export const alertsFile = (dataDir: string) => path.join(dataDir, "ntfy.json");

/** The topic's address, or undefined while alerts are off. */
export function readAlerts(file: string): string | undefined {
	try {
		const { url } = JSON.parse(fs.readFileSync(file, "utf8"));
		return typeof url === "string" ? url : undefined;
	} catch {
		return undefined;
	}
}

/** Turn alerts on with a new topic, readable by this user only. */
export function createAlerts(file: string, server = "https://ntfy.sh"): string {
	// Hex, because the topic is typed on the phone.
	const url = `${server}/pi-${randomBytes(12).toString("hex")}`;
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.rmSync(file, { force: true });
	fs.writeFileSync(file, `${JSON.stringify({ url })}\n`, { mode: 0o600 });
	return url;
}

/** Send the alert. Tapping it opens the Pi screen of the Stuff app. */
export async function sendAlert(url: string): Promise<void> {
	const response = await fetch(url, {
		method: "POST",
		headers: { Title: "Pi", Click: "stuff://pi" },
		body: "Pi is waiting for you.",
		signal: AbortSignal.timeout(15_000),
	});
	if (!response.ok) throw new Error(`ntfy answered ${response.status}.`);
}

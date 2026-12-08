import net from "node:net";
import path from "node:path";

/**
 * The session hub's control socket. Pi extensions and the `pi-hub` command exchange
 * newline-delimited JSON with the hub over it.
 */
export function hubSocketPath(): string {
	return (
		process.env.PI_HUB_SOCKET ||
		path.join(process.env.XDG_RUNTIME_DIR || `/tmp/pi-hub-${process.getuid?.() ?? "user"}`, "pi-hub.sock")
	);
}

/** Call `onMessage` with each JSON line received on the socket. Malformed lines are skipped. */
export function readMessages(socket: net.Socket, onMessage: (message: Record<string, unknown>) => void): void {
	let buffer = "";
	socket.setEncoding("utf8");
	socket.on("data", (chunk: string) => {
		buffer += chunk;
		let end: number;
		while ((end = buffer.indexOf("\n")) >= 0) {
			const line = buffer.slice(0, end);
			buffer = buffer.slice(end + 1);
			try {
				const message = JSON.parse(line);
				if (message && typeof message === "object") onMessage(message);
			} catch {
				// Not JSON.
			}
		}
	});
}

export function writeMessage(socket: net.Socket, message: object): void {
	if (!socket.destroyed) socket.write(`${JSON.stringify(message)}\n`);
}

/** Connect to the hub, or resolve `undefined` when it is not running. */
export function connectHub(socketPath = hubSocketPath()): Promise<net.Socket | undefined> {
	return new Promise((resolve) => {
		const socket = net.createConnection(socketPath);
		socket.once("connect", () => resolve(socket));
		socket.once("error", () => resolve(undefined));
	});
}

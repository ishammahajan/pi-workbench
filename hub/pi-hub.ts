#!/usr/bin/env node
// Send a command to the Pi session hub. The niri key bindings call this.
//   pi-hub next|previous|manager|toggle|terminal
// Pair a phone through the Stuff app, or end the pairing:
//   pi-hub pair [address]    Show the pairing code; the address is needed the first time.
//   pi-hub unpair
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { connectHub, readMessages, writeMessage } from "../extensions/annotate/hub-link.ts";
import { createRemote, pairingLink, readRemote, remoteFile } from "./remote.ts";

const commands = ["next", "previous", "manager", "toggle", "terminal"];
const name = process.argv[2] ?? "";
const pairing = name === "pair" || name === "unpair";
if (!commands.includes(name) && !pairing) {
	console.error(`Usage: pi-hub ${commands.join("|")}|pair [address]|unpair`);
	process.exit(2);
}

if (pairing) {
	const file = remoteFile(path.join(process.env.XDG_DATA_HOME || path.join(homedir(), ".local", "share"), "pi-hub"));
	if (name === "unpair") {
		fs.rmSync(file, { force: true });
		console.log("Unpaired. The phone can no longer reach this hub.");
	} else {
		const address = process.argv[3];
		const stored = readRemote(file);
		if (!stored && !address) {
			console.error("Give the Stuff address the first time: hub/pi-hub.ts pair https://…");
			process.exit(2);
		}
		if (stored && address && new URL(address).origin !== stored.origin) {
			console.error(`Already paired through ${stored.origin}. Run hub/pi-hub.ts unpair first.`);
			process.exit(1);
		}
		const link = pairingLink(stored ?? createRemote(file, address));
		console.log("Sign in to Stuff on the phone first, then scan this code. Keep it private: it gives control of Pi.\n");
		// The link goes through stdin, so the secret is not in the process list.
		const code = spawnSync("qrencode", ["-t", "ANSIUTF8"], { input: link, encoding: "utf8" });
		console.log(code.status === 0 ? code.stdout : "Install qrencode to show a code here.");
		console.log(link);
	}
}

const socket = await connectHub();
if (!socket) {
	console.error("The Pi hub is not running. Start it with: systemctl --user start pi-hub");
	process.exit(1);
}
readMessages(socket, (message) => {
	if (message.type !== "done") return;
	if (message.error)
		console.error(pairing ? "The running hub is an older version. Restart it with: systemctl --user restart pi-hub" : message.error);
	process.exitCode = message.error ? 1 : 0;
	socket.end();
});
writeMessage(socket, { type: "command", name: pairing ? "remote" : name });

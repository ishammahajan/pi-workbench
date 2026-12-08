#!/usr/bin/env node
// Send a command to the Pi session hub. The niri key bindings call this.
//   pi-hub next|previous|manager|toggle|terminal
import { connectHub, readMessages, writeMessage } from "../extensions/annotate/hub-link.ts";

const commands = ["next", "previous", "manager", "toggle", "terminal"];
const name = process.argv[2] ?? "";
if (!commands.includes(name)) {
	console.error(`Usage: pi-hub ${commands.join("|")}`);
	process.exit(2);
}
const socket = await connectHub();
if (!socket) {
	console.error("The Pi hub is not running. Start it with: systemctl --user start pi-hub");
	process.exit(1);
}
readMessages(socket, (message) => {
	if (message.type !== "done") return;
	if (message.error) console.error(message.error);
	process.exitCode = message.error ? 1 : 0;
	socket.end();
});
writeMessage(socket, { type: "command", name });

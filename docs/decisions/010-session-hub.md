# 010: Session hub

Status: design approved by the user (C31). First implementation built and installed
locally; live acceptance with real Pi sessions is pending.

Authority: C31 in the [intent history](../intent/changes.md). This revises the
window behavior of [decision 006](006-annotate-extension.md) (C24).

## Outcome

- One annotate window shared by all Pi sessions. Hotkeys move through the turns
  waiting for a reply, oldest first.
- When a turn ends, Pi only sends a desktop notification. The window opens when the
  user asks for it.
- A manager for projects and sessions, opened by its own hotkey. Starting a new session
  opens the `/annotate new` view for it.
- The hub runs the Pi processes for the sessions it starts. A toggle hotkey shows the
  terminal of the session the hub window is showing, in the same screen area.

## Design

| Piece | Role |
|---|---|
| Hub (`hub/`, a Node service on a local socket, run as a systemd user service) | Keeps the projects, sessions, the queue of waiting turns, the window, and the tmux sessions. |
| Annotate extension (each Pi) | Reports finished turns to the hub and delivers replies from it. At a turn end it sends only the notification. |
| Hub window (Chrome `--app`) | Manager view and annotate view. Placed like `ytf`: floating, centered, at the screen's aspect ratio and 75% of its area. Hidden by parking it on the monitor's bottom (empty) workspace. |
| Session terminal | Ghostty attached to the session's tmux session, floating in the same area. |
| `pi-hub` command | Called by the niri bindings; talks to the hub. |

### Behavior

- **Next and previous waiting turn:** the queue is ordered by how long each turn has
  waited. "Next" shows the longest-waiting turn; "previous" steps back through the
  queue. Sending a reply moves on to the next turn, or hides the window when the queue
  is empty.
- **YouTube:** showing the hub window runs `ytf off`. Replying does not bring `ytf`
  back; the user reopens it manually. The existing `ytf-off.ts` extension stays as it
  is.
- **Projects:** folders that already have Pi sessions, every folder directly inside
  `~/dev`, and folders the user adds by hand.
- **New session:** the hub runs `pi --session-id <new>` in a new tmux session in the
  project's folder and shows the `/annotate new` view for it.
- **Terminal toggle:** "focused on a session" means the hub window is showing that
  session. The toggle shows that session's terminal; pressed in the terminal, it
  returns to the hub window. A session started outside the hub uses its own terminal
  window, which the extension already tracks.
- **Lifetime:** sessions started by the hub may end when the hub stops.

### Key bindings

All keys use the user's hyper combination, `Ctrl+Alt+Shift`, and are defined in
`hub/niri.kdl`, which the global niri config includes as its last line so these
bindings win over earlier ones (`Ctrl+Alt+Shift+N` and `+P` were bound to the DMS
scratchpad and `hyprpicker`).

| Key | Action |
|---|---|
| `N` | Next longest-waiting turn |
| `P` | Previous waiting turn |
| `K` | Manager |
| `A` | Toggle the hub window on or off; `N`, `P`, and `K` also open it |
| `Backslash` | Toggle the terminal of the session the hub window shows |

### Installation

- `hub/pi-hub.service` is linked with `systemctl --user enable --now`. It reads
  optional variables from `~/.config/pi-hub/env`; dictation in the hub needs
  `GEMINI_API_KEY` there or in `~/.pi/agent/.env`.
- Hub sessions run in a separate tmux server (`tmux -L pi-hub`), stopped with the
  service.
- Without a hub socket, the annotate extension keeps its per-process behavior.
- The `K` bind is written `Mod+Shift+Ctrl+K`: the user's `mod-key` is Alt, so the main
  config's `Mod+Shift+Ctrl+K` is the same chord, and niri matched it before a bind
  spelled `Ctrl+Alt+Shift+K`. The same spelling replaces it.

### Tray icon (C32)

The hub runs `hub/tray.py`, a StatusNotifierItem through `AyatanaAppIndicator3`,
and writes the waiting count to its input. The icon shows the count, and its menu
sends `next`, `manager`, or `toggle` back. A Python helper was chosen because Node has
no tray library in this repository and the DMS shell already hosts
StatusNotifierItems. The hub restarts the helper if it fails.

## Build order

1. Hub with annotate: move the server and window into the hub, add the queue and
   `ytf`-style placement, and limit the turn-end hook to the notification.
2. Manager: projects and sessions; start and resume sessions in tmux.
3. Terminal toggle.

## Alternatives

- One window per Pi process with a "next waiting" script. The smallest change for
  the queue, but the manager needs a central process anyway.
- Pi in RPC mode under the hub. It gives full control but no Pi terminal to show,
  which the user wants.
- Keeping hub sessions alive after the hub stops. tmux allows it, but the user does
  not need it.

## Verification

To be defined per step. Each step should be usable on its own and tested with a
disposable profile before the real profile adopts it.

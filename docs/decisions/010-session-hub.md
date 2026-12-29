# 010: Session hub

Status: accepted. The user approved the design (C31) and, after live use and fixes,
accepted the implementation with its tray icon (C32).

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
  is empty. With the hub window and the session terminal both hidden, these keys only
  open the hub, as the toggle key does (C35).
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
- **Deleting (C33):** each session in the manager has a **Delete** button, shown on
  hover or selection, and `d` deletes the selected session after a confirmation. The
  hub stops a session it runs, then moves the file to the trash with the `trash`
  command, as Pi's `/resume` does, or removes it. A session running in another
  terminal is refused, because its Pi would write the file again.
- **Stopping (C34):** each running session in the manager also has a **Stop** button,
  and `s` stops the selected one without a confirmation. The session leaves the
  `Hyper+N` and `Hyper+P` queue at once and its file stays, so it can be opened
  again. The hub ends a session it runs by killing its tmux session. A session in
  another terminal is asked to quit through the extension's `ctx.shutdown()`, which
  Pi defers until its current run ends.
- **Live turn (C37):** while a session works, the hub window shows its turn as it
  happens instead of a dimmed page. The extension follows `message_start`,
  `message_update`, `message_end`, and the three `tool_execution_*` events, rebuilds
  the turn from the stored branch plus the streaming message and running tools, and
  sends it as a `progress` message at most every 200 ms, skipping unchanged turns.
  The hub keeps it as the session's live turn and publishes it in the `working`
  state. The page replaces only changed blocks, keeps opened or closed blocks, and
  follows the newest block while scrolled to the bottom. Comments and replies stay
  disabled until the turn ends; the finished turn then replaces the live view in
  place, with the last text block selected. The standalone window, without the hub,
  still closes while the agent works.
- **Session bar and command menu (C40, C41):** each extension message about a session
  carries its details, context sizes, and commands, which the hub keeps and adds to the
  page state. `progress` messages carry the context sizes too, so the bar follows a
  working session. A session with an older extension shows only its folder, name, and ID.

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

### Phone access (C43, C45, C47)

A phone follows and answers sessions on the `/pi` screen of the user's Stuff app.

- **Connection:** the hub connects out to Stuff (`hub/remote.ts`), which relays messages
  between it and the phone. Nothing on the laptop listens on the network.
- **Pairing:** `pi-hub pair <address>` stores a random secret in
  `~/.local/share/pi-hub/remote.json` and shows it as a QR code. The secret is in the
  link's `#` part, which browsers don't send to the server.
- **Encryption:** both sides derive an AES-256-GCM key per direction from the secret, so
  Stuff can't read or forge messages. The hub refuses a message that is repeated or more
  than 5 minutes old. A separate derived token identifies the hub to Stuff.
- **Remaining risk:** whoever can deploy Stuff can serve a page that misuses the key. The
  user accepted this by choosing Stuff over Tailscale, which would have needed an app on
  the phone.
- **Ownership:** this repository owns everything about Pi: sessions, turns, projects,
  commands, context sizes, tool fields, and transcription. Stuff owns the screens, the
  gestures, the microphone, sign-in, and the relay.
- **View:** the phone watches a session of its own choice (`hub/watches.ts`) and never
  changes the hub window's view. The hub sends only changed blocks, at most every 250 ms,
  in numbered updates, so the phone notices a lost one and starts over. A watch ends when
  the phone doesn't renew it for 90 seconds.
- **Tool fields:** the choice is shared with the window (C37). The phone gets the names of
  all fields, but values only of the chosen ones.
- **Sessions:** the phone can start, resume, stop, and delete sessions and add folders,
  with the same rules as the window. It gets the 8 newest sessions of each project.
- **Protocol changes:** the phone's half is `src/lib/pi-link.ts` in the Stuff repository.
  The two must change together, and each change raises `protocolVersion` in both. The
  phone compares the numbers and names the half to update.
- **Comments:** a left swipe on a paragraph or list item comments on it, and a longer one
  dictates the comment. The reply can be dictated too.
- **Dictation:** the phone records and sends the audio, encrypted, to the hub, which
  transcribes it with the same Gemini session and OpenRouter backup as the window (C29,
  C38). The keys stay on the laptop. The hub sends the text back as it changes, and stops
  after 30 seconds without audio.
- **Files (C47):** the phone can read files inside project folders (`hub/files.ts`), in
  parts of 512 KB, and never write them. Links are resolved first, so none leads outside.
  The home folder and the folders above it never count as projects. Files whose names
  suggest secrets, such as `.env` and keys, are refused; this goes by name only, so a
  secret inside an ordinary file is still readable.
- **File links (C47):** the hub looks for file paths in each block it sends and adds the
  ones the phone may open, so the phone links only real files. A file in the system's
  temporary folder, such as a screenshot, becomes readable once a session names it, until
  the hub restarts. The system policy asks Pi to name files worth opening by path, so the
  agent needs no new tool.
- **File browser (C47):** the phone can list a folder, search a project by name, and see
  what Git shows as changed since the last commit (`hub/browse.ts`), with the same limits
  as reading. Entries it may not open are left out. The search uses ripgrep, so it skips
  what Git ignores; those files can still be browsed. A changed file opens whole, not as a
  diff.

- **Alerts (C44):** when a turn ends and waits for a reply, the hub posts to an ntfy topic
  (`hub/alerts.ts`), and the ntfy app on the phone shows it. The Stuff app is sideloaded
  with a free Apple ID, which rules out remote push, and iOS wakes background tasks too
  rarely. The alert says only that Pi is waiting, because ntfy's server and anyone who
  knows the topic can read it. Tapping it opens `stuff://pi`. `pi-hub alerts` stores a
  random topic in `~/.local/share/pi-hub/ntfy.json`.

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

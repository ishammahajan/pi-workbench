# Pi Workbench

A small Pi-native foundation for adaptive, intent-preserving work. This is
`0.1.0-alpha.1`, a first iteration for user review. Acceptance of v0.1 remains open.

## What it includes

- [Global context](assets/global/AGENTS.md) and
  [system policy](assets/global/APPEND_SYSTEM.md), both required parts of the profile.
- Focused [solution design](skills/design-solution/SKILL.md) and
  [work review](skills/review-work/SKILL.md) skills.
- A local trial launcher and a confirmed whole-profile installer.
- [Intent records](docs/intent/current.md), [design decisions](docs/decisions/002-native-profiles.md),
  and [release review notes](docs/v0.1.md).

Pi loads the instruction files natively. Every Workbench launch includes Earendil's
[pi-claude-code](https://github.com/earendil-works/pi-claude-code) provider extension,
which needs Claude Code installed and logged in (`claude auth login`), and
[pi-web-access](https://github.com/nicobailon/pi-web-access), limited to web search
and page reading by [`web-search.json`](assets/global/web-search.json)
([decision 008](docs/decisions/008-web-access.md)). Use `/skill:design-solution` or
`/skill:review-work` for explicit skill activation. [Instruction sources](docs/instruction-sources.md) records the guidance
considered when authoring the instructions.

## Other platforms

Workbench is developed on Linux, and the annotate extension and session hub need a
Linux desktop. To use the base on Windows or macOS, see
[Port Workbench to Windows or macOS](docs/porting.md).

## Run locally first

Use Pi 1.7.0 on `PATH` and Node.js 22.19 or newer. From this repository:

```sh
node scripts/pi-workbench.mjs
# Equivalent: npm start
```

The default action prepares `.pi-workbench/agent/` and launches Pi using it as
`PI_CODING_AGENT_DIR`. This persistent directory is gitignored and excluded from
package archives. Your current global profile stays untouched.

Pass Pi arguments after `run --`:

```sh
node scripts/pi-workbench.mjs run -- --model anthropic/claude-sonnet-4-5
node scripts/pi-workbench.mjs run -- --offline --no-session
node scripts/pi-workbench.mjs --help
```

Use the absolute script path to work in another directory. The launcher preserves
your current working directory; `npm start` uses the package directory.

Each run refreshes the two required instruction files and the two Workbench skill
directories from this checkout. Edit their source files to retain changes across
runs. Existing profile settings, credentials, model configuration, and sessions stay
in place. Initial [settings](assets/global/settings.json) are created only when missing,
with the shared-skill exclusion expanded to the current user's home path. Close sessions
using the local profile before refreshing its resources.

The launcher disables automatic extension, skill, prompt-template, and theme discovery,
ignores project `.pi` configuration, and explicitly loads the default
`git:github.com/earendil-works/pi-claude-code` extension, pinned to a commit, alongside
the pinned `npm:pi-web-access` extension and the two Workbench skills. Preparing the
profile replaces any `npm:pi-claude-bridge` entry in its settings with the provider
package, adds the web access package if missing, and creates `web-search.json` only
when the profile has none.
It also loads personal extensions in the profile's `extensions/` directory: direct
`.ts` or `.js` files and subdirectories with an `index.ts` or `index.js`.
Both packages are declared in the default settings, so ordinary `pi` runs using an
installed profile load it through normal package resolution as well.
This also excludes shared `~/.agents/skills`. Project and ancestor `AGENTS.md` files
still apply. Flags that replace the policy, disable context, add resources, enable
project trust, or redirect session storage are reserved by the launcher.

Environment provider credentials remain available. Use `/login` in the trial profile
for account authentication. The launcher clears inherited Pi session-path variables;
ordinary environment variables and tool access remain available. This is profile
isolation, not a filesystem or process sandbox. Choose a disposable working directory
for experiments that modify files. `--offline` disables startup network operations;
model requests still need their provider connection.

## Context management with CLM

Workbench bundles a patched [pi-clm](https://github.com/lolipopshock/pi-clm) in
`packages/pi-clm/`. Preparing the profile copies it into `extensions/pi-clm/` and
removes other `pi-clm` package entries from the profile settings, so it loads once.
The patch keeps the model's thinking out of notes made from incomplete tool calls,
which the Anthropic API otherwise refuses. Set `PI_CLM_STEERING` to
`<profile>/extensions/pi-clm/steering/house-brief.md` to use the bundled brief. See
[decision 009](docs/decisions/009-bundled-clm.md).

## Annotate the last turn

Preparing the profile copies the annotate extension into `extensions/annotate/`.
When an agent turn finishes, it opens the turn in a Chrome app window: select text and
choose **Comment**, or use a block's **+** button, add an optional general reply, and
press **Send** (Ctrl+Enter). On the keyboard, `j` and `k` move between all blocks,
including thinking and tool calls, and `J` and `K` move between text blocks only. `l`
comments on a text block or opens and closes a thinking or tool block. `h` moves to
the general reply, and Enter in a comment or the reply returns to the blocks
(Shift+Enter adds a line). The selected block stays 40% of the view from the edges
as you move. A `---` rule separates the comments from the general reply.

`L` dictates a comment on the selected text block and `H` dictates the general reply,
with live Gemini transcription (`gemini-3.5-transcribe-live` in SMART mode, which drops
filler words and applies spoken edits such as "delete that"). Press `L` or `H` again
to stop, or Esc to cancel. Set `GEMINI_API_KEY` in the environment or in the profile's `.env`
(`~/.pi/agent/.env`, or `.pi-workbench/agent/.env` for the trial). Recording uses
`pw-record` from PipeWire.
Pi receives each excerpt as a Markdown quote followed by your comment. **To editor**
puts the reply in Pi's editor instead, as does **Send** while Pi is busy. Thinking and
tool output are shown but cannot be annotated. A message that starts with `/skill:name`,
a prompt template, or an extension command runs it, as in Pi's editor; with comments,
the quotes come first, so the command is sent as text. Typing `/` at the start of the
reply lists the session's skills and prompt templates: type to filter, use the arrow keys
to move, Enter or Tab to insert, and Esc to close.

A bar at the top shows the session (name or first message, folder, model, start time,
and the end of its ID) and how much of the context is in use. The limit is the bundled
CLM's budget (`PI_CLM_BUDGET` or `/clm budget`), or the model's context window
when CLM is off or has no smaller budget. Pi reports the total; the split into kinds,
such as instruction files and tool results, is estimated from text length.

- `/annotate` opens the window for the last turn; `/annotate auto off` stops automatic
  opening for the current process.
- `/annotate new` opens the window with no turn and starts dictating the reply, so a
  fresh session's first message can be spoken. Send or **To editor** delivers it.
  `H` restarts dictation after a stop.
- The window closes after a reply, or when the agent starts, and opens again when the
  next turn ends.
- Under niri, once `~/.config/niri/config.kdl` includes `extensions/annotate/niri.kdl`
  from this repository by absolute path, it opens tiled and unfocused on the session
  terminal's workspace, with a desktop notification. `Mod+O` or the notification's
  **Open annotate** action focuses it.
- `PI_ANNOTATE_BROWSER` replaces the browser command, which receives the page URL.
  The default uses its own Chrome profile in `~/.local/share/pi-annotate/chrome`.

The page is served on `127.0.0.1` behind a random token. Needs Pi 1.6.1 or newer.
See [decision 006](docs/decisions/006-annotate-extension.md).

### Session hub

The hub (`hub/`) is a user service that shares one annotate window among all Pi
sessions and manages projects and sessions. When it runs, the extension only sends a
notification at a turn end; the window opens by hotkey, floating over the area `ytf`
uses, and turns YouTube off.

1. `systemctl --user enable --now <repo>/hub/pi-hub.service`
2. Add `include "<repo>/hub/niri.kdl"` as the last line of `~/.config/niri/config.kdl`.
3. For dictation, put `GEMINI_API_KEY` in `~/.config/pi-hub/env` or `~/.pi/agent/.env`.

Keys (`Ctrl+Alt+Shift` +): `N` next waiting turn, `P` previous, `K` manager, `A` toggle
the window, `Backslash` toggle the shown session's terminal. Sessions started from the
manager run in `tmux -L pi-hub`. A tray icon shows how many turns are waiting; its
menu opens the next turn or the manager. It needs Python GTK 3 with
`AyatanaAppIndicator3`; set `PI_HUB_TRAY=0` to turn it off. See
[decision 010](docs/decisions/010-session-hub.md).

To use Pi sessions on a phone through the Stuff app, sign in to Stuff on
the phone, run `node hub/pi-hub.ts pair <Stuff address>`, and scan the code. Keep the
code private: it gives control of Pi. `node hub/pi-hub.ts unpair` ends the pairing. The
code display needs `qrencode`, and the laptop must be awake and online.

To restart the hub from one of its own sessions, such as from the phone, run
`hub/restart.sh`. It waits until every session is idle, because the restart ends them.
Resume them from the manager or the phone afterwards.

To get an alert on the phone when a turn is waiting, install the ntfy app, run
`node hub/pi-hub.ts alerts`, and subscribe to the topic it shows. Tapping an alert opens
the Stuff iPhone app. `node hub/pi-hub.ts alerts off` turns alerts off.

## Replace the global profile when ready

After trying the local profile, close Pi sessions using either profile and run:

```sh
node scripts/pi-workbench.mjs install
```

The command displays the source and destination and requires you to type `replace`
in an interactive terminal. The destination is `PI_CODING_AGENT_DIR` when set,
otherwise `~/.pi/agent`. Check the displayed path, especially from inside another Pi
session. A Workbench session sets this variable to its local trial; to adopt the default
global location from such a shell, explicitly unset it first with
`env -u PI_CODING_AGENT_DIR node scripts/pi-workbench.mjs install`.
Installation accepts no unattended confirmation flag.

Installation copies the **existing local trial profile**, including its settings,
credentials, and sessions. It does not refresh source assets first. The checkout and
local trial remain available after installation, and the installed copy is independent
of both. Running the script again continues to use the local trial profile.

The installer renames the entire old destination to a sibling backup, such as
`agent.backup-<UTC-milliseconds>`, and then copies the local trial profile into its
place. Old extensions, packages, tools, settings, and instruction files remain in that
backup; they are not merged into Workbench. A new destination requires no backup.

Pi's own program is the exception. Pi's installer can place the `pi` command in `bin/`
and its releases in `install/` inside the destination, marked by
`install/managed-install.json`. When that file exists, the installer also copies
`bin/` and `install/` into the new profile, so `pi` keeps working. The backup keeps
its own copy.

If a copy fails, the installer removes the partial destination and restores the old
directory. If restoration also fails, it reports the retained backup path for manual
recovery. Backups remain until you remove them intentionally. Protect them as
credential-bearing session data. While the copies run, the destination, including Pi's
own files, is missing or incomplete. These steps are not crash-proof; avoid concurrent
installs and keep both profiles idle during replacement.

After installation, ordinary `pi` uses the new global profile (set
`PI_CODING_AGENT_DIR` for a custom destination). Its initial settings ignore project
resources and exclude shared `.agents/skills`, while the copied Workbench skills load
natively. Pi's own resource flags, trust decisions, and subsequent configuration edits
remain available. Both instruction files are mandatory in supported Workbench setup;
Pi remains a user-controlled harness rather than a policy-enforcement boundary.

Existing global credentials and sessions stay in the backup. To migrate selected data,
copy only the files you intend to retain, with both profiles idle. Review `models.json`
and settings before migrating them because they can reference external commands or
resources. Installing via `pi install` alone registers skills and does not install the
required profile; use this script for Workbench setup.

### Restore a backup

Close affected Pi sessions. Retain the current profile elsewhere, then rename the
reported backup back to the exact destination. For example, substitute your actual
paths and choose an unused retention path:

```sh
mv /path/to/agent /path/to/agent.workbench-retained
mv /path/to/agent.backup-TIMESTAMP /path/to/agent
```

This restores the complete previous setup. Repeat installation creates a fresh backup
and replaces the installed profile with the current local trial, so review any changes
made directly to the installed copy before reinstalling. To upgrade an installed
profile, use `update` instead.

## Update an installed profile

After changing this checkout, bring an installed profile up to date in place:

```sh
node scripts/pi-workbench.mjs update
```

The destination is the same as for `install`. The command refreshes `AGENTS.md`,
`APPEND_SYSTEM.md`, and the Workbench skills and extensions from this checkout. It
adds missing default packages to `settings.json` and creates `web-search.json` only
when absent. Sessions, credentials, other settings, and personal extensions stay
unchanged, and no backup is made. Pi installs newly declared packages on its next start.
Restart or `/reload` running sessions to load the refreshed resources. A destination
without `settings.json` is refused; use `install` for first adoption.

## Develop

```sh
npm ci --include=dev --ignore-scripts
npm run check
```

Checks cover profile preparation, replacement and recovery, launcher isolation, Pi's
native resource loading, and package contents. The script uses Node's standard library
and runs the installed Pi executable. Pi is a development dependency for compatibility
checks, with no third-party runtime dependency in the launcher.

See [AGENTS.md](AGENTS.md) for repository conventions and
[verification](docs/verification.md) for observed checks and limitations. The package
is not published to npm while its name and publication remain undecided.

## License

[MIT](LICENSE). The bundled [pi-clm](packages/pi-clm/LICENSE) and the vendored
[marked](extensions/annotate/vendor/marked.LICENSE) keep their own MIT licenses.

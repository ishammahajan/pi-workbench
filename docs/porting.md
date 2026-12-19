# Port Workbench to Windows or macOS

Workbench is built and tested on one Linux desktop that uses the niri compositor,
PipeWire, systemd user services, and Google Chrome. Parts of it are personal
by design. This guide describes how to carry the portable base to Windows or macOS
and make it your own. The steps suit a person working with a coding agent such as
Claude Code or Pi itself.

None of the steps here has been tried on Windows or macOS. Treat the platform notes
as a list of likely problems to check, not as verified behavior.

## What carries over

These parts use Node.js and Pi's documented mechanisms, and should work on any
platform that Pi supports:

| Part | Location |
| --- | --- |
| Global context and system policy | `assets/global/AGENTS.md`, `assets/global/APPEND_SYSTEM.md` |
| Initial profile settings | `assets/global/settings.json` |
| Web search configuration | `assets/global/web-search.json` |
| Solution design and work review skills | `skills/` |
| Bundled context management (pi-clm) | `packages/pi-clm/` |
| Trial launcher, installer, and updater | `scripts/pi-workbench.mjs` |
| Intent records and decisions | `docs/intent/`, `docs/decisions/` |

The default packages are [pi-claude-code](https://github.com/earendil-works/pi-claude-code),
which needs Claude Code installed and logged in, and
[pi-web-access](https://github.com/nicobailon/pi-web-access).

## What to remove

The annotate extension and the session hub depend on a Linux desktop:

- `extensions/annotate/` uses niri, `notify-send`, `pw-record`, `google-chrome-stable`,
  and `xdg-open`.
- `hub/` is a systemd user service with niri key bindings, a tmux server, and a GTK
  tray icon.

References to `ytf` in the hub, its decision, and its tests concern a separate personal
tool that is not part of this repository. Personal extensions, such as `ytf-off.ts`,
live only in a user's profile and are not shared.

The launcher copies annotate into every profile it prepares, so deleting the files
alone breaks `run`, `update`, and `install`. Remove it in this order:

1. In `scripts/pi-workbench.mjs`, delete the `annotate` entry from `extensionSources`.
   Keep the `pi-clm` entry.
2. Delete `extensions/annotate/` and `hub/`.
3. Delete `tests/annotate.test.ts`, `tests/dictate.test.ts`, and `tests/hub.test.ts`.
4. In `tests/package.test.ts`, remove the `extensions/annotate/` and `hub/` paths from
   the required resources.
5. In `tests/profile.test.ts`, remove the assertions about the copied annotate
   extension. Keep the ones about personal extensions and pi-clm.
6. In `package.json`, remove `extensions/` and `hub/` from `files`. If nothing else
   uses them, remove the `ws` and `@types/ws` development dependencies.
7. In `README.md`, delete the "Annotate the last turn" and "Session hub" sections.
8. Mark decisions 006 and 010 as not adopted, or delete them along with their mentions
   in `docs/intent/current.md`.

Run `npm run check` after the removal. Search for leftover references with
`git grep -n -e annotate -e hub/ -e ytf -e niri`.

## Platform notes

### Windows

Follow Pi's Windows setup (`docs/windows.md` in Pi's documentation). Native Windows
needs Git for Windows, because Pi runs its `bash` tool through Git Bash. Pi recommends
Windows Terminal. WSL avoids most of the problems below, because Workbench then runs
in Linux.

Check these points in a native Windows setup:

- **Starting Pi.** The launcher runs `spawnSync("pi", ...)` without a shell. If Pi is
  installed as `pi.cmd` rather than `pi.exe`, Node does not find it. A fix is to
  resolve the executable explicitly or pass `shell: true` on Windows. Passing a shell
  changes argument quoting, so test arguments with spaces.
- **Home paths.** `globalDestination` expands a leading `~` only when followed by `/`.
  Set `PI_CODING_AGENT_DIR` to an absolute path, or extend the pattern to accept `\`.
- **Skill exclusion.** Initial settings expand `!~/.agents/skills/**` to the home
  directory, which on Windows contains backslashes. Confirm that Pi still excludes
  shared skills; if it does not, write the pattern with forward slashes.
- **Installation.** `install` renames the whole profile directory. Windows refuses the
  rename while any process, including an editor or antivirus scan, holds a file open
  in it. Close all Pi sessions and other programs using the profile first.
- **Tests.** `tests/profile.test.ts` creates a symbolic link, which can need Developer
  Mode or administrator rights.
- **CLM file permissions.** pi-clm restricts its mirror files with `chmod`. Windows
  ignores most of these modes, so the mirror relies on the temporary directory's
  default access control.

### macOS

macOS is closer to Linux, and the base should need few changes:

- Install Pi with its installer and Node.js 22.19 or newer.
- The README's backup restore uses `mv`, and `env -u` works as written.
- `fs.cpSync` and `renameSync` behave as on Linux.

### Commands in this repository's documentation

The README uses POSIX shell syntax. On Windows, translate these commands:

| POSIX | PowerShell |
| --- | --- |
| `env -u PI_CODING_AGENT_DIR node scripts/pi-workbench.mjs install` | `Remove-Item Env:PI_CODING_AGENT_DIR; node scripts/pi-workbench.mjs install` (unsets the variable for the rest of the session) |
| `mv /path/to/agent /path/to/agent.retained` | `Rename-Item C:\path\to\agent agent.retained` |

## Make it your own

The intent records describe one person's goals and how they changed. Read them for
the reasoning behind the design, then replace them:

1. Start `docs/intent/current.md` again with your own outcome and principles. Keep
   `docs/intent/initial.md` and `changes.md` as history or start them fresh.
2. Edit `assets/global/AGENTS.md` and `assets/global/APPEND_SYSTEM.md` to match how
   you work. These files are loaded on every request, so keep them short. Replace the
   list of installed command-line tools in the policy's tool-use section with your own.
3. Review the repository's `AGENTS.md` and update its file list after the removals.
4. Add your own extensions to the profile's `extensions/` directory. The launcher loads
   them on every run (see [decision 005](decisions/005-profile-extensions.md)).

## Verify the port

1. Install development dependencies and run the checks:

   ```sh
   npm ci --include=dev --ignore-scripts
   npm run check
   ```

2. Run the local trial with `node scripts/pi-workbench.mjs` and confirm that Pi starts
   with the Claude Code provider, web search, CLM, and both skills.
3. On Windows, enter `!printf 'Bash is working\n'` in Pi to confirm that the shell
   works.
4. Install the profile only after the trial works. The installer backs up the existing
   profile first; see "Replace the global profile when ready" in the
   [README](../README.md).

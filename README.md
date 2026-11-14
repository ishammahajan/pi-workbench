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

Pi loads the instruction files natively. Every Workbench launch includes the
[pi-claude-bridge](https://pi.dev/packages/pi-claude-bridge) provider extension.
An opt-in [CLM trial](#try-agent-controlled-context) adds
context editing and annotation tools. Use `/skill:design-solution` or
`/skill:review-work` for explicit skill activation. [Instruction sources](docs/instruction-sources.md) records the guidance
considered when authoring the instructions.

## Run locally first

Use Pi 1.5.2 on `PATH` and Node.js 22.19 or newer. From this repository:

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
`npm:pi-claude-bridge@0.12.0` extension alongside the two Workbench skills.
It also loads personal extensions in the profile's `extensions/` directory: direct
`.ts` or `.js` files and subdirectories with an `index.ts` or `index.js`.
The same package is declared in the default settings, so ordinary `pi` runs using an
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

## Try agent-controlled context

Launch the reviewed CLM extension in the local profile:

```sh
node scripts/pi-workbench.mjs clm
# Resume the most recent session for the current project with CLM loaded:
node scripts/pi-workbench.mjs clm -- --continue
```

This explicitly loads `npm:@lolipopshock/pi-clm@1.0.0` in addition to the default
bridge extension while keeping automatic
extension discovery disabled. Pi downloads the package into the trial profile on
first use, so allow network access for that launch. Workbench's native instructions
and two skills still apply. No global installation or package registration is made.
The development dependency pins the same CLM version for the offline loading test;
normal launches do not load it.

Inside Pi, use `/clm` to inspect effective context and revision diffs, `/clm status`
for a summary, and `/clm-compact` to ask the agent to edit its own context. `/clm off`
uses raw context; `/clm reset` discards the edited projection. Resume CLM sessions
through the `clm` command to restore their projections. The ordinary `run` command
loads no CLM and sees Pi's native context instead.

CLM preserves raw session history and keeps the real system policy outside the
editable mirror, but the agent can rewrite or drop any user message from working
context. Its default overflow guard withholds older tool results and pauses Pi's
threshold compaction; manual `/compact` resets the projection. Context changes may
invalidate provider prompt caches. Mirrors and withheld-output files are temporary,
not durable intent records. Review preservation of constraints, evidence recovery,
and actual cost during the trial. See the [trial decision](docs/decisions/003-clm-trial.md).

This is a per-launch experiment, not default adoption. The `install` command does
not persist the CLI CLM selection; copying a profile with cached CLM files
alone does not enable CLM in ordinary global Pi launches. The bridge extension is
different: it is declared in profile settings, so installation carries it over.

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

Before activation, the installer stages and validates a complete copy alongside the
destination. It then renames the entire old destination to a unique sibling backup,
such as `agent.backup-<UTC-milliseconds>-<UUID>`, and activates the staged directory.
Old extensions, packages, tools, settings, and instruction files remain in that backup;
they are not merged into Workbench. A new destination requires no backup.

If activation fails, the installer attempts to restore the old directory. If restoration
also fails, it reports the retained backup path for manual recovery. Backups remain
until you remove them intentionally. Protect them as credential-bearing session data.
Filesystem renames provide a short activation step, not crash-proof transactions;
avoid concurrent installs and keep both profiles idle during replacement.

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
mv /path/to/agent.backup-TIMESTAMP-UUID /path/to/agent
```

This restores the complete previous setup. Repeat installation creates a fresh backup
and replaces the installed profile with the current local trial, so review any changes
made directly to the installed copy before reinstalling.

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
is private while naming, licensing, and publication remain undecided.

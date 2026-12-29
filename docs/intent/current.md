# Current intent

Version: 17. Status: confirmed substance and explicit user directions, including
approved native instruction delivery, whole-profile installation, a default Claude Code provider extension, basic tool guidance, personal profile
extensions, a turn annotation extension, web access, and in-place updates. Wording and remaining
implementation choices stay open to review.

## Outcome

Build a Pi-compatible, modular working environment from scratch. Preserve the user's
intent and reasoning while allowing both the design and the intent to evolve through
explicit user direction. A finished v0.1 establishes a foundation for the larger
repository; the broader goals remain visible after that release.

## Continuing principles

The [initial baseline](initial.md#principles-and-rationale) supplies the rationale
for these continuing principles:

- **I01:** The parent owns judgment, integration, and user communication.
- **I02:** The user retains intent, material decisions, authorization, and acceptance.
- **I03:** Preserve intent and reasoning through work and handoffs.
- **I04:** Delegate when the added value justifies the cost.
- **I05:** Keep useful long-running context retrievable.
- **I06:** Establish completion through evidence against the actual outcome.
- **I07:** Review alignment and simplicity before detailed quality.
- **I08:** Keep the environment reusable, Pi-compatible, and adaptable.
- **I09:** Reassess mechanisms as models, tools, and needs change.

## Subsequent user directions

### I10. Write cleanly across every medium

Apply clear writing and construction to code, text files, and user-facing output.
When a style guide is needed, consult it before writing. Consider trusted guidance
and practitioner experience when authoring instructions for models.

Reason: quality applies to the whole working environment, including the instructions
and communication that shape the work. Particular guides and wording remain design
choices to evaluate.

### I11. Give each skill a focused task

A skill should improve a recognizable class of work, such as solution design,
source-backed research, implementation review, or a durable handoff.

Reason: focused procedures have a clear use condition and can evolve independently.
The user endorsed this granularity. The choice of skills shipped in this iteration
is provisional.

### I12. Preserve intent while exploring divergence

Keep core principles and their rationale accessible. Allow updated workflows to
prompt changes to the intent itself. Make such changes explicit and retain the old
reasoning so future sessions can understand the evolution.

Reason: the user wants freedom to learn from the rebuilt environment while retaining
access to the purpose that motivated it. The assistant maintains these records from
natural conversation; the user reviews meaningful changes at the principle level.

### I13. Make global context integral to the system

Ship global `AGENTS.md` as a required system asset, alongside a natively loaded
`APPEND_SYSTEM.md`. Provide installation assistance for both.

Reason: the user considers global context an integral part of the working environment,
so an optional personal template does not represent its intended role. This revises
the initial delivery mechanism while preserving I08 and I09.

### I14. Trial an isolated profile before whole-profile adoption, then update in place

Default to preparing and launching a persistent, gitignored profile inside this
repository. When the user chooses installation, back up and replace the entire current
Pi agent directory with the tested local profile. Keep Pi's own managed installation,
which Pi's installer may place in that directory, so `pi` keeps working. Preserve the
previous setup intact in its backup and keep the local trial available.

Reason: adding Workbench to an existing harness can retain conflicting tools,
extensions, and policy. The user wants confidence from an isolated trial before
adopting the same environment globally. This supports I02, I06, and I08. Pi's program
is the harness rather than profile content; replacing it removed the `pi` command (C17).

After adoption, upgrade an installed profile in place: refresh Workbench-owned
resources and add missing defaults while keeping sessions, credentials, and settings.

Reason: replacing the profile to adopt one package would move the user's sessions
into a backup (C26). Whole-profile replacement stays the path for first adoption.

## Current implementation direction

The user requested a first iteration to review directly:

> Instead, I want you to work on building the first iteration of v0.1 and I will
> review it directly.

Proceed with reversible, in-scope implementation choices. Treat this as a reviewable
draft. Use minimal checks and trust Pi's documented behavior. Continue working without
subagents in this session. Preserve the existing repository and global setup while
preparing the new sibling repository for review.

The user subsequently approved native global files and a trial-first whole-profile
installer with "Yes, do it." Implement that plan with reversible repository edits
and disposable-profile checks. Actual replacement of the user's global profile remains
a separate action. This supersedes the optional template, prompt extension, and
package-registration-only adoption from the initial iteration.

The package name, policy wording, and first two skills remain draft choices. See the
[native-profile decision](../decisions/002-native-profiles.md), earlier
[foundation decision](../decisions/001-foundation.md), and [release scope](../v0.1.md).
Approval of this implementation plan remains distinct from final release acceptance.

### CLM experiment

The user chose to try CLM rather than a custom `thread_memory` tool (C12). The separate `clm`
launcher is gone (C27); Workbench now bundles the patched CLM in `packages/pi-clm/`
and loads it in every prepared profile (C28). Direct context editing remains an
experiment under I08 and I09; preserving user intent under I02, I03, and I05 remains
required. See [decision 009](../decisions/009-bundled-clm.md).

### Default Claude Code provider extension

The user chose a default provider extension in every profile (C13). It is now
Earendil's pi-claude-code, which replaced pi-claude-bridge (C23) because the bridge
dropped CLM's system-prompt instructions; development Pi is 1.7.0 (C18). Every
Workbench launch loads the package pinned to a commit explicitly, default settings
declare the same package for ordinary installed-profile runs, and preparing the local
profile replaces bridge entries with it in existing settings. This is default adoption. See [decision 007](../decisions/007-claude-code-provider.md)
and the superseded [decision 004](../decisions/004-claude-bridge-default.md).

### Intent-based tool guidance

The user asked for basic system-prompt guidance on Pi's four default tools, chosen
by the model's current intent (C14). The policy directs `edit` for changing existing
code or documentation in the workspace, `read` for examining files, `write` for new
files or complete rewrites, and `bash` for searching, commands, builds, and tests.
The same section names the installed command-line tools and directs the model to
load a tool's help only when a task needs it, which keeps context small (C36).
The wording remains a draft for review.

### Personal profile extensions

The user chose to have every Workbench launch load personal extensions from the
profile's `extensions/` directory (C15). Automatic discovery of other extensions stays
disabled. See [decision 005](../decisions/005-profile-extensions.md).

### Turn annotation extension

The user asked for a browser window that opens after each agent turn to quote and
comment on parts of it while replying (C18). It opens automatically, sends from the
browser, annotates text only, and shows thinking and tool output. The window opens
tiled and unfocused next to the session's terminal when a turn ends, with a
notification and a focus hotkey (C24), and closes after a response. Blocks of text can be commented
on directly and selected with the keyboard (C19). Comments and the reply can be
dictated with live Gemini transcription that cleans up filler words and spoken edits
(C29), falling back with a notice to OpenRouter transcription when Gemini fails (C38). `/annotate new` opens the window without a turn to dictate a first message
(C30). A message that starts with a skill, prompt template, or extension command runs it (C39),
and a slash in the reply lists skills and prompt templates (C40). A bar at the top identifies the
session and shows what fills its context (C41), measured against CLM's budget (C42).
A session hub (C31), accepted by the user with a tray icon of waiting turns (C32), replaces the per-turn window
with one shared window opened by hotkey and adds a project and session manager, which
can stop (C34) and delete sessions; a block's microphone button starts a dictated comment (C33); the
hub window shows a working session's turn live, with thinking expanded and each tool's
input and output fields chosen per tool (C37); a paired phone can read and answer waiting
turns through the Stuff app, with swipe comments and dictation (C43), follow live turns
and manage sessions there (C45), and view files from project folders (C47, in progress); ntfy can
alert the phone when a turn is waiting (C44); see
[decision 010](../decisions/010-session-hub.md). It ships in this
repository and is copied into the profile's `extensions/` directory. Live acceptance
remains open. See [decision 006](../decisions/006-annotate-extension.md).

### Web access

The user chose pi-web-access as a default package in every profile, limited to
searching the web and reading pages (C25). A profile `web-search.json` keeps
`web_search`, `fetch_content`, and `get_search_content`, loaded from the first
request, and disables the rest. Unused code may stay loaded; the model's context
should stay small. Live acceptance remains open. See
[decision 008](../decisions/008-web-access.md).

## Updating this record

Apply the latest explicit user direction within the applicable instruction hierarchy.
Record a meaningful change in [changes.md](changes.md), including its source, reason,
and affected principles. Retain the original snapshot and prior versions in version
control. Keep proposed intent changes visibly separate until the user adopts them.
An experiment with a different mechanism leaves the approved intent intact unless
the user also authorizes a change to that intent.

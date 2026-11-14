# Current intent

Version: 7. Status: confirmed substance and explicit user directions, including
approved native instruction delivery, whole-profile installation, a CLM trial,
a default claude-bridge extension, basic tool guidance, and personal profile
extensions. Wording and remaining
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

### I14. Trial an isolated profile before whole-profile adoption

Default to preparing and launching a persistent, gitignored profile inside this
repository. When the user chooses installation, back up and replace the entire current
Pi agent directory with the tested local profile. Preserve the previous setup intact
in its backup and keep the local trial available.

Reason: adding Workbench to an existing harness can retain conflicting tools,
extensions, and policy. The user wants confidence from an isolated trial before
adopting the same environment globally. This supports I02, I06, and I08.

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

### CLM experiment on Pi 1.0

The user chose to try CLM and upgrade the pinned Pi version to the installed 1.0.0
(C12). Provide an opt-in isolated trial of the existing CLM extension, not the
proposed `thread_memory` tool. Ordinary launches and global configuration stay
unchanged. Direct context editing is an experiment under I08 and I09; preserving
user intent under I02, I03, and I05 remains required. Default adoption and behavioral
acceptance are not implied. See [decision 003](../decisions/003-clm-trial.md).

### Default claude-bridge extension on Pi 1.0

The user chose pi-claude-bridge as a default provider extension in every profile
(C13), now pinned to the latest release on Pi 1.5.2 (C16). Every Workbench launch
loads the pinned `npm:pi-claude-bridge` extension
explicitly, default settings declare the same package for ordinary installed-profile
runs, and preparing the local profile backfills it into existing settings. This is
default adoption, unlike the opt-in CLM trial. See
[decision 004](../decisions/004-claude-bridge-default.md).

### Intent-based tool guidance

The user asked for basic system-prompt guidance on Pi's four default tools, chosen
by the model's current intent (C14). The policy directs `edit` for changing existing
code or documentation in the workspace, `read` for examining files, `write` for new
files or complete rewrites, and `bash` for searching, commands, builds, and tests.
The wording remains a draft for review.

### Personal profile extensions

The user chose to have every Workbench launch load personal extensions from the
profile's `extensions/` directory (C15). Automatic discovery of other extensions stays
disabled. See [decision 005](../decisions/005-profile-extensions.md).

## Updating this record

Apply the latest explicit user direction within the applicable instruction hierarchy.
Record a meaningful change in [changes.md](changes.md), including its source, reason,
and affected principles. Retain the original snapshot and prior versions in version
control. Keep proposed intent changes visibly separate until the user adopts them.
An experiment with a different mechanism leaves the approved intent intact unless
the user also authorizes a change to that intent.

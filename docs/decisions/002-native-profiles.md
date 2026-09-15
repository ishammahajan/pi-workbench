# 002: Native instructions and whole-profile adoption

Status: user-approved direction, implemented and technically checked. Behavioral
review and final release acceptance remain open.

Authority: C09 through C11 in the [intent history](../intent/changes.md). This supersedes
001's prompt-extension delivery, optional global template, and package-only adoption.
The original [foundation decision](001-foundation.md) retains the earlier reasoning.

## Required native instructions

Maintain `assets/global/AGENTS.md` as global working context and
`assets/global/APPEND_SYSTEM.md` as the cross-task operating policy. Install both into
Pi's agent directory, alongside the focused skills. Keep repository development
instructions in the root `AGENTS.md`. Remove the policy-appending extension.

Reason: the user considers global context integral to the system. Native Pi files
provide the desired always-applied delivery without an optional template or a second
prompt-composition mechanism. Prompt placement supplies no new message-level priority,
and Pi retains its own context overrides and resource controls.

## Trial first, then replace the whole profile

The default script action prepares `.pi-workbench/agent/`, a persistent, gitignored
local profile, and launches Pi with that directory. Each run refreshes package-owned
instructions and skills while retaining trial credentials, settings, and sessions.
Source files own instruction updates. Initial settings are installed only when absent.

The launcher disables automatic resource discovery, explicitly supplies Workbench's
skills, and ignores project `.pi` resources. Normal project context files remain active.
It clears inherited session-path variables and reserves CLI flags that would disable
required context or bypass the chosen resource set. Environment credentials and normal
Pi tools remain available; this is harness isolation rather than a security sandbox.

Reason: the user wants to evaluate a replacement without combining competing harnesses
or changing the current global setup. A local profile can accumulate useful trial data.
Pi discovers `~/.agents/skills` separately from its agent directory, so selecting a new
agent directory alone is insufficient. Initial settings exclude that shared location
and default project trust to `never` for ordinary Pi after adoption.

## Explicit whole-directory installation

`install` validates the existing trial profile, displays the destination, and requires
interactive confirmation. It stages a full copy, renames the previous global directory
to a uniquely named sibling backup, then activates the staged copy. It copies the
profile as tested instead of refreshing from source. The local profile remains intact,
and the installed copy contains its own instruction and skill files.

Reason: merging instructions into existing global settings would retain conflicting
extensions, tools, and packages. Whole-profile replacement makes adoption match the
trial and keeps a complete recovery path. Credentials and sessions from the old setup
stay in its backup; selective migration is an explicit user action.

Reject destinations inside or containing the checkout, destinations containing the
home directory, symlinked destination roots, and symlinks or special files in the trial
profile. Stage beside the destination for same-filesystem activation. On activation
failure, restore the original profile where possible. If recovery fails, retain and
report the backup. Require idle profiles and avoid concurrent installation; process
locking and crash-journal machinery would exceed this first iteration.

## Verification and remaining authority

Use disposable profiles for repeat-run, full replacement, validation failure, copy
failure, activation rollback, and recovery-failure tests. Check launcher arguments and
exit codes, native Pi resource loading, and package exclusions. Keep the test scope
focused on package-owned behavior and documented Pi integration.

No existing global setup is changed during development. Authorization to implement the
installer is separate from choosing to run it against the user's global profile.
Technical checks establish a reviewable result; live behavioral evaluation and final
v0.1 acceptance remain with the user.

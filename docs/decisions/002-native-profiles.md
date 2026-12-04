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

`install` checks that the trial profile exists, displays the destination, and requires
interactive confirmation. It renames the previous global directory to a sibling backup,
then copies the trial profile into its place. It copies the profile as tested instead
of refreshing from source. The local profile remains intact, and the installed copy
contains its own instruction and skill files.

Reason: merging instructions into existing global settings would retain conflicting
extensions, tools, and packages. Whole-profile replacement makes adoption match the
trial and keeps a complete recovery path. Credentials and sessions from the old setup
stay in its backup; selective migration is an explicit user action.

If a copy fails, remove the partial destination and restore the original directory.
If recovery fails, retain and report the backup. Require idle profiles and avoid
concurrent installation; process locking and crash-journal machinery would exceed this
first iteration.

The first implementation also staged the copy beside the destination, used UUID backup
names, and rejected unsafe destinations as well as symlinks and special files in the
trial profile. Commit `757a6b1` removed those steps. The user chose to keep the simpler
installer and correct the documentation (C17).

### Keep Pi's managed installation

Pi's installer can place Pi itself inside the agent directory: the `pi` command in
`bin/` and its releases in `install/`, marked by `install/managed-install.json`. These
files are the harness, not profile content. When the old directory has that marker,
copy `bin/` and `install/` into the new profile without resolving symlinks, so the
relative links in Pi's releases keep pointing inside the new profile. The backup keeps
its copy and stays complete.

Reason: whole-directory replacement moved Pi into the backup and removed the `pi`
command (C17). A documented reinstall step would leave `pi` broken after every
installation. Refusing installation would require moving Pi out of the agent directory
first.

Verification: a profile test covers the carried-over launcher, a relative link kept
unchanged, the complete backup, and an unmarked `bin/` that stays behind. A disposable copy
of a real Pi 1.6.1 installation ran `pi --version` after installation and deletion of
its backup.

### Update an installed profile in place

`update` applies the same refresh as trial preparation to the installed destination
(C26): instruction files, Workbench skills and extensions, missing default packages,
and `web-search.json` when absent. Sessions, credentials, other settings, and personal
extensions stay. It refuses a destination without `settings.json`, so first adoption
still goes through `install`. It needs no confirmation and makes no backup, because it
replaces only files that the checkout owns.

Reason: replacing the whole profile for each upgrade moved the user's sessions into a
backup. Alternative: carry sessions and credentials over during replacement. That still
discards settings and tools changed in the installed profile.

## Verification and remaining authority

Use disposable profiles to test repeat preparation, replacement with backup, a fresh
destination, and carry-over of Pi's managed installation. Check launcher arguments and
exit codes, native Pi resource loading, and package exclusions. Keep the test scope
focused on package-owned behavior and documented Pi integration.

No existing global setup is changed during development. Authorization to implement the
installer is separate from choosing to run it against the user's global profile.
Technical checks establish a reviewable result; live behavioral evaluation and final
v0.1 acceptance remain with the user.

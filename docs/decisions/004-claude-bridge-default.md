# 004: Default claude-bridge extension

Status: superseded by [007](007-claude-code-provider.md) (C23), which replaces the
bridge with Earendil's pi-claude-code and keeps this mechanism.

Authority: C13 in the [intent history](../intent/changes.md). The user asked for
[pi-claude-bridge](https://pi.dev/packages/pi-claude-bridge) to be present by
default in all profiles, as a provider extension rather than an opt-in trial.

## Mechanism

Pin `pi-claude-bridge` to 0.12.0 in development dependencies and export
`claudeBridgePackage = "npm:pi-claude-bridge@0.12.0"` from the launcher.
Bridge 0.12.0 needs Pi 1.5.1 or newer, so development Pi is pinned to 1.5.2,
matching the installed version (C16; earlier pins were bridge 0.9.2 and Pi 1.0.0).
Every launch passes `--extension claudeBridgePackage` explicitly while keeping
`--no-extensions` isolation; the `clm` command adds its package on top. Default
settings declare the same package, so ordinary `pi` runs using an installed
profile resolve it through normal package handling. Preparing the local profile
backfills the package into existing `settings.json` files that lack any
`pi-claude-bridge` entry, while leaving other settings and any already-present
bridge entry untouched.

Reason: per-launch `--extension` selection alone does not survive whole-profile
installation, and settings alone do not apply under the launcher's
`--no-extensions` isolation. Using both keeps the trial and the installed profile
consistent. This extends the resource-selection mechanism in
[002](002-native-profiles.md) and contrasts with the opt-in trial in
[003](003-clm-trial.md).

Alternative: keep the bridge opt-in like CLM, or register it only via
`pi install` in each profile. Both leave some launches without the provider the
user asked to be default.

## Boundaries

The `?name=claude` gallery parameter selects a view, not a separate package; the
installed source is the whole `pi-claude-bridge` package. Unreadable existing
settings files are left untouched for Pi to report. A first launch needs network
access to download the package into the profile.

## Verification and acceptance

Check launcher selection, settings declaration and backfill, version consistency
with the development dependency, and explicit loading with Pi 1.5.2 in a
disposable profile with zero errors. Live acceptance remains with the user:
confirm Claude models appear and provider behavior is wanted in every profile.

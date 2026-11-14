# 005: Load personal extensions from the profile

Status: user-requested change. Behavioral acceptance remains open.

Authority: C15 in the [intent history](../intent/changes.md). The user wanted a
personal turn-end hook in the Workbench profile and chose to have the launcher load
extensions from the profile rather than pass them by hand.

## Mechanism

Export `profileExtensions(profile)` from the launcher. It lists
`<profile>/extensions/` with Pi's discovery rule: direct `.ts` or `.js` files and
subdirectories containing `index.ts` or `index.js`. Each launch passes them as
explicit `--extension` paths after the claude-bridge package and, for `clm`, the CLM
package. A missing directory selects nothing. `--no-extensions` stays, so settings
`extensions` entries, project `.pi/extensions/`, and built-in extensions remain off.

Reason: `--no-extensions` disables discovered and configured extensions, and the
launcher reserves `-e`, so a profile extension otherwise cannot load under Workbench.
Explicit paths keep the rest of the isolation from [002](002-native-profiles.md),
[003](003-clm-trial.md), and [004](004-claude-bridge-default.md). An installed
profile loads the same directory through Pi's normal discovery.

Alternative: pass `-e` per launch, or install the extension only in the global
profile. The launcher rejects `-e`, and the global profile does not apply to
Workbench launches.

## Boundaries

Profile extensions are personal, machine-local, and gitignored with the trial
profile. They run with full process permissions, like any Pi extension. Only the
user's own profile directory is trusted; project extensions stay disabled.

## Verification and acceptance

A launcher test checks selection and order. A disposable-profile check loaded a
turn-end extension with zero errors and ran its `agent_settled` handler. Live
acceptance remains with the user.

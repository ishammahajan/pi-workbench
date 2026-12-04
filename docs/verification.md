# Foundation verification

## CLM trial on Pi 1.0.0

Historical: the `clm` command and its loading test were removed (C27).

Review type: author self-review. Environment: Linux, Node.js 24.11.1, Pi 1.0.0,
TypeScript 5.9.3, and `@lolipopshock/pi-clm` 1.0.0.

Observed results:

- `npm run check`: type checking and all six current tests passed. The added tests
  cover opt-in versioned selection and Pi's actual resource loader with CLM, native
  instructions, and the two skills in a disposable profile. Automatic extension
  discovery stays disabled. The loader test uses the development package offline.
- A separate disposable-profile check resolved the actual
  `npm:@lolipopshock/pi-clm@1.0.0` source, loaded one extension with zero errors,
  and exposed `clm` and `clm-compact`. Settings remained unchanged, with no package
  registration. The temporary profile and downloaded package were removed.
- The previously reviewed upstream CLM checkout passed type checking and all 182
  upstream tests against Workbench's Pi 1.0.0 dependencies. Those lifecycle tests
  use simulated contexts; they are not live model evaluations.
- `npm audit` reported one high-severity transitive `brace-expansion` advisory in
  Pi's dependency tree. No unrelated dependency override or audit fix was applied.
- No model request, global profile installation, or live behavioral evaluation was
  performed. Preservation of intent and actual cost remain user trial criteria.

The `clm` command is per-launch selection, not persisted global adoption. See
[decision 003](decisions/003-clm-trial.md) and the README for launch and resume commands.

## Historical native-profile verification

The following records the earlier implementation, not the current test count or a
fresh verification of every historical installer guarantee.

Updated: 2026-09-15 UTC. Review type: author self-review.

Environment: Linux, Node.js 24.11.1, npm 11.6.2, Pi 0.85.1, and TypeScript 5.9.3.
Node.js 22.19 is the declared minimum; execution at that minimum remains untested.

### Native-profile revision

Observed results:

- `npm run check`: passed type checking and all 10 tests.
- `git diff --check` passed, local Markdown file links resolved, and the moved system
  policy matched its previous content exactly. Git ignored the generated local profile.
- Primary language-server checks confirmed all three code files. The session diagnostic
  check reported no remaining issues after triaging generic CLI logging and intentional
  validation throws. A Markdown language-server check for root `AGENTS.md` timed out;
  its separate Markdown lint check passed.
- Profile preparation installs both native instruction files and both skills, refreshes
  package-owned assets on repeat runs, and retains local settings, login data, and sessions.
- Installation copies the tested profile rather than untried source edits. Tests cover
  full backup, repeat installation, a fresh destination, copy failure, activation
  rollback, and retained backup paths when recovery also fails.
- Preflight rejects unsafe destination overlaps, symlinked profiles and destination
  roots, missing policy, invalid settings, and an `AGENTS.override.md` that would
  replace the required global context.
- Launcher checks verify argument forwarding, working-directory preservation, inherited
  session-variable isolation, reserved resource flags, and child exit codes. Automated
  installation requires interactive confirmation rather than accepting piped approval.
- Native Pi resource loading passed in separate processes for both trial and installed
  profiles. Each loaded both instruction files and exactly the two Workbench skills,
  with zero extensions or extension errors. A conflicting shared `.agents/skills` skill
  and project extension/policy were excluded; project `AGENTS.md` remained available.
- The shared-skill check exposed Pi's literal glob handling: `~` requires expansion,
  and a broad `**` prefix misses dot-prefixed ancestors. Initial settings now expand
  the home path before storage, and the check passes beneath hidden temporary parents.
- A one-off pseudo-terminal check exercised the actual CLI confirmation. Cancellation
  preserved the destination; typing `replace` installed the profile and retained the
  original directory in its complete backup. All fixtures were disposable.
- `node scripts/pi-workbench.mjs run -- --version` created the repository-local profile
  and successfully invoked Pi 0.85.1. This made no model request or global installation.

The package-content test verifies required assets, the launcher, skills, and intent
records, and excludes the local profile, dependencies, and removed extension/template
resources. The installer and launcher use only Node's standard library.

## Repeat the automated checks

```sh
npm ci --include=dev --ignore-scripts
npm run check
```

Tests use temporary copies and destinations. The native-loading test uses Pi's public
`DefaultResourceLoader` and `SettingsManager` with an isolated home and agent directory.
It exercises launcher-equivalent discovery options and native installed-profile
settings without making a model request. Tests do not replace the user's global setup.

## Earlier iteration

The 2026-09-07 self-review checked the initial prompt extension and optional template:
type checking, three tests, and one isolated native resource-loading smoke check passed.
That delivery mechanism is now superseded by the
[native-profile decision](decisions/002-native-profiles.md). Its previous implementation
and verification details remain available in version control.

## Remaining limits

- The policy and skills have not been evaluated in live model conversations. A full
  interactive Pi TUI session remains a user review task; the terminal test covers the
  installer's confirmation flow.
- No independent reviewer or subagent was used, following the current session direction.
- Other Pi versions, operating systems, filesystem crash recovery, concurrent installs,
  and installation while profiles are active remain untested. Keep profiles idle and
  retain backups. The installer attempts recovery from reported activation failures;
  it supplies no crash journal or process lock.
- Configuration isolation retains project context and ordinary tool access. Explicit
  Pi flags, trust decisions, environment variables, and subsequent profile edits can
  change behavior. Prompt placement supplies no additional enforcement boundary.
- Profiles and backups can hold credentials and session data. Git/package exclusions
  protect distribution; users still own local retention and intentional migration.
- The real global profile has not been replaced. Technical verification and plan
  approval remain separate from adoption and final acceptance of v0.1.

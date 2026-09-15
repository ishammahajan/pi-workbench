# First-iteration verification

Recorded: 2026-09-07 UTC. Review type: author self-review.

Environment: Linux, Node.js 24.11.1, npm 11.6.2, Pi 0.85.1, and TypeScript 5.9.3.
Node.js 22.19 is the declared minimum based on the selected Pi version and native
TypeScript support; execution at that minimum has not been tested here.

## Observed results

- `npm run check`: passed type checking and all three tests.
- Language-server diagnostics: zero findings across the extension, both test files,
  and all 13 Markdown files. The final session diagnostic check reported no issues.
- Native Pi resource loading: one extension and both package skills loaded without
  extension errors, using temporary directories and in-memory settings. Context-file
  loading was disabled. No model request was made.
- Package review found a README link to an omitted root `AGENTS.md`; the file was
  added to the package allowlist and the resource test. The final package check
  included 15 files, with zero broken local Markdown file links.
- The runtime policy contains 406 words. It uses one hook and no custom tools or
  persistent runtime state.
- The existing orchestration repository retained its pre-existing changes to
  `extensions/emc.ts` and untracked `docs/orchestration_v2/`. This work made no edits
  there and did not register the new package in the user's global configuration.

## Repeat the checks

From the repository root:

```sh
npm ci --include=dev --ignore-scripts
npm run check
```

The first two tests exercise our registered callback: preserving the supplied prompt
and using the current prompt on each invocation. The third inspects `npm pack
--dry-run` output for the declared resources and required policy documents. These
checks focus on package-owned behavior and rely on Pi for its documented lifecycle.

The one-off loading check used Pi's public `DefaultResourceLoader` with this checkout
in `SettingsManager.inMemory({ packages: [root] })`, a temporary working directory,
a temporary agent directory, and context files, prompt templates, and themes disabled.
It checked `getExtensions()` for one extension and zero errors, and `getSkills()` for
`design-solution` and `review-work` originating in this package. Temporary files were
removed after the check. The README provides the separate-profile interactive review
procedure.

## Remaining limits

- The policy and skills have not been evaluated in live model conversations.
- The interactive review procedure has not been exercised through a full TUI session.
- No independent reviewer or subagent was used, as requested for this session.
- Compatibility with other Pi versions and operating systems remains untested.
- Existing third-party instructions may conflict when combined with this package.
  Review them before adoption; prompt placement alone cannot resolve every conflict.
- Technical checks establish a reviewable draft. User review, refinement, and final
  acceptance of v0.1 remain pending.

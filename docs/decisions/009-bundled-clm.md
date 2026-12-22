# 009: Bundle the patched pi-clm

Status: user-directed. Behavioral acceptance remains open.

Authority: C28 in the [intent history](../intent/changes.md). After the `clm`
launcher was removed (C27), the user asked Workbench to declare CLM itself: "Why
don't we change the repository directory to a subfolder here and commit it?"

## Reason

Workbench needs the patched CLM, and the patch is not published anywhere Workbench
could pin. Upstream 1.1.0 replays the model's thinking as text in notes made from
incomplete tool calls, and the Anthropic API refuses the next request. The user
declined an upstream pull request. Keeping the patched source in this repository
makes it portable without a fork.

## Mechanism

- **Source:** `packages/pi-clm/`, imported with `git subtree add` from the local
  clone's `fix/note-without-thinking` branch. The history is kept: upstream v1.1.0
  (`d7ab949`), the fix (`3228051`), and the steering brief change (`4a8dedd`).
- **Budget event:** a local patch to `updateStatus` in `src/index.ts` emits
  `pi-clm:budget` with the configured budget, or undefined when CLM is off or has none,
  for the annotate window's session bar (C42).
- **Loading:** preparing a profile copies the package into `extensions/pi-clm/`, like
  the annotate extension, leaving out `.github/`, `src/__tests__/`, and `node_modules/`.
  The launcher loads it through the personal-extension path, and an installed profile
  loads it through discovery. Pi supplies CLM's imports (`@earendil-works/*` and
  `typebox`), so it needs no install.
- **Duplicates:** preparing or updating a profile removes `pi-clm` package entries
  from npm, GitHub, or a local `pi-clm` path, so CLM loads only once.
- **Steering:** `PI_CLM_STEERING` remains the user's choice. The bundled brief is at
  `extensions/pi-clm/steering/house-brief.md` in the profile.
- **Check:** the profile loading test confirms that Pi loads the bundled CLM with zero
  errors and registers `/clm`.

## Alternatives

- **Fork and pin a commit:** portable, but needs a repository the user maintains.
- **Wait for an upstream release:** the user declined to propose the fix.
- **Git submodule:** keeps a separate history, but the patch would still need a
  hosted remote for other checkouts.

## Limits

- CLM's own tests need `tsx` (its sources use TypeScript parameter properties), which
  Workbench does not depend on. Run them in a pnpm install of `packages/pi-clm/` when
  changing it; `npm run check` only checks that it loads.
- Upstream changes arrive with `git subtree pull --prefix=packages/pi-clm`, and the
  local patch may need to be reapplied.

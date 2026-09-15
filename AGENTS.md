# Developing Pi Workbench

This repository contains a small Pi policy extension, focused skills, and the intent
records for rebuilding the user's working environment. The first iteration is a
reviewable draft. Preserve the user's current intent while revising the design.

## Read before consequential changes

Read `docs/intent/current.md` and the relevant decision in `docs/decisions/`.
Consult `docs/intent/initial.md` for the original rationale when reconsidering a
principle. Maintain these records from natural user discussion. Present meaningful
intent changes for user judgment; keep implementation choices visibly provisional
until accepted. The latest explicit user direction applies within the governing
instruction hierarchy, with its rationale recorded for continuation.

## File responsibilities

- `extensions/foundation.ts`: one public Pi hook that appends the package policy.
- `policy/system.md`: the single maintained runtime policy.
- `skills/*/SKILL.md`: focused, on-demand task procedures.
- `templates/global-AGENTS.md`: optional user-context example, never auto-installed.
- `docs/intent/`: original intent, current intent, and revisions with rationale.
- `docs/decisions/`: implementation choices and alternatives.
- `tests/`: minimal checks of package-owned behavior and assets.

## Commands and style

Run `npm ci --include=dev --ignore-scripts` to install development dependencies and
`npm run check` for type checking and tests. The checks need Node.js 22.19 or newer.
Use `.editorconfig`, TypeScript ESM, double-quoted strings, and descriptive names.
Keep code direct and dependencies proportionate to the work. Follow Pi's public
extension API and inspect its documentation before changing the integration.

Write plain, precise prose. Consult applicable style guidance before writing when
a meaningful style decision needs it. See `docs/instruction-sources.md` for the
instruction-authoring references already considered. Preserve important warnings,
qualifications, and exact source excerpts. Keep each rule in one maintained place.

## Boundaries and verification

An explicit implementation request authorizes reversible in-scope changes. Keep
reviews and questions within their scope. Ask before changing global Pi configuration,
installing global policy, publishing, or modifying the old orchestration repository.
Keep generated `node_modules/`, package archives, and local session data out of Git.

Inspect the actual result for alignment and simplicity before detailed quality.
Use minimal relevant checks and trust Pi's documented mechanisms. Report checks and
limitations accurately. A self-review remains a self-review. Keep user acceptance
separate from technical checks and describe the first iteration as pending review.

# Developing Pi Workbench

This repository contains native Pi profile assets, a trial launcher and installer,
focused skills, and intent records for rebuilding the user's working environment.
The first iteration is a reviewable draft. Preserve the user's current intent while
revising the design.

## Read before consequential changes

Read `docs/intent/current.md` and the relevant decision in `docs/decisions/`.
Consult `docs/intent/initial.md` for the original rationale when reconsidering a
principle. Maintain these records from natural user discussion. Present meaningful
intent changes for user judgment; keep implementation choices visibly provisional
until accepted. The latest explicit user direction applies within the governing
instruction hierarchy, with its rationale recorded for continuation.

## File responsibilities

- `assets/global/AGENTS.md`: required global working context.
- `assets/global/APPEND_SYSTEM.md`: the single maintained runtime policy.
- `assets/global/settings.json`: initial profile settings.
- `scripts/pi-workbench.mjs`: local trial launcher and whole-profile installer.
- `skills/*/SKILL.md`: focused, on-demand task procedures.
- `.pi-workbench/`: gitignored trial data, potentially including credentials.
- `docs/intent/`: original intent, current intent, and revisions with rationale.
- `docs/decisions/`: implementation choices and alternatives.
- `tests/`: minimal checks of package-owned behavior and assets.

## Commands and style

Run `npm ci --include=dev --ignore-scripts` to install development dependencies and
`npm run check` for type checking and tests. The checks need Node.js 22.19 or newer.
Use `.editorconfig`, ESM, double-quoted strings, and descriptive names. The Node
launcher is checked JavaScript; tests use TypeScript. Keep code direct and dependencies
proportionate to the work. Inspect Pi's public documentation before changing the
integration.

Write plain, precise prose. Consult applicable style guidance before writing when
a meaningful style decision needs it. See `docs/instruction-sources.md` for the
instruction-authoring references already considered. Preserve important warnings,
qualifications, and exact source excerpts. Keep each rule in one maintained place.

## Releasing hub changes

A running hub keeps its old code until it restarts. The user may be working from their
phone, so do the release yourself, but only after they approve it:

1. Finish the change and run `npm run check`. A hub that fails to start cuts off the
   phone, and only the laptop can fix that.
2. Tell the user what will be committed, pushed, deployed, and restarted, and that the
   restart ends every session the hub runs. Wait for a clear yes. Approval covers that
   release only, not later ones.
3. Commit and push. If the phone protocol changed, also commit, push, and deploy Stuff
   (`~/dev/projects/stuff.isham`, see **Deployment** in its `CLAUDE.md`), and wait until
   the deployment succeeds.
4. As the last action of the turn, run `hub/restart.sh`. Never run
   `systemctl --user restart pi-hub` from a session, because it ends that session.
5. Tell the user to wait about two minutes, reload the Pi screen, and resume the session
   under Projects. When they return, check `journalctl --user -u pi-hub-restart -u pi-hub`.

## Boundaries and verification

An explicit implementation request authorizes reversible in-scope changes. Keep
reviews and questions within their scope. Ask before changing global Pi configuration,
installing global policy, publishing, or modifying the old orchestration repository.
Keep generated `node_modules/`, package archives, and local session data out of Git.
Test installation with disposable profiles. Keep the real global profile untouched
unless the user explicitly chooses adoption. Preserve complete backups during replacement.

Inspect the actual result for alignment and simplicity before detailed quality.
Use minimal relevant checks and trust Pi's documented mechanisms. Report checks and
limitations accurately. A self-review remains a self-review. Keep user acceptance
separate from technical checks and describe the first iteration as pending review.

# 001: A small Pi-native foundation

Status: historical first draft. The [native-profile decision](002-native-profiles.md)
supersedes policy-extension delivery, optional global context, and package-only
adoption. The other foundational choices remain draft choices pending user review.

Authority: the user requested the first iteration of v0.1 for direct review (C08 in
[the intent history](../intent/changes.md)). The choices below are reversible
implementation decisions, distinct from the confirmed intent.

## Decisions

### Use a separate repository

Use the provisional name `pi-workbench` and version `0.1.0-alpha.1`. Leave the old
repository and global configuration intact. Mark the package private while its name,
license, and release direction are undecided.

Reason: the old installation stays usable and the new result can be reviewed on its
own merits. This supports I08 and I09 without requiring a migration decision now.

### Deliver the policy through one small extension

Keep the runtime text in `policy/system.md`. Read it at extension load and append it
to the supplied prompt in Pi's public `before_agent_start` hook. Use Pi's native
reload, package discovery, resource controls, and session lifecycle. The extension
registers one hook and supplies no tools, UI, scheduler, or custom session state.

Reason: this keeps the package self-contained and makes activation reversible through
Pi's resource controls. The prompt preserves existing content, and subsequent turns
use the current prompt supplied by Pi. An empty or unreadable policy surfaces as an
extension load error. Editing the policy takes effect on reload.

Alternative: copy or merge policy into the actual global `AGENTS.md`. That provides
native context loading but introduces setup, ownership, update, and removal behavior.
Keep that choice open if the user prefers file-based management.

Pi includes context files and skill metadata in its assembled system-prompt string.
Placement alone creates no separate message-level priority for these resources.
Prompt rules express desired behavior; reliable access restrictions require runtime
controls designed for that purpose.

### Keep global context user-owned

Supply `templates/global-AGENTS.md` as an optional example. It holds a default prose
reference and guidance for local additions. It is never installed or injected by the
extension. Keep repository development instructions in the root `AGENTS.md`.

Reason: personal context and package policy have different owners and update cycles.
A single maintained copy of each rule helps prevent divergence and prompt bloat.
The setup documentation requires review of existing policy conflicts before adoption.

### Start with solution design and work review skills

Ship two focused skills: `design-solution` and `review-work`. They are adaptive
procedures with specific use conditions. Pi supplies the catalog and basic loading
instructions. The package adds no generic work skill or fixed development gates.

Reason: these two task classes support consequential decisions and evidence-based
completion, directly serving I01, I02, I06, I07, and I11. Research and handoff skills
remain candidates for a later iteration with a demonstrated need.

### Preserve intent separately from runtime instructions

Keep the original rationale, current intent, and change history under `docs/intent/`.
Make this repository's development instructions point to them. Load them for work on
this environment and when reconsidering its principles. Runtime policy remains short
and independent of this repository's release history.

Reason: I03, I05, and I12 require retrievable reasoning while routine sessions benefit
from a small amount of always-visible guidance. The assistant maintains the records
from natural user discussion, with material revisions under user authority.

### Use small checks for our own behavior

Use TypeScript's checker, Node's built-in test runner, and a package-content check.
Test our hook's prompt composition and fresh-turn behavior. Perform one isolated Pi
resource-loading smoke check during development. Keep behavioral review manual in
this iteration. Trust Pi's documented lifecycle and discovery behavior.

Reason: this matches the user's testing preference. A custom harness, automatic model
evaluation system, installer suite, and extensive Pi mocks would exceed this scope.

## Revisit when

- User review changes the policy, linguistic defaults, or ownership split.
- A focused task demonstrates a missing skill or runtime capability.
- Real use exposes instruction conflicts, unnecessary ceremony, or weak continuation.
- Package distribution needs a license, public identity, or managed global-file setup.
- A new Pi API changes the smallest suitable integration mechanism.

Consult [instruction sources](../instruction-sources.md) before revising the style
strategy. Treat source advice as evidence to adapt, and record outcomes from actual use.

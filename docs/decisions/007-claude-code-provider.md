# 007: Earendil's Claude Code provider replaces the bridge

Status: user-requested default. Behavioral acceptance remains open. Supersedes the
package choice in [004](004-claude-bridge-default.md); its mechanism stays.

Authority: C23 in the [intent history](../intent/changes.md). The user chose to
replace pi-claude-bridge with
[earendil-works/pi-claude-code](https://github.com/earendil-works/pi-claude-code),
the provider from Pi's authors, as the default in every profile.

## Reason

Under the bridge, CLM's budget notes reached the model, but its editing protocol and
steering brief did not. CLM adds them by returning `systemPrompt` from
`before_agent_start`, a route the bridge's README lists as dropped. In session
`01a226ea…` the model knew it was near the budget, did not know how to edit the
mirror, and never produced a revision. pi-claude-code instead sends the system prompt
from the context Pi gives the provider and rebuilds each request from Pi's own
history, so extension changes to both should reach Claude. This is from its
documentation and source; a CLM session has not yet confirmed it.

## Mechanism

As in 004: every launch passes the package with `--extension` while keeping
`--no-extensions`, and default settings declare it for ordinary installed-profile
runs. The package has no npm release or tags, so it is pinned to commit `d5b5e04`
as `git:github.com/earendil-works/pi-claude-code@<commit>`; the development
dependency uses the same commit for the offline loading test.

Preparing the local profile removes `npm:pi-claude-bridge` entries from existing
settings and adds the pinned package, unless a pi-claude-code source at any ref is
already present. Other packages stay. An installed global profile changes only
through installation or an explicit user edit.

## Trade-offs

- Branches, edits and changed settings start a fresh Claude Code process that
  replays the conversation. CLM edits and its per-request notes may cause this often,
  which is slower and may use more quota.
- A request that no longer lines up with Pi's history fails instead of guessing.
- The README warns that `claude -p` usage billing may change. Requests charged to
  usage credits fail unless `PI_CLAUDE_CODE_ALLOW_USAGE_CREDITS` is set.
- No subagents or Claude Code session-file sync, which the bridge offered.
- Claude Code must be installed and logged in (`claude auth login`). A first launch
  needs network access to clone the package.

Alternative: keep the bridge and patch CLM to add its text through
`systemPromptOptions.sections`, which the bridge forwards. That fixes CLM only and
modifies an upstream package.

## Verification and acceptance

Check launcher selection, settings declaration, bridge replacement, pin
consistency, and explicit loading with Pi 1.7.0 with zero errors. Live acceptance
remains with the user: in a CLM session past a reminder, the model edits the mirror
by the protocol without searching for it, `/clm status` shows a revision, and turns
do not fail on history mismatch.

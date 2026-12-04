# 003: Opt-in CLM trial on Pi 1.0

Status: withdrawn. C27 in the [intent history](../intent/changes.md) removed the `clm`
launcher command, its pinned package, and its loading test. The record below is kept
for its rationale. Workbench now bundles the patched CLM instead; see
[decision 009](009-bundled-clm.md).

Authority: C12 in the [intent history](../intent/changes.md). The user chose to try
CLM rather than implement the proposed `thread_memory` tool, and requested that
Workbench's pinned Pi version match the installed version, 1.0.0.

## Mechanism

Pin development Pi to 1.0.0 and `@lolipopshock/pi-clm` to 1.0.0. Add a `clm` launcher
command that prepares the existing isolated profile and explicitly supplies
`--extension npm:@lolipopshock/pi-clm@1.0.0`. Keep `--no-extensions` and the other
resource-isolation flags. Ordinary `run` stays unchanged.

Before withdrawal, the pin moved to 1.1.0, tagged on GitHub but not published to npm,
as `git:github.com/lolipopshock/pi-clm@d7ab949`.

Use Pi's native package resolution, not a vendored copy or Workbench-specific
context manager. The CLM development dependency supports a repeatable offline
resource-loading test. Runtime package resolution uses the trial profile's package
cache and may need network access on first use. This command does not register a
package in settings or change global configuration.

Reason: the user explicitly prefers experimenting with direct context editing.
An opt-in command supplies a reversible trial without making the extension a required
part of every Workbench session. This refines the resource-selection mechanism in
[002](002-native-profiles.md), not the intent-preservation principles.

Keep upstream CLM defaults, including unrestricted conversation editing, overflow
guarding, and automatic-compaction coordination. Do not introduce a custom steering
policy, parity switches, replacement compactor, or additional memory tool in this
increment. Native Workbench policy and durable intent records remain authoritative.

## Boundaries

CLM 1.0.0 mirrors conversation context into a private temporary file, accepts edits
at turn boundaries, and stores branch-local projection checkpoints without rewriting
raw history. The real system prompt is not editable through that mirror. Nevertheless,
the agent can remove or rewrite user messages in its effective context. Storage survival
does not guarantee preservation of user intent.

Resume experiments with the `clm` launcher command. Without the extension, Pi uses
its native context rather than the stored CLM projection. `/clm off` uses raw context;
`/clm reset` discards the projection. Native manual compaction resets CLM's projection.
Temporary mirrors and withheld-output files are not durable handoff records.

The whole-profile installer is unchanged. It copies cached files but does not persist
this per-launch extension selection. Global CLM adoption needs a separate explicit
choice and integration change.

## Verification and acceptance

Check launcher selection, version consistency, preservation of native instructions
and skills, and CLM loading with Pi 1.0.0 in a disposable profile. Keep automated
checks offline by loading the installed development package. Separately smoke-check
Pi's versioned npm source resolution in a disposable profile, with no model request.

Live acceptance remains with the user: observe whether repeated edits preserve
constraints, decisions, verification status, and access to evidence; test resume and
branching during real work; measure actual cost and latency rather than assuming that
smaller context is cheaper. Do not treat successful loading as behavioral validation.

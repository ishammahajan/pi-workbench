# Initial intent baseline

## Status and provenance

This records the substance of the intent synthesis the user confirmed with:

> Yes, my intent is captured well.

It is transcribed from the recreation discussion during the first implementation.
The wording and rationale below paraphrase that confirmed synthesis. The user has
not yet reviewed this document's exact wording. Keep this snapshot as the original
reference; record subsequent directions in [current.md](current.md) and
[changes.md](changes.md).

## Purpose

Rebuild the working environment from the ground up using stronger models and
harnesses. Preserve the underlying intent while reconsidering historical design
choices. The environment should support useful work across projects and task types.

## Principles and rationale

### I01. The parent owns judgment and integration

The parent interprets the user's request, chooses actions, integrates evidence and
worker results, and communicates with the user. It retains adaptive judgment.

Reason: someone must preserve the whole outcome across narrower investigations,
implementation steps, and compressed handoffs. The parent has that responsibility.

### I02. The user retains authority

The user owns intent, material choices, authorization, and final acceptance where
required. The environment makes those decisions visible and preserves them.

Reason: a technically competent result can still miss what the user wanted or
exercise authority the user kept for themselves.

### I03. Preserve intent throughout the work

Carry the outcome, priorities, constraints, and reasoning through interpretation,
design, planning, delegation, execution, review, and continuation.

Reason: summaries and handoffs can preserve activity while losing the reason for
that activity. The environment should make meaningful drift detectable.

### I04. Delegate selectively

Delegate when fresh or disposable context, independent review, useful tools, or
parallel work add value. Direct parent work remains a useful default.

Reason: delegation has coordination and integration costs. Its value depends on
the task and the available models and capabilities.

### I05. Support long-running continuity

Preserve useful evidence, decisions, rationale, and continuation information in
retrievable forms suited to the work.

Reason: important understanding should remain available beyond a single context
window or session. The storage mechanism can evolve.

### I06. Establish completion through evidence

Check the actual result against the user's outcome. Keep uncertainty and incomplete
work visible, and distinguish verification from user acceptance.

Reason: successful tool calls, worker reports, and procedural completion each cover
only part of whether the work is useful and correct.

### I07. Review alignment and simplicity before detail

First check intent, scope, and whether the approach is appropriately simple. Then
check correctness, quality, and relevant failure modes. Value independent review
when it adds evidence.

Reason: detailed polishing and self-confirming tests can leave a fundamental
misalignment or unnecessary architecture untouched.

### I08. Keep the environment reusable and adaptable

Support customization across projects and task types, with Pi-compatible mechanisms
and modular capabilities.

Reason: tools, models, and ways of working will change. Clear boundaries let useful
capabilities evolve while preserving the underlying working principles.

### I09. Treat mechanisms as revisable choices

Reconsider the old worker taxonomy, development gates, schemas, installers, tool
bundles, model routing, and memory implementation on their merits.

Reason: historical solutions reflect earlier constraints. Their presence in the old
repository supplies evidence to consider, rather than a requirement to reproduce.

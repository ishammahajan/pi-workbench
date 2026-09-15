# Current intent

Version: 1. Status: confirmed substance and explicit user directions, transcribed
for review in the first iteration. The implementation choices remain provisional.

## Outcome

Build a Pi-compatible, modular working environment from scratch. Preserve the user's
intent and reasoning while allowing both the design and the intent to evolve through
explicit user direction. A finished v0.1 establishes a foundation for the larger
repository; the broader goals remain visible after that release.

## Continuing principles

The [initial baseline](initial.md#principles-and-rationale) supplies the rationale
for these continuing principles:

- **I01:** The parent owns judgment, integration, and user communication.
- **I02:** The user retains intent, material decisions, authorization, and acceptance.
- **I03:** Preserve intent and reasoning through work and handoffs.
- **I04:** Delegate when the added value justifies the cost.
- **I05:** Keep useful long-running context retrievable.
- **I06:** Establish completion through evidence against the actual outcome.
- **I07:** Review alignment and simplicity before detailed quality.
- **I08:** Keep the environment reusable, Pi-compatible, and adaptable.
- **I09:** Reassess mechanisms as models, tools, and needs change.

## Subsequent user directions

### I10. Write cleanly across every medium

Apply clear writing and construction to code, text files, and user-facing output.
When a style guide is needed, consult it before writing. Consider trusted guidance
and practitioner experience when authoring instructions for models.

Reason: quality applies to the whole working environment, including the instructions
and communication that shape the work. Particular guides and wording remain design
choices to evaluate.

### I11. Give each skill a focused task

A skill should improve a recognizable class of work, such as solution design,
source-backed research, implementation review, or a durable handoff.

Reason: focused procedures have a clear use condition and can evolve independently.
The user endorsed this granularity. The choice of skills shipped in this iteration
is provisional.

### I12. Preserve intent while exploring divergence

Keep core principles and their rationale accessible. Allow updated workflows to
prompt changes to the intent itself. Make such changes explicit and retain the old
reasoning so future sessions can understand the evolution.

Reason: the user wants freedom to learn from the rebuilt environment while retaining
access to the purpose that motivated it. The assistant maintains these records from
natural conversation; the user reviews meaningful changes at the principle level.

## Current implementation direction

The user requested a first iteration to review directly:

> Instead, I want you to work on building the first iteration of v0.1 and I will
> review it directly.

Proceed with reversible, in-scope implementation choices. Treat this as a reviewable
draft. Use minimal checks and trust Pi's documented behavior. Continue working without
subagents in this session. Preserve the existing repository and global setup while
preparing the new sibling repository for review.

The package name, policy wording, delivery split, first two skills, and repository
layout are assistant-selected draft choices. Their presence is not user acceptance.
See the [foundation decision](../decisions/001-foundation.md) for rationale and the
[release scope](../v0.1.md) for boundaries.

## Updating this record

Apply the latest explicit user direction within the applicable instruction hierarchy.
Record a meaningful change in [changes.md](changes.md), including its source, reason,
and affected principles. Retain the original snapshot and prior versions in version
control. Keep proposed intent changes visibly separate until the user adopts them.
An experiment with a different mechanism leaves the approved intent intact unless
the user also authorizes a change to that intent.

---
name: design-solution
description: Compare meaningful solution alternatives and produce an evidence-backed recommendation. Use when designing a substantial change or reconsidering an architectural decision.
---

# Design a solution

Improve the quality and traceability of a consequential design choice. Keep the
procedure proportionate to the decision; use the sections below as guidance.

## Establish the decision

Identify the outcome, constraints, authority to act, and questions that can change
the design. Read the relevant current intent and decisions when available. Separate
user requirements from assumptions and inherited implementation choices. Reuse
confirmed understanding and ask focused questions where a material gap remains.

## Establish enough evidence

Inspect relevant interfaces, existing behavior, conventions, and available tools.
Consult authoritative documentation where compatibility matters. Gather evidence
that can change the choice. Preserve source locations, uncertainties, and conflicts.
Distinguish documented behavior from behavior directly observed.

## Compare meaningful alternatives

Start with the simplest viable approach, including using an existing capability or
leaving the current behavior in place. Consider alternatives only when they expose
a real tradeoff. Compare fit to intent, operational cost, maintenance, failure modes,
and reversibility. Explain why the recommendation is sufficient and which evidence
could change it.

If an option puts an approved principle under pressure, identify the principle and
its rationale. Present changes to mechanisms and changes to intent separately.
Keep experimental options distinguishable from the current direction.

## Deliver a usable decision

Present the recommendation, its rationale, boundaries, important assumptions, and
remaining user choices. Describe the evidence that would establish success. When
later work depends on the decision, preserve a concise record with links to the
relevant intent and evidence. Record approval only when supported by the user's
instructions. Keep proposed choices visibly provisional.

Continue within the user's authorized scope. Surface any new decision that materially
changes the outcome, risk, or authorization before acting on it.

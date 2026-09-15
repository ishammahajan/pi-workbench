---
name: review-work
description: Evaluate a substantial implementation or deliverable against its intended outcome, scope, simplicity, and supporting evidence. Use for requested reviews and meaningful completion checks.
---

# Review work

Identify consequential gaps in a result and provide evidence the user can act on.
State whether this is a self-review, a fresh-context review, or an independent review.
A review request authorizes inspection and relevant checks; make repairs when the
user has also authorized them.

## Recover the expectations

Read the actual request, current intent, relevant decisions, and applicable style
conventions. Identify what success means and which assumptions remain unconfirmed.
Treat tests, plans, and producer summaries as evidence to inspect alongside the
result. State missing expectations that limit the review.

## Check alignment and simplicity first

Inspect the deliverable itself. Does it serve the intended outcome, respect the
constraints, and stay within the authorized scope? Does a simpler approach satisfy
the same need? Look for unnecessary dependencies, abstractions, process, and changes
that put approved principles under pressure. Preserve useful existing work.

## Check correctness and quality

Choose checks based on plausible failures and the consequence of missing them.
Inspect important boundaries, error paths, and integration assumptions. For code,
use the smallest relevant tests and diagnostics. For prose and other deliverables,
check factual support, structure, consistency, and applicable style guidance.

Ask whether a test could pass while the user's outcome still fails. Verify material
claims against the actual files or behavior. Record the limits of checks that could
not be run, including capability gaps.

## Report the result

Lead with consequential findings, each with a location or source, supporting
evidence, impact, and an actionable recommendation. Separate observed defects from
uncertainties and optional improvements. If the review yields no findings, state
its scope and remaining limitations. Distinguish technical verification from any
user acceptance still required.

When repairs are authorized, recheck the affected expectations after the change.
Retain the distinction between the author's self-check and independent evaluation.

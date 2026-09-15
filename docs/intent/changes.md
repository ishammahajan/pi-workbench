# Intent history

This history preserves meaningful user directions from the recreation discussion.
Source labels below refer to quoted conversation turns. These are excerpts, not a
complete transcript. Implementation choices are recorded separately in
[design decisions](../decisions/001-foundation.md).

## Version 1: first recorded baseline

- **C01, intent confirmation:** "Yes, my intent is captured well."
  Established the substance preserved in [initial.md](initial.md), I01 through I09.
- **C02, writing quality:** "The behavioral instructions should include directions
  to write clean, whether it be code files, text files, or output to the user. If
  the model determines that its necessary to seek a style guide, it should do so
  before writing. This applies to this session as well."
  Added I10. The wording above preserves the original excerpt.
- **C03, evolving intent:** "How do we meet these opposing goals of enabling
  divergence in the new repository, while keeping the core principles I want to
  stick to (along with the reasoning behind these principles)?"
  Added I12 and the separation of original intent, current intent, and design choices.
- **C04, instruction style:** "For creating this base repository, we should also
  consider popular opinion on how to style the instructions for maximal impact
  on the model."
  Extended I10 to evidence-informed instruction authoring. Specific formats remain
  hypotheses to evaluate with the intended models.
- **C05, minimal checks:** "Minimal set of tests, assuming that we trust Pi will
  function as described in the documentation."
  Set the verification scope for this iteration.
- **C06, focused skills:** "The separate work for separate skills principle makes
  sense, along with the granularity of the tasks you chose in the examples you gave."
  Added I11. This confirms the principle, rather than any particular skill text.
- **C07, delivery exploration:** "The question now is about which instruction set
  should belong to which instruction delivery mechanism, between system prompt,
  global context, and skills."
  Opened the delivery design question. The system-policy extension and optional
  global template are the assistant's first implementation choice.
- **C08, direct iteration:** "Instead, I want you to work on building the first
  iteration of v0.1 and I will review it directly."
  Authorized building a draft for review and superseded the earlier conversational
  sequence of drafting, classification, and pre-implementation alignment. User
  acceptance of the delivered iteration remains pending.

## Future entries

For each meaningful revision, record the affected principle identifiers, the user's
new direction, its reason, and any design decisions that need reconsideration.
Record an explicit correction to this transcription if the user identifies one.
Keep speculative revisions in a proposal or decision record until adopted.

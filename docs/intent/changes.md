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

## Version 2: required native files and isolated profile adoption

- **C09, required global context:** "The global `AGENTS.md` should not be a template
  file in this repository since it is an integral part of our system. The user should
  not have an option to not use it. Therefore, an always-applied `AGENTS.md` is required,
  with a script to assist in installation."
  The user also requested native `APPEND_SYSTEM.md` installation and a launch-only
  option that leaves the global setup intact. Added I13 and superseded the optional
  template and policy-extension delivery choices.
- **C10, whole-profile adoption:** "Maybe we can have installation in a custom
  directory in this repository (gitignored) by default (dry-run), and have the script
  install the same directory as a replacement for the current one, which is backed up
  before installation. This way the default action is just run (install locally + run)
  rather than install, and when I feel confident I will replace using the install
  function."
  Added I14. The stated reason was potential conflicts with tools and extensions left
  behind by installation into an existing harness. The approved plan interprets this
  as a working local trial, rather than a mutation-free dry-run.
- **C11, implementation approval:** "Yes, do it."
  Approved the revised plan: persistent local trial by default, confirmed complete
  global-directory replacement with backup and recovery, explicit data migration,
  updated records, and disposable-directory checks. Approval covers implementation;
  replacement of the user's real global profile remains a separate action.

The [native-profile decision](../decisions/002-native-profiles.md) records the mechanism
and its relationship to I02, I06, I08, and I09. Broader release acceptance remains open.

## Version 3: CLM trial and current Pi compatibility

- **C12, experiment choice:** "I want to try CLM. Also I would like to upgrade the
  pinned version of pi for pi-workbench to be the currently installed version, 1.0."
  Authorized an isolated CLM trial and the Pi 1.0.0 dependency upgrade, rather than
  implementation of the proposed `thread_memory` tool. This applies I08 and I09
  while retaining I02, I03, I05, and I14. The assistant selected an opt-in launcher
  command with pinned upstream CLM 1.0.0 as a reversible mechanism. Global adoption
  and behavioral acceptance remain separate user choices. See
  [decision 003](../decisions/003-clm-trial.md).

## Version 4: default claude-bridge extension

- **C13, default provider extension:** "I want this extension to be there by
  default (in all profiles)" (pi-claude-bridge). Default-load the pinned
  `npm:pi-claude-bridge` extension in every Workbench launch and declare it in
  default profile settings, rather than offering it as an opt-in trial. This
  applies I08 while retaining I02 and I14. Backfill existing trial profiles on
  prepare. See [decision 004](../decisions/004-claude-bridge-default.md).

## Version 5: intent-based tool guidance

- **C14, tool selection:** "Workbench should add very basic guidance into the system
  prompt to use pi's 4 basic tools based on the LLM's current intension. For example:
  The LLM should always use pi's built-in edit tool when it intends to edit any code
  or documentation in the current workspace."
  Added a short tool-use section to `APPEND_SYSTEM.md` mapping intents to `read`,
  `edit`, `write`, and `bash`. This narrows the v0.1 deferral of tool mechanisms to
  Pi and applies I08 and I10. The wording remains a draft for review.

## Version 6: personal profile extensions

- **C15, profile extensions:** The user asked for a turn-end hook in the
  Workbench profile that runs `ytf off`, then chose "Option 1": change the
  launcher to load extensions from `<profile>/extensions/` explicitly while keeping
  `--no-extensions` for everything else. This applies I08 while retaining I02 and
  I14. See [decision 005](../decisions/005-profile-extensions.md).

## Version 7: extension upgrade

- **C16, latest extensions:** "Upgrade the extensions to the latest versions."
  pi-claude-bridge moved from 0.9.2 to 0.12.0. CLM 1.0.0 was already the latest.
  Bridge 0.12.0 needs Pi 1.5.1 or newer, so the user upgraded global Pi to 1.5.2
  and the development Pi pin moved from 1.0.0 to 1.5.2, consistent with C12's
  match to the installed version. See
  [decision 004](../decisions/004-claude-bridge-default.md).

## Future entries

For each meaningful revision, record the affected principle identifiers, the user's
new direction, its reason, and any design decisions that need reconsideration.
Record an explicit correction to this transcription if the user identifies one.
Keep speculative revisions in a proposal or decision record until adopted.

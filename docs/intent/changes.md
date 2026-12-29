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

## Version 8: keep Pi's program during installation

- **C17, installer removed Pi:** "Installing the profile using `replace` and
  `node scripts/pi-workbench.mjs install` seems to remove pi from my syste[m]"
  Pi's installer had placed Pi itself in `~/.pi/agent`, which installation replaces.
  Of three offered remedies, the user chose "Carry them over": when
  `install/managed-install.json` marks Pi's managed installation, copy `bin/` and
  `install/` into the new profile; the backup stays complete. This refines I14 and
  applies I08. The user also chose "Correct the README" rather than restoring the
  staging that commit `757a6b1` removed, keeping the simpler installer. See
  [decision 002](../decisions/002-native-profiles.md).

## Version 9: annotate extension on Pi 1.7.0

- **C18, annotate the last turn:** The user asked for an extension that opens an
  independent, non-floating browser window at the end of each agent turn to quote and
  comment on parts of it while replying, "just like claude code". They chose automatic
  opening, sending from the browser, annotating text only while showing tool output and
  thinking, and keeping it in this repository. They approved bumping development Pi
  from 1.5.2 to their installed 1.7.0, consistent with C12 and C16. This applies I08.
  See [decision 006](../decisions/006-annotate-extension.md).

## Version 10: floating annotate window with keyboard control

- **C19, annotate window and blocks:** The user revised C18: the window floats when
  spawned, "similar to how we do it in `~/dev/projects/youtube-fuel`", is spawned when
  a turn ends, and disappears after a response. Commenting on a selection moves focus to
  the comment. Each block of text gets its own comment button, and the keyboard selects
  blocks: the first block starts selected with a border, `j`/`k` move, `l` comments,
  and Enter in the comment returns to the blocks. The user then chose a niri window
  rule, included from their niri configuration like `ytfloat.kdl`, over the first IPC
  implementation, which tiled the window briefly. They accepted blocks as top-level
  Markdown elements, with headings separate and "all pointers being their own blocks",
  so every list item at any depth is a block. Closing the window when the agent starts
  from a terminal reply remains provisional. See
  [decision 006](../decisions/006-annotate-extension.md).
- **C20, reply key and separator:** `h` moves to the general reply, and Enter there
  returns to the blocks, "similar to the usual select with j/k and l". A `---` rule
  separates the comments from the general reply. Shift+Enter adds a line in the reply,
  as in comments.
- **C21, inspect thinking and tools:** `j`/`k` also select thinking and tool blocks,
  `l` opens and closes them, and `J`/`K` move between text blocks only. Moving keeps
  the selected block "at least a little bit inside the page", like Vim's `C-d` and
  `C-u`. The user confirmed that an opened block stays open when `j` or `k` moves on
  and that the first text block starts selected; the margin is a fifth of the view
  height. The user updates their global profile copy during development.
- **C22, Deepgram dictation:** `L` dictates a comment and `H` the general reply, with
  live Deepgram Nova-3 transcription, `L` again to stop and Esc to cancel. The user
  declined LLM cleanup: "it's fine if we use only Deepgram transcription." The key
  comes from the environment, then a `.env` in the Pi profile directory. The user asked
  for a library to read it, then accepted Node's built-in `util.parseEnv`, because an
  npm package would need an install step in every profile copy, and parsing keeps the
  key out of `process.env` and the agent's child processes. The side panel also stops
  squeezing the reply field when there are many comments. After trying it, the user
  found Claude's dictation better, notably for Hinglish and for random capitals after
  pauses. Dictation now requests `language=multi`, which Deepgram documents as
  covering Hindi with key terms still supported, and lowercases a segment's first word
  unless the previous segment ended a sentence. The segment pause is unchanged. The
  user will compare it with Claude before deciding on anything further.

## Version 11: Claude Code provider from Pi's authors

- **C23, replace the bridge:** In a CLM session through pi-claude-bridge, the model
  received budget notes but never edited its context. The session showed that CLM's
  protocol and steering, added by replacing the system prompt in `before_agent_start`,
  were dropped by the bridge. Offered a run without the bridge or Earendil's
  pi-claude-code, the user said: "Let's replace our bridge extension with this one"
  and "No, let's just switch up entirely, and reconsider our decision. Let's use the
  claude extension from the creators of pi!" This revises C13 and C16; the default
  provider mechanism stays. It applies I08 while retaining I02 and I14. See
  [decision 007](../decisions/007-claude-code-provider.md).

## Version 12: Annotate window beside the terminal

- **C24, tiled window and notification:** The user wrote: "instead of a floating
  window, I would prefer a tiled normal window that pops up next to the terminal
  running the session, and I get a notification that the agent has finished. If I want
  to then, I can press a hotkey to focus the workspace and window of the annotate
  window." This revises C19's floating window. The selected block's scroll margin
  grows from a fifth to 40% of the view, and the window opens at 90% of the screen
  width. The user found Deepgram dictation poor and asked for better approaches from
  published sources. Of the options found, the user chose tuning Deepgram: 100 ms
  endpointing and English and Hindi language hints, as Deepgram recommends for
  code-switching. The user rejected transcribing after stop as not good enough,
  because Claude Code's live dictation already does what they want. They liked
  Mistral's Voxtral in its web interface and agreed to use it if the API key has free
  usage, but the key returned HTTP 402 `billing_no_api_budget_configured` for the
  realtime model, so Voxtral waits until the account has an API budget.

## Version 13: Web access

- **C25, search and read the web:** The user asked to install nicobailon's
  pi-web-access because it is the most used, while keeping only needed features: "I
  just want to have the model have a tool ... to query the internet and find results
  ... And, also, ... directly fetch the contents". Unused code staying installed is
  "fine as long as my context window doesn't get polluted." The user approved three
  tools (`web_search`, `fetch_content`, `get_search_content`), eager loading, and the
  30,000-character page limit. This applies I08 within the simplicity of I07. See
  [decision 008](../decisions/008-web-access.md).

## Version 14: Update in place

- **C26, upgrade without replacement:** Adopting one new package through `install`
  would have replaced the global profile and left its sessions in a backup. The user
  wrote: "I don't want to reinstall the entire profile just to upgrade one package -
  since I lose all my current sessions if we just replace the agent directory." They
  approved an `update` command that refreshes an installed profile in place. This
  revises I14: whole-profile replacement remains for first adoption, and later
  upgrades keep the installed profile's data. It retains I02 and I08. The user also
  had the nine old `~/.pi/agent.backup-*` directories deleted.

## Version 15: CLM launcher removed

- **C27, remove the trial command:** CLM 1.1.0 needed a local patch: notes made from
  incomplete tool calls replayed the model's thinking as text, and the Anthropic API
  refused the next request. The user declined an upstream pull request and asked to
  remove the `clm` launcher: "We don't need it since it is incorporated into
  Workbench proper (I think)." Workbench does not declare CLM; the user's global
  profile loads the patched checkout at `~/dev/utils/pi-clm` directly. This withdraws
  the C12 trial mechanism ([decision 003](../decisions/003-clm-trial.md)), not the
  experiment with direct context editing under I08 and I09.

## Version 16: CLM bundled

- **C28, declare CLM in Workbench:** Workbench had not declared CLM after C27, so the
  launcher's trial profile ran without it. The user asked: "Why don't we change the
  repository directory to a subfolder here and commit it?" The patched clone is now
  `packages/pi-clm/`, with its history, and every prepared profile loads it. Profile
  settings no longer declare CLM separately. See
  [decision 009](../decisions/009-bundled-clm.md). This supersedes the C27 statement
  that Workbench does not declare CLM.

## Version 17: Gemini dictation

- **C29, live transcription with Gemini:** After web research ranked Deepgram Nova-3
  well behind newer live models, the user chose Gemini, does not care about a free
  tier, set `GEMINI_API_KEY` in their shell, and asked for `gemini-4-live` and
  SMART mode "if supported". A live test showed `gemini-4-live` sends only a final
  transcript, with no text while speaking, so dictation uses
  `gemini-3.5-transcribe-live`, which streams interim text and supports SMART mode.
  SMART mode removes filler words and applies spoken edits such as "delete that". This
  revises C22's Deepgram choice and its "no LLM cleanup" choice, and supersedes the
  C24 Deepgram tuning. See [decision 006](../decisions/006-annotate-extension.md).

## Version 18: Dictating a first message

- **C30, `/annotate new`:** `/annotate` needs a previous turn, so it cannot be used in
  a fresh session. The user asked for a command that triggers dictation for the first
  message: "I still want to give my requirements using the STT model and use the
  annotation window to do so." `/annotate new` opens the window without a turn and
  starts dictating the reply. See [decision 006](../decisions/006-annotate-extension.md).

## Version 19: Session hub

- **C31, one hub for annotation and sessions:** The user asked for a key that opens
  the next annotate window waiting for a reply, for the turn-end hook to do nothing
  beyond its notification, and for a hotkey that shows the annotate window "occupying
  the same area of screen that the YouTube fuel window does." They also asked for a
  custom UI, opened by another hotkey, that manages projects, sessions, and their Pi
  processes, where a new session opens the `/annotate new` view and a toggle hotkey
  shows the focused session's Pi in a terminal. The user approved a hub design and
  chose: `Mod+N` for the next longest-waiting turn, `Mod+P` for the one before, and
  `Mod+K` for the manager; projects from existing sessions, every folder in `~/dev`,
  and folders added by hand; YouTube turned off when the window appears and left off
  after a reply, because they may do something else while the agent works; the toggle
  acting on the session the hub window shows; a systemd user service; hub sessions
  may end with the hub; the hub in this repository. This revises C24: the window no
  longer opens tiled beside the terminal when a turn ends. The user then moved all
  hub keys to their hyper combination (`Ctrl+Alt+Shift`), added `A` to toggle the
  window on or off from anywhere (with `N`, `P`, and `K` also opening it), chose
  `Backslash` for the terminal toggle, and allowed changing their niri config only
  through an included KDL file, plus installing the systemd user service. See
  [decision 010](../decisions/010-session-hub.md).

## Version 20: Hub tray icon

- **C32, waiting count in the tray:** The user asked the hub to "launch some sort of
  a system applet (like the wifi applet `nm-applet`) that would show an icon that
  indicates how many sessions are waiting a reply." During the same review they moved
  the `ytf` key to the hyper combination in the youtube-fuel repository and removed
  the old annotate `Mod+O` include. See [decision 010](../decisions/010-session-hub.md).

## Version 21: Deleting sessions and a dictation button

- **C33, delete and dictate with the mouse:** The user asked for "some action to
  delete a session" in the hub's manager, and, in the turn view, "a mic button next
  to the line, just like how there is a comment button when you hover on the line, so
  that I can immediately comment and start saying something just with the mouse."
  See [decision 010](../decisions/010-session-hub.md) and
  [decision 006](../decisions/006-annotate-extension.md). Pending user review.
- **C34, stop a session:** The user asked for "an option to stop a running session so
  that it doesn't come in the queue of `Hyper+N` and `Hyper+P`." See
  [decision 010](../decisions/010-session-hub.md). Pending user review.
- **C35, queue keys open a closed hub:** The user asked for "Hyper+N/P to open the
  next awaiting session only if the window is already open. On a closed window, it
  should do the same thing as Hyper+A." See
  [decision 010](../decisions/010-session-hub.md). Pending user review.

## Version 22: Installed command-line tools

- **C36, name the installed CLI tools:** The user asked for instructions on the
  command-line tools available in their environment, minimizing the instructions
  while maximizing coverage, with tools such as `officecli` learned through their
  `--help` "to conserve context space for sessions where the tool isn't needed."
  They chose to place the list in the tool-use section of `APPEND_SYSTEM.md` rather
  than in `AGENTS.md`. `docs/porting.md` now tells adopters to replace the list.
  Pending user review.

## Version 23: Live turns and tool fields

- **C37, follow the agent in the annotate window:** The user saw the annotate window
  show nothing while the agent works, with the work visible only in the terminal, and
  asked "to display the agent turn live as it happens within the annotate window
  itself." Thinking blocks are expanded by default. Each tool's input and output show
  as JSON key-value fields: the block lists the available field names, a click shows
  or hides a field as a key-value pair, and the choice is remembered per tool for
  every display of that tool, including while it runs. Implementation choices,
  pending user review: the live view is in the hub window only, because the
  standalone window closes while the agent works; tool blocks also start open; no
  fields are selected at first. See [decision 010](../decisions/010-session-hub.md)
  and [decision 006](../decisions/006-annotate-extension.md).

## Version 24: Dictation backup

- **C38, OpenRouter backup for dictation:** The user asked to "add a backup to the
  speech detection in the annotate extension to use OpenRouter's API, with a notice
  that the backup is being used when it is used - for cases where the Gemini API
  fails." The user then chose `google/gemini-3.5-transcribe` as the only backup
  model, rejecting `openai/gpt-transcribe`, which had been picked without asking, and
  said not to make such decisions without them. Asked whether the backup could be
  live, the user tested OpenRouter's realtime models on a local test page and chose
  `elevenlabs/scribe-v3-live` because it "fared better during testing." The user
  then chose to keep Gemini's text and let Scribe continue live from the switch
  point, accepting that a few seconds of untranscribed speech can be lost, and
  approved committing a segment at each pause, a final commit on stop, no language
  code, and no key terms; see
  [decision 006](../decisions/006-annotate-extension.md).

## Version 25: Skills from the annotate window

- **C39, commands in annotate replies:** Project skills did not work from the annotate
  window. The user approved expanding `/skill:name` there, along with the prompt
  templates and extension commands that the same option enables, when the command
  starts the message. The user also confirmed that default project trust stays
  `never` ([decision 002](../decisions/002-native-profiles.md)); see
  [decision 006](../decisions/006-annotate-extension.md).

## Version 26: Command menu and session bar

- **C40, command menu:** The user asked for a drop-down of commands when a reply starts
  with a slash, and agreed to list only skills and prompt templates.
- **C41, session bar:** The user asked for a simple bar at the top of the window that
  shows what fills the context window, the amount used against the total, and details
  that identify the session. They were unsure about listing touched files, so the bar
  leaves them out for now. See [decision 006](../decisions/006-annotate-extension.md).
- **C42, context limit:** The user asked for the bar to measure against the limit at
  which CLM asks to compact the session, instead of the model's context window.

## Version 27: Phone access

- **C43, Pi on the phone:** The user asked to use the annotate features from their phone,
  with a swipe on a block to comment and a long swipe to dictate. They chose a connection
  through their Stuff app over Tailscale, and left turn notifications for a later iOS
  app. The first step pairs the phone, lists waiting turns, and sends typed replies. See
  [decision 010](../decisions/010-session-hub.md).

## Version 28: Phone alerts

- **C44, waiting alerts:** The user asked for a phone notification when a Pi session
  finishes and waits for a response. They chose ntfy, with a random topic and no session
  content, over web push. See [decision 010](../decisions/010-session-hub.md).

## Version 29: The rest of the hub window on the phone

- **C45, live turns and sessions on the phone:** The user approved the last step of phone
  access: live turns, the session manager, tool fields, the session bar, and the command
  menu. They also asked whether the two repositories divide the work by ownership. Pi
  Workbench owns everything about Pi, and Stuff only shows it. See
  [decision 010](../decisions/010-session-hub.md).

## Version 30: Releases from the phone

- **C46, approved releases:** The user wants the agent to commit, push, deploy Stuff, and
  restart the hub itself, so that a release never needs the laptop, but only after they
  approve that release. The steps are in `AGENTS.md`, and `hub/restart.sh` restarts the
  hub from inside one of its sessions.

## Version 31: Files on the phone

- **C47, laptop files on the phone:** The user wants to see the laptop's files, such as
  images, code, and text, from the Stuff app. They chose a viewer in the app, paths in Pi's
  output that open it, and a file browser with search and Git changes. They were glad that
  the agent needs no new tool, and limited access to the project folders. The first two
  steps add the viewer and the paths that open it. The file browser comes next. See
  [decision 010](../decisions/010-session-hub.md).

## Future entries

For each meaningful revision, record the affected principle identifiers, the user's
new direction, its reason, and any design decisions that need reconsideration.
Record an explicit correction to this transcription if the user identifies one.
Keep speculative revisions in a proposal or decision record until adopted.

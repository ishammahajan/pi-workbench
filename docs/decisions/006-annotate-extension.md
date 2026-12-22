# 006: Annotate the last turn in a browser window

Status: user-requested feature; design choices approved. Behavioral acceptance remains
open.

Authority: C18 in the [intent history](../intent/changes.md). The user asked for a Pi
extension that opens a browser window at the end of each agent turn, where parts of
the turn can be quoted and commented on before replying, like Claude Code. C19 revised
the window to float like `ytf`, appear when a turn ends, and close after a response,
and added block comments with keyboard control. The user decided: open automatically,
send from the browser as the main action, annotate text only while showing thinking
and tool output, keep the extension in this repository, and bump development Pi to
1.7.0.

## Mechanism

`extensions/annotate/` is self-contained and imports nothing from the launcher.
`prepareProfile` copies it into `<profile>/extensions/annotate/`, so
[decision 005](005-profile-extensions.md)'s `profileExtensions()` loads it under
Workbench and an installed profile loads it through Pi's normal discovery.

- `turn.ts`: `lastTurn()` collects text, thinking, and tool call and result blocks
  after the last user message on the branch. `formatReply()` writes each excerpt as a
  Markdown quote followed by its comment, then a `---` rule and the general reply when
  both are present.
- `index.ts`: on `agent_settled`, skipped when aborted or without UI, it publishes the
  turn and opens the window or, when a page is connected, focuses it through niri.
  `agent_start` marks the page as working, which closes it. `session_shutdown` closes
  the server.
  `/annotate` opens the window manually; `/annotate auto on|off` toggles opening for
  the current process. `/annotate new` (C30) publishes a `compose` state with a
  random ID in place of a turn ID, so a session without a turn can still be answered
  from the page; the page shows no blocks and starts dictating the reply at once.
- Delivery: **Send** calls `pi.sendUserMessage()` when Pi is idle; otherwise, and for
  **To editor**, the reply is appended to the editor draft. A reply must name the
  current turn, so a second send for the same turn is refused.
- Window: `google-chrome-stable --app` with its own profile in
  `~/.local/share/pi-annotate/chrome`, falling back to `xdg-open`.
  `PI_ANNOTATE_BROWSER` replaces the command and receives the URL.
- Placement (C24, revising C19's floating window): `extensions/annotate/niri.kdl`,
  included from `~/.config/niri/config.kdl` by its repository path, matches Chrome's
  app ID for the page, `chrome-127.0.0.1__<token>_-Default` (Chrome drops the port),
  with `open-focused false`, so niri opens it tiled beside the focused column without
  taking focus, at 0.9 of the screen width. The extension remembers the session's terminal window as the focused
  niri window whose process is an ancestor of Pi (read from `/proc`), at session start
  and whenever a prompt starts the agent. After launching, it waits for the window,
  moves it to the terminal's workspace when that is on the same monitor, and marks it
  urgent. A turn ending also sends `notify-send` with an **Open annotate** action that
  focuses the window. `Mod+O`, bound in the same file, runs `focus.sh`, which focuses
  the urgent annotate window, else the newest one; niri switches to its workspace.
  `/annotate` still focuses the window directly.
- Dictation (C22, C29): `dictate.ts` records 16 kHz mono audio with `pw-record` in
  the Pi process and streams it in 100 ms chunks to the Gemini Live API WebSocket
  (`BidiGenerateContent`, key in the `key` query parameter) with the
  `gemini-3.5-transcribe-live` model. The setup asks for text responses,
  `languageCodes` hints `en-IN` and `hi-IN` (Gemini still detects and switches
  languages), the key terms as `customVocabulary`, and `mode: "SMART"`, which removes
  filler words and applies spoken edits such as "delete that". Automatic voice
  activity detection is off: one `activityStart`/`activityEnd` pair spans the whole
  dictation, so SMART mode sees all of it. In SMART mode both
  `interimInputTranscription` and `inputTranscription` carry the whole transcript, so
  each one replaces the text; stopping sends `activityEnd` and ends on the final
  transcript, or with an error after 10 seconds. Alternatives tested live on
  2026-12-08 with a synthetic clip: `gemini-4-live` produced the same cleaned final
  text but no interim text, so the page would stay blank while speaking.
  `gemini-3.5-transcribe-live` rejects audio responses. Deepgram Nova-3, used
  before, has about twice the word error rate on Artificial Analysis' streaming
  benchmark. The page posts `start` (with up to
  50 key terms taken from code spans in the block or turn), `stop`, or `cancel` to
  `/dictate`; the transcript returns as `dictation` server-sent events. Recording in
  Pi avoids Chrome asking for microphone permission per random port and keeps the key
  out of the page. Dictation is cancelled when the last page disconnects, on shutdown,
  and after five minutes (Gemini sessions last at most 10). The key is
  `GEMINI_API_KEY` from the environment, else from `<agent dir>/.env` parsed with
  `util.parseEnv`, so it never enters `process.env`.
- Commands (C39): Send passes `expandPromptTemplates: true` to `pi.sendUserMessage()`,
  which otherwise sends `/skill:name`, prompt templates, and extension commands as
  plain text. Pi expands them only at the start of a message, so not after quotes.
- Command menu (C40): while the reply is only `/` and part of a name, the page lists
  matching skills and prompt templates from `pi.getCommands()`. Extension commands are
  left out of the list but still run when typed in full. Pi's built-in commands, such
  as `/model`, are not available to extensions. The menu takes the arrow keys, Enter,
  Tab, and Esc only while open, and stays closed when there are comments.
- Session bar (C41): `session-info.ts` builds the session details and the context
  sizes. The total and the window size come from `ctx.getContextUsage()`. The limit
  shown is the bundled CLM's budget when it is smaller than the window (C42). CLM
  announces it as the `pi-clm:budget` event on Pi's extension event bus, because
  `/clm` can change it during a session; reading `PI_CLM_BUDGET` would miss that. The
  budget is the figure CLM's reminders use, which come at fractions of it. The split is
  measured on `context_with_system`, so it reflects changes other extensions make in
  `context` handlers, such as the bundled CLM's. Each kind uses Pi's estimate of four
  characters per token, and the results are scaled to add up to the total. A provider
  can still add text of its own, which the scaling spreads over all kinds. After
  compaction Pi has no total until the next reply, and the bar says so. The bar does
  not list touched files, which the user was unsure about.
- Dictation backup (C38): when `OPENROUTER_API_KEY` is set (read the same way) and
  Gemini fails before the stop (connection error or abnormal close), `dictate.ts`
  closes the Gemini socket, sends the page a `notice` event that names the failure
  and the backup, and keeps recording. It keeps Gemini's text so far and streams the
  rest of the dictation to `elevenlabs/scribe-v3-live` through OpenRouter's realtime
  WebSocket (`wss://openrouter.ai/api/alpha/realtime`, alpha), with the key in a
  server-side `Authorization` header, `audio_format=pcm_16000`, and
  `commit_strategy=vad`. Scribe's partial and committed segments are appended live
  after Gemini's text; the stop commits the last segment and waits up to 10 seconds
  for it. The page's final status says the backup was used. Audio Gemini received
  but had not transcribed at the switch is lost. If Gemini fails at the stop (no
  final transcript within 10 seconds), dictation ends with the error and keeps
  Gemini's last interim text, without the backup. No language code is set, so Scribe
  detects the language, and no key terms are sent because OpenRouter refuses them
  for Scribe. The backup has no SMART-mode cleanup. The user chose Scribe after
  testing realtime models on a local test page, and chose continuing from the
  switch point (option A) over resending the whole recording, which risked
  OpenRouter ending sessions that send faster than real time. Earlier models,
  `openai/gpt-transcribe` (picked without asking) and then the non-streaming
  `google/gemini-3.5-transcribe`, were superseded. Without the key, failures end
  with the Gemini error as before.
- Lifetime: the page calls `window.close()` after a successful reply and when the
  agent starts, so each settled turn launches a new window. A browser that refuses
  the close keeps the page open, showing that the agent is working.
- Page: static HTML, CSS, and JavaScript with no build step. Text blocks render with
  a vendored copy of `marked` 18.0.11 (MIT, license alongside). Highlights use the
  CSS Custom Highlight API, so the rendered DOM is never modified after rendering.
- Blocks: each top-level element of a text part, and each list item's own content at
  any depth, is a block with a gutter comment button whose label comes from CSS, so quotes carry
  no button text. Thinking and tool `<details>` are also selectable blocks (C21). The
  first text block starts selected; `j` and `k` move through all blocks, `J` and `K`
  through text blocks only. `l` comments on a text block or refocuses its existing
  comment, and opens or closes a thinking or tool block, which stays open when
  `j` or `k` moves on. `h` moves to the general reply (C20), and Enter in a comment or
  the reply returns focus to the blocks. `L` dictates a comment on a text block and
  `H` the general reply; `L` or `H` again stops, Esc cancels and restores the earlier
  text, and the field is read-only while listening. Each text block also has a
  microphone button beside its comment button that does what `L` does (C33). Thinking
  and tool blocks start open (C37). Moving keeps the selected block 40% of the
  view height from the edges, like Vim's `scrolloff`; a taller block keeps its top at
  that margin.
- Tool fields (C37): `turn.ts` turns a tool call's arguments into input fields and its
  result into output fields: `content` holds the result text, followed by each key of
  the result's `details`, such as `diff` for `edit`. Strings show as they are, other
  values as formatted JSON, each clipped to 20,000 characters. A tool block lists
  the names of its input and output fields as toggle buttons and shows the selected
  fields as key-value pairs. The selection is kept per tool name, so it applies to
  every call of that tool, including running ones. The page reads it from `GET fields`
  and saves each change with `POST fields`; the server writes it to
  `~/.local/share/pi-annotate/tool-fields.json` (under `XDG_DATA_HOME`), shared by
  the hub and every standalone window, and pushes it to connected pages as a
  `fields` event. No fields are selected at first, so a tool block shows only its
  field names until the user chooses some.

## Security

The server can prompt an agent with shell access, so it listens only on `127.0.0.1`,
requires a random 128-bit path token, checks `Host` against DNS rebinding and `Origin`
on posts, and serves a fixed file list. Agent text is untrusted: raw HTML renders as
text, and a strict CSP blocks inline and foreign scripts. The same checks guard
`/dictate`, which can start the microphone, and its key terms are limited in number
and length. `POST fields` has the same origin check, and tool and field names are
limited in number and length.

## Alternatives

- A separate repository or a personal profile extension. The user kept it here; move
  it once it is wanted outside Workbench.
- A new window for each turn. One window per Pi process avoids accumulating windows.
- Unrendered Markdown. It avoids the vendored renderer but reads worse.

## Pi version

The design uses no API new in 1.6.0 to 1.7.0 but depends on the 1.6.1 fix that
repaints the editor after `setEditorText()` outside terminal input handling (#12295).
`getLastAssistantText()` is unavailable to extensions, so the extension reads the
branch itself. An earlier proposal to fall back to the previous reply when the last
turn has no text was dropped: such a turn is skipped, and `/annotate` reports it.

## Verification and acceptance

`tests/annotate.test.ts` covers turn extraction, reply formatting, the server's
token, host, origin, and input checks, the event stream, and an end-to-end run through
`index.ts` with a fake Pi API. That run covers an aborted turn opening nothing, Send
delivering the composed message, a repeated send being refused, and a busy Pi
receiving the reply in its editor. It also loads the extension with zero errors.
A second run covers `/annotate new` in an empty session: the page receives the
`compose` state, and Send delivers the reply once.
A headless Chrome smoke test rendered a turn, escaped raw HTML, added a comment from
a selection, and delivered it. For C19, a headless Chrome run through the real server
checked the initial block selection, `j`/`k`/`l`, Enter returning focus, block button
quotes, focus after a selection comment, the delivered quotes, and the window closing
after Send; a later run added nested and loose lists. A throwaway Chrome app window
with the page's URL shape opened floating, focused, and centered under the rule. Not
yet verified: a full live session. Live acceptance remains with the user.

# Pi Workbench

A small Pi-native foundation for adaptive, intent-preserving work. This is
`0.1.0-alpha.1`, the first iteration for user review. The name and design are
provisional; acceptance of v0.1 remains open.

## Review the draft

Start with these files:

1. [Runtime policy](policy/system.md): behavioral rules and linguistic defaults.
2. [Current intent](docs/intent/current.md): the desired outcome, principles, and
   current direction, linked to the original rationale and change history.
3. [Solution design skill](skills/design-solution/SKILL.md) and
   [work review skill](skills/review-work/SKILL.md): two focused procedures.
4. [Global context template](templates/global-AGENTS.md): optional personal guidance.
5. [Release scope and review notes](docs/v0.1.md): what to evaluate in this iteration.

The [foundation decision](docs/decisions/001-foundation.md) explains the choices and
alternatives. [Instruction sources](docs/instruction-sources.md) records the guidance
used to draft the policy and skills.

## What it does

One extension reads `policy/system.md` when it loads and appends the text to Pi's
supplied system prompt before an agent run. The two skills load through Pi's standard
skill mechanism. Use `/skill:design-solution` or `/skill:review-work` for explicit
activation.

The extension preserves existing prompt content. It leaves global files, tools,
models, permissions, and session management to Pi and the user. The global context
template is a document for review, with no automatic installation. Prompt rules
express intended behavior; file-access restrictions require runtime controls.

## Try it with a separate Pi profile

Use Pi 0.85.1 and Node.js 22.19 or newer for the tested development baseline. Other
Pi versions may work through the same public API; compatibility beyond this baseline
has not been established.

From this repository's root, start a session that loads only these explicit resources:

```sh
root="$PWD"
profile="$(mktemp -d -t pi-workbench-review.XXXXXX)"
printf 'Review profile: %s\n' "$profile"
PI_CODING_AGENT_DIR="$profile" pi --offline --no-approve \
  --no-context-files --no-extensions --no-skills \
  --no-prompt-templates --no-themes \
  -e "$root/extensions/foundation.ts" \
  --skill "$root/skills/design-solution" \
  --skill "$root/skills/review-work"
```

This separates configuration from your existing setup and excludes inherited policy
so you can review the foundation in isolation. It provides ordinary Pi tool access;
choose a disposable working directory for experiments that change files. Environment
credentials remain available. If authentication is needed, use `/login` in the review
profile. That profile can contain credentials and sessions, so retain or remove it
intentionally after review.

`--offline` disables startup network operations; model requests still need their
normal provider connection. Use `/reload` after editing the policy or skills.

## Adopt after review

Review conflicts with existing global guidance and enabled orchestration packages
before combining them. Pi concatenates applicable context files into its prompt;
file placement alone supplies no new message-level priority.

To register this local package in your normal Pi configuration, from the repository
root run:

```sh
pi install "$PWD"
```

Use `pi config` to enable or disable its extension and skills, then reload the
session. To remove the registration, run `pi remove "$PWD"` from this repository's
root and reload. Local registration refers to this checkout, so keep it at a stable
path. The package has no uninstall cleanup because it writes no global assets.

If desired, manually adapt the global context template into your existing
`~/.pi/agent/AGENTS.md` (or the file under `PI_CODING_AGENT_DIR`). Preserve useful
existing content and resolve conflicting rules before adopting the template.

## Develop

```sh
npm ci --include=dev --ignore-scripts
npm run check
```

The checks cover our prompt composition and distributed resources. They use the
TypeScript checker and Node's built-in test runner, with Pi as a development dependency.
The extension has no third-party runtime dependency beyond its Pi host.

See [AGENTS.md](AGENTS.md) for repository conventions and
[verification](docs/verification.md) for observed checks and remaining limits.
The package is private while naming, licensing, and publication remain undecided.

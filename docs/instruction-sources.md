# Instruction-authoring sources

These references informed the first draft. They provide useful defaults and evidence,
with scope limits. The policy wording and delivery choices remain hypotheses for
review with the intended models.

## Pi integration

Inspected the installed Pi 0.85.1 `README.md`, `docs/packages.md`, `docs/skills.md`,
`docs/extensions.md`, and `docs/sdk.md`, plus the prompt-customizer and pirate
extension examples. Inspected `buildSystemPrompt` and `formatSkillsForPrompt` in
the installed distribution to clarify context placement and existing skill guidance.

For the native-profile revision, also inspected `docs/settings.md` and
`docs/environment-variables.md`, and the installed resource-loader and package-manager
implementations. A native-loading check verifies both instruction files and shared-skill
exclusion for trial and installed profiles. Pi 0.85.1's glob exclusions match literal
patterns. Profile preparation expands the initial `!~/.agents/skills/**` exclusion to
an absolute home path, which also works beneath dot-prefixed ancestor directories.

The public [Pi documentation](https://github.com/earendil-works/pi/tree/main/packages/coding-agent/docs)
provides the corresponding upstream references. The installed version is the tested
baseline; upstream documents may evolve.

Relevant findings:

- Packages declare extensions and skills through native resource manifests.
- Pi natively loads global `AGENTS.md` and `APPEND_SYSTEM.md`. The original draft
  used `before_agent_start`; the native-profile revision removes that hook.
- A custom agent directory isolates profile-owned resources. Shared `.agents/skills`
  and trusted project resources have separate discovery paths.
- Context files and skill metadata are included in the system-prompt string.
- Pi already explains when to read skills and how to resolve relative references.
- Extensions execute with system access. Behavioral policy does not sandbox tools.

## Prompt and skill writing

### OpenAI: prompt engineering

Source: [Prompt engineering](https://developers.openai.com/api/docs/guides/prompt-engineering).
Relevant section: "Message formatting with Markdown and XML."

Use clear sections for identity, instructions, examples, and context. Markdown and
XML can clarify boundaries. Formal priority comes from the message hierarchy, with
provider-specific handling; naming a local file establishes no extra authority.

Applied here: descriptive Markdown headings, direct instructions, and explicit
scope. The required global context and skills have distinct responsibilities.

### Anthropic: skill authoring

Source: [Skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices).
Relevant sections: "Concise is key," "Set appropriate degrees of freedom," and
"Progressive disclosure patterns."

Assume model competence, justify added context, and match procedural specificity to
the task's fragility and variability. Load detailed references when needed.

Applied here: a short cross-task policy and two focused adaptive skills. Detailed
historical reasoning stays in intent and decision documents.

### Agent Skills: integration

Source: [How to add skills support to your agent](https://agentskills.io/integrate-skills).
Relevant section: "Behavioral instructions."

Expose skill metadata and brief activation guidance, then load full procedures when
needed. Pi already supplies this mechanism and its basic instructions.

Applied here: use native discovery and focused descriptions. Avoid a second catalog
or custom skill-selection engine.

## Prose and practitioner guidance

### Google: developer documentation style

Source: [Style guide highlights](https://developers.google.com/style/highlights).
Relevant sections: tone, language, formatting, and organization.

Prefer clear, conversational language, active voice, accessible wording, descriptive
links, and appropriate formatting.

Applied here: direct prose, sentence-case headings, and a required global-context
reference. Explicit user requirements and project conventions remain applicable.

### GitHub: lessons from agent files

Source: [Lessons from over 2,500 repositories](https://github.blog/ai-and-ml/github-copilot/how-to-write-a-great-agents-md-lessons-from-over-2500-repositories/).
Relevant section: "What works in practice."

Concrete commands, useful examples, explicit boundaries, and iteration are useful
practitioner recommendations. The article concerns specialized Copilot agents; it
is not a controlled comparison of general parent policies across models.

Applied here: exact development commands and editing boundaries in the repository's
`AGENTS.md`, with a small first draft for review.

### Context-file evaluation

Source: [Evaluating AGENTS.md](https://arxiv.org/html/2602.11988v1).
Relevant sections: main results and limitations.

The reported benefits and costs vary across agents and context-file sources. These
results concern the paper's tasks and configurations. They support selective guidance
and evaluation rather than claims of universally optimal instruction text.

Applied here: minimal automatic checks plus manual review of real behavior. The first
iteration makes no measured claim of improved task success or reduced model cost.

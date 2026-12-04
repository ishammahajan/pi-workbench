# 008: Web search and page reading through pi-web-access

Status: user-approved default. Behavioral acceptance remains open.

Authority: C25 in the [intent history](../intent/changes.md). The user chose
[pi-web-access](https://github.com/nicobailon/pi-web-access) because it is the most
used web extension, and asked to keep only the features they need: a tool to search
the web and a tool to read a result directly.

## Reason

The model had no web access under Workbench. pi-claude-code starts Claude Code with
`--tools ""`, so its built-in WebSearch and WebFetch are off.

Pi's package filter selects resource files, and pi-web-access declares one bundled
extension (`./dist`), so the filter can only load all of it or none. The extension's
own `web-search.json` can unregister tools and commands and disable integrations.
The user accepted that unused code stays installed and loaded, provided the model's
context stays small.

## Mechanism

- **Pin:** `npm:pi-web-access@0.48.0`; the development dependency uses the same
  version for the loading test.
- **Loading:** as in [007](007-claude-code-provider.md), every launch passes the
  package with `--extension` while keeping `--no-extensions`, and default settings
  declare it. Preparing the profile adds it to existing settings unless a version of
  it is already present.
- **Configuration:** [`assets/global/web-search.json`](../../assets/global/web-search.json)
  is copied into the profile only when absent, so local edits and keys stay. The
  extension reads it from `PI_CODING_AGENT_DIR`.

The configuration keeps:

| Tool | Purpose |
|---|---|
| `web_search` | Runs a query and returns titles, URLs and snippets. |
| `fetch_content` | Reads a URL as markdown. PDFs are converted locally with `unpdf`. |
| `get_search_content` | Returns the next part of a long page. Pages are cut at 30,000 characters. |

Search uses Exa's keyless hosted MCP service, so queries go to Exa. `toolActivation`
is `"eager"`: the tools are present from the first request, which avoids a cache miss
when they would otherwise be added mid-conversation. Everything else is off:
`source_check`, the four slash commands, the curator browser window, answer and raw
fetch modes, image, YouTube and video handling, GitHub cloning and PR rendering,
other search providers, and hosted page-reading fallbacks (already off by default).

## Trade-offs

- The three tool definitions add about 880 tokens to every request, measured as
  3,522 characters of names, descriptions and schemas. The default configuration
  would add about 1,340 tokens across five tools.
- A fetched page can add about 7,500 tokens. The user accepted this.
- Two shortcuts, `ctrl+shift+s` and `ctrl+shift+w`, stay registered; the extension
  offers no way to disable them. They add nothing to the model's context.
- The configuration format is large and may change between versions. Upgrades should
  recheck the loading test.

Alternatives: fork the package to the needed parts, or write a small extension with
one search provider and page reading. Both shrink the code but move maintenance here.

## Verification and acceptance

A loading test prepares a profile, loads the package with Pi 1.7.0 under
`--no-extensions` isolation, and checks zero errors, exactly the three tools, and no
commands. Launcher tests check selection order, settings declaration, and that an
existing `web-search.json` is kept. A manual check ran the package's own MCP server
with this configuration: it listed the same three tools, `web_search` returned Exa
results, and `fetch_content` read a Wikipedia page as markdown. A very short page
(`example.com`) is reported as possibly incomplete rather than returned, because
hosted fallbacks are off. Use inside a model session remains with the user.

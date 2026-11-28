---
inclusion: always
---

# Draft Canvas: product principles

Draft Canvas is an open-source (Apache-2.0) plugin for a local agent chat. The assistant writes a draft inside a ` ```draft id="..." ` fence. The plugin shows it in a side panel, where the user edits it. The edits travel with the user's next message as a `draft-changelog` fence. The user can also select a passage and send a `draft-rewrite` request for that passage only.

## Principles

1. **The conversation is the source of truth.** A committed version exists only if a complete `draft` fence for that id appears in an assistant message of the session. Every committed version must be rebuildable from the persisted session history alone.
2. **The local cache is a working copy.** Uncommitted edits and UI state live in local storage, best-effort. Losing them never loses a committed version, and a working copy is never shown or treated as a committed version.
3. **No built-in writing model.** The host's agent does all generation. The plugin parses, diffs, and formats messages.
4. **Honest TranscriptFidelity.** If an injected changelog reaches only the model's hidden context (`context-only`) instead of the persisted user message (`persisted`), the adapter reports it and the UI says so. Claims about persistence in the README must come from a reload test, not from assumptions.
5. **Host-agnostic core.** Parsing, versions, diffs, and coordinates do not depend on any host. Each host supplies an adapter that follows `docs/ADAPTER_INTERFACE.md`.
6. **Reuse formats and libraries, do not fork applications.** Aider (SEARCH/REPLACE markers), Continue.dev (per-hunk review), and Open Canvas (selection rewrite, version paging) are references. Attribute everything in `NOTICE`.

## v1 scope

- Two hosts, each a separate app:
  - Kiro Crew: id `draft-canvas`, display name "Draft Canvas", `minKiroCrewVersion` 0.12.2.
  - DSH Web (DeepSeek Harness Web, `packages/hosts/dsh`, pinned to `engines.dsh` 0.2.2-rc.5): the second Kiroween app. It is in scope and runs as a DSH Web demo. The Client face opens the tab through DSH's API.
- Changelog staging is an explicit "Add changes to my message" button that appends to the unsent composer (`autoSend: false`). No auto-staging.
- Crew cannot open a panel tab programmatically. The user opens Draft Canvas from the chat side-panel + menu; the README and the skill say so. DSH can open its tab from code, but the README and the skill still describe the user's path.
- No MCP App, no block editor, no cloud sync, no accounts.
- Adapters for other hosts are written later by other agents from `docs/ADAPTER_INTERFACE.md`. v1 creates no host packages beyond `kiro-crew` and `dsh`.

## Kiroween-facing intent

The project is built spec-first with Kiro (specs, steering, hooks) and is the Kiroween 2026 entry version: a Kiro Crew app and a DSH Web app, published as a public repository. Keep a truthful record of what Kiro produced and what WorkBuddy produced (tests, scripts, packaging; commits prefixed `[workbuddy]`). Do not claim anything about persistence that the reload test (T-49) has not shown. For the DSH host, the reload test is T-79 of the dsh-host spec.

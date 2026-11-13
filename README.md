# Draft Canvas

Draft Canvas is an open-source plugin for a local agent chat. It adds a side panel next to the conversation where you edit text the assistant wrote. Version 1 targets **Kiro Crew** only, as a Crew App with id `draft-canvas`.

> **Status: work in progress, not yet installable as a drop-in.** The source is written and type-checks, but packaging (T-48) has not landed, the recorded-traffic tests (T-47) and the reload test (T-49) have not run, and several Crew details are unverified. See [Limits and unverified items](#limits-and-unverified-items).

## What it does

1. You ask the agent for a piece of writing. The agent puts it in a fenced block: ` ```draft id="..." `.
2. Draft Canvas shows that draft in a panel, where you edit it. Each new `draft` block with the same id is a new version; you can page through versions, compare two of them, and review the agent's changes hunk by hunk.
3. Your edits travel with your next message as a `draft-changelog` block (SEARCH/REPLACE blocks that describe your changes to a specific version). The agent applies them and replies with a full new draft.
4. You can also select a passage and send a `draft-rewrite` request. It carries only the selection, its position and your instruction, not the whole document (unless you selected all of it).

Three principles shape the design:

- **The conversation is the source of truth.** A version exists only if a complete `draft` block for that id appears in an assistant message of the chat. Every version is rebuilt from the chat history.
- **The panel holds a working copy.** Your unsent edits are kept in the panel's local storage on a best-effort basis. Losing them never loses a version, and they are never shown as one.
- **There is no writing model in the plugin.** The agent does all the writing. The plugin parses, diffs and formats messages.

The three block formats are described in [`docs/FENCE_SPEC.md`](docs/FENCE_SPEC.md). The normative contract between the core and a host is [`docs/ADAPTER_INTERFACE.md`](docs/ADAPTER_INTERFACE.md).

## Install into Kiro Crew

Requires Kiro Crew 0.12.2 or newer.

**The source tree cannot be installed as it is.** A Crew App is a folder with an `app.json` and a built `ui/<entry>` module. The step that produces that folder (T-48, WorkBuddy's packaging task) has not landed. Do not copy the TypeScript sources into `~/.kiro/crew/apps`; that will not work.

The intended path, once a packaged app folder exists:

1. Install the folder from the Crew Apps Library using "Install from local path", or call the Gateway: `POST http://localhost:5476/api/apps/install` with the body `{"source":"<absolute path to the app folder>"}`. Then enable the app.
2. Open a chat. Open **Draft Canvas from the chat side-panel + menu**. Crew has no way to open a panel tab from a plugin, so Draft Canvas cannot open itself.
3. Optionally install the skill by hand (see below).

To remove the app, use the Library, or `POST /api/apps/draft-canvas/uninstall`. Crew keeps app data by default, so a reinstall brings your saved working copies back. This is reversible.

These install and uninstall routes come from the research notes in this repository and have not been exercised.

### The skill

[`packages/hosts/kiro-crew/skill/draft-fence.md`](packages/hosts/kiro-crew/skill/draft-fence.md) teaches the agent the three block formats. Whether a Crew App can bundle a skill is not verified, so `app.json` does not reference it. Add the file to Crew as a skill or steering file yourself; the notes at the end of the skill file describe the steps. Without it, the panel still works, but the agent may not write drafts in the right format unless you ask.

## Using it

1. Open the Draft Canvas tab from the chat side-panel **+ menu**.
2. **Pick the chat.** The panel does not know which chat it was opened from, because Crew documents no way to tell. It selects a chat on its own only when the chat list singles one out: one chat is marked current, only one chat exists, or every chat has a last-used time and one is clearly the newest. The last rule is a guess. In every other case, and whenever several chats are listed, a labelled **Choose a chat** picker is shown. Check that it shows the chat you are working in.
3. Ask the agent for a draft. It appears as version 1. While the agent is still writing, a read-only preview marked "streaming" is shown; nothing counts as a version until the block is complete.
4. Edit the text in the panel. The status badge shows "Unsent changes".
5. Click **Add changes to my message**. The changelog is appended to the message box of that chat. It is **not sent**. Type your request in the chat and send it yourself. If you edit again after adding, the button reads **Update changes in my message**; it appends a fresh changelog, and the agent is told that the last one for a draft wins. The panel cannot remove text it has already put in your message box.
6. **Selection rewrite.** Select text in the latest version, type an instruction in the rewrite box, and click **Send**. This sends one message immediately. It is disabled while the selection overlaps edits you have not yet sent.
7. **Versions.** Use the pager (‹ and ›, "v2 of 3") to read older versions, **Compare** to see two versions side by side, and **Show my changes** to see your edits against the version they are based on.
8. **Review changes.** When the agent replies with a new version, **Review changes** shows a per-hunk view. Accept or reject each hunk, or accept or reject all, then click Done.

### Language

The panel is in English by default and also has Simplified Chinese (zh-CN). A two-button toggle (**English** / **中文**) sits at the top of the panel; the choice is stored in this tab's `localStorage`. If you have not picked one, any `zh*` tag in `navigator.languages` or `navigator.language` (including Traditional Chinese) selects Chinese. Kiro Crew 0.12.2 does not tell apps the interface language. Tab and menu names in `app.json` and the skill file stay in English.

### After you press Update

Pressing **Update** in the Apps Library copies the new files but does not remount a Draft Canvas tab that is already open (Crew only auto-reloads app UI in dev mode). Close the Draft Canvas tab and open it again from the chat side-panel **+ menu**, or reload the Crew window. From 0.1.3 the panel entry is versioned (`ui/panel-0.1.3.js`) so a remount cannot keep the previous bundle.

If the update changed the app's permissions, Crew asks you to approve them on the app's page. Until you approve, the panel cannot read any chat; from 0.1.4 it says so instead of showing "No drafts yet".

## Limits and unverified items

Limits by design:

- The panel tab must be opened by you, from the chat side-panel **+ menu**.
- Text added to the message box cannot be taken back by the panel.
- A selection rewrite needs the selection to lie in text that is unchanged since the latest version.
- A line that is exactly one of the SEARCH/REPLACE marker lines cannot be put in a changelog. The panel asks you to change that line.
- If only part of a chat's history is available, version numbers count from the first visible version, and older versions may be missing. The panel says so.
- Working copies are best-effort and live in the panel's local storage.

Unverified, and treated carefully in the code:

| Item | What is assumed | Effect |
|---|---|---|
| Whether changes added to the message box are stored in the chat history | The text is **meant** to become part of your own message when you send it, but the reload test (T-49) has not run. The adapter reports it as `context-only` for now. | The panel shows a notice saying that it is not confirmed whether the changes stay in the saved history after a reload. This README makes no claim either way until T-49 reports the Crew version, date and result. |
| Slot key of the tab | Crew documents no API for it. | You may need to pick the chat (see above). |
| Whether the history route returns the whole chat | Assumed to be a window. | "Older versions may be missing" is always shown. |
| Body of `POST /api/chat` | `{ "slot": <chat>, "text": <message> }`, copied in spirit from the Python client's `send_message(slot, text)`. | Rewrite requests try this first. If it fails, the panel falls back once to the in-app chat launcher with auto-send. If the first request had actually been accepted, a second message can result. |
| Payload shapes of the `chat_chunk`, `chat_done` and `chat_message` frames | Several field names are probed. | Live updates may not map correctly until traffic is recorded. |
| Manifest details and skill bundling | Taken from the design and research notes. | Check against the Crew docs when packaging. `permissions.api` was the first manifest detail to be corrected: app version 0.1.0 used `"METHOD /path"` strings, which the Crew 0.12.2 SDK never matches, so the panel could not read the chat list. Version 0.1.1 declares bare paths (`/api/chat/slots`, `/api/chat`). |

The details and the status of each item are in [`docs/hosts/kiro-crew.md`](docs/hosts/kiro-crew.md).

## Repository layout

```
packages/core            host-agnostic logic: fences, versions, changelogs, selection, review, session controller
packages/ui              React + CodeMirror 6 panel; talks to a host only through the adapter interface
packages/hosts/kiro-crew the Crew App: app.json, panel entry, Kiro Crew adapter, localStorage storage, skill
docs/                    adapter interface (normative), fence spec, Kiro Crew notes, research notes
.kiro/                   specs, steering files and hooks
```

Commands, from the repository root: `npm run typecheck`, `npm run test`, `npm run build`. Dependencies are installed from the mirror `https://registry.npmmirror.com`. `@kirocrew/app-sdk`, `react`, `react-dom` and `lucide-react` are provided by Kiro Crew and are never installed or bundled.

## Licence

Apache-2.0. See [`LICENSE`](LICENSE). Third-party components and format references (jsdiff, CodeMirror 6, Aider's SEARCH/REPLACE markers, and the Continue.dev and Open Canvas UX references) are listed in [`NOTICE`](NOTICE).

## How this repository was built

It is built spec-first with Kiro, and this record is meant to be accurate about who produced what.

- **Kiro (Claude)** wrote the steering files, specs, the `[kiro]` tasks (the hook, the core package, the panel UI, the Kiro Crew adapter, the skill, the fence spec, `NOTICE`) and these documents.
- **WorkBuddy** did the scaffold and the test harness, committed as `[workbuddy]`: `471d93e` (T-04: manifests and lockfile; it also landed the monorepo config of T-03) and `e59daff` (T-06: the Vitest harness and the `typecheck`, `test` and `build` scripts).
- **Still to do by WorkBuddy:** unit, UI and adapter tests (T-22, T-23, T-38, T-47), packaging (T-48), the reload test (T-49), the licence check (T-62) and the end-to-end acceptance run (T-63).

This work does not submit a Kiroween entry and does not publish a remote repository.

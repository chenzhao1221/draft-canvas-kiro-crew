# Draft Canvas

**Edit AI drafts in the chat sidebar.** Draft Canvas lets you revise the agent’s text directly, send your changes back, and compare versions to see what changed.

The Kiroween 2026 entry runs as a Kiro Crew app and as a DeepSeek Harness Desktop plugin on Windows. Both use the same editor and [adapter interface](docs/ADAPTER_INTERFACE.md). The DSH build is a preview that supports DSH / DeepSeek Harness 0.2.2 and newer; it does not pin a runtime version.

[Download the storyboard builds](https://github.com/chenzhao1221/draft-canvas-kiro-crew/releases/tag/kiroween-2026-storyboard) · [Install and test](docs/KIROWEEN-TEST.md) · [Build for Crew](#install-into-kiro-crew) · [WorkBuddy / CodeBuddy Code version](https://github.com/chenzhao1221/draft-canvas-workbuddy)

A video plan can open as a set of shot cards, each with timing, narration, a metaphor and a visual direction. Click a field to comment on it or click the shot number to comment on the whole shot. Switch to source view to edit the text. The agent’s revised shot list stays in the same version history. [Shot list format](docs/SHOT_LIST.md)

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

Requires Kiro Crew 0.12.2 or newer, and Node.js 20 to build.

1. Build the app folder: `npm install`, then `npm run package:crew`. This writes `dist/crew-app/` (and a zip of it). Do not copy the TypeScript sources into `~/.kiro/crew/apps`.
2. In the Crew Apps Library, choose "Install from local path" and pick `dist/crew-app`. Enable the app.
3. **Approve its permissions** on the app's page: `/api/chat/slots` and `/api/chat` (read and send in your chats) and the `slots:user` event scope (new replies show up live). Crew stages new permissions after every Update that adds some; until you approve, the panel says so.
4. Open a chat. Open **Draft Canvas from the chat side-panel + menu**. Crew has no way to open a panel tab from a plugin, so Draft Canvas cannot open itself.
5. Install the skill (see below).

To remove the app, use the Library. Crew keeps app data by default, so a reinstall brings your saved working copies back.

### The skill

[`packages/hosts/kiro-crew/skill/draft-fence.md`](packages/hosts/kiro-crew/skill/draft-fence.md) teaches the agent the block formats. `app.json` does not register it, so install it by hand: create `~/.kiro/crew/skills/draft-fence/SKILL.md` with the file's contents and this front matter at the top, then start a new chat:

```text
---
name: draft-fence
description: Write editable drafts for the Draft Canvas side panel. Use when the user wants prose they will refine, or mentions Draft Canvas; put the text in a draft fence with an id.
---
```

Without it the panel still works, but the agent may not use the draft format unless you ask.

## Using it

1. Open the Draft Canvas tab from the chat side-panel **+ menu**.
2. **Pick the chat.** The panel does not know which chat it was opened from, because Crew documents no way to tell. It selects a chat on its own only when the chat list singles one out: one chat is marked current, only one chat exists, or every chat has a last-used time and one is clearly the newest. The last rule is a guess. In every other case, and whenever several chats are listed, a labelled **Choose a chat** picker is shown. Check that it shows the chat you are working in.
3. Ask the agent for a draft. It appears as version 1. While the agent is still writing, a read-only preview marked "streaming" is shown; nothing counts as a version until the block is complete.
4. Edit the text in the panel. The status badge shows "Unsent changes".
5. **Comments.** Select text in the latest version, type what should change, and click **Add comment**. Nothing is sent yet; the comment joins a list under the editor. You may select text you edited yourself.
6. Click **Send to the agent**. One message goes out right away: first your edits as a `draft-changelog`, then each comment as a `draft-rewrite` with its instruction. The agent applies the edits, then the comments, and replies with one full new version. (Before 0.1.7 there were two buttons, and a rewrite did not carry your unsent edits.)
7. **Versions.** Use the pager (‹ and ›, "v2 of 3") to read older versions, **Compare** to see two versions side by side, and **Show my changes** to see your edits against the version they are based on.
8. **New versions.** When the agent replies with a new version, the editor moves to it and a notice says "Updated to version n". Older versions stay in the pager. Only if you edited again after sending, and those edits have not reached the agent, a per-hunk **review** opens instead so they are not lost. You can also open **Review changes** yourself.
9. **Live updates.** The panel re-reads the chat when a reply finishes, again two seconds later, and every 15 seconds while it is visible.

### Language

The panel is in English by default and also has Simplified Chinese (zh-CN). A two-button toggle (**English** / **中文**) sits at the top of the panel; the choice is stored in this tab's `localStorage`. If you have not picked one, any `zh*` tag in `navigator.languages` or `navigator.language` (including Traditional Chinese) selects Chinese. Kiro Crew 0.12.2 does not tell apps the interface language. Tab and menu names in `app.json` and the skill file stay in English.

### After you press Update

Pressing **Update** in the Apps Library copies the new files but does not remount a Draft Canvas tab that is already open (Crew only auto-reloads app UI in dev mode). Close the Draft Canvas tab and open it again from the chat side-panel **+ menu**, or reload the Crew window. The panel entry is versioned (`ui/panel-<version>.js`) so a remount cannot keep the previous bundle.

If the update changed the app's permissions, Crew asks you to approve them on the app's page. Until you approve, the panel cannot read any chat; from 0.1.4 it says so instead of showing "No drafts yet".

## DeepSeek Harness (preview)

Requires **DSH / DeepSeek Harness 0.2.2 or newer**. The host package (`packages/hosts/dsh`, npm name `@draft-canvas/host-dsh`) does not pin a runtime version: below 0.2.2 the installer warns and carries on, and the plugin is not refused because the runtime is not an exact release candidate.

The reload test ran on a DSH 0.2.2-rc.5 device and passed. Its status, API facts, device results and remaining open items are in [`docs/hosts/dsh.md`](docs/hosts/dsh.md).

**Fidelity: persisted (tested on DSH 0.2.2-rc.5).** A changelog sent from the panel, either sent directly or staged into the message box and then sent, is saved in your message in the chat history. After a reload the chat shows it again, and the panel keeps its "Sent" status. Clearing the browser's local storage removes that panel status, but the fence stays in the chat. The model's reply to an edit was not tested, because no model key was available.

### Install the Desktop build (agent-runnable)

Download the tarball from the [0.1.3 release](https://github.com/chenzhao1221/draft-canvas-kiro-crew/releases/tag/dsh-0.1.3), or let the script download it. From a checkout of this branch:

```bash
git clone --depth 1 --branch dsh-0.1.3 https://github.com/chenzhao1221/draft-canvas-kiro-crew.git draft-canvas
cd draft-canvas
node scripts/install-dsh.mjs --tgz https://github.com/chenzhao1221/draft-canvas-kiro-crew/releases/download/dsh-0.1.3/draft-canvas-dsh-0.1.3-desktop.tgz
```

The script finds the Desktop's bundled `dsh.cmd` itself (it does not hard-code a drive letter), reads its runtime version, warns if it is below 0.2.2 **and continues**, refuses while DeepSeek Harness is running, installs with `dsh plugin --profile desktop add <tgz> --offline`, and installs the `draft-fence` skill. It does not ask anyone to write an overlay or to type an absolute path. Reopen DeepSeek Harness afterwards and click **Draft Canvas** in the Session header. No npm package is published for this host.

### Install the Web build by overlay

The overlay route is only for DSH Web, where `dsh plugin` may forward to pnpm and the local runtime has no Desktop profile:

1. Build the folder and check it: `node scripts/package-dsh.mjs`, then `node scripts/check-dsh-bundle.mjs`. This writes `dist/dsh-plugin/`.
2. Create an overlay file whose row names the absolute path of the compiled entry file `dist\dsh-plugin\lib\index.js`, for example `- insert: [{ id: draft-canvas, name: 'C:\path\to\app\dist\dsh-plugin\lib\index.js' }]`. A row that names the folder fails with `ERR_UNSUPPORTED_DIR_IMPORT`.
3. Start the Web profile with the overlay and a free port: `dsh --profile web --patch <overlay file> --no-open --port <free port>`. Open the printed `dsh web:` address yourself.

Naming the entry file attaches the plugin's client half. This was checked on a running DSH 0.2.2-rc.5 (OQ-14 in `docs/hosts/dsh.md`).

### Open the tab

On DSH, the Draft Canvas tab opens from the Session header button or from the right Sidebar guide, for the Session on screen. The device read check found both entries on DSH 0.2.2-rc.5 and recorded that each one opens the panel.

### Install the skill

`scripts/install-dsh.mjs` installs it. Manually, `node scripts/install-dsh-skill.mjs` shows where each skill would go, and `node scripts/install-dsh-skill.mjs --write` copies every bundle under `packages/hosts/dsh/skill` (today: `draft-fence`) to `<DSH_HOME or ~/.dsh>/skills/<name>/SKILL.md`. Without the skill the panel still works, but the agent may not use the draft format unless you ask.

## Limits and unverified items

Limits by design:

- The panel tab must be opened by you, from the chat side-panel **+ menu**.
- Text added to the message box cannot be taken back by the panel.
- A comment whose text you later edit away cannot be sent. The panel asks you to remove it and add it again.
- A line that is exactly one of the SEARCH/REPLACE marker lines cannot be put in a changelog. The panel asks you to change that line.
- If only part of a chat's history is available, version numbers count from the first visible version, and older versions may be missing. The panel says so.
- Working copies are best-effort and live in the panel's local storage.

Unverified, and treated carefully in the code:

| Item | What is assumed | Effect |
|---|---|---|
| Kiro Crew only: whether changes added to the message box are stored in the chat history | On Kiro Crew, the text is **meant** to become part of your own message when you send it, but the reload test (T-49) has not run. The Crew adapter reports it as `context-only` for now. This row does not apply to DSH, where the sent changelog is persisted (see the DeepSeek Harness section). | The Crew panel shows a notice saying that it is not confirmed whether the changes stay in the saved history after a reload. This README makes no claim either way for Kiro Crew until T-49 reports the Crew version, date and result. |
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

- **Kiro** wrote the core implementation (`packages/core`, `packages/ui`, the Kiro Crew adapter and panel in `packages/hosts/kiro-crew`, and the skill), the specs and steering files under `.kiro/`, the agent hook, and the DSH host. The original public Crew commits carry the `[kiro]` prefix.
- **WorkBuddy (CodeBuddy)** wrote the tests and the packaging: the Vitest harness and scripts, the core, UI and adapter tests, the conformance fixtures, the Crew app bundler (`npm run package:crew`) and the licence check. These commits carry the `[workbuddy]` prefix; `git log --grep workbuddy` lists them.
- **Codex** helped validate the desktop adapters, adjust the release packaging, and assemble the contest demo. Crew message persistence after a reload is still unverified.
- The chat fixture used by the history tests (`packages/hosts/kiro-crew/test/fixtures/crew-slot-detail-sample.json`) is synthetic: invented text in the structure of a Crew slot-detail response.

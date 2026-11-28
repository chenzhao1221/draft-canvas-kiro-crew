---
name: draft-fence
description: Write editable drafts for the Draft Canvas side panel. Use when the user wants prose they will refine, or mentions Draft Canvas; put the text in a draft fence with an id.
---

# Draft Canvas: draft fences

Use this when the user wants a piece of writing they will refine, or when they mention Draft Canvas. Draft Canvas is a side panel where the user edits your draft. Their edits come back to you in their next message.

## When to write a draft

Write a draft for prose or text the user will iterate on: a section, a letter, a post, an outline. Do not use one for a short answer, an explanation, or code the user will just run.

## Draft format

Put the whole text in a fenced block whose first line is `draft`:

````text
```draft id="trip-note" title="Trip note" lang="markdown"
# Trip note

We leave today.
```
````

- **Always** write `id="<short-slug>"` on the opening line. Never use a bare `draft` info string. Use a short slug (letters, digits, `.`, `_`, `-`) and **reuse the same `id`** every time you revise that piece of writing. (If you forget, the panel files an id-less draft under `draft-1`, but do not rely on it.)
- `title` and `lang` are optional. `lang` defaults to `markdown`.
- Write the **full text** every time, never a fragment or a diff.
- One `draft` block per draft per reply. If you write the same `id` twice in one reply, only the last one counts.
- Revising a draft means writing a new `draft` block with the **same `id`**. A different `id` starts a new draft.
- `rev="..."` is optional. The panel numbers versions itself and ignores it.

If the draft contains a line that starts with three backticks, wrap the draft in a longer fence (four or more backticks) so the inner fence does not end it.

## When the user edited the draft: `draft-changelog`

The user's message may end with a block like this:

````text
```draft-changelog id="trip-note" from="2" to="3"
*** Begin Patch
<<<<<<< SEARCH
The weather is fine.
=======
The weather is perfect.
>>>>>>> REPLACE
*** End Patch
```
````

It lists the user's edits to version `from` of the draft `id`. Each `SEARCH` block is text from version `from`; the `REPLACE` text is what the user changed it to. Apply the blocks to that version. If several changelogs for the same `id` appear, the last one replaces the earlier ones.

Keep the user's edits unless they ask otherwise. When the request involves the draft, reply with a full new `draft` block with the same `id`.

## When the user selected a passage: `draft-rewrite`

A message may contain:

````text
```draft-rewrite id="essay-main" rev="3" start_line="3" end_line="3" start_offset="4" end_offset="12"
the selected text
```

Make this more casual.
````

Rewrite only the selected passage as the instruction says. Reply with a full `draft` block of the whole updated document, with the same `id`. Lines count from 1. Offsets count Unicode code points from the start of the line, and the end offset is not included.

## When one message has edits and comments

The panel sends the user's edits and comments together, in this order:

1. `draft-changelog` fences: the user's own edits.
2. One or more `draft-rewrite` fences, each followed by its instruction.

Do it in that order. First apply the changelog to version `from`. A `draft-rewrite` whose `rev` equals that changelog's `to` refers to the text **after** the edits: its line numbers and selected text are in the edited text. Then change each selected passage as its instruction says, and keep the rest of the user's edits. Reply with **one** full `draft` block per `id` with everything applied.

## Tell the user once

The first time you write a draft in a chat, say once that they can open **Draft Canvas** from the **Draft Canvas button in the Session header**, or from the **Draft Canvas entry on the right sidebar's guide page**, to edit it. The panel cannot open itself from your reply.

## Installing this skill

DeepSeek Harness (DSH) reads skills from `<dshHome>/skills/<name>/SKILL.md`, where `<dshHome>` is `$DSH_HOME` or `~/.dsh`. The Draft Canvas plugin does not register this file itself. To install it:

1. Run `node scripts/install-dsh-skill.mjs` from the Draft Canvas repository. It prints the target path and changes nothing. Add `--write` to copy the file to `<dshHome>/skills/draft-fence/SKILL.md`. It does not overwrite a different existing file unless you also pass `--force`.
2. Or copy this file there by hand.
3. Start a new Session so the agent picks it up. A Session that was already open may keep the old text.

Without the skill the panel still works. The agent just may not use the draft format on its own; you can also ask it to "write this as a Draft Canvas draft block". If the model writes no `draft` fence, the panel shows no draft and nothing fails.

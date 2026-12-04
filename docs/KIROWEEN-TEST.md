# Install and test Draft Canvas

Download the appropriate build from the [Kiroween storyboard release](https://github.com/chenzhao1221/draft-canvas-kiro-crew/releases/tag/kiroween-2026-storyboard). The plugin uses the model already available in the host. Draft Canvas has no separate sign-in or model key.

## Kiro Crew

Draft Canvas 0.1.20 targets Kiro Crew 0.12.2 or later on Windows, as declared in its manifest.

1. Extract `draft-canvas-crew-app.zip` to a folder you can keep. Verify that `app.json` is at the top of that folder.
2. In Kiro Crew, open Apps and choose **Install from local path**. Select the folder containing `app.json`. Enable Draft Canvas and review the requested chat read/send and event permissions.
3. Open a new chat. Open its right sidebar, then click **+ → Draft Canvas**. If the panel shows a chat picker, select the demo chat.
4. Ask the agent for the sample draft below. When the response finishes, the panel displays **v1 of 1**. Edit one line, select some different text, and add a comment requesting a small change.
5. Click **Send to the agent**. When the agent replies with a complete updated block under the same ID, open **Compare** to inspect both versions.

## DeepSeek Harness Desktop (preview)

Requires **DSH / DeepSeek Harness 0.2.2 or newer**. The plugin does not pin a runtime version. Open the app once to initialize the desktop profile, then quit it fully before installing.

1. Download `draft-canvas-dsh-0.1.3-desktop.tgz` from the [0.1.3 release](https://github.com/chenzhao1221/draft-canvas-kiro-crew/releases/tag/dsh-0.1.3). If a prior copy is active, disable it first so only one Draft Canvas panel is registered.
2. From a checkout of the `dsh-0.1.3` branch, let the installer find `dsh.cmd` and install the tarball; pass the download path or its URL:

   ```powershell
   node scripts/install-dsh.mjs --tgz https://github.com/chenzhao1221/draft-canvas-kiro-crew/releases/download/dsh-0.1.3/draft-canvas-dsh-0.1.3-desktop.tgz
   ```

   The script warns and continues if the detected runtime is below 0.2.2. It refuses while the app is running, runs `plugin --profile desktop add <tgz> --offline`, and installs the `draft-fence` skill. No overlay and no absolute `dsh.cmd` path is needed. If you prefer the CLI by hand, use the app's own `resources\runtime\cli\bin\dsh.cmd` with the same `plugin --profile desktop add <tgz> --offline`.
3. Reopen DSH, start a session, and click **Draft Canvas** in the session header. Ask for the sample draft below using your configured model.
4. Edit a line, select a different passage, and add a comment. The comment form floats over the editor so the text stays in place. Use **Show my changes** to review. The plugin can put the changes into the DSH message box for you to review and send.

The original DSH desktop demo uses a sample conversation to show local editing and comments. The separate [DSH Web host notes](hosts/dsh.md) cover the Web build.

## Try a storyboard on either host

Ask the agent to reply with the block below as a complete assistant message. Draft Canvas opens two shot cards. Click the visual-plan field in the first card, then ask for a close-up. Use the shot number to leave a note on the full shot. Switch from **Cards** to **Source** to make direct edits or compare the next revision.

````text
```draft id="lantern-storyboard" type="shot-list" title="The Lantern Walk"
## S01 · 00:00-00:06
- 口播：One lantern can turn a street into somewhere worth walking.
- 隐喻：A light left on for a guest.
- 画面：A warm lantern lights up on an empty doorstep.

## S02 · 00:06-00:12
- 口播：By dusk, every door has one.
- 隐喻：A constellation at street level.
- 画面：A wide shot shows the whole street lighting up.
```
````

The three example field labels mean **Narration**, **Metaphor** and **Visuals**. See the [shot list format](SHOT_LIST.md) for more examples.

## Demo prompt

Paste this into a new chat on either host.

> Draft a short Halloween launch announcement for a fictional neighborhood lantern walk. Reply in a Markdown block opened with ```draft id="lantern-walk" and closed with ```. Give it a title and three short paragraphs. When I send draft-changelog or draft-rewrite blocks, apply the requested edits, preserve the other text, and return the complete revised draft in the same format with id "lantern-walk".

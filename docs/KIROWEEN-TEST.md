# Install and test Draft Canvas

Download the appropriate build from the [Kiroween release](https://github.com/chenzhao1221/draft-canvas-kiro-crew/releases/tag/kiroween-2026). The plugin uses the model already available in the host. Draft Canvas has no separate sign-in or model key.

## Kiro Crew

Use Kiro Crew 0.12.2 or later on Windows. The submission was exercised on 0.13.1.

1. Extract `draft-canvas-crew-app.zip` to a folder you can keep. Verify that `app.json` is at the top of that folder.
2. In Kiro Crew, open Apps and choose **Install from local path**. Select the folder containing `app.json`. Enable Draft Canvas and review the requested chat read/send and event permissions.
3. Open a new chat. Open its right sidebar, then click **+ → Draft Canvas**. If the panel shows a chat picker, select the demo chat.
4. Ask the agent for the sample draft below. When the response finishes, the panel displays **v1 of 1**. Edit one line, select some different text, and add a comment requesting a small change.
5. Click **Send to the agent**. When the agent replies with a complete updated block under the same ID, open **Compare** to inspect both versions.

## DeepSeek Harness Desktop (preview)

Use the official Windows desktop app with the bundled DSH runtime **0.2.2-rc.3**. Open the app once to initialize the desktop profile, then quit it fully before installing.

1. Download `draft-canvas-dsh-0.1.0-desktop-0.2.2-rc.3.tgz` and keep it compressed.
2. Run the bundled CLI in PowerShell. Substitute the full paths for your own DSH install and download.

   ```powershell
   & 'C:\path\to\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd' plugin --profile desktop add 'C:\path\to\draft-canvas-dsh-0.1.0-desktop-0.2.2-rc.3.tgz' --offline
   ```

3. Reopen DSH, start a session, and click **Draft Canvas** in the session header. Ask for the sample draft below using your configured model.
4. Edit a line, select a different passage, and add a comment. The comment form floats over the editor so the text stays in place. Use **Show my changes** to review. The plugin can put the changes into the DSH message box for you to review and send.

The DSH desktop demo uses a sample conversation to show local editing and comments. It does not exercise a live model reply on that host. The separate [DSH Web host notes](hosts/dsh.md) cover the Web build pinned to 0.2.2-rc.5.

## Demo prompt

Paste this into a new chat on either host.

> Draft a short Halloween launch announcement for a fictional neighborhood lantern walk. Reply in a Markdown block opened with ```draft id="lantern-walk" and closed with ```. Give it a title and three short paragraphs. When I send draft-changelog or draft-rewrite blocks, apply the requested edits, preserve the other text, and return the complete revised draft in the same format with id "lantern-walk".

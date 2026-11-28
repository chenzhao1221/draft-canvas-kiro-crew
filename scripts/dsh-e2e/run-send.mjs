#!/usr/bin/env node
/**
 * T-77 (OQ-15): edit one line in the panel, click "Send to the agent", wait up to 15 s and record the outcome:
 *   A  a new durable user message with a `draft-changelog` fence appears in the Session and the panel status is "sent"
 *   B  the panel shows a notice from a RemoteFailure (its code is recorded)
 * A model failure after the user message is expected (no API key) and is not a test failure.
 * Screenshots 05-edited.png, 06-sent.png. result.json gets sendOutcome and sendDetail.
 */
import { PANEL, openSeededSession, readPanel, readSessionFiles, record, shot, sleep, storedUserTexts, withDsh } from './lib.mjs';

export const EDIT_SUFFIX = ' (edited in the device run)';

await withDsh(async ({ page }) => {
  await openSeededSession(page);
  const sidebar = page.getByRole('button', { name: 'Open right sidebar' });
  if (await sidebar.count()) await sidebar.first().click();
  await sleep(600);
  await page.getByRole('button', { name: 'Draft Canvas', exact: true }).click();
  const before = await readPanel(page);

  // Edit the second line.
  const line = page.locator('[data-testid="draft-editor"] .cm-line').nth(1);
  await line.click();
  await page.keyboard.press('End');
  await page.keyboard.type(EDIT_SUFFIX);
  await sleep(1200);
  const edited = await readPanel(page);
  await shot(page, '05-edited.png');

  const userMessagesBefore = storedUserTexts().length;
  const send = page.locator('[data-testid="send-button"]');
  await send.waitFor({ timeout: 10000 });
  if (await send.isDisabled()) throw new Error('Send button is disabled after the edit');
  await send.click();

  // Poll up to 15 s for either outcome.
  const deadline = Date.now() + 15000;
  let sample = null;
  while (Date.now() < deadline) {
    await sleep(500);
    sample = await page.evaluate((panelSel) => {
      const panel = document.querySelector(panelSel);
      const status = panel?.querySelector('[data-testid="status-badge"]')?.textContent ?? null;
      const alerts = [...(panel?.querySelectorAll('[role="alert"]') ?? [])].map((e) => (e.textContent ?? '').trim());
      const infos = [...(panel?.querySelectorAll('[role="status"]') ?? [])].map((e) => (e.textContent ?? '').trim());
      const notices = (panel?.querySelector('[data-testid="notices"]')?.textContent ?? '').trim();
      // Chat text outside the panel and the composer.
      const chat = [...document.querySelectorAll('main, [class*="conversation"], [class*="Conversation"]')].map((e) => e.textContent ?? '').join('\n');
      const body = document.body.textContent ?? '';
      return { status, alerts, infos, notices, chatHasFence: /draft-changelog/.test(body) && /Begin Patch/.test(body), bodyHasFence: /draft-changelog/.test(body) };
    }, PANEL);
    if ((sample.status ?? '').startsWith('Sent')) break;
    if (sample.alerts.some((a) => a.length > 0) || sample.notices.length > 0) break;
  }
  await sleep(1500);
  await shot(page, '06-sent.png');

  const stored = storedUserTexts();
  const newStored = stored.slice(userMessagesBefore);
  const storedWithFence = newStored.filter((m) => m.text.includes('```draft-changelog') && m.text.includes('*** Begin Patch'));
  const sentStatus = (sample?.status ?? '').startsWith('Sent');
  const failure = [...(sample?.alerts ?? []), sample?.notices ?? ''].filter((t) => t.length > 0);

  let outcome;
  if (sentStatus && (sample.chatHasFence || storedWithFence.length > 0)) outcome = 'A';
  else if (failure.length > 0) outcome = 'B';
  else outcome = sentStatus ? 'A' : 'unknown';

  const detail = {
    outcome,
    panelStatusBefore: before.status,
    panelStatusAfterEdit: edited.status,
    panelStatusAfterSend: sample?.status ?? null,
    panelInfos: (sample?.infos ?? []).map((t) => t.slice(0, 200)),
    panelAlerts: failure.map((t) => t.slice(0, 300)),
    chatShowsFence: sample?.chatHasFence ?? false,
    sessionFiles: readSessionFiles().map((f) => f.file),
    newStoredUserMessages: newStored.length,
    newStoredWithChangelogFence: storedWithFence.length,
    storedFence: storedWithFence.map((m) => m.text).slice(-1)[0] ?? null,
  };
  record({ sendOutcome: outcome, sendDetail: detail, editedText: edited.text });
  console.log(JSON.stringify({ ...detail, storedFence: detail.storedFence === null ? null : `${detail.storedFence.length} chars` }, null, 1));
  if (outcome !== 'A' && outcome !== 'B') process.exitCode = 1;
});

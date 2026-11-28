#!/usr/bin/env node
/**
 * T-76 (OQ-16, part 2): open the seeded Session, assert the "Draft Canvas" header button, open the tab through the
 * Sidebar guide entry and, separately, through the header button, and assert the panel shows `autumn-note` version 1
 * with the seeded body. Screenshots 02-header.png, 03-guide.png, 04-panel-v1.png. No model call is made.
 */
import { DRAFT_BODY, DRAFT_ID } from './seed-session.mjs';
import { PANEL, openSeededSession, readPanel, record, shot, sleep, withDsh } from './lib.mjs';

const EXPECTED_TEXT = DRAFT_BODY.join('\n');

async function openRightSidebar(page) {
  const open = page.getByRole('button', { name: 'Open right sidebar' });
  if (await open.count()) await open.first().click();
  await sleep(800);
}

async function closeDraftTab(page) {
  const tab = page.locator('div', { hasText: /^Draft Canvas$/ }).filter({ has: page.getByRole('button', { name: 'Close', exact: true }) }).last();
  await tab.getByRole('button', { name: 'Close', exact: true }).click();
  await sleep(800);
}

await withDsh(async ({ page, consoleErrors, pageErrors }) => {
  const checks = {};
  await openSeededSession(page);

  // Entry point 1: the header button.
  const header = page.getByRole('button', { name: 'Draft Canvas', exact: true });
  checks.headerButton = (await header.count()) === 1;
  await shot(page, '02-header.png');

  // Entry point 2 (done first, from a closed Sidebar): the guide entry on the Start page.
  await openRightSidebar(page);
  const entry = page.getByText('Open Draft Canvas', { exact: true });
  if (!(await entry.count())) {
    await page.getByRole('button', { name: 'New tab' }).click();
    await sleep(1200);
  }
  await entry.first().waitFor({ timeout: 15000 });
  checks.guideEntry = true;
  await shot(page, '03-guide.png');
  await entry.first().click();
  const viaGuide = await readPanel(page);
  checks.guideOpensPanel = viaGuide.draftId === DRAFT_ID;

  // Entry point 1 again, separately: close the tab, then use the header button.
  await closeDraftTab(page);
  await header.click();
  const viaButton = await readPanel(page);
  checks.buttonOpensPanel = viaButton.draftId === DRAFT_ID;
  await sleep(500);
  await shot(page, '04-panel-v1.png');

  const shown = viaButton;
  const draftShown =
    shown.draftId === DRAFT_ID && /^v1 of 1$/.test((shown.version ?? '').trim()) && shown.text === EXPECTED_TEXT && viaGuide.text === EXPECTED_TEXT;
  const panelPresent = (await page.locator(PANEL).count()) > 0;

  record({
    read: { checks, viaGuide: { draftId: viaGuide.draftId, version: viaGuide.version }, viaButton: { draftId: shown.draftId, version: shown.version, status: shown.status }, panelPresent },
    headerButton: checks.headerButton,
    guideEntry: checks.guideEntry,
    draftShown,
    readConsoleErrors: consoleErrors.length,
    readPageErrors: pageErrors.length,
  });
  console.log(JSON.stringify({ checks, draftShown, shown: { draftId: shown.draftId, version: shown.version, text: shown.text } }, null, 1));
  if (!draftShown || !checks.headerButton || !checks.guideEntry || !checks.guideOpensPanel || !checks.buttonOpensPanel) process.exitCode = 1;
});

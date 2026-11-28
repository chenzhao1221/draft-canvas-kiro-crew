#!/usr/bin/env node
/**
 * T-75 (OQ-14, part 2): boot DSH with the overlay, open the tokenized URL in headless Chrome, wait for the shell,
 * read window.__DSH_BOOT__.entries, collect console errors, screenshot 01-home.png, stop DSH by PID.
 * Writes entryPresent / consoleErrors / bootEntries into _local/dsh-e2e/result.json.
 */
import { isOurs, record, shot, sleep, withDsh } from './lib.mjs';

export const PLUGIN_ID = '@draft-canvas/host-dsh';

await withDsh(async ({ page, consoleErrors, pageErrors, dsh }) => {
  await page.waitForFunction(() => globalThis.__DSH_BOOT__ !== undefined, null, { timeout: 90000 });
  // The shell is up once the body has rendered children beyond the bootstrap script tags.
  await page.waitForFunction(() => document.querySelector('#root')?.children.length > 0 || document.body.children.length > 2, null, { timeout: 90000 });
  await sleep(4000);

  const ids = await page.evaluate(() => (globalThis.__DSH_BOOT__?.entries ?? []).map((e) => e.id));
  const entryPresent = ids.includes(PLUGIN_ID);
  const ours = [...consoleErrors.filter((e) => isOurs(e.text) || isOurs(e.url)).map((e) => `${e.text} @ ${e.url}`), ...pageErrors.filter(isOurs)];
  await shot(page, '01-home.png');

  record({
    load: { pid: dsh.pid, at: new Date().toISOString() },
    bootEntries: ids,
    entryPresent,
    consoleErrors: ours,
    consoleErrorsAll: consoleErrors.length,
    pageErrorsAll: pageErrors.length,
  });
  console.log(`boot entries (${ids.length}): ${ids.join(', ')}`);
  console.log(`entryPresent=${entryPresent}; console errors total=${consoleErrors.length}, ours=${ours.length}; page errors total=${pageErrors.length}`);
  if (!entryPresent || ours.length > 0) process.exitCode = 1;
});

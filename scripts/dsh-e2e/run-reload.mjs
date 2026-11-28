#!/usr/bin/env node
/**
 * T-79 (AI section 8.1, REQ-7.2): the reload test, for two paths:
 *   queued    the panel's "Send to the agent" (prompt(..., 'queue'), outcome A of T-77)
 *   composer  stage the changelog into the composer, then submit the composer
 * For each path: send, reload the page, reopen the Session and the Draft Canvas tab, and check that the stored user
 * message still contains the fence verbatim, through the panel (status "sent", chat) and through the session file
 * (zlib.zstdDecompressSync). Each path runs twice after sending: with the page's localStorage kept, and with it cleared
 * (so only the persisted history can tell the panel that the changes were sent).
 * Step 3 of AI section 8.1 (the model replies with a new version) needs a model key and is NOT run.
 * Screenshot 08-reloaded.png. result.json gets `reload.queued`, `reload.composer`, `reloadStep3`.
 */
import { PANEL, openSeededSession, readPanel, readResult, record, reopenSession, shot, sleep, storedUserTexts, withDsh } from './lib.mjs';

const COMPOSER = '[role="textbox"][aria-label^="Message or run a task"]';
const FENCE_RE = /^```draft-changelog[^\n]*\n\*\*\* Begin Patch\n[\s\S]*\n\*\*\* End Patch\n```$/;

async function openTab(page) {
  const open = page.getByRole('button', { name: 'Open right sidebar' });
  if (await open.count()) await open.first().click();
  await sleep(600);
  await page.getByRole('button', { name: 'Draft Canvas', exact: true }).click();
  return readPanel(page);
}

async function panelState(page) {
  const base = await readPanel(page);
  const extra = await page.evaluate((panelSel) => {
    const panel = document.querySelector(panelSel);
    const body = document.body.textContent ?? '';
    return {
      infos: [...(panel?.querySelectorAll('[role="status"]') ?? [])].map((e) => (e.textContent ?? '').trim().slice(0, 160)),
      chatHasFence: /draft-changelog/.test(body) && /Begin Patch/.test(body),
    };
  }, PANEL);
  return { ...base, ...extra };
}

async function composerBlocks(page) {
  return page.locator(COMPOSER).first().evaluate((root) => {
    const kids = [...root.children];
    return kids.length === 0 ? [root.textContent ?? ''] : kids.map((k) => (k.tagName === 'BR' ? '' : (k.textContent ?? '')));
  });
}

async function editSecondLine(page, suffix) {
  await page.locator('[data-testid="draft-editor"] .cm-line').nth(1).click();
  await page.keyboard.press('End');
  await page.keyboard.type(suffix);
  await sleep(1200);
}

async function reloadAndReopen(page, { clearStorage }) {
  if (clearStorage) await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
  const sessionName = await reopenSession(page);
  const panel = await openTab(page);
  await sleep(1500);
  return { sessionName, ...(await panelState(page)), panelFirstRead: panel.status };
}

function summarize(stored) {
  const withFence = stored.filter((m) => m.text.includes('```draft-changelog'));
  const last = withFence[withFence.length - 1] ?? null;
  return {
    storedUserMessages: stored.length,
    storedWithFence: withFence.length,
    fenceShapeOk: last !== null && FENCE_RE.test(last.text.slice(last.text.indexOf('```draft-changelog')).trim()),
    text: last?.text ?? null,
  };
}

async function runPath(name) {
  const out = { path: name };
  await withDsh(async ({ page }) => {
    await openSeededSession(page);
    await openTab(page);
    await editSecondLine(page, ` (reload ${name})`);

    if (name === 'queued') {
      await page.locator('[data-testid="send-button"]').click();
      await page.waitForFunction((sel) => /^Sent/.test(document.querySelector(sel)?.querySelector('[data-testid="status-badge"]')?.textContent ?? ''), PANEL, { timeout: 15000 });
      out.submitted = 'send-button';
    } else {
      // Stage into the composer through the explicit staging method (the panel has no "Add changes" button, see T-78).
      const via = await page.evaluate(async (panelSel) => {
        const panel = document.querySelector(panelSel);
        const key = Object.keys(panel).find((k) => k.startsWith('__reactFiber$'));
        let controller = null;
        for (let f = panel[key], hops = 0; f && controller === null && hops < 200; f = f.return, hops++) {
          for (let h = f.memoizedState; h && typeof h === 'object' && controller === null; h = h.next) {
            const v = h.memoizedState;
            if (v && typeof v === 'object' && typeof v.stage === 'function' && typeof v.getSnapshot === 'function') controller = v;
          }
        }
        return controller === null ? { status: 'no_controller' } : (({ status, message }) => ({ status, message }))(await controller.stage());
      }, PANEL);
      out.stage = via;
      await sleep(1000);
      out.composerBlocksBeforeSubmit = await composerBlocks(page);
      await page.getByRole('button', { name: 'Send message' }).click();
      out.submitted = 'composer Send message button';
      await sleep(5000);
      // A "Get started" dialog would mean the composer refuses without a key: close it, never sign in or add a key.
      const dialog = page.getByRole('dialog');
      out.dialogAfterSubmit = (await dialog.count()) > 0 ? ((await dialog.first().textContent()) ?? '').slice(0, 200) : null;
      if (out.dialogAfterSubmit !== null) {
        const close = dialog.first().getByRole('button', { name: 'Close', exact: true });
        if (await close.count()) await close.first().click();
      }
    }
    await sleep(2500);
    out.storedBeforeReload = summarize(storedUserTexts());
    out.panelBeforeReload = await panelState(page).catch((e) => ({ error: String(e.message ?? e) }));

    out.reloadKeepStorage = await reloadAndReopen(page, { clearStorage: false });
    await shot(page, `08-reloaded${name === 'queued' ? '' : '-composer'}.png`);
    out.reloadClearedStorage = await reloadAndReopen(page, { clearStorage: true });
    await shot(page, `08-reloaded-cleared${name === 'queued' ? '' : '-composer'}.png`);
    await sleep(500);
  });

  // DSH is stopped now: read what is on disk.
  out.storedAfterStop = summarize(storedUserTexts());
  const before = out.storedBeforeReload;
  out.fenceVerbatimOnDisk = out.storedAfterStop.fenceShapeOk && out.storedAfterStop.text === before.text && before.text !== null;
  out.fenceHasEdit = (out.storedAfterStop.text ?? '').includes(`(reload ${name})`);
  out.panelSentAfterReload = /^Sent/.test(out.reloadKeepStorage?.status ?? '');
  out.panelSentAfterReloadWithoutLocalStorage = /^Sent/.test(out.reloadClearedStorage?.status ?? '');
  out.chatShowsFenceAfterReload = out.reloadKeepStorage?.chatHasFence === true && out.reloadClearedStorage?.chatHasFence === true;
  // The stored text itself is kept out of result.json except its length; it only holds the test edit.
  for (const k of ['storedBeforeReload', 'storedAfterStop']) {
    out[k] = { ...out[k], textChars: out[k].text?.length ?? 0, text: undefined };
  }
  for (const k of ['reloadKeepStorage', 'reloadClearedStorage', 'panelBeforeReload']) {
    if (out[k]) out[k] = { ...out[k], text: undefined };
  }
  return out;
}

const prior = readResult();
if (prior.sendOutcome === 'B') {
  record({ reload: { note: 'not reachable without a key (T-77 outcome B)' }, reloadStep3: 'step 3 not run (no key)' });
  console.log('T-77 outcome was B: reload test not reachable without a key');
} else {
  const reload = {};
  reload.queued = await runPath('queued');
  reload.composer = await runPath('composer');
  record({ reload, reloadStep3: 'step 3 not run (no key)', reloadAt: new Date().toISOString() });
  const brief = (p) => ({
    submitted: p.submitted,
    dialogAfterSubmit: p.dialogAfterSubmit ?? null,
    fenceVerbatimOnDisk: p.fenceVerbatimOnDisk,
    fenceHasEdit: p.fenceHasEdit,
    panelSentAfterReload: p.panelSentAfterReload,
    panelSentAfterReloadWithoutLocalStorage: p.panelSentAfterReloadWithoutLocalStorage,
    chatShowsFenceAfterReload: p.chatShowsFenceAfterReload,
    status: [p.panelBeforeReload?.status, p.reloadKeepStorage?.status, p.reloadClearedStorage?.status],
    stored: [p.storedBeforeReload?.storedWithFence, p.storedAfterStop?.storedWithFence],
  });
  console.log(JSON.stringify({ queued: brief(reload.queued), composer: brief(reload.composer), step3: 'step 3 not run (no key)' }, null, 1));
}

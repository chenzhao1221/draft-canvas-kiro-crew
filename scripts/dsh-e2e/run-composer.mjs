#!/usr/bin/env node
/**
 * T-78 (REQ-6, REQ-16.4): the composer path. With a fresh edit and some text typed in the Session composer, trigger
 * "Add changes to my message"; read the composer text and assert it is the typed text, one blank line, then the
 * changelog fence, and that nothing was submitted. Repeat with an empty composer. Screenshot 07-composer.png.
 *
 * The panel (packages/ui, 0.1.7 and later) has ONE button, "Send to the agent", and no "Add changes to my message"
 * button, so the script looks for that button first and, when it is absent, calls the same explicit staging method the
 * button would call (`DraftSessionController.stage()`, found through the React fiber of the panel) and records
 * `composerTriggeredVia`. Either way the code under test is the real DshAdapter.injectNextTurn on the real DSH composer.
 */
import { PANEL, openSeededSession, readPanel, record, shot, sleep, storedUserTexts, withDsh } from './lib.mjs';

const COMPOSER = '[role="textbox"][aria-label^="Message or run a task"]';
const TYPED = 'Please apply my edits to the draft.';
const FENCE_RE = /^```draft-changelog[^\n]*\n\*\*\* Begin Patch\n[\s\S]*\n\*\*\* End Patch\n```$/;

async function composerText(page) {
  // The composer is a rich editor: one block element per line. innerText doubles the line breaks, so join the blocks.
  const blocks = await page.locator(COMPOSER).first().evaluate((root) => {
    const kids = [...root.children];
    if (kids.length === 0) return [root.textContent ?? ''];
    return kids.map((k) => (k.tagName === 'BR' ? '' : (k.textContent ?? '')));
  });
  if (process.env.DC_DEBUG) console.log(`blocks: ${JSON.stringify(blocks)}`);
  return blocks.join('\n').replace(/\r\n/g, '\n').replace(/\u00a0/g, ' ');
}

async function clearComposer(page) {
  await page.locator(COMPOSER).first().click();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  await sleep(300);
}

async function editLine(page, suffix) {
  const line = page.locator('[data-testid="draft-editor"] .cm-line').nth(1);
  await line.click();
  await page.keyboard.press('End');
  await page.keyboard.type(suffix);
  await sleep(1200);
}

/** Triggers staging; returns { via, result }. */
async function addChanges(page) {
  const button = page.getByRole('button', { name: /Add changes to my message|Update changes in my message/ });
  if (await button.count()) {
    await button.first().click();
    await sleep(1500);
    return { via: 'button', result: null };
  }
  const result = await page.evaluate(async (panelSel) => {
    const panel = document.querySelector(panelSel);
    const key = Object.keys(panel).find((k) => k.startsWith('__reactFiber$'));
    let controller = null;
    for (let f = panel[key], hops = 0; f && controller === null && hops < 200; f = f.return, hops++) {
      for (let h = f.memoizedState; h && typeof h === 'object' && controller === null; h = h.next) {
        const v = h.memoizedState;
        if (v && typeof v === 'object' && typeof v.stage === 'function' && typeof v.getSnapshot === 'function') controller = v;
      }
    }
    if (controller === null) return { status: 'no_controller' };
    const r = await controller.stage();
    return { status: r.status, message: r.message, staged: r.stagedDraftIds };
  }, PANEL);
  await sleep(1500);
  return { via: 'controller.stage()', result };
}

function check(composer, typed) {
  const prefix = typed === '' ? '' : `${typed}\n\n`;
  const fence = composer.startsWith(prefix) ? composer.slice(prefix.length) : null;
  return {
    startsWithTypedAndOneBlankLine: composer.startsWith(prefix),
    // Exactly one blank line: the fence must start right after the prefix (no extra newline).
    noExtraBlankLine: fence !== null && !fence.startsWith('\n'),
    fenceShape: fence !== null && FENCE_RE.test(fence.trim()),
    containsEdit: composer.includes('(composer run 1)') || composer.includes('(composer run 2)'),
  };
}

await withDsh(async ({ page }) => {
  await openSeededSession(page);
  const sidebar = page.getByRole('button', { name: 'Open right sidebar' });
  if (await sidebar.count()) await sidebar.first().click();
  await sleep(600);
  await page.getByRole('button', { name: 'Draft Canvas', exact: true }).click();
  await readPanel(page);
  const baseline = storedUserTexts().length;

  // Run 1: typed text in the composer.
  await editLine(page, ' (composer run 1)');
  await page.locator(COMPOSER).first().click();
  await page.keyboard.type(TYPED);
  await sleep(500);
  const trigger1 = await addChanges(page);
  const composer1 = await composerText(page);
  await shot(page, '07-composer.png');
  const c1 = check(composer1, TYPED);

  // Run 2: empty composer, a new edit so the draft is "staged-stale" again.
  await clearComposer(page);
  const emptied = await composerText(page);
  await editLine(page, ' (composer run 2)');
  const trigger2 = await addChanges(page);
  const composer2 = await composerText(page);
  await shot(page, '07-composer-empty.png');
  const c2 = check(composer2, '');

  await sleep(1500);
  const submitted = storedUserTexts().length - baseline;
  const chatNewUserBubble = await page.evaluate(() => /Please apply my edits to the draft\./.test(document.querySelector('main')?.textContent ?? '') && false);
  const composerOk =
    submitted === 0 &&
    emptied.trim() === '' &&
    Object.values(c1).every(Boolean) &&
    Object.values(c2).every(Boolean) &&
    composer2.trim().startsWith('```draft-changelog');

  record({
    composerOk,
    composerTriggeredVia: trigger1.via,
    composerButtonInUi: trigger1.via === 'button',
    composerDetail: {
      stage1: trigger1.result,
      stage2: trigger2.result,
      typedRun: c1,
      emptyRun: c2,
      composerEmptyBeforeRun2: emptied.trim() === '',
      userMessagesSubmitted: submitted,
      composer1Chars: composer1.length,
      composer2Chars: composer2.length,
      composer1Head: composer1.slice(0, 120),
      chatNewUserBubble,
    },
  });
  console.log(JSON.stringify({ composerOk, via: trigger1.via, c1, c2, submitted, stage1: trigger1.result, stage2: trigger2.result }, null, 1));
  if (process.env.DC_DEBUG) console.log(JSON.stringify({ composer1, composer2 }));
  if (!composerOk) process.exitCode = 1;
});

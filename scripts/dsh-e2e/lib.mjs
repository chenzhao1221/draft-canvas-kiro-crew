/**
 * Shared helpers for the browser runs of the isolated DSH device test (T-75..T-79, REQ-16, REQ-18).
 *
 *   - withDsh(fn):  writes the overlay, starts ONE DSH process (env.mjs: scrubbed env, isolated DSH_HOME, free
 *                   port, --no-open), launches headless system Chrome through playwright-core, opens the tokenized
 *                   URL once, runs `fn`, then closes the browser and stops DSH by PID (also when `fn` throws).
 *   - record(patch): merges keys into _local/dsh-e2e/result.json.
 *   - shot(page, name): screenshot into _local/dsh-e2e/.
 *
 * The tokenized URL stays in memory: it is never written to result.json, logs or file names.
 * No credentials file is read. No call to a model is made: the child has no API key.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { OVERLAY_FILE, overlayText } from './compose.mjs';
import { APP_ROOT, DSH_HOME, OUT_DIR, ensureHome, ensureOutDir, redact, startDsh } from './env.mjs';
import { SESSION_ID, sessionDir } from './seed-session.mjs';
import { zstdDecompressSync } from 'node:zlib';

export const RESULT_FILE = join(OUT_DIR, 'result.json');
export { OUT_DIR, SESSION_ID };

/** Merges `patch` into result.json (shallow) and returns the merged object. */
export function record(patch) {
  ensureOutDir();
  let current = {};
  if (existsSync(RESULT_FILE)) {
    try {
      current = JSON.parse(readFileSync(RESULT_FILE, 'utf8'));
    } catch {
      current = {};
    }
  }
  const merged = { ...current, ...patch };
  writeFileSync(RESULT_FILE, `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
  return merged;
}

export function readResult() {
  return existsSync(RESULT_FILE) ? JSON.parse(readFileSync(RESULT_FILE, 'utf8')) : {};
}

export async function shot(page, name) {
  ensureOutDir();
  const path = join(OUT_DIR, name);
  await page.screenshot({ path, fullPage: false });
  return path;
}

export const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

/** Refuses to run when the isolated home holds a credentials-looking entry (name check only; nothing is read). */
function assertNoCredentialFiles() {
  const bad = [];
  const walk = (dir, depth) => {
    if (depth > 2) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      // DSH creates a small .credentials.yaml itself on first boot (161 bytes, seen in T-75; never read here).
      // Only its size is checked; a larger file or any other secret-like name stops the run.
      if (dir === DSH_HOME && entry.name === '.credentials.yaml' && statSync(join(dir, entry.name)).size <= 512) continue;
      if (/credential|\.token|api[-_]?key|secret/i.test(entry.name)) bad.push(join(dir, entry.name));
      else if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== 'sessions') walk(join(dir, entry.name), depth + 1);
    }
  };
  walk(DSH_HOME, 0);
  if (bad.length > 0) throw new Error(`credential-like entries exist in the isolated home; refusing to run (names only checked): ${bad.join(', ')}`);
}

/** True for a console message or URL that belongs to this plugin. */
export function isOurs(text) {
  return /draft-canvas|host-dsh|dsh-plugin/i.test(text);
}

/**
 * Boots DSH and a headless Chrome, runs `fn({ page, context, browser, dsh, consoleErrors, pageErrors, baseUrl })`.
 * `baseUrl` is the origin only (no token) and may be written to logs.
 */
export async function withDsh(fn, { viewport = { width: 1600, height: 900 }, reset = true } = {}) {
  ensureHome();
  if (reset) resetFixture();
  ensureOutDir();
  assertNoCredentialFiles();
  writeFileSync(OVERLAY_FILE, overlayText(), 'utf8');

  let dsh = null;
  let browser = null;
  try {
    dsh = await startDsh({ args: ['--patch', OVERLAY_FILE] });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const context = await browser.newContext({ viewport, locale: 'en-US' });
    const baseUrl = new URL(dsh.url).origin;
    // Only the local DSH server is reachable from the page.
    await context.route('**/*', (route) => {
      const u = route.request().url();
      if (u.startsWith(baseUrl) || u.startsWith('data:') || u.startsWith('blob:') || u.startsWith('about:')) return route.continue();
      return route.abort();
    });
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push({ text: redact(msg.text()).slice(0, 500), url: redact(msg.location()?.url ?? '') });
    });
    page.on('pageerror', (error) => pageErrors.push(redact(String(error?.stack ?? error)).slice(0, 800)));
    await page.goto(dsh.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    return await fn({ page, context, browser, dsh, consoleErrors, pageErrors, baseUrl });
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (dsh) {
      const stopped = await dsh.stop().catch((error) => ({ error: String(error?.message ?? error) }));
      console.log(`stopped DSH pid ${dsh.pid}: ${JSON.stringify(stopped)}`);
      record({ lastStop: { pid: dsh.pid, ...stopped } });
    }
  }
}

export { redact };

/** Reads every session file of the seeded Session (zstd frames or raw lines) and returns { file, text }[]. */
export function readSessionFiles() {
  const dir = sessionDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && /^session.*\.jsonl(\.zstd)?$/.test(e.name))
    .map((e) => {
      const buf = readFileSync(join(dir, e.name));
      const text = e.name.endsWith('.zstd') ? zstdDecompressSync(buf).toString('utf8') : buf.toString('utf8');
      return { file: e.name, text };
    });
}

/**
 * Durable user messages of the seeded Session, in log order, read from the session file (zstd frames decoded).
 * Only `user/message` events whose source is a person (`user` or `retry`) count; the machine context messages DSH adds
 * (runtime-context, skill-catalog, time-context) and the `agent/inbox/spliced` queue rows are ignored.
 */
export function storedUserTexts() {
  const out = [];
  for (const { file, text } of readSessionFiles()) {
    for (const line of text.split('\n')) {
      if (line.length === 0) continue;
      let row;
      try {
        row = JSON.parse(line);
      } catch {
        continue;
      }
      if (row?.type !== 'user/message') continue;
      const kind = row.data?.source?.kind;
      if (kind !== 'user' && kind !== 'retry') continue;
      const t = (row.data?.content ?? []).filter((b) => b?.type === 'text').map((b) => b.text).join('');
      out.push({ file, seq: row.seq, text: t });
    }
  }
  return out;
}

/**
 * Puts the seeded Session back to its seeded state before a run: rewrites the seed file (DSH appends to it during a run)
 * and removes the cached projection of that Session. Call it only while DSH is not running.
 */
export function resetFixture() {
  const r = spawnSync(process.execPath, [join(APP_ROOT, 'scripts', 'dsh-e2e', 'seed-session.mjs')], { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(`seed failed: ${r.stderr || r.stdout}`);
  rmSync(join(DSH_HOME, 'storages', 'session_projcache', 'sessions', `${SESSION_ID}.json`), { force: true });
}

/** Dismisses the first-run dialogs (preview notice, "Get started") with their close buttons only; never signs in or adds a key. */
export async function dismissDialogs(page) {
  for (let i = 0; i < 4; i++) {
    await sleep(700);
    const cont = page.getByRole('button', { name: /^(Continue|继续)$/ });
    if (await cont.count()) {
      await cont.first().click();
      continue;
    }
    const dialog = page.getByRole('dialog');
    if (await dialog.count()) {
      const close = dialog.first().getByRole('button', { name: 'Close', exact: true });
      if (await close.count()) {
        await close.first().click();
        continue;
      }
    }
    const generic = page.getByRole('button', { name: 'Close', exact: true });
    const getStarted = page.getByText('Get started', { exact: true });
    if ((await getStarted.count()) && (await generic.count())) {
      await generic.first().click();
      continue;
    }
    break;
  }
}

/** Boots to the shell, dismisses the dialogs, opens the seeded Session (listed as "Untitled"). */
export async function openSeededSession(page) {
  await page.waitForFunction(() => globalThis.__DSH_BOOT__ !== undefined, null, { timeout: 90000 });
  await page.getByText('Untitled', { exact: true }).first().waitFor({ timeout: 60000 });
  await dismissDialogs(page);
  await page.getByText('Untitled', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Draft Canvas', exact: true }).waitFor({ timeout: 30000 });
  await sleep(1000);
}

/**
 * Opens the seeded Session after a reload. DSH renames the Session once it has a title, so the row is found through its
 * "Session actions for <name>" button instead of the text "Untitled".
 */
export async function reopenSession(page) {
  await page.waitForFunction(() => globalThis.__DSH_BOOT__ !== undefined, null, { timeout: 90000 });
  const actions = page.locator('button[aria-label^="Session actions for "]').first();
  await actions.waitFor({ state: 'attached', timeout: 60000 });
  await dismissDialogs(page);
  const label = (await actions.getAttribute('aria-label')) ?? '';
  const name = label.replace(/^Session actions for /, '');
  const header = page.getByRole('button', { name: 'Draft Canvas', exact: true });
  if (!(await header.count())) await page.getByText(name, { exact: true }).first().click();
  await header.waitFor({ timeout: 30000 });
  await sleep(1000);
  return name;
}

export const PANEL = '[data-testid="draft-canvas-panel"]';

/** Text of the CodeMirror document shown in the panel (lines joined with LF). */
export async function editorText(page) {
  return page.evaluate(() => [...document.querySelectorAll('[data-testid="draft-editor"] .cm-line')].map((l) => l.textContent ?? '').join('\n'));
}

/** Waits until the panel shows a draft and returns { draftId, version, text, status }. */
export async function readPanel(page, { timeout = 30000 } = {}) {
  await page.locator('[data-testid="draft-editor"] .cm-content').first().waitFor({ timeout });
  return page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const heading = [...document.querySelectorAll('[data-testid="draft-canvas-panel"] *')].find((e) => e.children.length === 0 && /^autumn-note$/.test(e.textContent ?? ''));
    return {
      draftId: heading?.textContent ?? null,
      version: q('[data-testid="version-label"]')?.textContent ?? null,
      status: q('[data-testid="status-badge"]')?.textContent ?? null,
    };
  }).then(async (info) => ({ ...info, text: await editorText(page) }));
}

#!/usr/bin/env node
/**
 * T-74 (OQ-16, part 1): seed one Session that already holds an assistant `draft` fence, without a model call
 * (design D§5.2 Plan A).
 *
 *   node scripts/dsh-e2e/seed-session.mjs           build Session `dc-seed-1` with the installed
 *                                                   @deepseek-ai/dsh-session (Session.create + append), encode it with
 *                                                   @deepseek-ai/dsh-session-format-catalog and write
 *                                                   <dsh-home>/sessions/--<cwd>--/<id>/session.v4.jsonl.zstd (format 4, zstd frames)
 *   node scripts/dsh-e2e/seed-session.mjs --check   re-read that file with a strict current-format restore and print the
 *                                                   message count and the draft id. Starts no server.
 *
 * The DSH packages are imported read-only from dsh-runtime/node_modules. Only the isolated home is written.
 * Running the seed again replaces the seeded file (it is this script's own fixture).
 */
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DSH_HOME, DSH_BIN, ensureHome } from './env.mjs';

export const SESSION_ID = 'dc-seed-1';
export const DRAFT_ID = 'autumn-note';
export const SESSION_CWD = DSH_HOME;
export const SESSIONS_ROOT = join(DSH_HOME, 'sessions');
export const USER_TEXT = 'Write a short note about autumn.';
export const DRAFT_BODY = ['Autumn arrives quietly.', 'The leaves turn amber and fall.', 'The evening air smells of woodsmoke.'];
export const ASSISTANT_TEXT = [
  'Here is a short note:',
  '',
  `\`\`\`draft id="${DRAFT_ID}"`,
  ...DRAFT_BODY,
  '```',
  '',
  'Tell me what you would like to change.',
].join('\n');

/** Pure: same escaping as dsh-session-persistence-jsonl/src/format.ts `encodeSegment` (lines 190-210). */
export function encodeSegment(raw) {
  if (raw.length === 0) throw new Error('cannot encode an empty path segment');
  if (raw === '.') return '~002E';
  if (raw === '..') return '~002E~002E';
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    out += ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch) ? ch : `~${raw.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')}`;
  }
  return out;
}

/** Pure: same as `projectKey` in the same file (lines 219-245). */
export function projectKey(cwd) {
  let readable = '';
  let run = false;
  for (let i = 0; i < cwd.length; i++) {
    const ch = cwd[i];
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!run) readable += '-';
      run = true;
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch;
      run = false;
    } else {
      readable += `~${cwd.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')}`;
      run = false;
    }
  }
  const slug = readable.replace(/^-+/, '') || 'root';
  return `--${slug.slice(0, 251)}--`;
}

export function sessionDir(id = SESSION_ID, cwd = SESSION_CWD, root = SESSIONS_ROOT) {
  return join(root, projectKey(cwd), encodeSegment(id));
}

export function sessionFile(id = SESSION_ID, cwd = SESSION_CWD, root = SESSIONS_ROOT) {
  // The shipped backend defaults to `compression: 'zstd'` and rejects a raw .jsonl in a compressed root
  // (found in T-75), so the seed is a zstd file.
  return join(sessionDir(id, cwd, root), 'session.v4.jsonl.zstd');
}

const runtimeRequire = createRequire(DSH_BIN);
const load = (name) => import(pathToFileURL(runtimeRequire.resolve(name)).href);

/** Pure: the draft id of the first `draft` fence in a text, or null. */
export function findDraftId(text) {
  const m = /```draft\s+id="([^"]+)"/.exec(text);
  return m ? m[1] : null;
}

async function buildLog() {
  const { Session } = await load('@deepseek-ai/dsh-session');
  const brand = (s) => s; // branded ids are plain strings at runtime
  const header = { version: 4, id: brand(SESSION_ID), createdAt: Date.now(), cwd: SESSION_CWD, isSeeded: false, delegationDepth: 0 };
  const session = Session.create(brand(SESSION_ID), [], header);
  const t0 = Date.now();
  session.append('turn/start', { turn: 1 });
  session.append(
    'user/message',
    { id: brand('dc-seed-u1'), role: 'user', content: [{ type: 'text', text: USER_TEXT }], source: { kind: 'user' } },
    { surfaceOp: 'append' },
  );
  session.append('step/start', { turn: 1, step: 1 });
  const parts = [ASSISTANT_TEXT.slice(0, 40), ASSISTANT_TEXT.slice(40)];
  session.append(
    'assistant/message',
    {
      turn: 1,
      step: 1,
      message: { id: brand('dc-seed-a1'), role: 'assistant', content: [{ type: 'text', text: ASSISTANT_TEXT }], source: { kind: 'model', provider: 'draft-canvas-seed', model: 'seed' } },
      stream: [
        { type: 'text-chunks', time0: t0, index: 0, dt: [5], texts: parts },
        { type: 'chunk', time: t0 + 10, chunk: { type: 'finish', reason: 'stop' } },
      ],
    },
    { surfaceOp: 'append' },
  );
  session.append('step/end', { turn: 1, step: 1 });
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } });
  return session;
}

async function seed() {
  const { sessionFormatCatalog } = await load('@deepseek-ai/dsh-session-format-catalog');
  const session = await buildLog();
  const events = session.snapshotEvents();
  const lines = [
    JSON.stringify(sessionFormatCatalog.encodeCurrentHeader(session.header, 0)),
    ...events.map((event) => JSON.stringify(sessionFormatCatalog.encodeCurrentEvent(event))),
  ];
  ensureHome();
  mkdirSync(sessionDir(), { recursive: true });
  // One checksummed frame for the header line, one for the event batch (dsh-session-persistence-jsonl README, line 111).
  const frames = [lines[0], lines.slice(1).join('\n')].map((part) => zstdCompressSync(Buffer.from(`${part}\n`, 'utf8')));
  writeFileSync(sessionFile(), Buffer.concat(frames));
  rmSync(join(sessionDir(), 'session.v4.jsonl'), { force: true }); // a raw file from an earlier seed would make the root mixed
  console.log(`seeded ${events.length} events -> ${sessionFile()}`);
}

async function check() {
  const file = sessionFile();
  if (!existsSync(file)) throw new Error(`seed file not found: ${file} (run without --check first)`);
  const { sessionFormatCatalog } = await load('@deepseek-ai/dsh-session-format-catalog');
  const rows = zstdDecompressSync(readFileSync(file)).toString('utf8').split('\n').filter((l) => l.length > 0).map((l) => JSON.parse(l));
  const restore = sessionFormatCatalog.createRestore(rows[0], { recovery: 'strict', validation: 'current' });
  for (const row of rows.slice(1)) restore.decodeRow(row);
  const current = restore.finish();
  const messages = current.events.filter((e) => e.type === 'user/message' || e.type === 'assistant/message');
  const texts = messages.map((e) => (e.type === 'user/message' ? e.data : e.data.message).content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
  const draftId = texts.map(findDraftId).find((id) => id !== null) ?? null;
  console.log(`session ${current.header.id}: version ${current.header.version}, ${current.events.length} events, ${messages.length} messages`);
  console.log(`draft id: ${draftId}`);
  if (messages.length !== 2 || draftId !== DRAFT_ID) throw new Error(`unexpected content: ${messages.length} messages, draft id ${draftId}`);
  console.log('check passed (strict current-format restore, no server)');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv.includes('--check') ? check : seed;
  mode().catch((error) => {
    console.error(error?.stack ?? error);
    process.exit(1);
  });
}

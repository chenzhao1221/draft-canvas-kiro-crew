#!/usr/bin/env node
/**
 * T-53: install the DSH skills (REQ-13.3).
 *
 * Copies every skill bundle under `packages/hosts/dsh/skill/<name>/SKILL.md` to
 * `<dshHome>/skills/<name>/SKILL.md`, where `<dshHome>` is $DSH_HOME or ~/.dsh. Today the package ships
 * `draft-fence`; a `shot-list` bundle is installed too if one is ever added, and nothing is invented when
 * it is absent.
 *
 *   node scripts/install-dsh-skill.mjs            dry run: prints the targets and a diff, writes nothing
 *   node scripts/install-dsh-skill.mjs --write    copies the files; refuses to replace a different file
 *   node scripts/install-dsh-skill.mjs --write --force   replaces a different file
 *
 * Exit code: 0 on success (including a dry run), 1 on a refused overwrite or a missing source.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKILLS_ROOT = join(ROOT, 'packages', 'hosts', 'dsh', 'skill');

const args = new Set(process.argv.slice(2));
const unknown = [...args].filter((arg) => arg !== '--write' && arg !== '--force');
if (unknown.length > 0) {
  console.error(`install-dsh-skill: unknown argument ${unknown.join(', ')}. Use --write and --force only.`);
  process.exit(1);
}
const WRITE = args.has('--write');
const FORCE = args.has('--force');

function dshHome() {
  const fromEnv = process.env.DSH_HOME;
  return fromEnv !== undefined && fromEnv.trim() !== '' ? resolve(fromEnv) : join(homedir(), '.dsh');
}

function lines(text) {
  return text.replace(/\r\n/g, '\n').split('\n');
}

/** Line diff by longest common subsequence; the files are small. Returns `+`/`-`/` ` prefixed lines. */
function lineDiff(before, after) {
  const a = lines(before);
  const b = lines(after);
  const table = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push(` ${a[i]}`);
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      out.push(`-${a[i]}`);
      i += 1;
    } else {
      out.push(`+${b[j]}`);
      j += 1;
    }
  }
  while (i < a.length) out.push(`-${a[i++]}`);
  while (j < b.length) out.push(`+${b[j++]}`);
  return out;
}

function skillNames() {
  if (!existsSync(SKILLS_ROOT)) return [];
  return readdirSync(SKILLS_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(SKILLS_ROOT, entry.name, 'SKILL.md')))
    .map((entry) => entry.name)
    .sort();
}

function main() {
  const names = skillNames();
  if (names.length === 0) {
    console.error(`install-dsh-skill: no skill bundles under ${SKILLS_ROOT}`);
    process.exit(1);
  }
  let refused = false;
  for (const name of names) {
    const source = readFileSync(join(SKILLS_ROOT, name, 'SKILL.md'), 'utf8');
    const target = join(dshHome(), 'skills', name, 'SKILL.md');
    console.log(`target: ${target}`);

    const exists = existsSync(target);
    const current = exists ? readFileSync(target, 'utf8') : undefined;
    const same = current !== undefined && lines(current).join('\n') === lines(source).join('\n');
    const state = !exists ? 'missing' : same ? 'identical' : 'different';

    if (state === 'identical') {
      console.log('status: already installed and identical; nothing to do.');
      continue;
    }
    if (state === 'missing') console.log('status: not installed yet.');
    else {
      console.log('status: a different file exists at the target. Diff (- installed, + this repository):');
      for (const line of lineDiff(current, source)) {
        if (line.startsWith('+') || line.startsWith('-')) console.log(line);
      }
    }

    if (!WRITE) {
      console.log('dry run: nothing was written for this skill. Add --write to copy it.');
      continue;
    }
    if (state === 'different' && !FORCE) {
      console.error('install-dsh-skill: refusing to overwrite a different file. Re-run with --write --force to replace it.');
      refused = true;
      continue;
    }
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, source);
    console.log(`written: ${target}`);
  }
  if (refused) process.exit(1);
  if (WRITE) console.log('Start a new DSH Session so the agent picks the skills up.');
}

main();

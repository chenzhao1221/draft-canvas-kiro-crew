#!/usr/bin/env node
/**
 * T-73 (OQ-14, part 1): compose check without booting DSH.
 *
 * Writes dsh-home/overlay.yml naming the absolute path of dist/dsh-plugin, then runs
 *   dsh --profile web --dump-config --patch <overlay>
 * with the isolated environment (no server, no browser, no model call) and asserts the output holds the overlay
 * layer for `dist/dsh-plugin` and that the package at that path is named `@draft-canvas/host-dsh`. Writes _local/dsh-e2e/compose.txt.
 *
 * If the profile cannot be composed (for example it needs pnpm), the message is printed and saved to
 * _local/dsh-e2e/compose.txt, and the script exits 1; the task then records it in docs/hosts/dsh.md.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_ROOT, DSH_HOME, OUT_DIR, SECRET_NAME, ensureHome, ensureOutDir, runDshOnce } from './env.mjs';

export const PLUGIN_ID = '@draft-canvas/host-dsh';
export const PLUGIN_DIR = join(APP_ROOT, 'dist', 'dsh-plugin');
export const OVERLAY_FILE = join(DSH_HOME, 'overlay.yml');

/**
 * Pure: overlay text that inserts the plugin by absolute path (single-quoted YAML keeps backslashes).
 * OQ-14 (found in T-75): the Loader imports the name as an ES module specifier, and Node rejects a bare directory
 * (ERR_UNSUPPORTED_DIR_IMPORT), so the name is the Host face file `<dir>/lib/index.js`; DSH then takes the nearest
 * package manifest for the Client half.
 */
export function overlayText(pluginDir = PLUGIN_DIR) {
  const entry = join(pluginDir, 'lib', 'index.js');
  return `- insert:\n    - id: draft-canvas\n      name: '${entry.replace(/'/g, "''")}'\n`;
}

/**
 * Pure: inspects a --dump-config text.
 * Observed in DSH 0.2.2-rc.5: the overlay layer is printed as `id: draft-canvas` with `name` rewritten to a
 * `file:///.../dist/dsh-plugin` URL; the package id is not resolved at compose time (it is read from the
 * manifest when the plugin loads, see T-75). So `layer` checks the overlay entry and path, and `packageIdInDump`
 * only reports whether the id also appears (informational).
 */
export function inspectDump(text) {
  const flat = text.replace(/\\\\/g, '/').replace(/\\/g, '/');
  const layer = /id:\s*draft-canvas\s+name:\s*(?:>-?\s*)?['"]?(?:file:\/\/\/)?[^\s'"]*dist\/dsh-plugin/.test(flat);
  return { layer, packageIdInDump: flat.includes(PLUGIN_ID) };
}

/** Reads the package name from dist/dsh-plugin/package.json (what DSH resolves the layer to). */
export function manifestName(pluginDir = PLUGIN_DIR) {
  return JSON.parse(readFileSync(join(pluginDir, 'package.json'), 'utf8')).name;
}
/** Hides the value of any line whose key looks secret, so compose.txt never carries a credential. */
export function redactDump(text) {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const m = /^(\s*(?:-\s*)?["']?[^:\n]*)(:\s*)(.+)$/.exec(line);
      return m && SECRET_NAME.test(m[1]) ? `${m[1]}${m[2]}<redacted>` : line;
    })
    .join('\n');
}

function main() {
  ensureHome();
  ensureOutDir();
  if (!existsSync(join(PLUGIN_DIR, 'package.json'))) {
    console.error(`dist/dsh-plugin is missing; run node scripts/package-dsh.mjs first (${PLUGIN_DIR})`);
    process.exit(1);
  }
  writeFileSync(OVERLAY_FILE, overlayText(), 'utf8');

  const r = runDshOnce(['--profile', 'web', '--dump-config', '--patch', OVERLAY_FILE]);
  const out = `${r.stdout ?? ''}`;
  const err = `${r.stderr ?? ''}`;
  const header = [
    `command: dsh --profile web --dump-config --patch <dsh-home>\\overlay.yml`,
    `overlay: ${OVERLAY_FILE}`,
    `exit: ${r.status}${r.error ? ` (${r.error.message})` : ''}`,
    `stdout lines: ${out.split(/\r?\n/).length}`,
    '',
  ].join('\n');

  if (r.status !== 0 || r.error) {
    writeFileSync(join(OUT_DIR, 'compose.txt'), `${header}FAILED to compose.\n--- stderr ---\n${redactDump(err)}\n--- stdout (head) ---\n${redactDump(out).slice(0, 4000)}\n`, 'utf8');
    console.error(`compose failed (exit ${r.status}); see _local/dsh-e2e/compose.txt`);
    console.error(redactDump(err).slice(0, 1500));
    process.exit(1);
  }

  const { layer, packageIdInDump } = inspectDump(out);
  const name = manifestName();
  const ok = layer && name === PLUGIN_ID;
  const lines = redactDump(out).split(/\r?\n/);
  const hits = lines
    .map((line, i) => ({ line, i }))
    .filter(({ line }) => line.includes(PLUGIN_ID) || /dist[\\/]+dsh-plugin/.test(line))
    .map(({ line, i }) => `${i + 1}: ${line}`);
  writeFileSync(
    join(OUT_DIR, 'compose.txt'),
    `${header}layer found: ${layer}\npackage id in dump: ${packageIdInDump} (dump-config prints the overlay entry with the file URL; the id is read at load time)\nmanifest name of dist/dsh-plugin: ${name}\n--- matching lines ---\n${hits.join('\n')}\n--- full dump (secret-like values redacted) ---\n${lines.join('\n')}\n`,
    'utf8',
  );
  if (!ok) {
    console.error(`dump-config succeeded but the overlay layer for dist/dsh-plugin was not found, or the manifest name is not ${PLUGIN_ID}.`);
    process.exit(1);
  }
  console.log(`compose ok: overlay layer -> dist/dsh-plugin found, manifest name ${name} (${hits.length} matching line(s)); wrote _local/dsh-e2e/compose.txt`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

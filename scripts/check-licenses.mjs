#!/usr/bin/env node
/**
 * T-62: compare NOTICE with what is actually inside the packaged Crew app.
 *
 * Input is the esbuild metafile written by `npm run package:crew` (dist/crew-bundle.metafile.json), so the
 * comparison uses the modules that were bundled, not `npm ls --all`. NOTICE is read, never written.
 *
 * Reported:
 *   1. every third-party package in the bundle, with the licence its own package.json declares;
 *   2. bundled packages NOTICE does not mention;
 *   3. NOTICE's "bundled" entries that are missing from the bundle, and declared-but-unused packages;
 *   4. the four host-provided packages if any of them leaked into the bundle;
 *   5. licences that are not clearly compatible with Apache-2.0;
 *   6. T-55: any React or @deepseek-ai/* input in the DSH Client bundle metafile (dist/dsh-bundle.metafile.json).
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const METAFILE = join(ROOT, 'dist', 'crew-bundle.metafile.json');
// Written by `npm run package:dsh` (T-51): the esbuild metafile of the DSH Client face.
const DSH_METAFILE = join(ROOT, 'dist', 'dsh-bundle.metafile.json');
// The panel entry is versioned (ui/panel-<version>.js); read its name from the packaged app.json.
const APP_JSON = join(ROOT, 'dist', 'crew-app', 'app.json');
const APP_ENTRY_NAME = (() => {
  try {
    return JSON.parse(readFileSync(APP_JSON, 'utf8')).contributes.panelTabs[0].entry;
  } catch {
    return 'panel.js';
  }
})();
const APP_ENTRY = join(ROOT, 'dist', 'crew-app', 'ui', APP_ENTRY_NAME);
const NOTICE = join(ROOT, 'NOTICE');
const NODE_MODULES = join(ROOT, 'node_modules');

/** Packages the host supplies through its import map; they must never be in the bundle. */
const HOST_PROVIDED = ['@kirocrew/app-sdk', 'react', 'react-dom', 'lucide-react'];

/** DSH supplies these at runtime (platform module table); none may be an input of the DSH Client bundle (REQ-12.3). */
const DSH_PROVIDED = ['react', 'react-dom', 'scheduler', '@deepseek-ai'];

/** Licences that are compatible with Apache-2.0 for a bundled dependency. */
const COMPATIBLE = new Set([
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  '0BSD',
  'CC0-1.0',
  'Unlicense',
  'BlueOak-1.0.0',
]);

/** Licences that need an explicit decision before redistribution. */
const NEEDS_REVIEW = new Map([
  ['PSF-2.0', 'permissive, but confirm it still applies now that markdown-it is not bundled'],
  ['MPL-2.0', 'file-level copyleft; acceptable for tooling, not for the app bundle'],
  ['GPL-2.0', 'copyleft, incompatible with Apache-2.0 redistribution'],
  ['GPL-3.0', 'copyleft, incompatible with Apache-2.0 redistribution'],
  ['AGPL-3.0', 'copyleft, incompatible with Apache-2.0 redistribution'],
  ['SSPL-1.0', 'not open source; incompatible'],
]);

/** Bare package names NOTICE uses, so the script can tell whether its list still covers the bundle. */
const BARE_CANDIDATES = [
  'diff',
  'jsdiff',
  'markdown-it',
  'crelt',
  'linkify-it',
  'mdurl',
  'punycode.js',
  'style-mod',
  'uc.micro',
  'w3c-keyname',
  'entities',
  'argparse',
  'react',
  'react-dom',
  'lucide-react',
];

/** NOTICE labels jsdiff by its repository name. */
const NOTICE_ALIASES = { diff: 'jsdiff' };

/** Entries NOTICE section 1 says are bundled with the Crew App. */
const NOTICE_BUNDLED = [
  'diff',
  '@codemirror/state',
  '@codemirror/view',
  '@codemirror/commands',
  '@codemirror/lang-markdown',
  '@codemirror/merge',
];

/** Entries NOTICE declares but says are not (yet) in the bundle. */
const NOTICE_DECLARED_UNUSED = ['markdown-it'];

function fail(message) {
  console.error(`check-licenses: ${message}`);
  process.exit(1);
}

function packageOfInput(input) {
  const parts = input.split(/[\\/]/);
  const index = parts.lastIndexOf('node_modules');
  if (index < 0 || index === parts.length - 1) return undefined;
  const first = parts[index + 1];
  if (first === undefined) return undefined;
  if (first.startsWith('@')) return `${first}/${parts[index + 2] ?? ''}`;
  return first;
}

function isInNotice(text, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\w@/.-])${escaped}([^\\w.-]|$)`, 'm').test(text);
}

function manifestOf(pkg) {
  const path = join(NODE_MODULES, ...pkg.split('/'), 'package.json');
  if (!existsSync(path)) return undefined;
  return JSON.parse(readFileSync(path, 'utf8'));
}

function licenceOf(manifest) {
  if (manifest === undefined) return undefined;
  const value = manifest.license ?? manifest.licenses;
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map((entry) => entry?.type ?? String(entry)).join(' OR ');
  if (typeof value === 'object' && value !== null) return value.type;
  return undefined;
}

function main() {
  if (!existsSync(METAFILE)) fail('dist/crew-bundle.metafile.json is missing; run `npm run package:crew` first');
  if (!existsSync(NOTICE)) fail('NOTICE is missing');

  const metafile = JSON.parse(readFileSync(METAFILE, 'utf8'));
  const noticeText = readFileSync(NOTICE, 'utf8');

  const bundled = new Set();
  for (const input of Object.keys(metafile.inputs)) {
    const pkg = packageOfInput(input);
    if (pkg !== undefined) bundled.add(pkg);
  }

  const noticeNames = new Set();
  for (const match of noticeText.matchAll(/@[a-z0-9][\w.-]*\/[\w.-]+/g)) noticeNames.add(match[0]);
  for (const name of BARE_CANDIDATES) {
    if (isInNotice(noticeText, name)) noticeNames.add(name);
  }

  const rows = [...bundled]
    .sort()
    .map((pkg) => {
      const manifest = manifestOf(pkg);
      return {
        pkg,
        version: manifest?.version ?? '(not installed)',
        licence: licenceOf(manifest) ?? '(none declared)',
        notice: noticeNames.has(pkg) || noticeNames.has(NOTICE_ALIASES[pkg] ?? ''),
      };
    });

  const problems = [];
  const warnings = [];

  console.log(`Bundle: ${rows.length} third-party packages (from ${metafile.inputs ? Object.keys(metafile.inputs).length : 0} inputs)`);
  console.log('');
  console.log('package'.padEnd(36), 'version'.padEnd(10), 'licence'.padEnd(16), 'NOTICE');
  for (const row of rows) {
    console.log(row.pkg.padEnd(36), row.version.padEnd(10), row.licence.padEnd(16), row.notice ? 'yes' : 'MISSING');
  }
  console.log('');

  // 1. bundled but not mentioned in NOTICE
  const missing = rows.filter((row) => !row.notice).map((row) => row.pkg);
  if (missing.length > 0) {
    problems.push(`in the bundle but not in NOTICE: ${missing.join(', ')}`);
  } else {
    console.log('Every bundled package is mentioned in NOTICE.');
  }

  // 2. NOTICE says bundled, but the package is absent
  const absent = NOTICE_BUNDLED.filter((pkg) => !bundled.has(pkg));
  if (absent.length > 0) problems.push(`NOTICE says bundled but absent from the bundle: ${absent.join(', ')}`);

  // 3. declared-but-unused must stay un-bundled, as NOTICE states
  for (const pkg of NOTICE_DECLARED_UNUSED) {
    if (bundled.has(pkg)) {
      problems.push(`${pkg} is declared as not bundled in NOTICE but appears in the bundle`);
    } else {
      console.log(`${pkg}: declared in packages/ui, not imported, not bundled (matches NOTICE).`);
    }
  }

  // 4. host-provided packages must stay outside the bundle
  for (const pkg of HOST_PROVIDED) {
    if (bundled.has(pkg) || [...bundled].some((name) => name.startsWith(`${pkg}/`))) {
      problems.push(`host-provided package was bundled: ${pkg}`);
    }
  }
  if (existsSync(APP_ENTRY)) {
    const code = readFileSync(APP_ENTRY, 'utf8');
    const imports = [...code.matchAll(/from\s*"([^"]+)"/g)].map((match) => match[1]);
    // Only bare module specifiers: the bundle also contains user-facing strings that start with "from ".
    const isSpecifier = (value) => /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(\/[\w.-]+)*$/i.test(value);
    const specifiers = [...new Set(imports)].filter((specifier) => isSpecifier(specifier) && !specifier.startsWith('.'));
    console.log(`Bare imports kept in ui/${APP_ENTRY_NAME}: ${specifiers.join(', ')}`);
    for (const required of ['react', '@kirocrew/app-sdk']) {
      if (!specifiers.some((specifier) => specifier === required || specifier.startsWith(`${required}/`))) {
        problems.push(`ui/${APP_ENTRY_NAME} does not import ${required}; the host import map would not be used`);
      }
    }
  } else {
    warnings.push(`dist/crew-app/ui/${APP_ENTRY_NAME} is missing; the import check was skipped`);
  }

  // 4b. the DSH Client bundle must not contain React or any @deepseek-ai/* package
  if (existsSync(DSH_METAFILE)) {
    const dshInputs = Object.keys(JSON.parse(readFileSync(DSH_METAFILE, 'utf8')).inputs);
    const dshBundled = new Set();
    for (const input of dshInputs) {
      const pkg = packageOfInput(input);
      if (pkg === undefined) continue;
      dshBundled.add(pkg);
      if (DSH_PROVIDED.some((name) => pkg === name || pkg.startsWith(`${name}/`))) {
        problems.push(`DSH-provided package was bundled into the DSH Client face: ${input}`);
      }
    }
    console.log(`DSH Client bundle: ${dshBundled.size} third-party packages from ${dshInputs.length} inputs, no react or @deepseek-ai input expected.`);
  } else {
    warnings.push('dist/dsh-bundle.metafile.json is missing; the DSH bundle check was skipped (run `npm run package:dsh`)');
  }

  // 5. licence compatibility
  for (const row of rows) {
    if (COMPATIBLE.has(row.licence)) continue;
    const note = NEEDS_REVIEW.get(row.licence);
    if (note !== undefined) {
      problems.push(`${row.pkg}@${row.version} is ${row.licence}: ${note}`);
    } else {
      problems.push(`${row.pkg}@${row.version} has an unrecognised licence "${row.licence}"; review before distributing`);
    }
  }
  if (!rows.some((row) => !COMPATIBLE.has(row.licence))) {
    console.log('Every bundled licence is in the Apache-2.0-compatible set.');
  }

  // 6. informational: NOTICE entries that are not in this bundle
  const aliasOfBundled = new Set(
    Object.entries(NOTICE_ALIASES)
      .filter(([pkg]) => bundled.has(pkg))
      .map(([, alias]) => alias),
  );
  const notBundled = [...noticeNames]
    .filter((name) => !HOST_PROVIDED.includes(name))
    .filter((name) => !bundled.has(name))
    .filter((name) => !aliasOfBundled.has(name))
    .filter((name) => !NOTICE_DECLARED_UNUSED.includes(name))
    .sort();
  console.log('');
  console.log(`Mentioned in NOTICE but not bundled (informational): ${notBundled.join(', ') || '(none)'}`);

  console.log('');
  if (warnings.length > 0) {
    for (const warning of warnings) console.warn(`warning: ${warning}`);
  }
  if (problems.length > 0) {
    for (const problem of problems) console.error(`PROBLEM: ${problem}`);
    process.exit(1);
  }
  console.log('Licence check passed: NOTICE covers every bundled package, no host package leaked, no incompatible licence.');
}

main();

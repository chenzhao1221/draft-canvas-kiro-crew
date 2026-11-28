#!/usr/bin/env node
/**
 * T-51: build the DSH host and package it as an installable folder and a tarball.
 *
 * Output:
 *   packages/hosts/dsh/lib/index.js   Host face (ESM, git-ignored)
 *   packages/hosts/dsh/lib/client.js  Client face (one lazy-CommonJS script, git-ignored)
 *   dist/dsh-plugin/                  package.json (REQ-12.4), lib/, cordis.patch.yml, skill/
 *   dist/draft-canvas-dsh-<version>.tgz  `npm pack` of that folder
 *   dist/dsh-bundle.metafile.json     esbuild metafile of the Client face, read by scripts/check-licenses.mjs (T-55)
 *
 * React, ReactDOM and every `@deepseek-ai/*` module come from DSH's platform module table at runtime.
 * They stay `require(...)` calls in the Client face and must never be bundled (REQ-12.2, REQ-12.3).
 * `scripts/package-crew.mjs` and the Crew output are not touched (REQ-12.5).
 *
 * `--desktop` is an explicit second route for the official DeepSeek Harness Desktop for Windows, which bundles
 * DSH 0.2.2-rc.3 (its Web client platform matches the rc.5 Web runtime for every API this host uses). It builds
 * the same sources, keeps `dsh.client.platform` at `web`, pins `engines.dsh` to 0.2.2-rc.3 in the packaged
 * manifest, and reports 0.2.2-rc.3 as the host version. It writes only:
 *   dist/dsh-plugin-desktop-0.2.2-rc.3/                       package.json, lib/, cordis.patch.yml, skill/
 *   dist/draft-canvas-dsh-<version>-desktop-0.2.2-rc.3.tgz    `npm pack` of that folder
 *   dist/dsh-bundle-desktop-0.2.2-rc.3.metafile.json
 * and leaves `packages/hosts/dsh/lib/`, `dist/dsh-plugin/` and the Web tarball alone.
 * `--npm-desktop` builds the same desktop adapter with the public npm package name.
 */
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyBundleLicenses } from './bundle-licenses.mjs';

/** The DSH runtime bundled with the installed official Desktop (`resources/runtime/primary-runtime/runtime.json`). */
const DESKTOP_DSH_VERSION = '0.2.2-rc.3';

const args = process.argv.slice(2);
const unknownArgs = args.filter((arg) => arg !== '--desktop' && arg !== '--npm-desktop');
if (unknownArgs.length > 0) {
  console.error(`package-dsh: unknown argument ${unknownArgs.join(' ')}; use --desktop or --npm-desktop`);
  process.exit(1);
}
const NPM_DESKTOP = args.includes('--npm-desktop');
const DESKTOP = NPM_DESKTOP || args.includes('--desktop');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HOST_PACKAGE = join(ROOT, 'packages', 'hosts', 'dsh');
const DIST_DIR = join(ROOT, 'dist');
const desktopSuffix = `${NPM_DESKTOP ? 'npm-' : ''}desktop-${DESKTOP_DSH_VERSION}`;
const PLUGIN_DIR = join(DIST_DIR, DESKTOP ? `dsh-plugin-${desktopSuffix}` : 'dsh-plugin');
// The Desktop route builds straight into its own plugin folder, so it never writes `packages/hosts/dsh/lib/`.
const LIB_DIR = DESKTOP ? join(PLUGIN_DIR, 'lib') : join(HOST_PACKAGE, 'lib');
const METAFILE = join(DIST_DIR, DESKTOP ? `dsh-bundle-${desktopSuffix}.metafile.json` : 'dsh-bundle.metafile.json');
const tarballName = (version) => (DESKTOP ? `draft-canvas-dsh-${version}-${desktopSuffix}.tgz` : `draft-canvas-dsh-${version}.tgz`);

/** DSH's platform module table for the Client face; the only `require` specifiers allowed in the output. */
const PLATFORM_MODULES = ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client'];

/** Packages that must not appear among the Client face inputs, whatever the import spelling. */
const FORBIDDEN_INPUT_PACKAGES = ['react', 'react-dom', 'scheduler', '@deepseek-ai'];

/** Same wrapper as the first-party DSH client bundles (dsh-client-ui-sidebar-browser/lib/client.js:2). */
const wrapperHead = (name) =>
  'window.__ModuleLoader__.load({id:`' + name + '`,factory:require=>{var module={exports:{}};var exports=module.exports;Object.defineProperty(exports,Symbol.toStringTag,{value:`Module`});';
const WRAPPER_TAIL = 'return module.exports}});';

/** Manifest fields the packaged package.json keeps (REQ-12.4); everything else but the fields below is dropped. */
const KEPT_FIELDS = [
  'name',
  'version',
  'description',
  'license',
  'type',
  'main',
  'exports',
  'files',
  'dsh',
  'engines',
  'peerDependencies',
];

function fail(message) {
  console.error(`package-dsh: ${message}`);
  process.exit(1);
}

/**
 * Removes `target` only when it lies strictly inside `base` and neither `base` nor any part of the path below it is a
 * symlink or junction (Node's `lstat` reports Windows junctions as symbolic links). A missing path is fine.
 */
function removeInside(base, target) {
  const rel = relative(base, target);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) fail(`refusing to remove ${target}: not inside ${base}`);
  let current = base;
  for (const part of ['', ...rel.split(sep)]) {
    current = join(current, part);
    let info;
    try {
      info = lstatSync(current);
    } catch {
      return; // nothing there, nothing to remove
    }
    if (info.isSymbolicLink()) fail(`refusing to remove ${target}: ${current} is a link or junction`);
  }
  rmSync(target, { recursive: true, force: true });
}

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function bytesLabel(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

/** `node_modules/<pkg>/...` -> `<pkg>` (handles scoped names and pnpm-style paths). */
function packageOfInput(input) {
  const parts = input.split(/[\\/]/);
  const index = parts.lastIndexOf('node_modules');
  if (index < 0 || index === parts.length - 1) return undefined;
  const first = parts[index + 1];
  if (first === undefined) return undefined;
  if (first.startsWith('@')) return `${first}/${parts[index + 2] ?? ''}`;
  return first;
}

function isForbidden(pkg) {
  return FORBIDDEN_INPUT_PACKAGES.some((name) => pkg === name || pkg.startsWith(`${name}/`));
}

/** Every `require(<arg>)` in the bundle: the literal specifier, or `undefined` for a non-literal argument. */
function requireSpecifiers(code) {
  const found = [];
  for (const match of code.matchAll(/(?<![\w$.])require\s*\(\s*([^)]*?)\s*\)/g)) {
    const literal = /^(["'`])([^"'`]*)\1$/.exec(match[1] ?? '');
    found.push(literal === null ? undefined : literal[2]);
  }
  return found;
}

/**
 * Packs `folder` and moves the archive to `destination/<tarball name>`. `npm pack` names its archive after the package
 * name and version, which the Web and Desktop routes share, so each call packs into a fresh staging directory inside
 * `destination` to keep concurrent runs from overwriting each other's archive.
 */
function packTarball(folder, destination, version) {
  const staging = mkdtempSync(join(destination, 'npm-pack-'));
  try {
    // One command string (not an args array) so `shell: true` on Windows does not trigger DEP0190.
    const result = spawnSync(`npm pack --ignore-scripts --json --pack-destination "${staging}"`, {
      cwd: folder,
      encoding: 'utf8',
      shell: true,
    });
    if (result.status !== 0) {
      console.error(result.stdout ?? '');
      console.error(result.stderr ?? '');
      return undefined;
    }
    let packed;
    try {
      packed = JSON.parse(result.stdout)[0]?.filename;
    } catch {
      return undefined;
    }
    // Only a bare `.tgz` name inside the staging directory is accepted as npm's output.
    if (typeof packed !== 'string' || packed !== basename(packed) || !packed.endsWith('.tgz')) {
      console.error(`package-dsh: npm pack reported an unexpected filename: ${JSON.stringify(packed)}`);
      return undefined;
    }
    const packedPath = join(staging, packed);
    let info;
    try {
      info = lstatSync(packedPath);
    } catch {
      return undefined;
    }
    if (!info.isFile()) return undefined;
    const target = join(destination, tarballName(version));
    removeInside(destination, target);
    renameSync(packedPath, target);
    return target;
  } finally {
    removeInside(destination, staging);
  }
}

async function main() {
  const manifestPath = join(HOST_PACKAGE, 'package.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const bundleName = NPM_DESKTOP ? 'draft-canvas-dsh' : manifest.name;
  const clientWrapper = wrapperHead(bundleName);

  // The DSH version this artifact is pinned to: the source manifest for Web, the bundled runtime for Desktop.
  const enginesDsh = DESKTOP ? DESKTOP_DSH_VERSION : manifest.engines?.dsh;
  if (typeof enginesDsh !== 'string' || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(enginesDsh)) {
    fail(`engines.dsh must be an exact version, got ${JSON.stringify(enginesDsh)}`);
  }

  if (DESKTOP) removeInside(DIST_DIR, PLUGIN_DIR);
  else removeInside(HOST_PACKAGE, LIB_DIR);
  mkdirSync(LIB_DIR, { recursive: true });
  mkdirSync(dirname(METAFILE), { recursive: true });

  // 1. Host face: ESM, no imports.
  await build({
    entryPoints: [join(HOST_PACKAGE, 'src', 'host.ts')],
    outfile: join(LIB_DIR, 'index.js'),
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'es2022',
    legalComments: 'none',
    sourcemap: false,
    define: { __DSH_BUNDLE_NAME__: JSON.stringify(bundleName) },
    logLevel: 'warning',
  });

  // 2. Client face: one lazy-CommonJS script.
  const clientFile = join(LIB_DIR, 'client.js');
  const result = await build({
    entryPoints: [join(HOST_PACKAGE, 'src', 'client', 'index.ts')],
    outfile: clientFile,
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    legalComments: 'none',
    minify: true,
    sourcemap: false,
    external: PLATFORM_MODULES,
    alias: {
      '@draft-canvas/core': join(ROOT, 'packages', 'core', 'src', 'index.ts'),
      '@draft-canvas/ui': join(ROOT, 'packages', 'ui', 'src', 'index.ts'),
    },
    define: { 'process.env.NODE_ENV': '"production"', __DSH_HOST_VERSION__: JSON.stringify(enginesDsh) },
    banner: { js: clientWrapper },
    footer: { js: WRAPPER_TAIL },
    logLevel: 'warning',
    metafile: true,
  });
  writeFileSync(METAFILE, `${JSON.stringify(result.metafile, null, 2)}\n`);

  // 3. Checks.
  const problems = [];
  const bundledPackages = new Set();
  for (const input of Object.keys(result.metafile.inputs)) {
    const pkg = packageOfInput(input);
    if (pkg === undefined) continue;
    bundledPackages.add(pkg);
    if (isForbidden(pkg)) problems.push(`platform-provided package was bundled: ${input}`);
  }

  const clientCode = readFileSync(clientFile, 'utf8');
  if (!clientCode.startsWith('window.__ModuleLoader__.load(')) {
    problems.push('lib/client.js does not start with window.__ModuleLoader__.load(');
  }
  if (!clientCode.startsWith(clientWrapper)) problems.push('lib/client.js does not start with the DSH lazy-CJS wrapper text');
  if (!clientCode.trimEnd().endsWith(WRAPPER_TAIL)) problems.push(`lib/client.js does not end with ${WRAPPER_TAIL}`);

  const required = requireSpecifiers(clientCode.slice(clientWrapper.length));
  const outside = [...new Set(required.filter((spec) => spec === undefined || !PLATFORM_MODULES.includes(spec)))];
  if (outside.length > 0) {
    problems.push(`lib/client.js requires something outside the platform table: ${outside.map((s) => s ?? '(non-literal)').join(', ')}`);
  }

  const targets = [];
  const collect = (value) => {
    if (typeof value === 'string') targets.push(value);
    else if (value !== null && typeof value === 'object') for (const inner of Object.values(value)) collect(inner);
  };
  collect(manifest.main);
  collect(manifest.exports);
  for (const file of manifest.files ?? []) targets.push(`./${file}`);
  for (const target of new Set(targets)) {
    const base = DESKTOP && target.startsWith('./lib/') ? PLUGIN_DIR : HOST_PACKAGE;
    if (!existsSync(join(base, target))) problems.push(`manifest points at a missing file: ${target}`);
  }

  if (!existsSync(join(HOST_PACKAGE, 'skill', 'draft-fence', 'SKILL.md'))) problems.push('skill/draft-fence/SKILL.md is missing');

  if (problems.length > 0) {
    for (const problem of problems) console.error(`package-dsh: ${problem}`);
    process.exit(1);
  }

  // 4. Emit dist/dsh-plugin/ (Desktop: its own folder, whose lib/ is already in place) and the tarball.
  if (!DESKTOP) {
    removeInside(DIST_DIR, PLUGIN_DIR);
    mkdirSync(join(PLUGIN_DIR, 'lib'), { recursive: true });
  }
  const packaged = {};
  for (const field of KEPT_FIELDS) {
    if (manifest[field] !== undefined) packaged[field] = manifest[field];
  }
  packaged.engines = { ...manifest.engines, dsh: enginesDsh };
  if (NPM_DESKTOP) {
    packaged.name = bundleName;
    packaged.description = 'Edit, annotate, and compare AI drafts in the DeepSeek Harness Desktop conversation sidebar.';
    packaged.repository = { type: 'git', url: 'git+https://github.com/chenzhao1221/draft-canvas-kiro-crew.git', directory: 'packages/hosts/dsh' };
    packaged.keywords = ['dsh-plugin', 'deepseek-harness', 'draft-editor'];
    cpSync(join(HOST_PACKAGE, 'README.npm-desktop.md'), join(PLUGIN_DIR, 'README.md'));
  }
  if (Array.isArray(packaged.files)) {
    packaged.files = [...packaged.files, 'NOTICE', 'THIRD_PARTY_LICENSES.txt'];
  }
  writeFileSync(join(PLUGIN_DIR, 'package.json'), `${JSON.stringify(packaged, null, 2)}\n`);
  if (!DESKTOP) {
    cpSync(join(LIB_DIR, 'index.js'), join(PLUGIN_DIR, 'lib', 'index.js'));
    cpSync(clientFile, join(PLUGIN_DIR, 'lib', 'client.js'));
  }
  const patch = readFileSync(join(HOST_PACKAGE, 'cordis.patch.yml'), 'utf8');
  writeFileSync(join(PLUGIN_DIR, 'cordis.patch.yml'), patch.replaceAll(manifest.name, bundleName));
  cpSync(join(HOST_PACKAGE, 'skill'), join(PLUGIN_DIR, 'skill'), { recursive: true });
  copyBundleLicenses(ROOT, PLUGIN_DIR, Object.keys(result.metafile.inputs));

  const tarball = packTarball(PLUGIN_DIR, DIST_DIR, manifest.version);
  const files = walk(PLUGIN_DIR).map((file) => ({
    path: relative(PLUGIN_DIR, file).split(sep).join('/'),
    bytes: statSync(file).size,
  }));

  console.log('packaged plugin:', relative(ROOT, PLUGIN_DIR), DESKTOP ? `(Desktop route, engines.dsh ${enginesDsh})` : `(engines.dsh ${enginesDsh})`);
  for (const file of files) console.log(`  ${file.path}  ${bytesLabel(file.bytes)}`);
  console.log(`plugin folder: ${bytesLabel(files.reduce((sum, file) => sum + file.bytes, 0))}, ${files.length} files`);
  console.log(tarball === undefined ? 'tarball: not created (npm pack failed)' : `tarball: ${relative(ROOT, tarball)} (${bytesLabel(statSync(tarball).size)})`);
  console.log(`bundled packages: ${[...bundledPackages].sort().join(', ') || '(none)'}`);
  console.log(`platform modules kept as require(): ${PLATFORM_MODULES.join(', ')}`);

  if (tarball === undefined) fail('the tarball was not created');
}

await main();

#!/usr/bin/env node
/**
 * T-48: build the installable Kiro Crew app folder and a zip next to it.
 *
 * Output (both inside the git-ignored `dist/`):
 *   dist/crew-app/                 app.json, ui/<entry> (versioned, e.g. ui/panel-0.1.3.js), skill/draft-fence.md
 *   dist/draft-canvas-crew-app.zip the same folder, zipped at the root
 *   dist/crew-bundle.metafile.json esbuild metafile, used by scripts/check-licenses.mjs (T-62)
 *
 * The panel entry is bundled from source. `@kirocrew/app-sdk`, React, ReactDOM and lucide-react stay
 * bare imports for the Crew host import map (`docs/hosts/kiro-crew.md`, V-9), and `@draft-canvas/*`
 * packages are compiled in from their sources so the output never depends on stale `dist/` folders.
 */
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyBundleLicenses } from './bundle-licenses.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP_DIR = join(ROOT, 'dist', 'crew-app');
const METAFILE = join(ROOT, 'dist', 'crew-bundle.metafile.json');
const ZIP_PATH = join(ROOT, 'dist', 'draft-canvas-crew-app.zip');
const HOST_PACKAGE = join(ROOT, 'packages', 'hosts', 'kiro-crew');

/** Loaded from the host import map at runtime; never bundled (design section 7.1). */
const EXTERNALS = [
  '@kirocrew/app-sdk',
  'react',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
  'react-dom',
  'react-dom/client',
  'lucide-react',
];

/** Packages that must not appear among the bundle inputs, whatever the import spelling. */
const FORBIDDEN_INPUT_PACKAGES = ['@kirocrew/app-sdk', 'react', 'react-dom', 'lucide-react'];

function fail(message) {
  console.error(`package-crew: ${message}`);
  process.exit(1);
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

function zip(folder, target) {
  rmSync(target, { force: true });
  if (process.platform === 'win32') {
    const result = spawnSync('tar.exe', ['-a', '-cf', target, '-C', folder, '.'], {
      stdio: 'inherit',
    });
    if (result.status !== 0) return false;
  } else {
    const result = spawnSync('zip', ['-qr', target, '.'], { cwd: folder, stdio: 'inherit' });
    if (result.status !== 0) return false;
  }
  return existsSync(target);
}

async function main() {
  const appJsonPath = join(HOST_PACKAGE, 'app.json');
  const manifest = JSON.parse(readFileSync(appJsonPath, 'utf8'));
  const tabs = manifest.contributes?.panelTabs;
  if (!Array.isArray(tabs) || tabs.length === 0) fail('app.json has no contributes.panelTabs entries');
  const entry = tabs[0].entry;
  if (typeof entry !== 'string' || entry === '' || entry.includes('/')) {
    fail(`app.json entry must be a bare file name, got ${JSON.stringify(entry)}`);
  }

  rmSync(APP_DIR, { recursive: true, force: true });
  mkdirSync(join(APP_DIR, 'ui'), { recursive: true });

  const outfile = join(APP_DIR, 'ui', entry);
  const result = await build({
    entryPoints: [join(HOST_PACKAGE, 'src', 'panel.tsx')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    legalComments: 'none',
    minify: true,
    sourcemap: false,
    external: EXTERNALS,
    alias: {
      '@draft-canvas/core': join(ROOT, 'packages', 'core', 'src', 'index.ts'),
      '@draft-canvas/ui': join(ROOT, 'packages', 'ui', 'src', 'index.ts'),
    },
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
    metafile: true,
  });

  writeFileSync(METAFILE, `${JSON.stringify(result.metafile, null, 2)}\n`);

  cpSync(appJsonPath, join(APP_DIR, 'app.json'));
  const skills = ['draft-fence.md', 'shot-list.md'];
  mkdirSync(join(APP_DIR, 'skill'), { recursive: true });
  for (const skill of skills) {
    const source = join(HOST_PACKAGE, 'skill', skill);
    if (!existsSync(source)) fail(`skill/${skill} is missing`);
    cpSync(source, join(APP_DIR, 'skill', skill));
  }

  // --- static checks -------------------------------------------------------------------------
  const problems = [];
  const packagedManifest = JSON.parse(readFileSync(join(APP_DIR, 'app.json'), 'utf8'));
  if (packagedManifest.name !== manifest.name) problems.push('app.json name changed during packaging');
  if (packagedManifest.contributes.panelTabs[0].entry !== entry) problems.push('app.json entry changed during packaging');
  if (!existsSync(outfile)) problems.push(`missing entry file ${relative(ROOT, outfile)}`);
  if (existsSync(join(APP_DIR, 'ui', 'ui'))) problems.push('ui/ui directory exists (double path)');
  for (const skill of skills) {
    if (!existsSync(join(APP_DIR, 'skill', skill))) problems.push(`skill/${skill} was not emitted`);
  }

  const inputs = Object.keys(result.metafile.inputs);
  copyBundleLicenses(ROOT, APP_DIR, inputs);
  const bundledPackages = new Set();
  for (const input of inputs) {
    const pkg = packageOfInput(input);
    if (pkg === undefined) continue;
    bundledPackages.add(pkg);
    if (FORBIDDEN_INPUT_PACKAGES.some((name) => pkg === name || pkg.startsWith(`${name}/`))) {
      problems.push(`external package was bundled: ${input}`);
    }
  }
  const bundleText = readFileSync(outfile, 'utf8');
  for (const name of ['@kirocrew/app-sdk', 'lucide-react']) {
    if (!bundleText.includes(name) && name === '@kirocrew/app-sdk') {
      problems.push(`${name} is not imported by the bundle (the host must provide it)`);
    }
  }
  const files = walk(APP_DIR).map((file) => ({
    path: relative(APP_DIR, file).split(sep).join('/'),
    bytes: statSync(file).size,
  }));
  const appBytes = files.reduce((sum, file) => sum + file.bytes, 0);

  const zipped = zip(APP_DIR, ZIP_PATH);
  const zipBytes = zipped ? statSync(ZIP_PATH).size : 0;

  console.log('packaged app:', relative(ROOT, APP_DIR));
  for (const file of files) console.log(`  ${file.path}  ${bytesLabel(file.bytes)}`);
  console.log(`app folder: ${bytesLabel(appBytes)}, ${files.length} files`);
  console.log(
    zipped
      ? `zip: ${relative(ROOT, ZIP_PATH)} (${bytesLabel(zipBytes)})`
      : 'zip: not created (tar/zip failed)',
  );
  console.log(`bundled packages: ${[...bundledPackages].sort().join(', ') || '(none)'}`);
  console.log(`external imports kept: ${EXTERNALS.join(', ')}`);

  if (problems.length > 0) {
    for (const problem of problems) console.error(`package-crew: ${problem}`);
    process.exit(1);
  }
  if (!zipped) fail('the zip was not created');
}

await main();

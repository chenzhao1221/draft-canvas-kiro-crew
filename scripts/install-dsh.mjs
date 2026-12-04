#!/usr/bin/env node
/**
 * Install the Draft Canvas Desktop plugin into DeepSeek Harness without asking the user to write an overlay
 * or to type an absolute `dsh.cmd` path.
 *
 *   node scripts/install-dsh.mjs                         # newest dist/draft-canvas-dsh-*-desktop.tgz
 *   node scripts/install-dsh.mjs --tgz <path|url>        # a downloaded release tarball
 *   node scripts/install-dsh.mjs --dry-run               # print what would run, change nothing
 *
 * What it does:
 *   1. finds the Desktop's bundled `dsh.cmd` (env override, common install roots, then fixed drives);
 *   2. reads `resources/runtime/primary-runtime/runtime.json` and warns, but does not fail, below 0.2.2;
 *   3. refuses to run while DeepSeek Harness is open (`--allow-running` overrides, for an isolated test);
 *   4. `dsh plugin --profile desktop add <tgz> --offline`;
 *   5. if that `plugin add` insists on a matching `engines.dsh`, rebuilds the tarball with the detected
 *      runtime version and retries once (the shipped package has no `engines.dsh` pin);
 *   6. installs every skill under `packages/hosts/dsh/skill` (today: draft-fence).
 *
 * The app still has to be reopened by the user; this script says so and does not pretend otherwise.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MIN_DSH = '0.2.2';
const DEFAULT_PROFILE = 'desktop';

function fail(message) {
  console.error(`install-dsh: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const options = { profile: DEFAULT_PROFILE, tgz: undefined, dsh: undefined, dryRun: false, skipSkill: false, allowRunning: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--tgz') options.tgz = argv[++i];
    else if (arg === '--dsh') options.dsh = argv[++i];
    else if (arg === '--profile') options.profile = argv[++i];
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--skip-skill') options.skipSkill = true;
    else if (arg === '--allow-running') options.allowRunning = true;
    else fail(`unknown argument ${arg}`);
  }
  if (!/^[A-Za-z0-9_-]+$/.test(options.profile ?? '')) fail(`invalid profile name ${JSON.stringify(options.profile)}`);
  return options;
}

const options = parseArgs(process.argv.slice(2));

/** Every place a Windows Desktop install is known to put `dsh.cmd`, without hard-coding one drive letter. */
function dshCandidates() {
  const roots = [];
  const add = (base) => {
    if (typeof base === 'string' && base.trim() !== '') roots.push(base);
  };
  add(process.env.DSH_DESKTOP_HOME);
  add(process.env.DSH_APP_HOME);
  if (process.platform === 'win32') {
    add(process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs', 'DeepSeek Harness'));
    add(process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'DeepSeek Harness'));
    add(process.env.ProgramFiles && join(process.env.ProgramFiles, 'DeepSeek Harness'));
    add(process.env['ProgramFiles(x86)'] && join(process.env['ProgramFiles(x86)'], 'DeepSeek Harness'));
    for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
      add(`${letter}:\\DeepSeek Harness`);
      add(`${letter}:\\Program Files\\DeepSeek Harness`);
      add(`${letter}:\\Program Files (x86)\\DeepSeek Harness`);
    }
  } else {
    add(join(homedir(), 'Applications', 'DeepSeek Harness'));
    add('/Applications/DeepSeek Harness.app/Contents/Resources');
  }
  return roots.map((base) => join(base, 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'));
}

function findDsh() {
  if (options.dsh !== undefined) {
    const explicit = resolve(options.dsh);
    if (!existsSync(explicit)) fail(`--dsh points at a missing file: ${explicit}`);
    return explicit;
  }
  for (const candidate of dshCandidates()) {
    if (existsSync(candidate)) return candidate;
  }
  fail('could not find DeepSeek Harness. Run the app once, or pass --dsh "<app>\\resources\\runtime\\cli\\bin\\dsh.cmd".');
}

function readRuntimeVersion(dshCmd) {
  const runtimeJson = join(dirname(dshCmd), '..', '..', 'primary-runtime', 'runtime.json');
  try {
    const parsed = JSON.parse(readFileSync(runtimeJson, 'utf8'));
    for (const key of ['desktopVersion', 'dshVersion', 'version']) {
      if (typeof parsed[key] === 'string' && parsed[key] !== '') return { version: parsed[key], source: runtimeJson };
    }
  } catch {
    /* fall through */
  }
  return { version: process.env.DSH_VERSION ?? 'unknown', source: 'unknown' };
}

function atLeast(version, minimum) {
  const parse = (value) => {
    const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(value ?? '');
    return match === null ? undefined : { parts: [Number(match[1]), Number(match[2]), Number(match[3])], pre: match[4] };
  };
  const a = parse(version);
  const b = parse(minimum);
  if (a === undefined || b === undefined) return undefined;
  for (let i = 0; i < 3; i += 1) {
    if (a.parts[i] !== b.parts[i]) return a.parts[i] > b.parts[i];
  }
  if (a.pre === undefined) return true;
  return b.pre !== undefined && a.pre >= b.pre;
}

function desktopIsRunning() {
  if (process.platform !== 'win32') return false;
  const result = spawnSync('tasklist', ['/FI', 'IMAGENAME eq DeepSeek Harness.exe', '/NH'], { encoding: 'utf8', windowsHide: true });
  return result.status === 0 && (result.stdout ?? '').toLowerCase().includes('deepseek harness.exe');
}

function newestLocalTarball() {
  const dist = join(ROOT, 'dist');
  if (!existsSync(dist)) return undefined;
  return readdirSync(dist)
    .filter((name) => /^draft-canvas-dsh-.*-desktop\.tgz$/.test(name))
    .map((name) => ({ path: join(dist, name), at: statSync(join(dist, name)).mtimeMs }))
    .sort((a, b) => b.at - a.at)[0]?.path;
}

async function download(url) {
  console.log(`downloading ${url}`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) fail(`download failed: ${response.status} ${response.statusText}`);
  const target = join(mkdtempSync(join(tmpdir(), 'dc-dsh-download-')), 'draft-canvas-dsh-desktop.tgz');
  writeFileSync(target, Buffer.from(await response.arrayBuffer()));
  return target;
}

function extract(tarball, into) {
  let result = spawnSync('tar', ['--force-local', '-xzf', tarball, '-C', into], { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) result = spawnSync('tar', ['-xzf', tarball, '-C', into], { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) fail(`tar failed: ${result.stderr || result.stdout}`);
  return join(into, 'package');
}

/** Rebuilds a tarball whose manifest pins `engines.dsh` to the runtime actually installed. */
function repackForRuntime(tarball, runtimeVersion) {
  const temp = mkdtempSync(join(tmpdir(), 'dc-dsh-engines-'));
  const unpacked = extract(tarball, temp);
  const manifestPath = join(unpacked, 'package.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.engines = { ...(manifest.engines ?? {}), dsh: runtimeVersion };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const packDir = join(temp, 'pack');
  mkdirSync(packDir, { recursive: true });
  const packed = spawnSync(`npm pack --ignore-scripts --json --pack-destination "${packDir}"`, {
    cwd: unpacked,
    encoding: 'utf8',
    shell: true,
    windowsHide: true,
  });
  if (packed.status !== 0) fail(`npm pack failed: ${packed.stderr || packed.stdout}`);
  let filename;
  try {
    filename = JSON.parse(packed.stdout)[0]?.filename;
  } catch {
    fail('npm pack did not return a filename');
  }
  if (typeof filename !== 'string') fail('npm pack did not return a filename');
  return join(packDir, filename);
}

function addPlugin(dshCmd, tarball) {
  const command = `"${dshCmd}" plugin --profile ${options.profile} add "${tarball}" --offline`;
  console.log(`> ${command}`);
  return spawnSync(command, { encoding: 'utf8', shell: true, windowsHide: true });
}

function installSkills() {
  if (options.skipSkill) return;
  const result = spawnSync(process.execPath, [join(ROOT, 'scripts', 'install-dsh-skill.mjs'), '--write'], { encoding: 'utf8' });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.status !== 0) {
    console.warn('install-dsh: the skill was not replaced (a different file already exists).');
    console.warn('            Run `node scripts/install-dsh-skill.mjs --write --force` if you want to replace it.');
  }
}

async function main() {
  const dshCmd = findDsh();
  const { version, source } = readRuntimeVersion(dshCmd);
  console.log(`dsh: ${dshCmd}`);
  console.log(`runtime: ${version}${source === 'unknown' ? ' (version file not found)' : ` (${source})`}`);

  const supported = atLeast(version, MIN_DSH);
  if (supported === false) {
    console.warn(`install-dsh: 注意：检测到 DSH ${version}，建议 DSH / DeepSeek Harness ${MIN_DSH} 以上；继续安装。`);
  } else if (supported === undefined) {
    console.warn(`install-dsh: could not compare DSH ${version}; continuing.`);
  }

  if (!options.allowRunning && desktopIsRunning()) {
    fail('DeepSeek Harness is running. Quit it completely, then run this command again.');
  }

  let tarball = options.tgz;
  if (tarball !== undefined && /^https?:\/\//i.test(tarball)) tarball = await download(tarball);
  if (tarball === undefined) tarball = newestLocalTarball();
  if (tarball === undefined) {
    fail('no Desktop tarball. Run `npm run package:dsh:desktop`, or pass --tgz <release asset url>.');
  }
  if (!existsSync(tarball)) fail(`tarball not found: ${tarball}`);
  tarball = resolve(tarball);
  console.log(`tarball: ${tarball}`);

  if (options.dryRun) {
    console.log(`would run: "${dshCmd}" plugin --profile ${options.profile} add "${tarball}" --offline`);
    console.log('would install skills under packages/hosts/dsh/skill');
    return;
  }

  let result = addPlugin(dshCmd, tarball);
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  if (result.status !== 0 && /engines|incompatible|version/i.test(output) && version !== 'unknown') {
    console.warn('install-dsh: plugin add rejected the package version; rebuilding with the detected runtime and retrying.');
    const rebuilt = repackForRuntime(tarball, version);
    result = addPlugin(dshCmd, rebuilt);
  }
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) fail(`plugin add failed with exit ${result.status}; the output above is from DSH.`);

  installSkills();
  console.log('installed. Reopen DeepSeek Harness and open a Session; the Draft Canvas button is in the Session header.');
}

await main();

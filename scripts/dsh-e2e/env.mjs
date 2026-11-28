#!/usr/bin/env node
/**
 * T-72: harness core for the isolated, headless DSH device run (REQ-18).
 *
 * Exports helpers; `node scripts/dsh-e2e/env.mjs --self-test` runs everything except the spawn.
 *
 *   - ensureHome():     creates dsh-home and dsh-home/userprofile (REQ-18.1).
 *   - buildChildEnv():  parent env copy, DSH_HOME/USERPROFILE/HOME set, every name matching
 *                       /API_KEY|TOKEN|SECRET/i removed (REQ-18.2). Never reads a credentials file.
 *   - pickFreePort():   listens on port 0, reads the port, closes (REQ-18.5).
 *   - startDsh():       spawns the DSH CLI once, records the PID in _local/dsh-e2e/pids.txt, parses the
 *                       `dsh web:` URL from stdout into memory only (never logged), logs to server.log.
 *   - stopDsh():        `taskkill /PID <pid> /T /F` for a PID this process started, then checks the port is closed.
 *
 * Nothing here touches ~/.dsh, dsh-runtime (read-only), or any process it did not start.
 */
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, createWriteStream, existsSync, mkdirSync } from 'node:fs';
import net from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const WORKSPACE_ROOT = resolve(APP_ROOT, '..');
export const DSH_HOME = join(WORKSPACE_ROOT, 'dsh-home');
export const DSH_USERPROFILE = join(DSH_HOME, 'userprofile');
export const DSH_BIN = join(WORKSPACE_ROOT, 'dsh-runtime', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
export const OUT_DIR = join(APP_ROOT, '_local', 'dsh-e2e');
export const PID_FILE = join(OUT_DIR, 'pids.txt');
export const SERVER_LOG = join(OUT_DIR, 'server.log');
export const SECRET_NAME = /API_KEY|TOKEN|SECRET/i;

/** PIDs the harness must never stop, whatever happens. */
const PROTECTED_PIDS = new Set([24604, 63932]);
/** PIDs started by this process; only these may be stopped. */
const startedPids = new Set();

export function ensureOutDir() {
  mkdirSync(OUT_DIR, { recursive: true });
  return OUT_DIR;
}

export function ensureHome() {
  mkdirSync(DSH_HOME, { recursive: true });
  mkdirSync(DSH_USERPROFILE, { recursive: true });
  return { home: DSH_HOME, userprofile: DSH_USERPROFILE };
}

/**
 * Pure: builds the child environment from `parent`. Returns the env and the sorted scrubbed names.
 * Windows env names are case-insensitive, so every key is tested as-is.
 */
export function buildChildEnv(parent = process.env, home = DSH_HOME, userprofile = DSH_USERPROFILE) {
  const env = { ...parent };
  const scrubbed = [];
  for (const name of Object.keys(env)) {
    if (SECRET_NAME.test(name)) {
      delete env[name];
      scrubbed.push(name);
    }
  }
  for (const name of Object.keys(env)) {
    if (/^(DSH_HOME|USERPROFILE|HOME)$/i.test(name)) delete env[name];
  }
  env.DSH_HOME = home;
  env.USERPROFILE = userprofile;
  env.HOME = userprofile;
  return { env, scrubbed: scrubbed.sort() };
}

export function pickFreePort() {
  return new Promise((resolvePort, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolvePort(port));
    });
  });
}

/** True when something accepts a TCP connection on 127.0.0.1:port. */
export function isPortOpen(port, timeoutMs = 800) {
  return new Promise((resolveOpen) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    const done = (value) => {
      socket.destroy();
      resolveOpen(value);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/** Removes the tokenized URL and any token-looking value from text before it is written to disk. */
export function redact(text, urls = []) {
  let out = String(text);
  for (const url of urls) out = out.split(url).join('<url redacted>');
  return out.replace(/(https?:\/\/[^\s"']+)/g, (m) => (/[?#]/.test(m) ? m.replace(/[?#].*$/, '?<redacted>') : m)).replace(/(token=)[^\s&"']+/gi, '$1<redacted>');
}

function recordPid(pid, note) {
  ensureOutDir();
  appendFileSync(PID_FILE, `${new Date().toISOString()} pid=${pid} ${note}\n`);
}

/**
 * Spawns the DSH CLI once. `args` are appended after the fixed web-profile arguments only when `web` is true;
 * for other uses (dump-config) pass `web: false` and the full args.
 * Resolves with { pid, port, url, child, stop }. `url` stays in memory.
 */
export async function startDsh({ args = [], urlTimeoutMs = 120000 } = {}) {
  if (!existsSync(DSH_BIN)) throw new Error(`DSH CLI not found at ${DSH_BIN}`);
  ensureHome();
  ensureOutDir();
  const port = await pickFreePort();
  if (await isPortOpen(port)) throw new Error(`port ${port} is busy at launch time; refusing to start`);
  const { env } = buildChildEnv();
  // Launcher flags (for example --patch) must come before the app flags (--no-open, --port).
  const full = [DSH_BIN, '--profile', 'web', ...args, '--no-open', '--port', String(port)];
  const log = createWriteStream(SERVER_LOG, { flags: 'a' });
  log.write(`\n=== ${new Date().toISOString()} start: ${full.slice(1).join(' ')}\n`);
  const child = spawn(process.execPath, full, { env, cwd: DSH_HOME, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  if (!child.pid) throw new Error('spawn returned no PID');
  startedPids.add(child.pid);
  recordPid(child.pid, `dsh web port=${port}`);

  let url = null;
  let waiter;
  const urlReady = new Promise((res) => (waiter = res));
  const onData = (chunk) => {
    const text = chunk.toString('utf8');
    const m = /dsh web:\s*(\S+)/.exec(text);
    if (m && !url) {
      url = m[1];
      waiter(url);
    }
    log.write(redact(text, url ? [url] : []));
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  const exited = new Promise((res) => child.once('exit', (code) => res(code)));
  child.once('exit', (code) => log.write(`\n=== exit code=${code}\n`));

  const timer = new Promise((_, rej) => setTimeout(() => rej(new Error(`no "dsh web:" line within ${urlTimeoutMs} ms`)), urlTimeoutMs));
  const early = exited.then((code) => {
    throw new Error(`DSH exited early with code ${code} (see _local/dsh-e2e/server.log)`);
  });
  try {
    await Promise.race([urlReady, timer, early]);
  } catch (error) {
    await stopDsh(child.pid, port).catch(() => {});
    throw error;
  }
  return { pid: child.pid, port, url, child, stop: () => stopDsh(child.pid, port) };
}

/**
 * Runs the DSH CLI once to completion without a server (for example `--dump-config`), with the isolated
 * environment. The finished PID is recorded in pids.txt. `args` go straight to the CLI.
 */
export function runDshOnce(args, { timeoutMs = 120000 } = {}) {
  if (!existsSync(DSH_BIN)) throw new Error(`DSH CLI not found at ${DSH_BIN}`);
  ensureHome();
  ensureOutDir();
  const { env } = buildChildEnv();
  const r = spawnSync(process.execPath, [DSH_BIN, ...args], {
    env,
    cwd: DSH_HOME,
    encoding: 'utf8',
    windowsHide: true,
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.pid) recordPid(r.pid, `dsh ${args.filter((a) => a.startsWith('--')).join(' ')} (ran to completion, exit=${r.status})`);
  return r;
}

/** Stops a PID this process started (process tree) and checks the port is closed. */
export async function stopDsh(pid, port) {
  if (PROTECTED_PIDS.has(pid)) throw new Error(`refusing to stop protected PID ${pid}`);
  if (!startedPids.has(pid)) throw new Error(`PID ${pid} was not started by this harness; refusing to stop it`);
  const r = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { encoding: 'utf8', windowsHide: true });
  recordPid(pid, `stopped taskkill-exit=${r.status}`);
  startedPids.delete(pid);
  let closed = false;
  for (let i = 0; i < 20 && !closed; i++) {
    closed = !(await isPortOpen(port, 300));
    if (!closed) await new Promise((res) => setTimeout(res, 250));
  }
  if (!closed) throw new Error(`port ${port} still open after stopping PID ${pid}`);
  return { pid, port, portClosed: true };
}

async function selfTest() {
  const results = [];
  const check = (name, ok, detail = '') => {
    results.push(ok);
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` ${detail}` : ''}`);
  };

  const { home, userprofile } = ensureHome();
  check('isolated home exists', existsSync(home), home);
  check('userprofile exists', existsSync(userprofile), userprofile);
  check('home is not ~/.dsh', !/[\\/]\.dsh([\\/]|$)/.test(home));
  ensureOutDir();
  check('output dir exists', existsSync(OUT_DIR), OUT_DIR);
  check('DSH CLI present (read-only)', existsSync(DSH_BIN));

  // Scrub test against the real environment and a synthetic one (values are never printed).
  const { env, scrubbed } = buildChildEnv();
  console.log(`scrubbed variable names (${scrubbed.length}): ${scrubbed.join(', ') || '(none in this environment)'}`);
  check('no secret-like name left in child env', !Object.keys(env).some((k) => SECRET_NAME.test(k)));
  check('DSH_HOME set', env.DSH_HOME === DSH_HOME);
  check('USERPROFILE and HOME set to userprofile', env.USERPROFILE === DSH_USERPROFILE && env.HOME === DSH_USERPROFILE);
  const synthetic = buildChildEnv({ Path: 'x', my_api_key: '1', GITHUB_TOKEN: '2', client_Secret: '3', KEEP: '4', HOME: 'h' });
  check('synthetic scrub names', synthetic.scrubbed.join(',') === 'GITHUB_TOKEN,client_Secret,my_api_key', synthetic.scrubbed.join(','));
  check('synthetic keeps unrelated vars', synthetic.env.KEEP === '4' && synthetic.env.Path === 'x');

  const port = await pickFreePort();
  check('free port picked', Number.isInteger(port) && port > 0, String(port));
  check('picked port is closed', !(await isPortOpen(port)));
  const blocker = net.createServer();
  await new Promise((res) => blocker.listen(port, '127.0.0.1', res));
  check('busy port detected', await isPortOpen(port));
  await new Promise((res) => blocker.close(res));
  check('port closed again', !(await isPortOpen(port)));

  const red = redact('dsh web: http://127.0.0.1:1234/?token=abc123 ok', ['http://127.0.0.1:1234/?token=abc123']);
  check('redaction hides token', !red.includes('abc123'), red);
  check('stop refuses unknown PID', await stopDsh(process.pid, port).then(() => false, () => true));
  check('stop refuses protected PID', await stopDsh(24604, port).then(() => false, () => true));

  if (results.includes(false)) {
    console.log('self-test FAILED');
    process.exit(1);
  }
  console.log('self-test passed (no process spawned)');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) {
    selfTest().catch((e) => {
      console.error(e);
      process.exit(1);
    });
  } else {
    console.log('usage: node scripts/dsh-e2e/env.mjs --self-test');
  }
}

#!/usr/bin/env node
/**
 * T-52: self-check of the packaged DSH plugin (`npm run package:dsh` writes it).
 *
 * Reads dist/dsh-plugin/lib/client.js and dist/dsh-plugin/package.json and asserts:
 * (`--desktop` checks dist/dsh-plugin-desktop-0.2.2-rc.3/ instead, written by `npm run package:dsh:desktop`, and expects
 * engines.dsh 0.2.2-rc.3; Web expects the exact pin in packages/hosts/dsh/package.json.)
 *   - the first line is the DSH lazy-CommonJS wrapper head and the file ends with the closing text (REQ-12.1);
 *   - every require("...") is one of the four platform specifiers (REQ-12.2);
 *   - the manifest keeps and drops the fields of REQ-12.4 and its file targets exist;
 *   - engines.dsh is the exact version this artifact is for, and the tab face built by `apply` reports that version
 *     as the DSH host version (so a Desktop build never reports rc.5);
 *   - evaluating the script once in a `vm` sandbox with a fake window.__ModuleLoader__ and a fake `require`
 *     registers id `@draft-canvas/host-dsh` and exports `apply` and `inject`.
 *
 * Nothing is written. No DSH server is started and no network is used.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** The DSH runtime bundled with the installed official Desktop (`resources/runtime/primary-runtime/runtime.json`). */
const DESKTOP_DSH_VERSION = '0.2.2-rc.3';

const args = process.argv.slice(2);
if (args.some((arg) => arg !== '--desktop')) {
  console.error(`check-dsh-bundle: unknown argument ${args.filter((arg) => arg !== '--desktop').join(' ')}; the only option is --desktop`);
  process.exit(1);
}
const DESKTOP = args.includes('--desktop');
const PLUGIN_DIR_NAME = DESKTOP ? `dsh-plugin-desktop-${DESKTOP_DSH_VERSION}` : 'dsh-plugin';
const PLUGIN_DIR = join(ROOT, 'dist', PLUGIN_DIR_NAME);
const PACKAGE_COMMAND = DESKTOP ? 'npm run package:dsh:desktop' : 'npm run package:dsh';
/** The exact `engines.dsh` this artifact must carry. */
const EXPECTED_ENGINE = DESKTOP
  ? DESKTOP_DSH_VERSION
  : JSON.parse(readFileSync(join(ROOT, 'packages', 'hosts', 'dsh', 'package.json'), 'utf8')).engines?.dsh;
const CLIENT_FILE = join(PLUGIN_DIR, 'lib', 'client.js');
const MANIFEST_FILE = join(PLUGIN_DIR, 'package.json');

const PLUGIN_ID = '@draft-canvas/host-dsh';
const PLATFORM_MODULES = ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client'];

const WRAPPER_HEAD =
  'window.__ModuleLoader__.load({id:`@draft-canvas/host-dsh`,factory:require=>{var module={exports:{}};var exports=module.exports;Object.defineProperty(exports,Symbol.toStringTag,{value:`Module`});';
const WRAPPER_TAIL = 'return module.exports}});';

const KEPT_FIELDS = ['name', 'version', 'type', 'main', 'exports', 'files', 'dsh', 'engines', 'peerDependencies'];
const DROPPED_FIELDS = ['private', 'dependencies', 'devDependencies', 'scripts'];

const problems = [];
const problem = (message) => problems.push(message);

/** Every `require(<arg>)` in the code: the literal specifier, or `undefined` for a non-literal argument. */
function requireSpecifiers(code) {
  const found = [];
  for (const match of code.matchAll(/(?<![\w$.])require\s*\(\s*([^)]*?)\s*\)/g)) {
    const literal = /^(["'`])([^"'`]*)\1$/.exec(match[1] ?? '');
    found.push(literal === null ? undefined : literal[2]);
  }
  return found;
}

/** A value that accepts any property read and any call, so module-level code can run without a real React. */
function makeStub(label) {
  const target = function stub() {};
  return new Proxy(target, {
    get(_target, key) {
      if (typeof key === 'symbol') return undefined;
      if (key === '__esModule') return true;
      if (key === 'then') return undefined;
      return makeStub(`${label}.${key}`);
    },
    apply() {
      return makeStub(`${label}()`);
    },
    construct() {
      return makeStub(`new ${label}`);
    },
  });
}

function checkManifest() {
  if (!existsSync(MANIFEST_FILE)) {
    problem(`dist/${PLUGIN_DIR_NAME}/package.json is missing; run \`${PACKAGE_COMMAND}\` first`);
    return;
  }
  const manifest = JSON.parse(readFileSync(MANIFEST_FILE, 'utf8'));
  for (const field of KEPT_FIELDS) {
    if (manifest[field] === undefined) problem(`package.json is missing the field "${field}"`);
  }
  for (const field of DROPPED_FIELDS) {
    if (manifest[field] !== undefined) problem(`package.json still has the field "${field}"`);
  }
  if (manifest.name !== PLUGIN_ID) problem(`package.json name is ${JSON.stringify(manifest.name)}, expected ${PLUGIN_ID}`);
  if (typeof manifest.engines?.dsh !== 'string' || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(manifest.engines.dsh)) {
    problem(`engines.dsh must be an exact version, got ${JSON.stringify(manifest.engines?.dsh)}`);
  }
  if (manifest.engines?.dsh !== EXPECTED_ENGINE) {
    problem(`engines.dsh is ${JSON.stringify(manifest.engines?.dsh)}, expected exactly ${JSON.stringify(EXPECTED_ENGINE)}`);
  }
  if (manifest.dsh?.client?.platform !== 'web') problem('dsh.client.platform must be "web"');
  if (!Array.isArray(manifest.dsh?.client?.inject) || manifest.dsh.client.inject.length === 0) {
    problem('dsh.client.inject must be a non-empty list');
  }
  if (typeof manifest.dsh?.bundle?.patch !== 'string') problem('dsh.bundle.patch must name the overlay file');
  if (manifest.exports?.['./client']?.default !== './lib/client.js') problem('exports["./client"] must point at ./lib/client.js');
  if (manifest.main !== './lib/index.js') problem('main must be ./lib/index.js');

  const targets = new Set([manifest.main, manifest.dsh?.bundle?.patch]);
  const collect = (value) => {
    if (typeof value === 'string') targets.add(value);
    else if (value !== null && typeof value === 'object') for (const inner of Object.values(value)) collect(inner);
  };
  collect(manifest.exports);
  for (const file of manifest.files ?? []) targets.add(`./${file}`);
  for (const target of targets) {
    if (typeof target === 'string' && !existsSync(join(PLUGIN_DIR, target))) {
      problem(`package.json points at a missing file: ${target}`);
    }
  }
  return manifest;
}

function checkText(code) {
  const firstLine = code.split(/\r?\n/, 1)[0] ?? '';
  if (firstLine !== WRAPPER_HEAD) problem('the first line of lib/client.js is not the DSH lazy-CJS wrapper head');
  if (!code.trimEnd().endsWith(WRAPPER_TAIL)) problem(`lib/client.js does not end with ${WRAPPER_TAIL}`);

  const outside = [
    ...new Set(requireSpecifiers(code.slice(WRAPPER_HEAD.length)).filter((spec) => spec === undefined || !PLATFORM_MODULES.includes(spec))),
  ];
  if (outside.length > 0) {
    problem(`lib/client.js requires something outside the platform table: ${outside.map((s) => s ?? '(non-literal)').join(', ')}`);
  }

  const versions = [...new Set(code.match(/0\.2\.2-rc\.\d+/g) ?? [])];
  const otherVersions = versions.filter((version) => version !== EXPECTED_ENGINE);
  if (otherVersions.length > 0) problem(`lib/client.js mentions another DSH version: ${otherVersions.join(', ')} (expected only ${EXPECTED_ENGINE})`);
}

function checkEvaluation(code) {
  const registered = [];
  const required = [];
  const loader = {
    load(definition) {
      registered.push(definition);
    },
  };
  const window = { __ModuleLoader__: loader };
  const sandbox = { window, globalThis: undefined, console: { log() {}, warn() {}, error() {}, info() {}, debug() {} } };
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);

  try {
    vm.runInContext(code, context, { filename: `dist/${PLUGIN_DIR_NAME}/lib/client.js`, timeout: 10_000 });
  } catch (error) {
    problem(`evaluating lib/client.js threw: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  if (registered.length !== 1) {
    problem(`expected exactly one window.__ModuleLoader__.load call, saw ${registered.length}`);
    return;
  }
  const definition = registered[0];
  if (definition.id !== PLUGIN_ID) problem(`registered id is ${JSON.stringify(definition.id)}, expected ${PLUGIN_ID}`);
  if (typeof definition.factory !== 'function') {
    problem('the registered definition has no factory function');
    return;
  }

  const fakeRequire = (specifier) => {
    required.push(specifier);
    if (!PLATFORM_MODULES.includes(specifier)) throw new Error(`unexpected require(${JSON.stringify(specifier)})`);
    return makeStub(specifier);
  };
  let exported;
  try {
    exported = definition.factory(fakeRequire);
  } catch (error) {
    problem(`running the factory threw: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  if (exported === null || typeof exported !== 'object') {
    problem('the factory did not return an exports object');
    return;
  }
  if (typeof exported.apply !== 'function') problem('the exports have no `apply` function');
  if (!Array.isArray(exported.inject) || exported.inject.length === 0) problem('the exports have no non-empty `inject` array');
  if (typeof exported.apply === 'function') checkHostVersion(exported);
  return { id: definition.id, required: [...new Set(required)], exportsList: Object.keys(exported) };
}

/** Runs `apply` against a minimal fake context and reads the host version the tab body would show. */
function checkHostVersion(exported) {
  let face;
  const ctx = {
    effect: (setup) => {
      setup();
    },
    locale: { register: () => () => {}, bind: () => (key) => key },
    sidebarRightTabs: { register: () => () => {} },
    slots: {
      inject: (_key, callback) => callback(),
      register: (options) => {
        if (options?.name === 'sidebar.right.pane.tab') face = options.inject('probe')?.draftCanvas;
        return () => {};
      },
    },
  };
  try {
    exported.apply(ctx);
  } catch (error) {
    problem(`running apply() against a fake context threw: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  if (face?.hostVersion !== EXPECTED_ENGINE) {
    problem(`the tab face reports DSH host version ${JSON.stringify(face?.hostVersion)}, expected ${JSON.stringify(EXPECTED_ENGINE)}`);
  }
}

function main() {
  if (!existsSync(CLIENT_FILE)) {
    console.error(`check-dsh-bundle: dist/${PLUGIN_DIR_NAME}/lib/client.js is missing; run \`${PACKAGE_COMMAND}\` first`);
    process.exit(1);
  }
  const code = readFileSync(CLIENT_FILE, 'utf8');
  checkText(code);
  checkManifest();
  const evaluated = checkEvaluation(code);

  if (problems.length > 0) {
    for (const message of problems) console.error(`check-dsh-bundle: ${message}`);
    process.exit(1);
  }
  console.log(`check-dsh-bundle: ok${DESKTOP ? ' (Desktop route)' : ''}. engines.dsh ${EXPECTED_ENGINE}; id ${evaluated?.id}; exports ${evaluated?.exportsList.join(', ')}; required at load: ${evaluated?.required.join(', ') || '(none)'}`);
}

main();

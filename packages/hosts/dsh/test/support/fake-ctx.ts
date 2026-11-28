// Scriptable stand-in for the Cordis `ctx` the Client face receives (no DSH code runs). It records what
// the face registers and counts retains and releases, so the client tests can check them.
import { assistantEntry } from './fake-bindings';

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export interface FakeReference {
  target: string;
  options: { source: 'draftCanvas'; signal?: AbortSignal };
  releases: number;
  binding: FakeBinding;
  ready: Deferred<DshBinding>;
}

export interface FakeBinding extends DshBinding {
  promptCalls: unknown[][];
  loadOlderCalls: number;
  promptResult: DshRemoteResult;
  /** Replaces the window snapshot and notifies subscribers. */
  setWindow(window: DshWindow): void;
  listenerCount(): number;
}

export interface FakeRegistration {
  options: Record<string, unknown>;
  component: unknown;
}

export interface FakeCtxHandle {
  ctx: DshCtx;
  references: FakeReference[];
  openTabCalls: Array<{ sessionId: string; kind: string; options: unknown }>;
  tabDefinitions: DshTabDefinition[];
  slotInjects: string[];
  slotRegistrations: FakeRegistration[];
  localeRegistrations: Array<{ ns: string; locale: string; dict: Record<string, string> }>;
  localeRegistrationDisposals: string[];
  effectLabels: string[];
  /** Number of `theme/change` listeners currently attached. */
  themeListenerCount(): number;
  localeListenerCount(): number;
  setScheme(scheme: 'light' | 'dark'): void;
  setLanguage(id: string): void;
  /** Makes the next `openTabIn` calls throw. */
  failOpenTab(error: unknown): void;
  /** Runs every disposer returned by an effect, newest first. */
  disposeEffects(): void;
}

export const EMPTY_WINDOW: DshWindow = {
  entries: [],
  hasMore: false,
  revision: 1,
  change: { kind: 'replace', entries: [] },
};

export function createFakeBinding(initial: DshWindow = EMPTY_WINDOW): FakeBinding {
  let snapshot = initial;
  const listeners = new Set<() => void>();
  const binding: FakeBinding = {
    promptCalls: [],
    loadOlderCalls: 0,
    promptResult: { ok: true, value: { accepted: true } },
    session: {
      prompt: (...args: unknown[]) => {
        binding.promptCalls.push(args);
        return Promise.resolve(binding.promptResult);
      },
      loadOlder: () => {
        binding.loadOlderCalls += 1;
        return Promise.resolve();
      },
    } as DshSessionFace,
    eventSource: {
      getSnapshot: () => snapshot,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    setWindow(next) {
      snapshot = next;
      for (const listener of [...listeners]) listener();
    },
    listenerCount: () => listeners.size,
  };
  return binding;
}

/** A window holding one assistant message, for tests that need a non-empty snapshot. */
export function windowWithAssistant(text: string): DshWindow {
  const entry = assistantEntry('m1', 1, text);
  return { entries: [entry], hasMore: false, revision: 2, change: { kind: 'append', entries: [entry] } };
}

export function createFakeCtx(): FakeCtxHandle {
  const references: FakeReference[] = [];
  const openTabCalls: FakeCtxHandle['openTabCalls'] = [];
  const tabDefinitions: DshTabDefinition[] = [];
  const slotInjects: string[] = [];
  const slotRegistrations: FakeRegistration[] = [];
  const localeRegistrations: FakeCtxHandle['localeRegistrations'] = [];
  const localeRegistrationDisposals: string[] = [];
  const effectLabels: string[] = [];
  const effectDisposers: Array<() => void> = [];
  const themeListeners = new Set<() => void>();
  const localeListeners = new Set<() => void>();
  const dictionaries = new Map<string, Record<string, string>>();
  let scheme: 'light' | 'dark' = 'light';
  let language = 'en';
  let openTabError: { error: unknown } | undefined;

  const ctx: DshCtx = {
    sessions: {
      retain: (target, options) => {
        const binding = createFakeBinding();
        const ready = deferred<DshBinding>();
        const reference: FakeReference = { target, options, releases: 0, binding, ready };
        references.push(reference);
        return {
          sessionId: target,
          ready: ready.promise,
          release: () => {
            reference.releases += 1;
          },
        };
      },
    },
    sidebarRight: {
      openTabIn: (sessionId, kind, options) => {
        if (openTabError !== undefined) throw openTabError.error;
        openTabCalls.push({ sessionId, kind, options });
      },
    },
    sidebarRightTabs: {
      register: (definition) => {
        tabDefinitions.push(definition);
        return () => undefined;
      },
    },
    slots: {
      inject: (key, callback) => {
        slotInjects.push(key);
        return callback();
      },
      register: (options, component) => {
        slotRegistrations.push({ options: options as Record<string, unknown>, component });
        return () => undefined;
      },
    },
    theme: { getTheme: () => ({ active: { colorScheme: scheme } }) },
    locale: {
      getSnapshot: () => ({ active: language }),
      subscribe: (listener) => {
        localeListeners.add(listener);
        return () => {
          localeListeners.delete(listener);
        };
      },
      register: (ns, locale, dict) => {
        localeRegistrations.push({ ns, locale, dict });
        dictionaries.set(`${ns}:${locale}`, dict);
        return () => {
          localeRegistrationDisposals.push(`${ns}:${locale}`);
        };
      },
      bind: (ns) => (key) => {
        const wanted = language === 'zh' ? 'zh' : 'en';
        return dictionaries.get(`${ns}:${wanted}`)?.[key] ?? dictionaries.get(`${ns}:en`)?.[key] ?? key;
      },
    },
    on: (_event, listener) => {
      themeListeners.add(listener);
      return () => {
        themeListeners.delete(listener);
      };
    },
    effect: (setup, label) => {
      effectLabels.push(label ?? '');
      const dispose = setup();
      if (typeof dispose === 'function') effectDisposers.push(dispose);
    },
  };

  return {
    ctx,
    references,
    openTabCalls,
    tabDefinitions,
    slotInjects,
    slotRegistrations,
    localeRegistrations,
    localeRegistrationDisposals,
    effectLabels,
    themeListenerCount: () => themeListeners.size,
    localeListenerCount: () => localeListeners.size,
    setScheme(next) {
      scheme = next;
      for (const listener of [...themeListeners]) listener();
    },
    setLanguage(id) {
      language = id;
      for (const listener of [...localeListeners]) listener();
    },
    failOpenTab(error) {
      openTabError = { error };
    },
    disposeEffects() {
      for (const dispose of effectDisposers.splice(0).reverse()) dispose();
    },
  };
}

// The only code that touches a DSH `ctx` (design D§3.3, REQ-2.6): it turns the Cordis context into the
// plain objects the adapter, the body and the header button use. Nothing here logs message or draft text.
import type { DshRemoteResult, DshSessionWindow } from '../bindings';
import { diag } from '../diag';
import { DRAFT_CANVAS_COPY } from '../locale';

/** Tab type id: the package name (REQ-2.1). It is also the key of the tab body slot (REQ-2.2). */
export const TAB_ID = '@draft-canvas/host-dsh';
/** Tab kind passed to `openTabIn` (REQ-2.1, REQ-2.3). */
export const TAB_KIND = 'draft-canvas';
/** Locale namespace of the host's own strings (REQ-10.4). */
export const COPY_NAMESPACE = 'draftCanvas';
/**
 * Set by `scripts/package-dsh.mjs` through an esbuild `define`, from the `engines.dsh` of the artifact being built.
 * It is undefined when the sources run unbundled (tests, `tsc`).
 */
declare const __DSH_HOST_VERSION__: string | undefined;

/** The DSH build this host is written against: the `engines.dsh` of the built artifact, else the source pin. */
export const DSH_HOST_VERSION: string = typeof __DSH_HOST_VERSION__ === 'string' ? __DSH_HOST_VERSION__ : '0.2.2-rc.5';

/** Something a component can read synchronously and subscribe to (`useSyncExternalStore` shape). */
export interface ExternalFace<T> {
  get(): T;
  subscribe(onChange: () => void): () => void;
}

/**
 * Everything the tab body needs from DSH for one Session, as plain functions. It is handed to the body
 * through the slot `inject` callback, so the body never sees a Cordis `ctx` (REQ-2.6).
 */
export interface DraftCanvasFace {
  readonly sessionId: string;
  readonly hostVersion: string;
  /** Retains the Session and returns the window the adapter reads (REQ-3.2). */
  retain(sessionId: string): DshSessionWindow;
  /** `session.prompt([{ type: 'text', text }], 'queue')` on a Session this face has retained (REQ-5.1). */
  prompt(sessionId: string, text: string): Promise<DshRemoteResult>;
  /** Opens or focuses the tab of this face's Session. Never throws (REQ-2.4). */
  openPanel(): void;
  readonly theme: ExternalFace<'light' | 'dark'>;
  /** The raw DSH language id (`zh`, `en`, ...). The body maps it with `mapDshLocale`. */
  readonly locale: ExternalFace<string>;
}

/**
 * Session window over a retained reference (DV-1). `registry`, when given, holds the binding of every
 * Session that is ready and not yet released, so `prompt` can reach it.
 */
export function createSessionWindow(
  ctx: DshCtx,
  sessionId: string,
  registry?: Map<string, DshBinding>,
): DshSessionWindow {
  const reference = ctx.sessions.retain(sessionId, { source: 'draftCanvas' });
  let binding: DshBinding | undefined;
  let released = false;

  const ready = reference.ready.then((resolved) => {
    binding = resolved;
    if (!released) registry?.set(sessionId, resolved);
  });
  // The adapter awaits ready(); this keeps a rejection nobody awaited yet from surfacing as unhandled.
  ready.catch(() => undefined);

  function requireBinding(): DshBinding {
    if (binding === undefined) throw new Error('The session is not ready.');
    return binding;
  }

  return {
    ready: () => ready,
    read: () => {
      const { entries, hasMore, revision, change } = requireBinding().eventSource.getSnapshot();
      return { entries, hasMore, revision, change };
    },
    subscribe: (onChange) => requireBinding().eventSource.subscribe(onChange),
    loadOlder: () => requireBinding().session.loadOlder(),
    release: () => {
      if (released) return;
      released = true;
      if (binding !== undefined && registry?.get(sessionId) === binding) registry.delete(sessionId);
      reference.release();
    },
  };
}

/** Colour scheme face: `getTheme().active.colorScheme`, re-read on the Cordis event `theme/change` (DV-4, REQ-9.1). */
export function createThemeFace(ctx: DshCtx): ExternalFace<'light' | 'dark'> {
  return {
    get: () => ctx.theme.getTheme().active.colorScheme,
    subscribe: (onChange) => ctx.on('theme/change', onChange),
  };
}

/** Language face: `getSnapshot().active` plus `subscribe` (DV-5, REQ-10.1). */
export function createLocaleFace(ctx: DshCtx): ExternalFace<string> {
  return {
    get: () => ctx.locale.getSnapshot().active,
    subscribe: (onChange) => ctx.locale.subscribe(onChange),
  };
}

/**
 * Opens or focuses the Draft Canvas tab of a Session (REQ-2.3). A throw from DSH is recorded in the
 * diagnostics log and swallowed, so a failing open never breaks the caller (REQ-2.4).
 */
export function safeOpen(ctx: DshCtx, sessionId: string): void {
  try {
    ctx.sidebarRight.openTabIn(sessionId, TAB_KIND, { revealIfOpened: true });
  } catch {
    diag('openTabIn: threw');
  }
}

/** The face of one Session for the tab body. */
export function createFace(ctx: DshCtx, sessionId: string): DraftCanvasFace {
  const retained = new Map<string, DshBinding>();
  return {
    sessionId,
    hostVersion: DSH_HOST_VERSION,
    retain: (id) => createSessionWindow(ctx, id, retained),
    prompt: (id, text) => {
      const binding = retained.get(id);
      if (binding === undefined) return Promise.reject(new Error('The session is not retained.'));
      return binding.session.prompt([{ type: 'text', text }], 'queue');
    },
    openPanel: () => safeOpen(ctx, sessionId),
    theme: createThemeFace(ctx),
    locale: createLocaleFace(ctx),
  };
}

/**
 * Registers the host's own strings for `en` and `zh` under the namespace `draftCanvas` and returns the
 * translate function bound to it (REQ-10.4). The registrations live in a `ctx.effect`, so they are
 * removed when the plugin unloads.
 */
export function bindOwnCopy(ctx: DshCtx): (key: string, params?: Record<string, string | number>) => string {
  ctx.effect(() => {
    const disposers = [
      ctx.locale.register(COPY_NAMESPACE, 'en', { ...DRAFT_CANVAS_COPY.en }),
      ctx.locale.register(COPY_NAMESPACE, 'zh', { ...DRAFT_CANVAS_COPY.zh }),
    ];
    return () => {
      for (const dispose of disposers) dispose();
    };
  }, 'draft-canvas copy');
  return ctx.locale.bind(COPY_NAMESPACE);
}

/**
 * Local ambient stand-ins for the Kiro Crew App SDK (D§7.2 Bindings).
 *
 * The real `@kirocrew/app-sdk` is supplied by the Crew host import map at runtime and
 * is a bundler external; it must never be installed or bundled (tech.md, D§11).
 * These declarations only give TypeScript enough shape to typecheck the panel entry
 * and the adapter. They are not an implementation and carry no behaviour.
 *
 * Keep in sync with `design.md` D§7.2 and `docs/ADAPTER_INTERFACE.md` §16.
 *
 * Status: shapes are taken from the design and the r0 research notes, not from the SDK itself. Whether
 * `useAppApi()` resolves to parsed JSON, how it reports HTTP errors, what `useAppEvents` payloads contain
 * and how `openChat` behaves are unverified (see `docs/hosts/kiro-crew.md`). The adapter treats every
 * payload as `unknown`.
 */

declare module '@kirocrew/app-sdk' {
  /** Permission-scoped HTTP client over the Gateway routes allowlisted in `app.json`. */
  export interface AppApi {
    /** GET a route listed in `permissions.api`, e.g. `/api/chat/slots`. */
    get(path: string): Promise<unknown>;
    /** POST a route listed in `permissions.api`, e.g. `/api/chat`. */
    post(path: string, body?: unknown): Promise<unknown>;
  }

  export function useAppApi(): AppApi;

  export interface OpenChatOptions {
    /** Chat slot the tab belongs to. */
    slotKey: string;
    /** Text placed in the composer (or sent, when `autoSend` is true). */
    message: string;
    /** false appends to the unsent composer; true/omitted sends immediately. */
    autoSend?: boolean;
    /** Only applies when a new session is created. */
    agent?: string;
  }

  export interface ChatLauncher {
    openChat(options: OpenChatOptions): void | Promise<void>;
  }

  export function useChatLauncher(): ChatLauncher;

  /** Dashboard WebSocket frame names used by this app: `chat_chunk`, `chat_done`, `chat_message`. */
  export type AppEventName = 'chat_chunk' | 'chat_done' | 'chat_message' | (string & {});

  export type AppEventHandler = (payload: unknown) => void;

  /** Subscribes for the lifetime of the component; the host unsubscribes on cleanup. */
  export function useAppEvents(event: AppEventName, handler: AppEventHandler): void;

  export interface AppInfo {
    /** `true` only while the panel tab is the visible surface; `undefined` on older hosts (treat as visible). */
    active?: boolean;
    /** App name from `app.json`. */
    name?: string;
    /** App version from `app.json`. */
    version?: string;
    /** Host (Kiro Crew) version, when exposed. */
    hostVersion?: string;
    /**
     * The permissions the user has APPROVED (Crew 0.12.2 serves the granted part of the manifest here, so an
     * update whose new entries are still pending shows them as missing).
     */
    permissions?: { api?: readonly string[]; events?: readonly string[] };
  }

  export function useAppInfo(): AppInfo;

  export interface Theme {
    mode?: 'light' | 'dark' | (string & {});
    /** Raw CSS custom properties the host exposes to app UI. */
    variables?: Record<string, string>;
  }

  export function useTheme(): Theme;

  /** Transient toast in the host UI. */
  export function useNotify(): (message: string, options?: { kind?: 'info' | 'warning' | 'error' }) => void;
}

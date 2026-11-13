import { useMemo, useRef, type ReactElement } from 'react';
import { useAppApi, useAppEvents, useAppInfo, useChatLauncher, useTheme } from '@kirocrew/app-sdk';
import { DraftCanvasPanel } from '@draft-canvas/ui';
import { KiroCrewAdapter } from './adapter';
import type { CrewBindings } from './bindings';

/** Shown when the panel is empty, and repeated by the skill and the README (D5). */
export const OPEN_HINT = 'Open Draft Canvas from the chat side-panel + menu.';

/** CSS variable overrides for dark mode; the UI package falls back to neutral colors otherwise. */
const DARK_VARIABLES: Record<string, string> = {
  '--dc-accent': '#60a5fa',
  '--dc-accent-fg': '#0b1220',
};

/**
 * Panel tab entry (`contributes.panelTabs[].entry`, design section 7.1). The host mounts the default export.
 *
 * SDK hooks return new function identities on each render, so the adapter, which is built once, talks to
 * `CrewBindings` objects that forward to the latest hook results through a ref.
 */
export default function DraftCanvasTab(): ReactElement {
  const api = useAppApi();
  const launcher = useChatLauncher();
  const info = useAppInfo();
  const theme = useTheme();

  const latest = useRef({ api, launcher, hostVersion: info.hostVersion });
  latest.current = { api, launcher, hostVersion: info.hostVersion };

  const adapter = useMemo(() => {
    const bindings: CrewBindings = {
      api: {
        get: (path) => latest.current.api.get(path),
        post: (path, body) => latest.current.api.post(path, body),
      },
      openChat: (options) => latest.current.launcher.openChat(options),
      // V-1: no documented way for a panel tab to learn its chat slot. The adapter auto-picks from the
      // session list when it can; otherwise the user picks a chat.
      slotKey: null,
      get hostVersion() {
        return latest.current.hostVersion;
      },
    };
    return new KiroCrewAdapter({ bindings });
  }, []);

  // The three frames the adapter turns into HostEvents. The hooks unsubscribe on cleanup.
  useAppEvents('chat_chunk', (payload) => adapter.handleFrame('chat_chunk', payload));
  useAppEvents('chat_done', (payload) => adapter.handleFrame('chat_done', payload));
  useAppEvents('chat_message', (payload) => adapter.handleFrame('chat_message', payload));

  // The adapter owns no sockets or timers, so it is not disposed on unmount: React StrictMode would
  // otherwise leave a remounted panel with a dead adapter. The panel's controller is disposed by the UI.
  return (
    <DraftCanvasPanel
      adapter={adapter}
      active={info.active}
      openHint={OPEN_HINT}
      {...(theme.mode === 'dark' ? { cssVariables: DARK_VARIABLES } : {})}
    />
  );
}

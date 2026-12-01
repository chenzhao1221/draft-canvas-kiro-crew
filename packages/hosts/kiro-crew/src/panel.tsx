import { useCallback, useMemo, useRef, type ReactElement } from 'react';
import { useAppApi, useAppEvents, useAppInfo, useChatLauncher, useTheme } from '@kirocrew/app-sdk';
import { DARK_THEME_VARIABLES, DraftCanvasPanel } from '@draft-canvas/ui';
import { KiroCrewAdapter } from './adapter';
import type { CrewBindings } from './bindings';
import { OPEN_HINT, OPEN_HINTS, readStoredLocale, writeStoredLocale } from './locale';
import {
  readStoredDismissedBanners,
  readStoredTextStyle,
  readStoredSound,
  readStoredTheme,
  writeStoredDismissedBanners,
  writeStoredSound,
  writeStoredTextStyle,
  writeStoredTheme,
} from './textStyle';
import { chatEventsGranted } from './grants';
import { diag, diagText } from './diag';

/** Safety net: re-read the chat every 5 s while the tab is visible, in case a push was lost or early. */
const REFRESH_INTERVAL_MS = 5_000;

export { OPEN_HINT };

/** Dark palette of the panel design; the light one is the UI package's default. */
const DARK_VARIABLES: Record<string, string> = DARK_THEME_VARIABLES;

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

  // Language: the user's stored toggle choice is read once; the panel resolves the rest (see locale.ts).
  const storedLocale = useMemo(() => readStoredLocale(), []);
  const storedTextStyle = useMemo(() => readStoredTextStyle(), []);
  const storedTheme = useMemo(() => readStoredTheme(), []);
  const storedSound = useMemo(() => readStoredSound(), []);
  const storedDismissedBanners = useMemo(() => readStoredDismissedBanners(), []);

  // The three frames the adapter turns into HostEvents. The hooks unsubscribe on cleanup.
  useAppEvents('chat_chunk', (payload) => adapter.handleFrame('chat_chunk', payload));
  useAppEvents('chat_done', (payload) => {
    diag('received chat_done from Crew');
    adapter.handleFrame('chat_done', payload);
  });
  useAppEvents('chat_message', (payload) => {
    diag('received chat_message from Crew');
    adapter.handleFrame('chat_message', payload);
  });

  const lastActive = useRef<boolean | undefined>(undefined);
  if (lastActive.current !== info.active) {
    lastActive.current = info.active;
    diag(`tab active=${String(info.active)}`);
  }
  const diagnostics = useCallback(
    () =>
      diagText(
        `Draft Canvas ${info.version ?? '?'} on Kiro Crew ${info.hostVersion ?? '?'}; events=${JSON.stringify(info.permissions?.events ?? null)}`,
      ),
    [info.version, info.hostVersion, info.permissions?.events],
  );

  // The adapter owns no sockets or timers, so it is not disposed on unmount: React StrictMode would
  // otherwise leave a remounted panel with a dead adapter. The panel's controller is disposed by the UI.
  return (
    <DraftCanvasPanel
      adapter={adapter}
      active={info.active}
      openHint={OPEN_HINTS}
      storedLocale={storedLocale}
      onLocaleChange={writeStoredLocale}
      storedTextStyle={storedTextStyle}
      onTextStyleChange={writeStoredTextStyle}
      storedTheme={storedTheme}
      onThemeChange={writeStoredTheme}
      storedSound={storedSound}
      onSoundChange={writeStoredSound}
      liveUpdates={chatEventsGranted(info.permissions?.events)}
      refreshIntervalMs={REFRESH_INTERVAL_MS}
      storedDismissedBanners={storedDismissedBanners}
      onDismissedBannersChange={writeStoredDismissedBanners}
      diagnostics={diagnostics}
      {...(theme.mode === 'dark' ? { cssVariables: DARK_VARIABLES } : {})}
    />
  );
}

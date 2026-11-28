// Tab body of the Draft Canvas tab (design D§3.3, D§4.6, REQ-2.6). It is a module-scope function
// component: it gets host services only through slot props and the `draftCanvas` face from the slot
// `inject` callback, never through a Cordis `ctx`.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MutableRefObject, type ReactElement } from 'react';
import { DraftCanvasPanel } from '@draft-canvas/ui';
import { DshAdapter } from '../adapter';
import type { DshBindings, DshInputState } from '../bindings';
import { diag, diagText } from '../diag';
import { OPEN_HINTS, mapDshLocale } from '../locale';
import {
  readStoredDismissedBanners,
  readStoredLocale,
  readStoredTextStyle,
  writeStoredDismissedBanners,
  writeStoredLocale,
  writeStoredTextStyle,
} from '../prefs';
import { dshCssVariables } from '../theme';
import type { DraftCanvasFace } from './ops';

/** Props the slot `sidebar.right.pane.tab` gives the body (standard Session props, `useTabInfo`, and the injected face). */
export interface DraftCanvasTabBodyProps {
  sessionId: string;
  /** Slot hook: live information about this tab, including `tab.visible` (REQ-11.1). */
  useTabInfo: () => DshTabInfo;
  /** Selector hook over the Session's input state (DV-3). */
  useInput: <T>(selector: (state: DshInputState) => T) => T;
  inputActions: DshInputActions;
  /** The injected face of this Session (`faceFor` in `client/index.ts`). */
  draftCanvas: DraftCanvasFace;
}

interface InputBridgeProps {
  useInput: DraftCanvasTabBodyProps['useInput'];
  target: MutableRefObject<DshInputState | undefined>;
}

/**
 * Renders nothing. It keeps the latest input state in a ref, so each keystroke re-renders only this
 * child and the panel stays still (design D§4.6).
 */
export function InputBridge({ useInput, target }: InputBridgeProps): null {
  const state = useInput((s) => s);
  target.current = state;
  return null;
}

interface LatestProps {
  face: DraftCanvasFace;
  inputActions: DshInputActions;
}

/** Bindings that forward to the latest props, so the adapter, built once per Session, never holds a stale hook result. */
function buildBindings(
  sessionId: string,
  latest: MutableRefObject<LatestProps>,
  input: MutableRefObject<DshInputState | undefined>,
): DshBindings {
  return {
    sessionId,
    retain: (id) => latest.current.face.retain(id),
    prompt: (id, text) => latest.current.face.prompt(id, text),
    composer: {
      read: () => {
        const state = input.current;
        if (state === undefined) throw new Error('The chat input state is not available yet.');
        return state;
      },
      setDraft: (text) => latest.current.inputActions.setDraft(text),
      captureInsertion: () => latest.current.inputActions.captureInsertion(),
      insertText: (text, span) => latest.current.inputActions.insertText(text, span),
    },
    openPanel: () => latest.current.face.openPanel(),
    hostVersion: latest.current.face.hostVersion,
  };
}

interface Attached {
  sessionId: string;
  adapter: DshAdapter;
}

export function DraftCanvasTabBody(props: DraftCanvasTabBodyProps): ReactElement {
  const { sessionId, useTabInfo, useInput, inputActions, draftCanvas: face } = props;
  const info = useTabInfo();
  const visible = info.tab.visible;

  const latest = useRef<LatestProps>({ face, inputActions });
  latest.current = { face, inputActions };
  const inputState = useRef<DshInputState | undefined>(undefined);

  // One adapter per Session. The effect owns it: the cleanup disposes it, which releases the Session.
  const [attached, setAttached] = useState<Attached | null>(null);
  useEffect(() => {
    const adapter = new DshAdapter({ bindings: buildBindings(sessionId, latest, inputState) });
    setAttached({ sessionId, adapter });
    return () => {
      void adapter.dispose().catch(() => undefined);
    };
  }, [sessionId]);

  const dshLanguage = useSyncExternalStore(face.locale.subscribe, face.locale.get);
  const scheme = useSyncExternalStore(face.theme.subscribe, face.theme.get);
  const locale = mapDshLocale(dshLanguage);
  const cssVariables = useMemo(() => dshCssVariables(scheme), [scheme]);

  // Stored choices are read once, when the body mounts.
  const [storedLocale, setStoredLocale] = useState(readStoredLocale);
  const storedTextStyle = useMemo(() => readStoredTextStyle(), []);
  const storedDismissedBanners = useMemo(() => readStoredDismissedBanners(), []);

  const lastVisible = useRef<boolean | undefined>(undefined);
  if (lastVisible.current !== visible) {
    lastVisible.current = visible;
    diag(`tab visible=${String(visible)}`);
  }

  const hostVersion = face.hostVersion;
  const diagnostics = useCallback(
    () => diagText(`Draft Canvas on DeepSeek Harness ${hostVersion}`),
    [hostVersion],
  );
  const starLabel = (storedLocale ?? locale) === 'zh-CN' ? '在 GitHub 点个 Star' : 'Star Draft Canvas on GitHub';

  return (
    <div style={{ ...cssVariables, height: '100%', width: '100%', minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      <InputBridge useInput={useInput} target={inputState} />
      {attached !== null && attached.sessionId === sessionId ? (
        <>
          <div style={{ flex: '1 1 0', minHeight: 0, overflow: 'hidden' }}>
            <DraftCanvasPanel
              key={sessionId}
              adapter={attached.adapter}
              active={visible}
              locale={locale}
              cssVariables={cssVariables}
              openHint={OPEN_HINTS}
              storedLocale={storedLocale}
              onLocaleChange={(next) => {
                setStoredLocale(next);
                writeStoredLocale(next);
              }}
              storedTextStyle={storedTextStyle}
              onTextStyleChange={writeStoredTextStyle}
              storedDismissedBanners={storedDismissedBanners}
              onDismissedBannersChange={writeStoredDismissedBanners}
              diagnostics={diagnostics}
            />
          </div>
          <div style={{ display: 'flex', flexShrink: 0, justifyContent: 'flex-end', background: 'var(--dc-bg)' }}>
            <a
              href="https://github.com/chenzhao1221/draft-canvas-kiro-crew"
              target="_blank"
              rel="noopener noreferrer"
              aria-label={starLabel}
              title={starLabel}
              style={{ color: 'var(--dc-muted)', padding: '4px 10px', fontSize: 12, textDecoration: 'none' }}
            >
              ☆ Star
            </a>
          </div>
        </>
      ) : null}
    </div>
  );
}

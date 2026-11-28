import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode, useSyncExternalStore, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DraftCanvasPanelProps } from '@draft-canvas/ui';
import type { DshAdapter } from '../src/adapter';
import { clearDiag } from '../src/diag';
import { OPEN_HINTS } from '../src/locale';
import { DISMISSED_BANNERS_PREF_KEY, LOCALE_PREF_KEY, TEXT_STYLE_PREF_KEY } from '../src/prefs';
import { dshCssVariables } from '../src/theme';
import { DraftCanvasTabBody, InputBridge, type DraftCanvasTabBodyProps } from '../src/client/body';
import { createFace } from '../src/client/ops';
import { createFakeCtx, type FakeCtxHandle } from './support/fake-ctx';

// The real panel needs CodeMirror. The body only has to hand it the right props, so a recorder stands in.
const recorded = vi.hoisted(() => ({ props: [] as unknown[] }));
vi.mock('@draft-canvas/ui', async (importOriginal) => {
  const original = await importOriginal<typeof import('@draft-canvas/ui')>();
  return {
    ...original,
    DraftCanvasPanel: (props: unknown): ReactElement => {
      recorded.props.push(props);
      return <div data-testid="panel" />;
    },
  };
});

function panelRenders(): DraftCanvasPanelProps[] {
  return recorded.props as DraftCanvasPanelProps[];
}
function lastPanel(): DraftCanvasPanelProps {
  const all = panelRenders();
  expect(all.length).toBeGreaterThan(0);
  return all[all.length - 1]!;
}

/** A tiny external store so `useInput` re-renders only the component that calls it. */
function createInputStore(initial: DshInputState) {
  let state = initial;
  const listeners = new Set<() => void>();
  const useInput: DraftCanvasTabBodyProps['useInput'] = (selector) =>
    selector(useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state));
  return {
    useInput,
    set(next: DshInputState) {
      state = next;
      for (const l of [...listeners]) l();
    },
  };
}

const PLAIN: DshInputState = { draft: 'typed', draftRev: 1, phase: 'plain', occurrences: [] };

interface Harness {
  fake: FakeCtxHandle;
  visible: { value: boolean };
  input: ReturnType<typeof createInputStore>;
  inputActions: { setDraft: ReturnType<typeof vi.fn>; captureInsertion: ReturnType<typeof vi.fn>; insertText: ReturnType<typeof vi.fn> };
  props(sessionId?: string): DraftCanvasTabBodyProps;
}

function makeHarness(): Harness {
  const fake = createFakeCtx();
  const visible = { value: true };
  const input = createInputStore(PLAIN);
  const inputActions = {
    setDraft: vi.fn(),
    captureInsertion: vi.fn(() => ({ start: 5, end: 5, draftRev: 1 })),
    insertText: vi.fn(() => true),
  };
  const faces = new Map<string, ReturnType<typeof createFace>>();
  return {
    fake,
    visible,
    input,
    inputActions,
    props(sessionId = 's1') {
      let face = faces.get(sessionId);
      if (face === undefined) {
        face = createFace(fake.ctx, sessionId);
        faces.set(sessionId, face);
      }
      return {
        sessionId,
        useTabInfo: () => ({ tab: { visible: visible.value, signal: new AbortController().signal, actions: { close: () => undefined } } }),
        useInput: input.useInput,
        inputActions,
        draftCanvas: face,
      };
    },
  };
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

/** Connects the adapter the body made, resolving the Session reference it retains. */
async function connect(fake: FakeCtxHandle, adapter: DshAdapter): Promise<void> {
  const connecting = adapter.connect();
  const reference = fake.references[fake.references.length - 1]!;
  reference.ready.resolve(reference.binding);
  await connecting;
}

beforeEach(() => {
  recorded.props.length = 0;
  window.localStorage.clear();
  clearDiag();
});

afterEach(() => {
  cleanup();
});

describe('DraftCanvasTabBody props', () => {
  it('links to the project from the panel corner', () => {
    render(<DraftCanvasTabBody {...makeHarness().props()} />);
    const link = screen.getByRole('link', { name: /star draft canvas/i });
    expect(link.getAttribute('href')).toBe('https://github.com/chenzhao1221/draft-canvas-kiro-crew');
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('passes the panel its adapter, visibility, language, theme variables, open hint and diagnostics', () => {
    const h = makeHarness();
    render(<DraftCanvasTabBody {...h.props()} />);

    const panel = lastPanel();
    expect(screen.getByTestId('panel')).toBeDefined();
    expect(panel.adapter.info.id).toBe('dsh');
    expect(panel.active).toBe(true);
    expect(panel.locale).toBe('en');
    expect(panel.cssVariables).toEqual(dshCssVariables('light'));
    expect(panel.openHint).toBe(OPEN_HINTS);
    expect(panel.diagnostics?.()).toContain('0.2.2-rc.5');
  });

  it('maps the DSH language: zh to zh-CN, any other language to en, and follows changes', async () => {
    const h = makeHarness();
    h.fake.setLanguage('zh');
    render(<DraftCanvasTabBody {...h.props()} />);
    expect(lastPanel().locale).toBe('zh-CN');

    await act(async () => h.fake.setLanguage('ja'));
    expect(lastPanel().locale).toBe('en');
  });

  it('follows the colour scheme through theme/change', async () => {
    const h = makeHarness();
    render(<DraftCanvasTabBody {...h.props()} />);
    expect(lastPanel().cssVariables).toEqual(dshCssVariables('light'));

    await act(async () => h.fake.setScheme('dark'));
    expect(lastPanel().cssVariables).toEqual(dshCssVariables('dark'));
  });

  it('passes active from the tab visibility', () => {
    const h = makeHarness();
    h.visible.value = false;
    const { rerender } = render(<DraftCanvasTabBody {...h.props()} />);
    expect(lastPanel().active).toBe(false);

    h.visible.value = true;
    rerender(<DraftCanvasTabBody {...h.props()} />);
    expect(lastPanel().active).toBe(true);
  });

  it('reads stored preferences once and wires the persistence callbacks', () => {
    window.localStorage.setItem(LOCALE_PREF_KEY, 'zh-CN');
    window.localStorage.setItem(TEXT_STYLE_PREF_KEY, '{"fontSize":18}');
    window.localStorage.setItem(DISMISSED_BANNERS_PREF_KEY, '["fidelity"]');
    const h = makeHarness();
    render(<DraftCanvasTabBody {...h.props()} />);

    const panel = lastPanel();
    expect(panel.storedLocale).toBe('zh-CN');
    expect(panel.storedTextStyle).toBe('{"fontSize":18}');
    expect(panel.storedDismissedBanners).toBe('["fidelity"]');

    panel.onLocaleChange?.('en');
    panel.onDismissedBannersChange?.('["window"]');
    expect(window.localStorage.getItem(LOCALE_PREF_KEY)).toBe('en');
    expect(window.localStorage.getItem(DISMISSED_BANNERS_PREF_KEY)).toBe('["window"]');
  });

  it('reports the host as able to open the tab and append to the chat input', () => {
    const h = makeHarness();
    render(<DraftCanvasTabBody {...h.props()} />);
    const { capabilities } = lastPanel().adapter;
    expect(capabilities.canAppendToComposer).toBe(true);
    expect(capabilities.canAutoOpenPanel).toBe(true);
    expect(capabilities.canSendNow).toBe(true);
  });
});

describe('adapter lifetime', () => {
  it('keeps one adapter while the sessionId stays and makes a new one when it changes', async () => {
    const h = makeHarness();
    const { rerender } = render(<DraftCanvasTabBody {...h.props('s1')} />);
    const first = lastPanel().adapter as DshAdapter;

    rerender(<DraftCanvasTabBody {...h.props('s1')} />);
    expect(lastPanel().adapter).toBe(first);

    rerender(<DraftCanvasTabBody {...h.props('s2')} />);
    await flush();
    const second = lastPanel().adapter as DshAdapter;
    expect(second).not.toBe(first);
    await connect(h.fake, second);
    expect(h.fake.references[h.fake.references.length - 1]!.target).toBe('s2');
    await expect(second.getActiveSession()).resolves.toMatchObject({ sessionId: 's2' });
  });

  it('never gives the panel the old adapter once the sessionId has changed', async () => {
    const h = makeHarness();
    const { rerender } = render(<DraftCanvasTabBody {...h.props('s1')} />);
    const first = lastPanel().adapter;
    const seen = panelRenders().length;

    rerender(<DraftCanvasTabBody {...h.props('s2')} />);
    await flush();

    // The render with the new sessionId and the old adapter must not reach the panel.
    const afterChange = panelRenders().slice(seen);
    expect(afterChange.length).toBeGreaterThan(0);
    expect(afterChange.every((p) => p.adapter !== first)).toBe(true);
  });

  it('releases the retained Session once when the body unmounts', async () => {
    const h = makeHarness();
    const { unmount } = render(<DraftCanvasTabBody {...h.props()} />);
    await connect(h.fake, lastPanel().adapter as DshAdapter);
    expect(h.fake.references).toHaveLength(1);
    expect(h.fake.references[0]!.releases).toBe(0);

    unmount();
    await flush();
    expect(h.fake.references[0]!.releases).toBe(1);
  });

  it('releases the old Session when the sessionId changes', async () => {
    const h = makeHarness();
    const { rerender } = render(<DraftCanvasTabBody {...h.props('s1')} />);
    await connect(h.fake, lastPanel().adapter as DshAdapter);

    rerender(<DraftCanvasTabBody {...h.props('s2')} />);
    await flush();
    expect(h.fake.references[0]!.target).toBe('s1');
    expect(h.fake.references[0]!.releases).toBe(1);
  });

  it('survives StrictMode double effects: the panel ends up with a live adapter and released ones leave nothing held', async () => {
    const h = makeHarness();
    const { unmount } = render(
      <StrictMode>
        <DraftCanvasTabBody {...h.props()} />
      </StrictMode>,
    );
    const adapter = lastPanel().adapter as DshAdapter;
    await connect(h.fake, adapter);
    expect(h.fake.references).toHaveLength(1);

    unmount();
    await flush();
    expect(h.fake.references.every((r) => r.releases === 1)).toBe(true);
  });
});

describe('chat input bridge', () => {
  it('appends the staged text to the latest draft, not the draft at mount', async () => {
    const h = makeHarness();
    render(<DraftCanvasTabBody {...h.props()} />);
    const adapter = lastPanel().adapter as DshAdapter;
    await connect(h.fake, adapter);
    await act(async () => h.input.set({ ...PLAIN, draft: 'typed later', draftRev: 4 }));
    const result = await adapter.injectNextTurn('s1', 'FENCE');

    expect(h.inputActions.setDraft).toHaveBeenCalledWith('typed later\n\nFENCE');
    expect(result).toMatchObject({ ok: true, requiresUserSend: true, fidelity: 'persisted' });
  });

  it('does not re-render the panel when the draft changes', async () => {
    const h = makeHarness();
    render(<DraftCanvasTabBody {...h.props()} />);
    const before = panelRenders().length;

    await act(async () => h.input.set({ ...PLAIN, draft: 'a', draftRev: 2 }));
    await act(async () => h.input.set({ ...PLAIN, draft: 'ab', draftRev: 3 }));

    expect(panelRenders().length).toBe(before);
  });

  it('inserts at the caret when the draft holds reference chips', async () => {
    const h = makeHarness();
    render(<DraftCanvasTabBody {...h.props()} />);
    const adapter = lastPanel().adapter as DshAdapter;
    await connect(h.fake, adapter);
    await act(async () => h.input.set({ ...PLAIN, occurrences: [{ chip: 1 }] }));
    await adapter.injectNextTurn('s1', 'FENCE');

    expect(h.inputActions.setDraft).not.toHaveBeenCalled();
    expect(h.inputActions.captureInsertion).toHaveBeenCalledTimes(1);
    expect(h.inputActions.insertText).toHaveBeenCalledWith('\n\nFENCE', { start: 5, end: 5, draftRev: 1 });
  });

  it('refuses while the chat input is busy', async () => {
    const h = makeHarness();
    render(<DraftCanvasTabBody {...h.props()} />);
    const adapter = lastPanel().adapter as DshAdapter;
    await connect(h.fake, adapter);
    await act(async () => h.input.set({ ...PLAIN, phase: 'sending' }));
    await expect(adapter.injectNextTurn('s1', 'FENCE')).rejects.toMatchObject({ code: 'host_error' });
    expect(h.inputActions.setDraft).not.toHaveBeenCalled();
  });

  it('uses the latest input actions after a re-render', async () => {
    const h = makeHarness();
    const { rerender } = render(<DraftCanvasTabBody {...h.props()} />);
    const adapter = lastPanel().adapter as DshAdapter;
    await connect(h.fake, adapter);
    const replacement = { ...h.inputActions, setDraft: vi.fn() };
    rerender(<DraftCanvasTabBody {...{ ...h.props(), inputActions: replacement }} />);
    await adapter.injectNextTurn('s1', 'FENCE');

    expect(replacement.setDraft).toHaveBeenCalledWith('typed\n\nFENCE');
    expect(h.inputActions.setDraft).not.toHaveBeenCalled();
  });

  it('InputBridge renders nothing and mirrors the latest state into the ref', async () => {
    const input = createInputStore(PLAIN);
    const target = { current: undefined as DshInputState | undefined };
    const { container } = render(<InputBridge useInput={input.useInput} target={target} />);

    expect(container.innerHTML).toBe('');
    expect(target.current).toEqual(PLAIN);

    const next = { ...PLAIN, draft: 'newer', draftRev: 9 };
    await act(async () => input.set(next));
    expect(target.current).toBe(next);
  });
});

describe('sending and opening', () => {
  it('sends through the retained Session in queue mode', async () => {
    const h = makeHarness();
    render(<DraftCanvasTabBody {...h.props()} />);
    const adapter = lastPanel().adapter as DshAdapter;
    await connect(h.fake, adapter);

    await expect(adapter.sendNow('s1', 'go')).resolves.toEqual({ ok: true });
    expect(h.fake.references[0]!.binding.promptCalls).toEqual([[[{ type: 'text', text: 'go' }], 'queue']]);
  });

  it('opens the tab of its Session from adapter.openPanel', async () => {
    const h = makeHarness();
    render(<DraftCanvasTabBody {...h.props('s3')} />);
    const adapter = lastPanel().adapter as DshAdapter;
    await connect(h.fake, adapter);

    await adapter.openPanel?.();
    expect(h.fake.openTabCalls).toEqual([{ sessionId: 's3', kind: 'draft-canvas', options: { revealIfOpened: true } }]);
  });
});

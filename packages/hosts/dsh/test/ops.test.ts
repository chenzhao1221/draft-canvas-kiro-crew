import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDiag, diagText } from '../src/diag';
import { DRAFT_CANVAS_COPY } from '../src/locale';
import {
  TAB_KIND,
  bindOwnCopy,
  createFace,
  createLocaleFace,
  createSessionWindow,
  createThemeFace,
  safeOpen,
} from '../src/client/ops';
import { createFakeCtx, windowWithAssistant } from './support/fake-ctx';

beforeEach(() => {
  clearDiag();
});

describe('session window', () => {
  it('retains with the draftCanvas source and releases exactly once', () => {
    const fake = createFakeCtx();
    const win = createSessionWindow(fake.ctx, 's1');

    expect(fake.references).toHaveLength(1);
    expect(fake.references[0]!.target).toBe('s1');
    expect(fake.references[0]!.options).toEqual({ source: 'draftCanvas' });

    win.release();
    win.release();
    expect(fake.references[0]!.releases).toBe(1);
  });

  it('resolves ready with the binding and then reads, subscribes and pages through it', async () => {
    const fake = createFakeCtx();
    const win = createSessionWindow(fake.ctx, 's1');
    const reference = fake.references[0]!;

    expect(() => win.read()).toThrow('not ready');
    expect(() => win.subscribe(() => undefined)).toThrow('not ready');

    reference.ready.resolve(reference.binding);
    await win.ready();

    expect(win.read()).toEqual({ entries: [], hasMore: false, revision: 1, change: { kind: 'replace', entries: [] } });

    const onChange = vi.fn();
    const unsubscribe = win.subscribe(onChange);
    reference.binding.setWindow(windowWithAssistant('hello'));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(win.read().entries).toHaveLength(1);
    expect(win.read().revision).toBe(2);

    unsubscribe();
    expect(reference.binding.listenerCount()).toBe(0);

    await win.loadOlder();
    expect(reference.binding.loadOlderCalls).toBe(1);
  });

  it('rejects ready with the original error and leaves no unhandled rejection', async () => {
    const fake = createFakeCtx();
    const win = createSessionWindow(fake.ctx, 's1');
    const failure = { code: 'remote-access/denied', message: 'no' };
    fake.references[0]!.ready.reject(failure);

    await expect(win.ready()).rejects.toBe(failure);
    win.release();
    expect(fake.references[0]!.releases).toBe(1);
  });
});

describe('prompt', () => {
  it('sends one text part in queue mode and nothing else', async () => {
    const fake = createFakeCtx();
    const face = createFace(fake.ctx, 's1');
    const win = face.retain('s1');
    const reference = fake.references[0]!;
    reference.ready.resolve(reference.binding);
    await win.ready();

    const result = await face.prompt('s1', 'edited text');

    expect(result).toEqual({ ok: true, value: { accepted: true } });
    expect(reference.binding.promptCalls).toEqual([[[{ type: 'text', text: 'edited text' }], 'queue']]);
  });

  it('returns a failure result as a value', async () => {
    const fake = createFakeCtx();
    const face = createFace(fake.ctx, 's1');
    const win = face.retain('s1');
    const reference = fake.references[0]!;
    reference.binding.promptResult = { ok: false, error: { code: 'session/agent-busy', message: 'busy' } };
    reference.ready.resolve(reference.binding);
    await win.ready();

    await expect(face.prompt('s1', 'x')).resolves.toEqual({
      ok: false,
      error: { code: 'session/agent-busy', message: 'busy' },
    });
  });

  it('rejects when the Session is not retained, or after it was released', async () => {
    const fake = createFakeCtx();
    const face = createFace(fake.ctx, 's1');
    await expect(face.prompt('s1', 'x')).rejects.toThrow('not retained');

    const win = face.retain('s1');
    const reference = fake.references[0]!;
    reference.ready.resolve(reference.binding);
    await win.ready();
    win.release();
    await expect(face.prompt('s1', 'x')).rejects.toThrow('not retained');
    expect(reference.binding.promptCalls).toHaveLength(0);
  });

  it('does not register a Session that was released before it became ready', async () => {
    const fake = createFakeCtx();
    const face = createFace(fake.ctx, 's1');
    const win = face.retain('s1');
    win.release();
    const reference = fake.references[0]!;
    reference.ready.resolve(reference.binding);
    await win.ready();

    await expect(face.prompt('s1', 'x')).rejects.toThrow('not retained');
  });

  it('keeps a newer retain of the same Session when an older window is released', async () => {
    const fake = createFakeCtx();
    const face = createFace(fake.ctx, 's1');
    const first = face.retain('s1');
    fake.references[0]!.ready.resolve(fake.references[0]!.binding);
    await first.ready();
    first.release();

    const second = face.retain('s1');
    fake.references[1]!.ready.resolve(fake.references[1]!.binding);
    await second.ready();

    await face.prompt('s1', 'x');
    expect(fake.references[0]!.binding.promptCalls).toHaveLength(0);
    expect(fake.references[1]!.binding.promptCalls).toHaveLength(1);
  });
});

describe('theme face', () => {
  it('reads the colour scheme and notifies on theme/change until unsubscribed', () => {
    const fake = createFakeCtx();
    const theme = createThemeFace(fake.ctx);
    const onChange = vi.fn();

    expect(theme.get()).toBe('light');
    const unsubscribe = theme.subscribe(onChange);
    expect(fake.themeListenerCount()).toBe(1);

    fake.setScheme('dark');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(theme.get()).toBe('dark');

    unsubscribe();
    expect(fake.themeListenerCount()).toBe(0);
    fake.setScheme('light');
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe('locale face', () => {
  it('reads the active language id and notifies on change until unsubscribed', () => {
    const fake = createFakeCtx();
    const locale = createLocaleFace(fake.ctx);
    const onChange = vi.fn();

    expect(locale.get()).toBe('en');
    const unsubscribe = locale.subscribe(onChange);
    expect(fake.localeListenerCount()).toBe(1);

    fake.setLanguage('zh');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(locale.get()).toBe('zh');

    unsubscribe();
    expect(fake.localeListenerCount()).toBe(0);
  });
});

describe('safeOpen', () => {
  it('opens the tab of the named Session and reveals an open one', () => {
    const fake = createFakeCtx();
    safeOpen(fake.ctx, 's7');
    expect(fake.openTabCalls).toEqual([{ sessionId: 's7', kind: TAB_KIND, options: { revealIfOpened: true } }]);
  });

  it('swallows a failure from openTabIn and records it without any message text', () => {
    const fake = createFakeCtx();
    fake.failOpenTab(new Error('secret draft text'));

    expect(() => safeOpen(fake.ctx, 's7')).not.toThrow();

    const log = diagText('header');
    expect(log).toContain('openTabIn: threw');
    expect(log).not.toContain('secret draft text');
  });

  it('is what the face uses for openPanel', () => {
    const fake = createFakeCtx();
    createFace(fake.ctx, 's9').openPanel();
    expect(fake.openTabCalls).toEqual([{ sessionId: 's9', kind: TAB_KIND, options: { revealIfOpened: true } }]);
  });
});

describe('own copy', () => {
  it('registers en and zh under draftCanvas and returns the bound translate function', () => {
    const fake = createFakeCtx();
    const t = bindOwnCopy(fake.ctx);

    expect(fake.localeRegistrations.map((r) => [r.ns, r.locale])).toEqual([
      ['draftCanvas', 'en'],
      ['draftCanvas', 'zh'],
    ]);
    expect(fake.localeRegistrations[0]!.dict).toEqual(DRAFT_CANVAS_COPY.en);
    expect(fake.localeRegistrations[1]!.dict).toEqual(DRAFT_CANVAS_COPY.zh);
    expect(t('tab.title')).toBe('Draft Canvas');

    fake.setLanguage('zh');
    expect(t('guide.title')).toBe(DRAFT_CANVAS_COPY.zh['guide.title']);
  });

  it('removes both registrations when the effect is disposed', () => {
    const fake = createFakeCtx();
    bindOwnCopy(fake.ctx);
    fake.disposeEffects();
    expect(fake.localeRegistrationDisposals).toEqual(['draftCanvas:en', 'draftCanvas:zh']);
  });
});

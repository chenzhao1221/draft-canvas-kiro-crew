import { beforeEach, describe, expect, it } from 'vitest';
import { clearDiag } from '../src/diag';
import { DRAFT_CANVAS_COPY } from '../src/locale';
import { DraftCanvasTabBody } from '../src/client/body';
import { DraftCanvasHeaderButton } from '../src/client/header-action';
import { apply, inject } from '../src/client/index';
import type { DraftCanvasFace } from '../src/client/ops';
import { createFakeCtx, type FakeCtxHandle, type FakeRegistration } from './support/fake-ctx';

beforeEach(() => {
  clearDiag();
});

function applied(): FakeCtxHandle {
  const fake = createFakeCtx();
  apply(fake.ctx);
  return fake;
}

function registrationFor(fake: FakeCtxHandle, name: string): FakeRegistration {
  const found = fake.slotRegistrations.find((r) => r.options.name === name);
  expect(found, `registration for ${name}`).toBeDefined();
  return found!;
}

type BodyInject = (sessionId: string) => { draftCanvas: DraftCanvasFace };
type HeaderInject = (sessionId: string) => { open: () => void; label: string };

describe('Client face inject list', () => {
  it('names the Cordis services the face uses', () => {
    expect(inject).toEqual(['slots', 'locale', 'theme', 'sessions', 'sidebarRight', 'sidebarRightTabs']);
  });
});

describe('apply', () => {
  it('registers its own copy, the tab type, the body and the header action, each inside a labelled ctx.effect', () => {
    const fake = applied();
    expect(fake.effectLabels).toEqual([
      'draft-canvas copy',
      'draft-canvas faces',
      'draft-canvas tab type',
      'draft-canvas body',
      'draft-canvas header action',
    ]);
  });

  it('registers the strings for en and zh under the draftCanvas namespace', () => {
    const fake = applied();
    expect(fake.localeRegistrations).toEqual([
      { ns: 'draftCanvas', locale: 'en', dict: DRAFT_CANVAS_COPY.en },
      { ns: 'draftCanvas', locale: 'zh', dict: DRAFT_CANVAS_COPY.zh },
    ]);
  });

  it('registers one tab type: package-name id, draft-canvas kind, kept mounted, no patterns', () => {
    const fake = applied();
    expect(fake.tabDefinitions).toHaveLength(1);
    const definition = fake.tabDefinitions[0]!;

    expect(definition.id).toBe('@draft-canvas/host-dsh');
    expect(definition.kind).toBe('draft-canvas');
    expect(definition.keepMounted).toBe(true);
    expect('patterns' in definition).toBe(false);
    expect(definition.title('anything')).toBe('Draft Canvas');
  });

  it('gives the tab type one guide entry (an array item) with localized text', () => {
    const fake = applied();
    const { guide } = fake.tabDefinitions[0]!;

    expect(Array.isArray(guide)).toBe(true);
    expect(guide).toHaveLength(1);
    const entry = guide![0]!;
    expect(entry.id).toBe('open');
    expect(typeof entry.order).toBe('number');
    expect(entry.title()).toBe(DRAFT_CANVAS_COPY.en['guide.title']);
    expect(entry.description?.()).toBe(DRAFT_CANVAS_COPY.en['guide.description']);

    fake.setLanguage('zh');
    expect(entry.title()).toBe(DRAFT_CANVAS_COPY.zh['guide.title']);
  });

  it('injects the body into sidebar.right.pane.tab under the tab id with the module-scope body component', () => {
    const fake = applied();
    expect(fake.slotInjects).toEqual(['sidebar.right.pane.tab', 'conversation.session.header.actions']);

    const body = registrationFor(fake, 'sidebar.right.pane.tab');
    expect(body.options.key).toBe('@draft-canvas/host-dsh');
    expect(body.component).toBe(DraftCanvasTabBody);
  });

  it('injects the header button into conversation.session.header.actions with the module-scope component', () => {
    const fake = applied();
    const header = registrationFor(fake, 'conversation.session.header.actions');
    expect(header.options.id).toBe('draft-canvas');
    expect(header.component).toBe(DraftCanvasHeaderButton);
  });

  it('does not use the slots or services it must avoid (REQ-2.5)', () => {
    const fake = applied();
    const names = fake.slotRegistrations.map((r) => String(r.options.name));
    expect(names.some((n) => n.startsWith('conversation.view') || n.includes('renderer'))).toBe(false);
    expect(names).toEqual(['sidebar.right.pane.tab', 'conversation.session.header.actions']);
  });
});

describe('body injection', () => {
  it('caches one face per sessionId', () => {
    const fake = applied();
    const inject = registrationFor(fake, 'sidebar.right.pane.tab').options.inject as BodyInject;

    const a1 = inject('a');
    expect(inject('a')).toBe(a1);
    expect(inject('a').draftCanvas).toBe(a1.draftCanvas);
    expect(inject('b')).not.toBe(a1);
    expect(a1.draftCanvas.sessionId).toBe('a');
    expect(inject('b').draftCanvas.sessionId).toBe('b');
  });

  it('makes a face that retains the Session it was made for', () => {
    const fake = applied();
    const inject = registrationFor(fake, 'sidebar.right.pane.tab').options.inject as BodyInject;

    inject('a').draftCanvas.retain('a');
    expect(fake.references.map((r) => [r.target, r.options])).toEqual([['a', { source: 'draftCanvas' }]]);
  });

  it('forgets its faces when the plugin unloads', () => {
    const fake = applied();
    const inject = registrationFor(fake, 'sidebar.right.pane.tab').options.inject as BodyInject;
    const before = inject('a');

    fake.disposeEffects();
    expect(inject('a')).not.toBe(before);
  });
});

describe('header injection', () => {
  it('supplies the localized label and an open function', () => {
    const fake = applied();
    const inject = registrationFor(fake, 'conversation.session.header.actions').options.inject as HeaderInject;

    expect(inject('s1').label).toBe(DRAFT_CANVAS_COPY.en['header.button']);
    expect(typeof inject('s1').open).toBe('function');
  });

  it('opens the tab of the Session the button belongs to and reveals an open one', () => {
    const fake = applied();
    const inject = registrationFor(fake, 'conversation.session.header.actions').options.inject as HeaderInject;

    inject('s1').open();
    inject('s2').open();

    expect(fake.openTabCalls).toEqual([
      { sessionId: 's1', kind: 'draft-canvas', options: { revealIfOpened: true } },
      { sessionId: 's2', kind: 'draft-canvas', options: { revealIfOpened: true } },
    ]);
  });

  it('does not throw when DSH fails to open the tab', () => {
    const fake = applied();
    const inject = registrationFor(fake, 'conversation.session.header.actions').options.inject as HeaderInject;
    fake.failOpenTab(new Error('boom'));

    expect(() => inject('s1').open()).not.toThrow();
  });
});

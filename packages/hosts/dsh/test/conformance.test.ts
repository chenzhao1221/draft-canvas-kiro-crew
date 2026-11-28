import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DraftSessionController,
  applyChangelog,
  formatDraftFence,
  formatRewriteMessage,
  parseChangelogFences,
  toRewriteRequest,
  type DraftVersion,
  type HistoryCompleteness,
  type Message,
  type SearchReplaceBlock,
  type SessionSnapshot,
} from '@draft-canvas/core';
import { DshAdapter } from '../src/adapter';
import type { DshEntry } from '../src/bindings';
import { FakeBindings, settle } from './support/fake-bindings';

/**
 * Conformance through the DSH fold (T-32). The shared transcripts in `fixtures/conformance/` are turned into
 * DSH event windows, the real `DshAdapter` reads them through fake bindings, and core's
 * `DraftSessionController` must rebuild the versions the fixtures expect. The window shapes follow
 * `test/fixtures/windows.json`. No DSH is involved.
 */

// Plain paths: under jsdom the global URL is not the one that readFileSync accepts.
const FIXTURE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../fixtures/conformance');

function readJson<T>(relativePath: string): T {
  return JSON.parse(readFileSync(resolve(FIXTURE_ROOT, relativePath), 'utf8')) as T;
}

interface ExpectedVersion {
  n: number;
  sourceMessageId: string;
  fenceIndex: number;
  revHint?: string;
  title?: string;
  lang: string;
  body: string;
}

interface Transcript {
  name: string;
  sessionId: string;
  completeness: HistoryCompleteness;
  messages: Message[];
  expectedDraftOrder: string[];
  expectedVersions: { draftId: string; versions: ExpectedVersion[] }[];
  expectedUnclosed: string[];
}

interface ChangelogCase {
  name: string;
  id: string;
  baseVersion: number;
  base: string;
  working: string;
  expect: 'changelog' | 'no_changes' | 'marker_conflict';
  expectedBlocks?: SearchReplaceBlock[];
}

interface SelectionFixture {
  startLine: number;
  startOffset: number;
  endLine: number;
  endOffset: number;
}

interface RewriteCase {
  name: string;
  id: string;
  rev: number;
  body: string;
  selection: SelectionFixture;
  instruction: string;
  expectedSelection: string;
  expectedMessage?: string;
}

const TRANSCRIPTS = ['basic', 'edge-cases'].map((name) => readJson<Transcript>(`transcripts/${name}.json`));
const CHANGELOG_CASES = readJson<{ cases: ChangelogCase[] }>('changelogs.json').cases;
const REWRITE_CASES = readJson<{ cases: RewriteCase[] }>('rewrites.json').cases;

// ---------------------------------------------------------------- conversion

/** A transcript message as the DSH event that carries it. `seq` is 1-based and ascending. */
function toEntry(message: Message, seq: number): DshEntry {
  const time = Date.parse(message.createdAt);
  const content = [{ type: 'text', text: message.text }];
  if (message.role === 'assistant') {
    return { type: 'event', event: { type: 'assistant/message', seq, time, data: { message: { id: message.id, content } } } };
  }
  if (message.role === 'tool') {
    // DSH keeps tool payloads in their own events; the fold drops them.
    return { type: 'event', event: { type: 'tool/result', seq, time, data: { id: message.id, content } } };
  }
  // Injected context, notices and the like arrive as user/message events with another source kind.
  const kind = message.role === 'system' ? 'runtime-context' : 'user';
  return { type: 'event', event: { type: 'user/message', seq, time, data: { id: message.id, source: { kind }, content } } };
}

function toEntries(messages: readonly Message[]): DshEntry[] {
  return messages.map((m, i) => toEntry(m, i + 1));
}

// ------------------------------------------------------------------ helpers

function project(version: DraftVersion): ExpectedVersion {
  const out: ExpectedVersion = {
    n: version.n,
    sourceMessageId: version.sourceMessageId,
    fenceIndex: version.fenceIndex,
    lang: version.lang,
    body: version.body,
  };
  if (version.revHint !== undefined) out.revHint = version.revHint;
  if (version.title !== undefined) out.title = version.title;
  return out;
}

function expectVersions(snapshot: SessionSnapshot, t: Transcript): void {
  expect(snapshot.drafts.map((d) => d.draftId)).toEqual(t.expectedDraftOrder);
  for (const expected of t.expectedVersions) {
    const draft = snapshot.drafts.find((d) => d.draftId === expected.draftId);
    expect(draft?.versions.map(project)).toEqual(expected.versions);
  }
}

interface Running {
  controller: DraftSessionController;
  adapter: DshAdapter;
  bindings: FakeBindings;
}

async function start(bindings: FakeBindings): Promise<Running> {
  const adapter = new DshAdapter({ bindings });
  const controller = new DraftSessionController({ adapter, saveDebounceMs: 60_000 });
  await controller.start();
  await controller.flush();
  return { controller, adapter, bindings };
}

async function stop(run: Running): Promise<void> {
  await run.controller.dispose();
  await run.adapter.dispose();
}

/** A window that already holds `n` committed versions of `id`, the last with body `base`. */
function bindingsForBase(id: string, n: number, base: string): FakeBindings {
  const messages: Message[] = [];
  for (let v = 1; v <= n; v += 1) {
    const body = v === n ? base : `version ${String(v)} placeholder`;
    messages.push({
      id: `wire-${String(v)}`,
      sessionId: 's1',
      role: 'assistant',
      text: formatDraftFence({ id, body, rev: String(v) }),
      createdAt: '2026-01-01T00:00:00.000Z',
      complete: true,
    });
  }
  return new FakeBindings({ sessionId: 's1', entries: toEntries(messages), composer: {} });
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  window.localStorage.clear();
});

// -------------------------------------------------------------------- tests

describe('transcripts through the DSH fold', () => {
  for (const t of TRANSCRIPTS) {
    it(`getHistory returns the ids, roles and texts of "${t.name}"`, async () => {
      const bindings = new FakeBindings({ sessionId: t.sessionId, entries: toEntries(t.messages) });
      const adapter = new DshAdapter({ bindings });
      await adapter.connect();
      const history = await adapter.getHistory(t.sessionId);
      // Tool payloads are not messages in the DSH fold (REQ-3.6).
      const expected = t.messages.filter((m) => m.role !== 'tool');
      expect(history.messages.map((m) => [m.id, m.role, m.text, m.createdAt])).toEqual(
        expected.map((m) => [m.id, m.role, m.text, m.createdAt]),
      );
      expect(history.completeness).toBe(t.completeness);
      await adapter.dispose();
    });

    it(`rebuilds the expected versions of "${t.name}" from one window`, async () => {
      const run = await start(new FakeBindings({ sessionId: t.sessionId, entries: toEntries(t.messages) }));
      const snapshot = run.controller.getSnapshot();
      expect(snapshot.phase).toBe('ready');
      expect(snapshot.completeness).toBe(t.completeness);
      expectVersions(snapshot, t);
      expect(snapshot.notices.filter((n) => n.code === 'unclosed_draft').map((n) => n.draftId)).toEqual(
        t.expectedUnclosed,
      );
      await stop(run);
    });

    it(`rebuilds the same versions of "${t.name}" when the window is paged in two messages at a time`, async () => {
      const entries = toEntries(t.messages);
      const pageSize = 2;
      const newest = entries.slice(Math.max(0, entries.length - pageSize));
      const olderPages: DshEntry[][] = [];
      for (let end = entries.length - pageSize; end > 0; end -= pageSize) {
        olderPages.push(entries.slice(Math.max(0, end - pageSize), end));
      }
      const bindings = new FakeBindings({ sessionId: t.sessionId, entries: newest, olderPages });
      const run = await start(bindings);
      expect(bindings.loadOlderCalls).toBe(olderPages.length);
      expect(run.controller.getSnapshot().completeness).toBe('full');
      expectVersions(run.controller.getSnapshot(), t);
      await stop(run);
    });

    it(`builds the same versions of "${t.name}" from live window changes`, async () => {
      const bindings = new FakeBindings({ sessionId: t.sessionId });
      const run = await start(bindings);
      expect(run.controller.getSnapshot().drafts).toEqual([]);

      for (const [i, message] of t.messages.entries()) {
        const entry = toEntry(message, i + 1);
        if (message.role === 'assistant') bindings.settle(entry);
        else bindings.append(entry);
        await settle();
        await run.controller.flush();
      }
      expectVersions(run.controller.getSnapshot(), t);
      await stop(run);
    });
  }

  it('versions are the same whichever way the window was read', async () => {
    const t = TRANSCRIPTS[0] as Transcript;
    const rebuilt = await start(new FakeBindings({ sessionId: t.sessionId, entries: toEntries(t.messages) }));
    const live = new FakeBindings({ sessionId: t.sessionId });
    const liveRun = await start(live);
    for (const [i, message] of t.messages.entries()) {
      if (message.role === 'assistant') live.settle(toEntry(message, i + 1));
      else live.append(toEntry(message, i + 1));
      await settle();
    }
    await liveRun.controller.flush();
    const versionsOf = (s: SessionSnapshot) => s.drafts.map((d) => [d.draftId, d.versions.map(project)]);
    expect(versionsOf(liveRun.controller.getSnapshot())).toEqual(versionsOf(rebuilt.controller.getSnapshot()));
    await stop(rebuilt);
    await stop(liveRun);
  });

  it('a system-sourced user/message in the window creates no version and no message', async () => {
    const t = TRANSCRIPTS[0] as Transcript;
    const fenceInContext = formatDraftFence({ id: 'ghost', body: 'should not count' });
    const entries = toEntries(t.messages);
    entries.splice(1, 0, {
      type: 'event',
      event: {
        type: 'user/message',
        seq: 999,
        time: 1,
        data: { id: 'ctx', source: { kind: 'runtime-context' }, content: [{ type: 'text', text: fenceInContext }] },
      },
    });
    const run = await start(new FakeBindings({ sessionId: t.sessionId, entries }));
    expectVersions(run.controller.getSnapshot(), t);
    await stop(run);
  });
});

describe('changelogs staged through the composer', () => {
  for (const testCase of CHANGELOG_CASES) {
    it(`${testCase.name}`, async () => {
      const bindings = bindingsForBase(testCase.id, testCase.baseVersion, testCase.base);
      const run = await start(bindings);
      expect(run.controller.edit(testCase.id, testCase.working)).toBe(true);
      const result = await run.controller.stage();
      const composer = bindings.inputState.draft;

      if (testCase.expect === 'changelog') {
        expect(result.status).toBe('staged');
        expect(result.fidelity).toBe('persisted');
        expect(result.requiresUserSend).toBe(true);
        const parsed = parseChangelogFences(composer);
        expect(parsed).toHaveLength(1);
        expect(parsed[0]).toMatchObject({ id: testCase.id, from: testCase.baseVersion, to: testCase.baseVersion + 1 });
        expect(applyChangelog(testCase.base, parsed[0]?.blocks ?? [])).toBe(testCase.working.replace(/\r\n/g, '\n'));
        if (testCase.expectedBlocks !== undefined) expect(parsed[0]?.blocks).toEqual(testCase.expectedBlocks);
        expect(bindings.promptCalls).toEqual([]); // staging never sends
      } else if (testCase.expect === 'no_changes') {
        expect(result.status).toBe('nothing_to_stage');
        expect(composer).toBe('');
      } else {
        expect(result.status).toBe('blocked');
        expect(composer).toBe('');
      }
      await stop(run);
    });
  }
});

describe('rewrites sent through the queued prompt', () => {
  for (const testCase of REWRITE_CASES) {
    it(`${testCase.name}`, async () => {
      const built = toRewriteRequest({
        id: testCase.id,
        rev: testCase.rev,
        body: testCase.body,
        range: testCase.selection,
        instruction: testCase.instruction,
      });
      expect(built.ok).toBe(true);
      if (!built.ok) return;
      const message = formatRewriteMessage(built.request);
      if (testCase.expectedMessage !== undefined) expect(message).toBe(testCase.expectedMessage);

      const bindings = bindingsForBase(testCase.id, testCase.rev, testCase.body);
      let seq = 100;
      // DSH persists the queued prompt as a user/message; the adapter learns of it only from the window.
      bindings.onPrompt = (text) => bindings.append(toEntry({ id: `sent-${String(seq)}`, sessionId: 's1', role: 'user', text, createdAt: '2026-01-02T00:00:00.000Z', complete: true }, seq++));
      const run = await start(bindings);
      const result = await run.controller.sendRewrite({
        draftId: testCase.id,
        range: testCase.selection,
        instruction: testCase.instruction,
      });
      expect(result.status).toBe('sent');
      expect(bindings.promptCalls).toEqual([{ sessionId: 's1', text: message }]);

      const history = await run.adapter.getHistory('s1');
      const last = history.messages[history.messages.length - 1];
      expect(last?.role).toBe('user');
      expect(last?.text).toBe(message);
      await stop(run);
    });
  }
});

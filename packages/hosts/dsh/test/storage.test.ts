import { afterEach, describe, expect, it } from 'vitest';
import { HostAdapterError, type WorkingCopy } from '@draft-canvas/core';
import { LocalStorageWorkingCopies, sessionKeyPrefix, workingCopyKey, type KeyValueStorage } from '../src/storage';

// Adapted from packages/hosts/kiro-crew/test/storage.test.ts (REQ-8.1-8.3). Only the key prefix differs.

const COPY: WorkingCopy = {
  sessionId: 'session-1',
  draftId: 'd1',
  baseVersion: 2,
  baseHash: '0a1b2c3d',
  text: 'Edited text.',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

/** A minimal in-memory Web Storage, with switches that make a call throw. */
class MemoryStorage implements KeyValueStorage {
  readonly items = new Map<string, string>();
  failSet = false;
  failGet = false;
  failKey = false;

  get length(): number {
    return this.items.size;
  }

  key(index: number): string | null {
    if (this.failKey) throw new Error('key failed');
    return [...this.items.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    if (this.failGet) throw new Error('getItem failed');
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failSet) throw new Error('quota exceeded');
    this.items.set(key, value);
  }

  removeItem(key: string): void {
    this.items.delete(key);
  }
}

afterEach(() => {
  window.localStorage.clear();
});

describe('storage keys', () => {
  it('uses the DSH key format, with both ids encoded', () => {
    expect(workingCopyKey('session:1', 'draft/1')).toBe('draft-canvas:dsh:v1:wc:session%3A1:draft%2F1');
    expect(sessionKeyPrefix('session:1')).toBe('draft-canvas:dsh:v1:wc:session%3A1:');
  });

  it('keeps sessions with similar names apart', () => {
    expect(sessionKeyPrefix('a')).not.toBe(sessionKeyPrefix('a:b'));
    expect(workingCopyKey('a', 'd1')).not.toBe(workingCopyKey('a:b', 'd1'));
  });

  it('does not share keys with the Crew host', () => {
    expect(workingCopyKey('session-1', 'd1').startsWith('draft-canvas:v1:wc:')).toBe(false);
  });
});

describe('LocalStorageWorkingCopies', () => {
  it('performs no I/O in the constructor', () => {
    const store = new MemoryStorage();
    store.failGet = true;
    store.failKey = true;
    expect(() => new LocalStorageWorkingCopies(store)).not.toThrow();
  });

  it('saves and loads a working copy', async () => {
    const store = new MemoryStorage();
    const copies = new LocalStorageWorkingCopies(store);

    await copies.save(COPY);
    await expect(copies.load('session-1', 'd1')).resolves.toEqual(COPY);
    expect(store.items.get(workingCopyKey('session-1', 'd1'))).toBe(JSON.stringify(COPY));
  });

  it('returns null for a missing copy', async () => {
    const copies = new LocalStorageWorkingCopies(new MemoryStorage());
    await expect(copies.load('session-1', 'missing')).resolves.toBeNull();
  });

  it('removes a copy', async () => {
    const copies = new LocalStorageWorkingCopies(new MemoryStorage());
    await copies.save(COPY);
    await copies.remove('session-1', 'd1');
    await expect(copies.load('session-1', 'd1')).resolves.toBeNull();
  });

  it('isolates sessions and drafts', async () => {
    const copies = new LocalStorageWorkingCopies(new MemoryStorage());
    await copies.save(COPY);
    await copies.save({ ...COPY, sessionId: 'session-2' });
    await copies.save({ ...COPY, draftId: 'd2' });

    await copies.remove('session-1', 'd1');
    await expect(copies.load('session-2', 'd1')).resolves.toEqual({ ...COPY, sessionId: 'session-2' });
    await expect(copies.load('session-1', 'd2')).resolves.toEqual({ ...COPY, draftId: 'd2' });
  });

  it('preserves unknown fields on a round trip', async () => {
    const copies = new LocalStorageWorkingCopies(new MemoryStorage());
    const withExtra = { ...COPY, note: 'kept' } as WorkingCopy;
    await copies.save(withExtra);
    await expect(copies.load('session-1', 'd1')).resolves.toMatchObject({ note: 'kept' });
  });

  it('lists only the copies of one session and skips bad records', async () => {
    const store = new MemoryStorage();
    const copies = new LocalStorageWorkingCopies(store);
    await copies.save(COPY);
    await copies.save({ ...COPY, draftId: 'd2' });
    await copies.save({ ...COPY, sessionId: 'session-2' });
    store.items.set(workingCopyKey('session-1', 'bad-json'), '{not json');
    store.items.set(workingCopyKey('session-1', 'bad-shape'), JSON.stringify({ hello: 'world' }));
    store.items.set('draft-canvas:dsh:v1:wc:unrelated', JSON.stringify(COPY));

    const listed = await copies.list('session-1');
    expect(listed.map((copy) => copy.draftId).sort()).toEqual(['d1', 'd2']);
  });

  it('treats a corrupt record as missing on load', async () => {
    const store = new MemoryStorage();
    const copies = new LocalStorageWorkingCopies(store);
    store.items.set(workingCopyKey('session-1', 'd1'), 'not json');
    await expect(copies.load('session-1', 'd1')).resolves.toBeNull();

    store.items.set(workingCopyKey('session-1', 'd1'), JSON.stringify({ ...COPY, baseVersion: 'two' }));
    await expect(copies.load('session-1', 'd1')).resolves.toBeNull();
  });

  it('reports a write failure as host_error', async () => {
    const store = new MemoryStorage();
    store.failSet = true;
    const copies = new LocalStorageWorkingCopies(store);

    await expect(copies.save(COPY)).rejects.toMatchObject({ name: 'HostAdapterError', code: 'host_error' });
    await expect(copies.save(COPY)).rejects.toBeInstanceOf(HostAdapterError);
  });

  it('reports a read failure as host_error', async () => {
    const store = new MemoryStorage();
    const copies = new LocalStorageWorkingCopies(store);
    await copies.save(COPY);
    store.failGet = true;
    await expect(copies.load('session-1', 'd1')).rejects.toMatchObject({ code: 'host_error' });
    await expect(copies.list('session-1')).rejects.toMatchObject({ code: 'host_error' });
  });

  it('uses window.localStorage by default', async () => {
    const copies = new LocalStorageWorkingCopies();
    await copies.save(COPY);
    expect(window.localStorage.getItem(workingCopyKey('session-1', 'd1'))).toBe(JSON.stringify(COPY));
    await expect(copies.load('session-1', 'd1')).resolves.toEqual(COPY);
  });
});

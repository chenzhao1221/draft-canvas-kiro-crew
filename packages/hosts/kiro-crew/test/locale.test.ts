import { afterEach, describe, expect, it } from 'vitest';
import {
  LOCALE_STORAGE_KEY,
  OPEN_HINT,
  OPEN_HINTS,
  openHintFor,
  readStoredLocale,
  writeStoredLocale,
  type LocaleStorage,
} from '../src/locale';

afterEach(() => {
  window.localStorage.clear();
});

class MemoryStorage implements LocaleStorage {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

describe('stored language choice', () => {
  it('uses the documented key', () => {
    expect(LOCALE_STORAGE_KEY).toBe('draft-canvas:v1:locale');
  });

  it('is null when nothing is stored', () => {
    expect(readStoredLocale()).toBeNull();
  });

  it('saves to and reads from the panel tab localStorage', () => {
    writeStoredLocale('zh-CN');
    expect(window.localStorage.getItem('draft-canvas:v1:locale')).toBe('zh-CN');
    expect(readStoredLocale()).toBe('zh-CN');
    writeStoredLocale('en');
    expect(window.localStorage.getItem('draft-canvas:v1:locale')).toBe('en');
    expect(readStoredLocale()).toBe('en');
  });

  it('ignores a stored value that is not a known language', () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'fr');
    expect(readStoredLocale()).toBeNull();
    window.localStorage.setItem(LOCALE_STORAGE_KEY, '');
    expect(readStoredLocale()).toBeNull();
  });

  it('works on an injected storage', () => {
    const storage = new MemoryStorage();
    writeStoredLocale('zh-CN', storage);
    expect(storage.items.get(LOCALE_STORAGE_KEY)).toBe('zh-CN');
    expect(readStoredLocale(storage)).toBe('zh-CN');
  });

  it('treats unavailable or failing storage as "no choice" and does not throw', () => {
    expect(readStoredLocale(null)).toBeNull();
    expect(() => writeStoredLocale('en', null)).not.toThrow();
    const failing: LocaleStorage = {
      getItem() {
        throw new Error('denied');
      },
      setItem() {
        throw new Error('quota');
      },
    };
    expect(readStoredLocale(failing)).toBeNull();
    expect(() => writeStoredLocale('zh-CN', failing)).not.toThrow();
  });
});

describe('open hint', () => {
  it('keeps the English hint and translates it for zh-CN', () => {
    expect(OPEN_HINT).toBe('Open Draft Canvas from the chat side-panel + menu.');
    expect(openHintFor('en')).toBe(OPEN_HINT);
    expect(openHintFor('zh-CN')).toContain('+ 菜单');
    expect(OPEN_HINTS).toEqual({ en: OPEN_HINT, 'zh-CN': openHintFor('zh-CN') });
  });
});

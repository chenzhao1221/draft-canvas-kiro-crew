import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_TEXT_STYLE, parseTextStyle, serializeTextStyle } from '@draft-canvas/ui';
import {
  DISMISSED_BANNERS_PREF_KEY,
  LOCALE_PREF_KEY,
  TEXT_STYLE_PREF_KEY,
  readStoredDismissedBanners,
  readStoredLocale,
  readStoredTextStyle,
  writeStoredDismissedBanners,
  writeStoredLocale,
  writeStoredTextStyle,
  type PrefStorage,
} from '../src/prefs';

afterEach(() => {
  window.localStorage.clear();
});

class MemoryStorage implements PrefStorage {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

const FAILING: PrefStorage = {
  getItem() {
    throw new Error('denied');
  },
  setItem() {
    throw new Error('quota');
  },
};

describe('preference keys', () => {
  it('live under the DSH prefix, apart from the Crew keys', () => {
    expect(LOCALE_PREF_KEY).toBe('draft-canvas:dsh:v1:locale');
    expect(TEXT_STYLE_PREF_KEY).toBe('draft-canvas:dsh:v1:text-style');
    expect(DISMISSED_BANNERS_PREF_KEY).toBe('draft-canvas:dsh:v1:dismissed-banners');
  });
});

describe('language preference', () => {
  it('is null when nothing is stored', () => {
    expect(readStoredLocale(new MemoryStorage())).toBeNull();
  });

  it('round-trips a known language', () => {
    const storage = new MemoryStorage();
    writeStoredLocale('zh-CN', storage);
    expect(storage.items.get(LOCALE_PREF_KEY)).toBe('zh-CN');
    expect(readStoredLocale(storage)).toBe('zh-CN');
  });

  it('ignores a stored value that is not a known language', () => {
    const storage = new MemoryStorage();
    storage.items.set(LOCALE_PREF_KEY, 'fr');
    expect(readStoredLocale(storage)).toBeNull();
  });
});

describe('text style preference', () => {
  it('stores the serialized style and returns it raw', () => {
    const storage = new MemoryStorage();
    expect(readStoredTextStyle(storage)).toBeNull();
    writeStoredTextStyle({ size: 18, font: 'song' }, storage);
    expect(storage.items.get(TEXT_STYLE_PREF_KEY)).toBe(serializeTextStyle({ size: 18, font: 'song' }));
    expect(parseTextStyle(readStoredTextStyle(storage))).toEqual({ size: 18, font: 'song' });
  });

  it('falls back to the default style through the UI parser when nothing is stored', () => {
    expect(parseTextStyle(readStoredTextStyle(new MemoryStorage()))).toEqual(DEFAULT_TEXT_STYLE);
  });
});

describe('dismissed banners preference', () => {
  it('round-trips the JSON array as written', () => {
    const storage = new MemoryStorage();
    expect(readStoredDismissedBanners(storage)).toBeNull();
    writeStoredDismissedBanners('["fidelity","window"]', storage);
    expect(readStoredDismissedBanners(storage)).toBe('["fidelity","window"]');
  });
});

describe('best-effort storage', () => {
  it('reads as "no choice" and never throws when storage fails', () => {
    expect(readStoredLocale(FAILING)).toBeNull();
    expect(readStoredTextStyle(FAILING)).toBeNull();
    expect(readStoredDismissedBanners(FAILING)).toBeNull();
  });

  it('never throws on write when storage fails or is missing', () => {
    expect(() => writeStoredLocale('en', FAILING)).not.toThrow();
    expect(() => writeStoredTextStyle(DEFAULT_TEXT_STYLE, FAILING)).not.toThrow();
    expect(() => writeStoredDismissedBanners('[]', FAILING)).not.toThrow();
    expect(() => writeStoredLocale('en', null)).not.toThrow();
    expect(readStoredLocale(null)).toBeNull();
  });

  it('uses window.localStorage by default', () => {
    writeStoredLocale('en');
    expect(window.localStorage.getItem(LOCALE_PREF_KEY)).toBe('en');
    expect(readStoredLocale()).toBe('en');
  });
});

import { describe, expect, it } from 'vitest';
import { parseTextStyle } from '@draft-canvas/ui';
import type { LocaleStorage } from '../src/locale';
import { TEXT_STYLE_STORAGE_KEY, readStoredTextStyle, writeStoredTextStyle } from '../src/textStyle';

class MemoryStorage implements LocaleStorage {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

describe('stored text style', () => {
  it('round-trips through storage', () => {
    const storage = new MemoryStorage();
    expect(readStoredTextStyle(storage)).toBeNull();
    writeStoredTextStyle({ size: 18, font: 'hei' }, storage);
    expect(storage.items.has(TEXT_STYLE_STORAGE_KEY)).toBe(true);
    expect(parseTextStyle(readStoredTextStyle(storage))).toEqual({ size: 18, font: 'hei' });
  });

  it('ignores a storage that throws', () => {
    const broken: LocaleStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(readStoredTextStyle(broken)).toBeNull();
    expect(() => writeStoredTextStyle({ size: 14, font: 'mono' }, broken)).not.toThrow();
  });
});

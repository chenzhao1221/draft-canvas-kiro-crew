import { describe, expect, it } from 'vitest';
import { DRAFT_CANVAS_COPY, OPEN_HINTS, mapDshLocale } from '../src/locale';

describe('mapDshLocale', () => {
  it('maps zh and every zh- tag to zh-CN', () => {
    expect(mapDshLocale('zh')).toBe('zh-CN');
    expect(mapDshLocale('zh-CN')).toBe('zh-CN');
    expect(mapDshLocale('zh-Hant')).toBe('zh-CN');
  });

  it('maps every other DSH language, and a missing id, to en', () => {
    for (const id of ['en', 'ja', 'es', 'fr', 'de', 'ru', 'pt', 'zhx', '']) {
      expect(mapDshLocale(id)).toBe('en');
    }
    expect(mapDshLocale(undefined)).toBe('en');
    expect(mapDshLocale(null)).toBe('en');
  });
});

describe('open hints', () => {
  it('has one hint per panel language, and both are non-empty', () => {
    expect(Object.keys(OPEN_HINTS).sort()).toEqual(['en', 'zh-CN']);
    expect(OPEN_HINTS.en).toContain('Draft Canvas button');
    expect(OPEN_HINTS['zh-CN']).toContain('Draft Canvas 按钮');
  });
});

describe('DRAFT_CANVAS_COPY', () => {
  it('has en and zh dictionaries with the same keys and no empty values', () => {
    expect(Object.keys(DRAFT_CANVAS_COPY.zh).sort()).toEqual(Object.keys(DRAFT_CANVAS_COPY.en).sort());
    expect(Object.keys(DRAFT_CANVAS_COPY.en).sort()).toEqual(
      ['guide.description', 'guide.title', 'header.button', 'tab.title'].sort(),
    );
    for (const dict of [DRAFT_CANVAS_COPY.en, DRAFT_CANVAS_COPY.zh]) {
      for (const value of Object.values(dict)) expect(value.trim()).not.toBe('');
    }
  });
});

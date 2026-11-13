import { afterEach, describe, expect, it, vi } from 'vitest';
import { OPEN_HINT, crewLocale, openHintFor } from '../src/locale';

afterEach(() => {
  vi.restoreAllMocks();
});

function setBrowserLanguages(language: string, languages: string[]): void {
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue(language);
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(languages);
}

describe('crewLocale', () => {
  it('is English by default', () => {
    setBrowserLanguages('en-US', ['en-US']);
    expect(crewLocale()).toBe('en');
  });

  it('follows a Simplified Chinese browser', () => {
    setBrowserLanguages('zh-CN', ['zh-CN', 'en']);
    expect(crewLocale()).toBe('zh-CN');
    setBrowserLanguages('zh-Hans', ['zh-Hans']);
    expect(crewLocale()).toBe('zh-CN');
  });

  it('stays English for Traditional Chinese and other languages', () => {
    setBrowserLanguages('zh-TW', ['zh-TW']);
    expect(crewLocale()).toBe('en');
    setBrowserLanguages('fr-FR', ['fr-FR']);
    expect(crewLocale()).toBe('en');
  });

  it('lets an explicit host language win', () => {
    setBrowserLanguages('en-US', ['en-US']);
    expect(crewLocale('zh-CN')).toBe('zh-CN');
  });
});

describe('open hint', () => {
  it('keeps the English hint and translates it for zh-CN', () => {
    expect(OPEN_HINT).toBe('Open Draft Canvas from the chat side-panel + menu.');
    expect(openHintFor('en')).toBe(OPEN_HINT);
    expect(openHintFor('zh-CN')).toContain('+ 菜单');
  });
});

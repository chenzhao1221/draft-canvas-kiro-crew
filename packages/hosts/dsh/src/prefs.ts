import { parseLocale, serializeTextStyle, type Locale, type TextStyle, type ThemePreset } from '@draft-canvas/ui';

/**
 * Panel preferences in the DSH Web origin's localStorage (REQ-8.4): the language toggle, the text
 * style, the theme, the sound switch and the dismissed banners. Same pattern as the Crew host's `locale.ts` and `textStyle.ts`, with
 * the `draft-canvas:dsh:v1:` prefix. Every access is best-effort: a failing store is ignored.
 */

/** The part of the Web Storage interface used here. */
export interface PrefStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const LOCALE_PREF_KEY = 'draft-canvas:dsh:v1:locale';
export const TEXT_STYLE_PREF_KEY = 'draft-canvas:dsh:v1:text-style';
export const DISMISSED_BANNERS_PREF_KEY = 'draft-canvas:dsh:v1:dismissed-banners';
export const THEME_PREF_KEY = 'draft-canvas:dsh:v1:theme';
export const SOUND_PREF_KEY = 'draft-canvas:dsh:v1:sound';

function defaultStorage(): PrefStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readRaw(key: string, storage: PrefStorage | null): string | null {
  if (storage === null) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeRaw(key: string, value: string, storage: PrefStorage | null): void {
  if (storage === null) return;
  try {
    storage.setItem(key, value);
  } catch {
    // The choice then lasts until the panel closes.
  }
}

/** The language the user chose with the panel toggle, or `null` when none is stored or storage fails. */
export function readStoredLocale(storage: PrefStorage | null = defaultStorage()): Locale | null {
  return parseLocale(readRaw(LOCALE_PREF_KEY, storage));
}

export function writeStoredLocale(locale: Locale, storage: PrefStorage | null = defaultStorage()): void {
  writeRaw(LOCALE_PREF_KEY, locale, storage);
}

/** The stored text style as raw JSON (the panel parses it), or `null`. */
export function readStoredTextStyle(storage: PrefStorage | null = defaultStorage()): string | null {
  return readRaw(TEXT_STYLE_PREF_KEY, storage);
}

export function writeStoredTextStyle(style: TextStyle, storage: PrefStorage | null = defaultStorage()): void {
  writeRaw(TEXT_STYLE_PREF_KEY, serializeTextStyle(style), storage);
}

/** The theme the user picked (`blue` | `paper` | `dark`) as stored; the panel validates it. `null` when none. */
export function readStoredTheme(storage: PrefStorage | null = defaultStorage()): string | null {
  return readRaw(THEME_PREF_KEY, storage);
}

export function writeStoredTheme(theme: ThemePreset, storage: PrefStorage | null = defaultStorage()): void {
  writeRaw(THEME_PREF_KEY, theme, storage);
}

/** The sound switch as stored (`on` | `off`); the panel treats anything else as off. `null` when none. */
export function readStoredSound(storage: PrefStorage | null = defaultStorage()): string | null {
  return readRaw(SOUND_PREF_KEY, storage);
}

export function writeStoredSound(enabled: boolean, storage: PrefStorage | null = defaultStorage()): void {
  writeRaw(SOUND_PREF_KEY, enabled ? 'on' : 'off', storage);
}

/** The dismissed banners as raw JSON (e.g. `["fidelity","window"]`), or `null`. */
export function readStoredDismissedBanners(storage: PrefStorage | null = defaultStorage()): string | null {
  return readRaw(DISMISSED_BANNERS_PREF_KEY, storage);
}

export function writeStoredDismissedBanners(json: string, storage: PrefStorage | null = defaultStorage()): void {
  writeRaw(DISMISSED_BANNERS_PREF_KEY, json, storage);
}

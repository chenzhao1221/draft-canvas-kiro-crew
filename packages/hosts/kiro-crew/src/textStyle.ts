import { serializeTextStyle, type TextStyle, type ThemePreset } from '@draft-canvas/ui';
import type { LocaleStorage } from './locale';

/** `localStorage` key of the text size and font the user picked in the panel header. */
export const TEXT_STYLE_STORAGE_KEY = 'draft-canvas:v1:text-style';

function defaultStorage(): LocaleStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** The stored choice as raw JSON (the panel parses it), or `null` when none is stored or storage fails. */
export function readStoredTextStyle(storage: LocaleStorage | null = defaultStorage()): string | null {
  if (storage === null) return null;
  try {
    return storage.getItem(TEXT_STYLE_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Stores the choice, best-effort: a failing store (quota, private mode) is ignored. */
export function writeStoredTextStyle(style: TextStyle, storage: LocaleStorage | null = defaultStorage()): void {
  if (storage === null) return;
  try {
    storage.setItem(TEXT_STYLE_STORAGE_KEY, serializeTextStyle(style));
  } catch {
    // The choice then lasts until the panel closes.
  }
}

/** `localStorage` key of the panel banners the user closed (JSON array, e.g. `["fidelity","window"]`). */
export const DISMISSED_BANNERS_STORAGE_KEY = 'draft-canvas:v1:dismissed-banners';

export function readStoredDismissedBanners(storage: LocaleStorage | null = defaultStorage()): string | null {
  if (storage === null) return null;
  try {
    return storage.getItem(DISMISSED_BANNERS_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function writeStoredDismissedBanners(json: string, storage: LocaleStorage | null = defaultStorage()): void {
  if (storage === null) return;
  try {
    storage.setItem(DISMISSED_BANNERS_STORAGE_KEY, json);
  } catch {
    // Closed until the panel closes.
  }
}

/** `localStorage` key of the visual theme (`blue` | `paper` | `dark`) the user picked in the panel header. */
export const THEME_STORAGE_KEY = 'draft-canvas:v1:theme';

export function readStoredTheme(storage: LocaleStorage | null = defaultStorage()): string | null {
  if (storage === null) return null;
  try {
    return storage.getItem(THEME_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** `localStorage` key of the UI sound switch (`on` | `off`) in the panel header. */
export const SOUND_STORAGE_KEY = 'draft-canvas:v1:sound';

export function readStoredSound(storage: LocaleStorage | null = defaultStorage()): string | null {
  if (storage === null) return null;
  try {
    return storage.getItem(SOUND_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function writeStoredSound(enabled: boolean, storage: LocaleStorage | null = defaultStorage()): void {
  if (storage === null) return;
  try {
    storage.setItem(SOUND_STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // Lasts until the panel closes.
  }
}

export function writeStoredTheme(theme: ThemePreset, storage: LocaleStorage | null = defaultStorage()): void {
  if (storage === null) return;
  try {
    storage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Lasts until the panel closes.
  }
}

import { parseLocale, type Locale } from '@draft-canvas/ui';

/** English hint for an empty panel; repeated by the skill and the README (D5). */
export const OPEN_HINT = 'Open Draft Canvas from the chat side-panel + menu.';

/** One hint per panel language; the panel shows the one for the language in use. */
export const OPEN_HINTS: Record<Locale, string> = {
  en: OPEN_HINT,
  'zh-CN': '请从聊天侧边栏的 + 菜单中打开 Draft Canvas。',
};

export function openHintFor(locale: Locale): string {
  return OPEN_HINTS[locale];
}

/** `localStorage` key of the language the user picked with the panel's toggle. */
export const LOCALE_STORAGE_KEY = 'draft-canvas:v1:locale';

/** The part of the Web Storage interface used for the language choice. */
export interface LocaleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): LocaleStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** The language the user chose earlier, or `null` when none is stored or storage is unavailable. */
export function readStoredLocale(storage: LocaleStorage | null = defaultStorage()): Locale | null {
  if (storage === null) return null;
  try {
    return parseLocale(storage.getItem(LOCALE_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Stores the user's language choice, best-effort: a failing store (quota, private mode) is ignored. */
export function writeStoredLocale(locale: Locale, storage: LocaleStorage | null = defaultStorage()): void {
  if (storage === null) return;
  try {
    storage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // The choice then lasts until the panel closes.
  }
}

/*
 * Panel language order (implemented by `resolveLocale` in `@draft-canvas/ui`):
 * 1. the stored toggle choice above, 2. a language from the Crew SDK, 3. Chinese anywhere in
 * `navigator.languages` / `navigator.language`, 4. a Chinese `document.documentElement.lang`, 5. English.
 *
 * Step 2 is empty: the Crew 0.12.2 SDK typings in `types/kirocrew-app-sdk.d.ts` give `useAppInfo()` only
 * `active`, `name`, `version` and `hostVersion`, and `useTheme()` only `mode` and `variables`. If a later
 * SDK exposes a language, pass it to `DraftCanvasPanel` as `locale`.
 */

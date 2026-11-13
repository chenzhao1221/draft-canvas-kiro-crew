import { resolveLocale, type Locale } from '@draft-canvas/ui';

/** English hint for an empty panel; repeated by the skill and the README (D5). */
export const OPEN_HINT = 'Open Draft Canvas from the chat side-panel + menu.';

const OPEN_HINTS: Record<Locale, string> = {
  en: OPEN_HINT,
  'zh-CN': '请从聊天侧边栏的 + 菜单中打开 Draft Canvas。',
};

export function openHintFor(locale: Locale): string {
  return OPEN_HINTS[locale];
}

/**
 * Panel language for the Crew App. The Crew 0.12.2 SDK exposes no language: `useAppInfo()` has `active`,
 * `name`, `version` and `hostVersion`, and `useTheme()` has `mode`, `accent` and `colorTheme`. So the
 * browser language decides (`navigator.languages`, then `navigator.language`), and English is the default.
 * If a later SDK exposes a language, pass it as `preferred`.
 */
export function crewLocale(preferred?: string | readonly string[] | null): Locale {
  return resolveLocale({ preferred: preferred ?? null });
}

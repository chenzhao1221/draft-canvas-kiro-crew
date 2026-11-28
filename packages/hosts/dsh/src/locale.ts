import type { Locale } from '@draft-canvas/ui';

/**
 * Maps a DSH language id to the panel language (REQ-10.2, design D§4.9). `zh` and every `zh-` tag
 * (`zh-CN`, `zh-Hant`, ...) become `zh-CN`, because the panel has only a Simplified Chinese table.
 * Every other id, including `ja`, `fr` and the other DSH languages, and a missing id become `en`.
 */
export function mapDshLocale(id: string | null | undefined): Locale {
  return id === 'zh' || (typeof id === 'string' && id.startsWith('zh-')) ? 'zh-CN' : 'en';
}

/** Open hint shown in an empty panel, per panel language (design D§4.9). */
export const OPEN_HINTS: Record<Locale, string> = {
  en: "Open Draft Canvas from the Draft Canvas button in the chat header, or from the right sidebar's guide page.",
  'zh-CN': '点聊天标题栏里的 Draft Canvas 按钮，或在右侧边栏的引导页中选择 Draft Canvas。',
};

/**
 * Strings registered under the locale namespace `draftCanvas` for the DSH locales `en` and `zh`
 * (REQ-10.4). The keys are the same in both dictionaries (checked by the locale tests).
 */
export const DRAFT_CANVAS_COPY = {
  en: {
    'tab.title': 'Draft Canvas',
    'guide.title': 'Open Draft Canvas',
    'guide.description': 'Edit the draft the assistant wrote in this chat, then send your changes back to it.',
    'header.button': 'Draft Canvas',
  },
  zh: {
    'tab.title': 'Draft Canvas',
    'guide.title': '打开 Draft Canvas',
    'guide.description': '编辑助手在本次对话中写的草稿，然后把修改发回给助手。',
    'header.button': 'Draft Canvas',
  },
} as const satisfies Record<'en' | 'zh', Record<string, string>>;

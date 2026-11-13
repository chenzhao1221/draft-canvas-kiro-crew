import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DraftSessionController } from '@draft-canvas/core';
import { DraftCanvasPanel, LABEL_ADD, createI18n, localeFromTag, resolveLocale, stageButtonState } from '../src/index';
import { I18nContext, messageTable, type MessageKey } from '../src/i18n';
import { ReviewView } from '../src/ReviewView';
import { RewritePopover } from '../src/RewritePopover';
import { appendText, assistantMessage, editorView } from './support/dom';
import { UiFakeHost, draftReply } from './support/fake-host';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('localeFromTag', () => {
  it.each(['zh', 'zh-CN', 'zh-cn', 'zh_CN', 'zh-Hans', 'zh-Hans-CN', 'zh-Hans-SG', 'zh-SG', 'ZH-hans'])(
    'treats %s as Simplified Chinese',
    (tag) => {
      expect(localeFromTag(tag)).toBe('zh-CN');
    },
  );

  it.each(['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant', 'zh-Hant-TW', 'zh-Hant-HK'])('falls back to English for %s', (tag) => {
    expect(localeFromTag(tag)).toBe('en');
  });

  it('ignores extension subtags', () => {
    expect(localeFromTag('zh-u-ca-chinese')).toBe('zh-CN');
    expect(localeFromTag('zh-TW-u-ca-chinese')).toBe('en');
  });

  it('knows English and has no opinion on other languages', () => {
    expect(localeFromTag('en-US')).toBe('en');
    expect(localeFromTag('fr-FR')).toBeNull();
    expect(localeFromTag('')).toBeNull();
  });
});

describe('resolveLocale', () => {
  it('defaults to English without any language information', () => {
    expect(resolveLocale({ navigator: null })).toBe('en');
    expect(resolveLocale({ navigator: {} })).toBe('en');
    expect(resolveLocale({ navigator: { language: 'fr-FR', languages: ['fr-FR', 'de'] } })).toBe('en');
  });

  it('uses navigator.languages, then navigator.language', () => {
    expect(resolveLocale({ navigator: { language: 'en-US', languages: ['zh-CN', 'en-US'] } })).toBe('zh-CN');
    expect(resolveLocale({ navigator: { language: 'zh-CN' } })).toBe('zh-CN');
    expect(resolveLocale({ navigator: { language: 'zh-Hans-CN', languages: [] } })).toBe('zh-CN');
  });

  it('lets the first English or Chinese tag decide', () => {
    expect(resolveLocale({ navigator: { languages: ['fr', 'zh-CN'] } })).toBe('zh-CN');
    expect(resolveLocale({ navigator: { languages: ['zh-TW', 'zh-CN'] } })).toBe('en');
    expect(resolveLocale({ navigator: { languages: ['en-GB', 'zh-CN'] } })).toBe('en');
  });

  it('does not switch to Chinese for Traditional Chinese', () => {
    expect(resolveLocale({ navigator: { language: 'zh-TW', languages: ['zh-TW'] } })).toBe('en');
    expect(resolveLocale({ navigator: { language: 'zh-Hant' } })).toBe('en');
  });

  it('prefers an explicit host language over the browser', () => {
    const browser = { language: 'en-US', languages: ['en-US'] };
    expect(resolveLocale({ preferred: 'zh-CN', navigator: browser })).toBe('zh-CN');
    expect(resolveLocale({ preferred: ['zh-Hans'], navigator: browser })).toBe('zh-CN');
    expect(resolveLocale({ preferred: 'en', navigator: { language: 'zh-CN' } })).toBe('en');
  });

  it('falls through to the browser when the host language is unsupported or empty', () => {
    const browser = { language: 'zh-CN', languages: ['zh-CN'] };
    expect(resolveLocale({ preferred: 'fr', navigator: browser })).toBe('zh-CN');
    expect(resolveLocale({ preferred: null, navigator: browser })).toBe('zh-CN');
    expect(resolveLocale({ preferred: [], navigator: browser })).toBe('zh-CN');
  });

  it('reads the global navigator when none is injected', () => {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('zh-CN');
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['zh-CN']);
    expect(resolveLocale()).toBe('zh-CN');
  });
});

describe('string tables', () => {
  const en = messageTable('en');
  const zh = messageTable('zh-CN');
  const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '').sort();

  it('translates every key and keeps the same placeholders', () => {
    for (const key of Object.keys(en) as MessageKey[]) {
      expect(zh[key], key).toBeTruthy();
      expect(placeholders(zh[key]), key).toEqual(placeholders(en[key]));
    }
  });

  it('has the key zh-CN strings', () => {
    const { t } = createI18n('zh-CN');
    expect(t('stage.add')).toBe('把修改加入我的消息');
    expect(t('stage.update')).toBe('更新我消息中的修改');
    expect(t('stage.already')).toBe('已在你的消息中');
    expect(t('rewrite.send')).toBe('发送');
    expect(t('version.label', { n: 2, total: 5 })).toBe('第 2 版，共 5 版');
    expect(t('banner.connecting', { host: 'Kiro Crew' })).toBe('正在连接 Kiro Crew…');
  });

  it('keeps the English labels as the default', () => {
    const { t } = createI18n('en');
    expect(t('stage.add')).toBe(LABEL_ADD);
    expect(t('stage.update')).toBe('Update changes in my message');
    expect(t('stage.already')).toBe('Already in your message');
    expect(stageButtonState([]).label).toBe('Add changes to my message');
  });
});

describe('core message translation', () => {
  const zh = createI18n('zh-CN');
  const en = createI18n('en');

  it('translates the messages core produces', () => {
    expect(zh.msg('There are no changes to add.')).toBe('没有可添加的修改。');
    expect(zh.msg('Rewrite request sent.')).toBe('改写请求已发送。');
    expect(zh.msg('Added to your message. Send it in the chat when ready.')).toBe('已加入你的消息。准备好后请在对话中发送。');
    expect(zh.msg('Too large to send.')).toBe('内容过大，无法发送。');
    expect(zh.msg('Too large to send. Select a shorter passage.')).toBe('内容过大，无法发送。请选择更短的一段。');
    expect(zh.msg('Your changes')).toBe('你的修改');
    expect(zh.msg('Version 3')).toBe('第 3 版');
  });

  it('keeps the dynamic part of a message', () => {
    expect(zh.msg('Draft "letter" was not finished and was not saved.')).toBe('草稿“letter”没有写完，未被保存。');
    expect(zh.msg('The reply did not contain a new version of "letter".')).toBe('回复中没有“letter”的新版本。');
    expect(zh.msg('Could not save your changes (kept in memory): quota exceeded')).toBe(
      '无法保存你的修改（已暂存在内存中）：quota exceeded',
    );
    expect(
      zh.msg(
        'The line "====" would appear in the SEARCH part of the changelog and cannot be expressed there. Change that line (for example, write a Setext underline with a different number of "=" characters, or use a "#" heading) and try again.',
      ),
    ).toContain('这一行“====”会出现在修改记录的 SEARCH 部分');
  });

  it('leaves text from the host and unknown text unchanged', () => {
    expect(zh.msg('HTTP 403')).toBe('HTTP 403');
    expect(zh.msg('Kiro Crew request failed')).toBe('Kiro Crew request failed');
  });

  it('is the identity in English', () => {
    expect(en.msg('There are no changes to add.')).toBe('There are no changes to add.');
    expect(en.msg('HTTP 403')).toBe('HTTP 403');
  });
});

describe('panel in Chinese', () => {
  it('shows the empty state and the open hint in zh-CN when asked', async () => {
    const host = new UiFakeHost();
    render(<DraftCanvasPanel adapter={host} locale="zh-CN" openHint="请从聊天侧边栏的 + 菜单中打开 Draft Canvas。" />);
    await waitFor(() => expect(screen.getByTestId('empty-state')).toBeDefined());
    const empty = screen.getByTestId('empty-state').textContent ?? '';
    expect(empty).toContain('还没有草稿');
    expect(empty).toContain('请让智能体写一份草稿');
    expect(screen.getByTestId('draft-canvas-panel').getAttribute('lang')).toBe('zh-CN');
  });

  it('shows the staging button, status and pager in zh-CN', async () => {
    const host = new UiFakeHost({
      messages: [assistantMessage('a1', draftReply('d1', 'First line.\nSecond line.', 'Letter'))],
    });
    render(<DraftCanvasPanel adapter={host} locale="zh-CN" />);
    await waitFor(() => expect(screen.getByTestId('draft-editor')).toBeDefined());

    expect(screen.getByTestId('version-label').textContent).toBe('第 1 版，共 1 版');
    const button = screen.getByRole('button', { name: '把修改加入我的消息' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    act(() => {
      appendText(editorView(), '\nA line I added.');
    });
    await waitFor(() => expect(button.disabled).toBe(false));
    expect(screen.getByTestId('status-badge').textContent).toBe('有未发送的修改');
    expect(screen.getByRole('button', { name: '放弃修改' })).toBeDefined();

    fireEvent.click(button);
    await waitFor(() => expect(screen.getByRole('button', { name: '已在你的消息中' })).toBeDefined());
    expect(screen.getByTestId('status-badge').textContent).toBe('已在你的消息中');
    // The staging result comes from core in English and is translated for display.
    expect(screen.getByTestId('staging-bar').textContent).toContain('已加入你的消息');
  });

  it('follows the browser language when no locale is passed', async () => {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('zh-CN');
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['zh-CN', 'en']);
    render(<DraftCanvasPanel adapter={new UiFakeHost()} />);
    await waitFor(() => expect(screen.getByTestId('empty-state')).toBeDefined());
    expect(screen.getByTestId('empty-state').textContent).toContain('还没有草稿');
  });

  it('stays English for Traditional Chinese browsers and by default', async () => {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('zh-TW');
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['zh-TW']);
    render(<DraftCanvasPanel adapter={new UiFakeHost()} />);
    await waitFor(() => expect(screen.getByTestId('empty-state')).toBeDefined());
    expect(screen.getByTestId('empty-state').textContent).toContain('No drafts yet');
    expect(screen.getByTestId('draft-canvas-panel').getAttribute('lang')).toBe('en');
  });

  it('is English by default in jsdom', async () => {
    render(<DraftCanvasPanel adapter={new UiFakeHost()} />);
    await waitFor(() => expect(screen.getByTestId('empty-state')).toBeDefined());
    expect(screen.getByTestId('empty-state').textContent).toContain('No drafts yet');
  });
});

describe('components in Chinese', () => {
  it('translates the rewrite popover and a core warning', async () => {
    const host = new UiFakeHost({
      messages: [assistantMessage('a1', draftReply('d1', 'Line one.\nLine two.\nLine three.'))],
    });
    const controller = new DraftSessionController({ adapter: host });
    await controller.start();
    controller.edit('d1', 'Line one changed.\nLine two.\nLine three.');
    const draft = controller.getSnapshot()?.drafts.find((d) => d.draftId === 'd1');
    if (draft === undefined) throw new Error('draft d1 is missing');

    render(
      <I18nContext.Provider value={createI18n('zh-CN')}>
        <RewritePopover
          controller={controller}
          draft={draft}
          range={{ startLine: 1, startOffset: 0, endLine: 1, endOffset: 4 }}
          mode="compose"
        />
      </I18nContext.Provider>,
    );

    expect(screen.getByText('改写所选内容')).toBeDefined();
    expect(screen.getByText('第 1 行')).toBeDefined();
    expect(screen.getByLabelText('改写指令')).toBeDefined();
    expect(screen.getByRole('button', { name: '加入我的消息' })).toBeDefined();
    expect(screen.getByRole('alert').textContent).toContain('所选内容包含尚未发送的修改');
  });

  it('translates the review view', () => {
    render(
      <I18nContext.Provider value={createI18n('zh-CN')}>
        <ReviewView
          review={{
            leftText: 'a',
            leftLabel: 'Your changes',
            rightVersion: 2,
            rightText: 'b',
            hunks: [],
            decisions: [],
          }}
          onDecision={() => undefined}
          onDecideAll={() => undefined}
          onDone={() => undefined}
          onCancel={() => undefined}
        />
      </I18nContext.Provider>,
    );
    expect(screen.getByText('审阅修改')).toBeDefined();
    expect(screen.getByText('你的修改 → 第 2 版')).toBeDefined();
    expect(screen.getByText('没有差异。')).toBeDefined();
    expect(screen.getByRole('button', { name: '全部接受' })).toBeDefined();
    expect(screen.getByRole('button', { name: '完成' })).toBeDefined();
  });
});

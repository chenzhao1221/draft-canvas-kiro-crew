# Draft Canvas for DeepSeek Harness Desktop

在 DSH 会话侧栏直接编辑 AI 草稿。选中文字可以附上修改意见，把意见和手改一起送回当前会话，再对照新旧版本。

## 兼容版本

Windows 版 DeepSeek Harness Desktop，内置运行时为 **0.2.2-rc.3**。请从当前会话顶部打开 Draft Canvas。插件通过 DSH 宿主接口读取当前会话、向当前会话发送草稿编辑；未发送的工作副本保存在本地。插件本身没有单独的模型接口或登录。

## 安装和上手

从插件索引选择 Draft Canvas，确认后安装和启用。如果你从 GitHub 下载此目录，请在桌面端的「添加插件」中选择这个包含 `package.json` 的目录，或使用 [桌面安装说明](https://github.com/chenzhao1221/draft-canvas-kiro-crew/blob/kiroween-2026/docs/KIROWEEN-TEST.md#deepseek-harness-desktop-preview)。

进入会话后，先用安装说明里的示例提示词生成一篇草稿，再选中一段文字加批注。想让助手自动用草稿格式，可以把随包提供的 `skill/draft-fence/SKILL.md` 安装到 DSH 技能目录。

## 源码和许可证

[DSH 宿主源码](https://github.com/chenzhao1221/draft-canvas-kiro-crew/tree/e799e0acedad889c20ee0748e075fa010af1d068/packages/hosts/dsh)与此发行目录在同一仓库。Apache-2.0，第三方许可见 `NOTICE` 和 `THIRD_PARTY_LICENSES.txt`。

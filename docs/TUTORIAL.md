# Draft Canvas 使用教程（Kiro Crew 版）

适用版本：0.1.20，Kiro Crew 0.12.2 及以上。

## 一、安装

### 1. 打包

需要 Node.js 20。在仓库的 `app` 文件夹里运行（Windows 的 PowerShell 用 `npm.cmd`）：

```powershell
npm.cmd install
npm.cmd run package:crew
```

产物在 `app\dist\crew-app\`。

### 2. 装进 Crew

1. 打开 Crew 的应用页（Apps）。
2. 选「从本地路径安装」，选 `app\dist\crew-app` 文件夹。
3. 启用 Draft Canvas。

### 3. 批准权限（最容易漏）

在 Draft Canvas 的应用页里批准这三项：

| 权限 | 用来做什么 |
|---|---|
| `/api/chat/slots` | 读你的对话 |
| `/api/chat` | 帮你发消息 |
| `slots:user` | AI 回复后面板马上更新 |

以后每次 Update，如果加了新权限，都要再批一次。没批的话，面板顶部会提示。

### 4. 装技能

技能教 AI 怎么写 `draft` 块。新建这个文件：

`C:\Users\<你的用户名>\.kiro\crew\skills\draft-fence\SKILL.md`

内容是 `app\packages\hosts\kiro-crew\skill\draft-fence.md` 的全文（最后「Installing this skill」一节可以不要），并在最前面加：

```text
---
name: draft-fence
description: Write editable drafts for the Draft Canvas side panel. Use when the user wants prose they will refine, or mentions Draft Canvas; put the text in a draft fence with an id.
---
```

要用分镜卡片，再装一个技能：把 `app\packages\hosts\kiro-crew\skill\shot-list.md` 原样存成

`C:\Users\<你的用户名>\.kiro\crew\skills\shot-list\SKILL.md`

（这个文件开头已经带了 `name` 和 `description`，不用另加。）

装好后**新开一个对话**，AI 才会用上。

### 5. 打开面板

在聊天右侧面板的 **+** 菜单里选 **Draft Canvas**。面板没法自己打开。

## 二、使用

### 1. 让 AI 写稿

跟 AI 说「用 draft 块写一份……」。稿子会出现在面板里，标题旁写着「第 1 版，共 1 版」。

面板上方的「对话」下拉框要选你正在用的那个对话。

### 2. 改稿

两种方式，可以一起用：

| 方式 | 怎么做 |
|---|---|
| 直接改 | 在编辑框里改字。状态标签变成琥珀色「有未发送的修改」 |
| 提意见 | 选中一段文字，松开鼠标后意见框会浮在文字的上方或下方。写要怎么改，点「添加意见」（或按 Ctrl+Enter）。意见进入「待发的意见」列表，选区自动取消 |

意见可以加好几条，也可以选你自己改过的字。点意见右上角的 × 可以删掉。

意见框不占位置，打开时面板不会跳。选区靠下时，它会出现在文字上面。

### 2.5 分镜稿

AI 写分镜时，稿子开头带 `type="shot-list"`，面板就显示成镜头卡片：左边是镜号，右边一张卡，依次是时间、口播、隐喻，最下面是画面。

| 操作 | 结果 |
|---|---|
| 点口播、隐喻或画面那一格 | 对整格提意见 |
| 点左边的镜号 | 对整个镜头提意见 |
| 点标着「缺」的格 | 对整个镜头提意见，方便让 AI 补上 |
| 拖着选一段字 | 只对这一段提意见 |
| 点格子外面，或按 Esc | 关掉意见框 |
| 标题栏「卡片 / 源码」 | 切换显示。卡片里不能改字，要改就切到源码 |

稿子没带 `type="shot-list"` 时，面板照普通稿子显示，不会自动认成分镜。格式细节见 `docs/SHOT_LIST.md`。

### 3. 发给 AI

点底部的「发给 AI」。改动和所有意见合成一条消息，马上发出去。

AI 回复完，面板会自动换到新版，顶部提示「已更新到第 n 版」。一般几秒内就更新，最多 5 秒。

### 4. 看旧版、对比

| 按钮 | 作用 |
|---|---|
| ‹ › | 翻到以前的版本（只读） |
| 对比 | 两个版本左右对照 |
| 查看我的修改 | 你的改动和原版对照 |
| 审阅修改 | 逐块接受或拒绝 AI 的改动 |
| 放弃修改 | 丢掉还没发的改动（会先问你确认） |

### 5. 发出后又改了怎么办

如果你点了「发给 AI」之后又改了几处、还没发，AI 回新版时面板不会直接换，而是弹出审阅，让你逐块挑。这样你后改的字不会丢。

### 6. 外观

右上角可以调字号（12 到 24 px）、字体（等宽、宋体、黑体、楷体）、中英文。选择会记住。

界面有三套主题：蓝白、纸质、夜间。没选过时，面板跟着 Crew 的浅色、深色自动切换；选过就一直用你选的。

按钮可以带轻微的音效，默认关着，在右上角的喇叭按钮打开。开关会记住（0.1.20 起）。

## 三、升级

1. 重新打包（见第一节第 1 步）。
2. 在 Crew 应用页点 Draft Canvas 的 **Update**。
3. 有新权限就批准。
4. **关掉 Draft Canvas 标签，再从 + 菜单重新打开。** 不重开会继续用旧版。

## 四、遇到问题

| 现象 | 先这样做 |
|---|---|
| 显示「还没有草稿」或提示没权限 | 去应用页批准权限，再重开标签 |
| AI 回复后不更新 | 等 5 秒；还不行，看顶部有没有「新回复不会自动显示」的黄条，有就去批准事件权限 |
| 顶部红色「Failed to fetch」 | 一般是电脑刚睡醒或 Crew 卡了一下，下一次读成功会自己消失 |
| AI 不用 draft 块 | 检查技能装好没有，新开一个对话 |
| 分镜稿没显示成卡片 | 稿子开头要有 `type="shot-list"`。让 AI 带上重发，或者装好 shot-list 技能后新开对话 |
| 点了 Update 面板没变 | 关掉 Draft Canvas 标签再重开；还不行，说明打包时版本号没加 |
| 其他怪问题 | 点右上角「诊断」→「复制」，把日志发给开发者 |

所有遇到过的问题和原因都记在 `docs/TROUBLESHOOTING.md`。

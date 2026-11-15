# Draft Canvas 问题记录

在 Kiro Crew 0.12.2 上遇到过的问题。每条写：现象、原因、解决办法、版本。细节见 `docs/hosts/kiro-crew.md`。

## 1. 装上后面板读不了聊天（权限路径写法）

- 现象：第一次装好，面板报 `[app-sdk] App "draft-canvas" not permitted to access /api/chat/slots`。
- 原因：`app.json` 的 `permissions.api` 写成了 `"GET /api/chat/slots"`、`"/api/chat/slots/{slot}"`。Crew 只按路径原样比对，不认 `GET`，也不认 `{slot}`。
- 解决：改成 `["/api/chat/slots", "/api/chat"]`。一条路径也放行它下面的所有路径。
- 版本：0.1.1。

## 2. 点了 Update，面板还是旧界面

- 现象：Update 后新文件已经装上，面板仍显示旧版（没有中文、没有语言切换）。
- 原因：面板标签隐藏时不卸载，已加载的 `panel.js` 一直用着。只有开发模式的应用 Crew 才会自动重载。
- 解决：入口文件按版本命名（`ui/panel-0.1.3.js`），每版地址不同。Update 后关掉 Draft Canvas 标签再重新打开。
- 版本：0.1.3。

## 3. 没写 id 的 draft 块不显示

- 现象：模型写了 ```` ```draft ```` 但没带 `id`，面板里没有这份草稿。
- 原因：早期规则要求必须有 `id`，没有就忽略。
- 解决：没有 `id` 的草稿统一算作 `draft-1`。
- 版本：0.1.3。

## 4. 聊天里明明有 draft 块，面板显示「还没有草稿」

- 现象：聊天「思想巨人与拾人牙慧的矮人」里有草稿，面板却显示「还没有草稿」。
- 一开始的猜测（错的）：以为 Crew 存消息的格式和测试用的不一样。实际查记录，draft 块就在助手消息的 `content` 里，格式没问题。
- 原因：每次 Update，如果权限有变，Crew 会把新权限放进「待批准」。`~/.kiro/crew/apps/draft-canvas/approved-grants.json` 里是 `"api": []`，面板每个请求都被 SDK 拒掉（`AppApiPermissionError`，不带状态码）。旧版把它当普通错误，界面只显示「还没有草稿」。
- 解决：到应用页批准权限就好了。0.1.4 起，没批准时面板直接提示「去应用页批准权限」。真实聊天的结构加进了测试（`test/fixtures/crew-slot-detail-sample.json`）。
- 版本：0.1.4。

## 5. 想调字号和字体

- 现象：编辑框固定 13 px 等宽字体，看中文稿吃力。
- 解决：面板顶部加 A− / A+（12 到 24 px）和字体下拉框（等宽、宋体、黑体、楷体），选择会记住。
- 版本：0.1.5。

## 6. AI 回复后面板不自动更新

- 现象：选好对话、提交修改都正常。AI 回复后面板不变，要切到别的对话再切回来才刷新。
- 原因：面板靠 Crew 推送 `chat_chunk`、`chat_done`、`chat_message` 收新回复。Crew 只把这些事件推给「应用自己建的聊天」，用户自己开的聊天要在 `permissions.events` 里写 `"slots:user"` 才收得到。`app.json` 没写这项。切换对话会重新读一次历史，所以那时能看到。
- 补充：Crew 没有「只收当前对话」的权限，最窄就是 `slots:user`（所有用户自己开的聊天）。
- 解决：`app.json` 加 `"events": ["slots:user"]`。面板只收写明是当前对话的消息，别的对话、没写对话的一律丢掉。装新版时要在应用页批准新的事件权限，再关掉标签重新打开。
- 版本：0.1.6。

## 附：开发时踩过的坑

- **PowerShell 写文件带 BOM**：用 `Set-Content -Encoding utf8` 改 `app.json` 会在开头加 BOM，`JSON.parse` 读不了，测试报错。改 JSON 用编辑工具，或写完去掉开头三个字节。
- **PowerShell 里 `npm` 跑不了**：系统禁止运行 `npm.ps1`。用 `npm.cmd`、`npx.cmd`。
- **面板不知道自己在哪个聊天**：Crew 替面板发请求时会带 `X-Session-Key`（当前聊天），但不交给面板代码。`useChatSession` 是给应用开它自己的聊天用的，帮不上忙。目前只能自动猜最近的聊天，猜不出就让用户选。

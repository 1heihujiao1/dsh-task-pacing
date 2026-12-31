# dsh-task-pacing

给 **DeepSeek Harness（DSH）** 用的独立任务推进方式插件。它只控制节奏，不限定任务内容；不依赖 `dsh-memory-prefetch`、`dsh-fish`（大肥鱼）或任何其它第三方插件。

> 状态：v0.1.0 实验版，**UI 尚未通过验收**。在干净的 Win11 VM + 全新 DSH 0.3.0-rc.3 中实装：Host 插件加载、审计、冷启动路由和 API 200 已实证；Client bundle 已进入 `__DSH_BOOT__.entries`，但控件未出现在 composer dock，原因尚在排查。请勿把它当作可用的成品界面。

## 两种节奏

在 DSH 会话输入区下方的 `conversation.composer.dock` 会出现一条小控件：

**`● 任务推进方式：逐步停下待审 / 连续长任务 · 自动续步`**

点左侧状态胶囊展开操作区，也可以直接点右侧“修改上限”。

- **逐步停下待审**（默认）：每条真实用户／定时消息到来时，注入一次“本轮只推进一个自包含阶段”的约束。无论用户口头怎么说继续，都做完当前阶段就交回审核。它是模型行为约束，不是对工具或 QQ 的硬拦截。
- **连续长任务**：当模型准备收尾时，Host 监听 `agent/turn-stopping` 并调用 `agent.steer(...)` 把下一步送回同一轮。普通阶段汇报不会关闭这一轮。
- 连续运行有两条独立的额度：**条数上限**与**分钟上限**，默认 **32 条 / 120 分钟**。每完成一条回复计一条；任一上限到达时，**只做完当前这条，不再送下一条**。到点只清“自动续步”，不改变可见模式；新的真实消息会开新一段额度。
- **主动交审让行**：连续模式提示会给出一个一次性的 `yield-review` 命令。模型判断到了审核节点时调用它：只放行当前这一轮、不改变用户掌握的连续模式。下一条真实消息仍按连续模式。
- 修改上限：控件内“条数上限”1–999 的整数；“分钟上限”1–1440 的整数，保存立即生效。

## 优先级边界

监听器使用 DSH/Cordis 的 `{ prepend: true }`，在两个 waterfall 中排到最外层，并尽量作为最后改写者。`turn-stopping` 的续步是运行时动作，不靠模型“听话”。

但插件不是内核：用户叫停、宿主安全策略、断网、模型错误、其它插件直接改状态／禁用本插件，仍然更高。逐步待审的节奏约束属于提示层，不能对恶意或冲突的 skill 提供数学意义上的绝对免疫。

## 安装

从本仓库下载后，在 DSH 的 **Plugins**（插件管理）里选择添加本地插件目录，指向含 `package.json` 的目录；或使用可用的 `plugin_manager.install_bundle`，目标为本地绝对目录。然后启用 `dsh-task-pacing`。

开发者在源码目录运行：

```powershell
node --test tests/*.test.mjs
node --check index.js
node --check client.js
```

安装不需要 npm 依赖、构建脚本或联网服务。建议在全新 profile 验证 UI 后再用于重要会话。

## 数据位置

默认在用户主目录的 `.dsh-task-pacing/`：

- `state.json`：按 `sessionId` 分开存模式、条数／分钟上限、本轮计数、是否到上限；
- `audit.jsonl`：只追加的审计（阶段开始、续步、交审让行、到点、界面改模式／改上限）；
- `review-yield.json`：一次性交审请求，收尾时消费删除。

测试时可用环境变量 `DSH_TASK_PACING_HOME` 指向临时目录。源码不写死任何用户主目录、会话 ID、任务名称或外部路径；提示中的 `yield-review.mjs` 地址从插件自身安装位置计算。

## 文件

- `index.js`：Host 插件、按会话状态、pre-step 约束、turn-stopping 续步、HTTP 鉴权接口；
- `client.js`：DSH Web Client 模块，React 控件注册到 `conversation.composer.dock`，只调用同源 `/task-pacing/api/*`；
- `bin/yield-review.mjs`：一次性交审让行；
- `cordis.patch.yml`、`locale/*.json`、`icon.svg`：DSH bundle 接入和显示元数据；
- `tests/pacing.test.mjs`：额度、重置、时间到点、让行、校验、`prepend` 断言。

## 已知未验项

- 已在 Win11-Work 干净快照中安装全新 DSH 0.3.0-rc.3；Host 代码执行、API 返回默认 `stopped / 32条 / 120分钟` 已验证。
- 已修复冷启动时 `webServer` 尚未出现导致路由不注册的问题，改为 `ctx.inject(['webServer'], ...)`；该修复来自 VM 实测，不只是单元测试。
- **未解决**：Client bundle 被 DSH 列入启动模块图，但页面没有渲染控件；所以还不能宣称独立插件已经可用、可分发成品或完成浏览器验收。
- 优先级的准确表述是“prepend 最外层 + 运行时收尾裁决”，不是“高于一切”。

## License

MIT

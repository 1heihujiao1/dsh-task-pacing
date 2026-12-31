# dsh-task-pacing

给 **DeepSeek Harness（DSH）** 用的独立任务推进方式插件。它只控制节奏，不限定任务内容；不依赖 `dsh-memory-prefetch`、`dsh-fish`（大肥鱼）或任何其它第三方插件。

> 状态：v0.1.0，已在干净 Win11 VM + 全新 DSH 0.3.0-rc.3 中实装验收。设置侧边栏出现「任务推进方式」，真实点击可从琥珀色「逐步停下待审」切到绿色「连续长任务 · 自动续步」，再切回待审；Host API 同步持久化。连续续步、额度到点与让行的运行时调用由 Host 自动测试覆盖；VM 没登录模型账号，所以没有在 VM 里跑真实模型长任务。

## 两种节奏

打开 **Settings（设置）**，左侧导航会出现独立的一项 **「任务推进方式」**（与 General、Models、Agent presets 并列，不依赖大肥鱼）。点开进入完整设置页：

页面顶部显示当前状态色点、本轮已用／总条数与分钟上限，下面直接给出模式按钮、条数和时长输入框、保存上限按钮。设置对当前本机 DSH 的所有会话生效。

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

- `state.json`：保存整机可见的模式、条数／分钟上限、本轮计数、是否到上限；内部审计仍记触发它的真实 session id；
- `audit.jsonl`：只追加的审计（阶段开始、续步、交审让行、到点、界面改模式／改上限）；
- `review-yield.json`：一次性交审请求，收尾时消费删除。

测试时可用环境变量 `DSH_TASK_PACING_HOME` 指向临时目录。源码不写死任何用户主目录、会话 ID、任务名称或外部路径；提示中的 `yield-review.mjs` 地址从插件自身安装位置计算。

## 文件

- `index.js`：Host 插件、安装级状态、pre-step 约束、turn-stopping 续步、HTTP 鉴权接口；冷启动通过 `ctx.inject(['webServer'], …)` 等服务就绪后注册路由；
- `client.js`：DSH Web Client 模块，React 页面注册到 `settings.section`，只调用同源 `/task-pacing/api/*`；
- `bin/yield-review.mjs`：一次性交审让行；
- `cordis.patch.yml`、`locale/*.json`、`icon.svg`：DSH bundle 接入和显示元数据；
- `tests/pacing.test.mjs`：额度、重置、时间到点、让行、校验、`prepend` 断言。

## 验证范围

- 在 Win11-Work 干净快照中安装全新 DSH 0.3.0-rc.3（VM 的 `.dsh-task-pacing/audit.jsonl` 实证 Host 加载、API 200）；最初 composer dock 方案未渲染，改为 Settings 侧边栏页面后真实屏幕验收通过。
- `tests/pacing.test.mjs` 的 5 项测试覆盖默认待审、只注入一次、条数停止、时间停止、一次性交审、额度校验、路由和 `prepend:true`；VM 内也用其自带 Node 运行通过。
- 未在 VM 中绑定模型账号，因此未做真实模型自动长任务或 QQ 入站干扰测试；本地已安装插件的运行时续步与让行是另一套已实测环境，不冒充本包的验收。
- 优先级的准确表述是“prepend 最外层 + 运行时收尾裁决”，不是“高于一切”。

## License

MIT

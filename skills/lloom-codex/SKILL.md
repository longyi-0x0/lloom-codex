---
name: lloom-codex
description: 在 Codex 使用 lloom 插件。用于对话预览 lloom.show、从 VS Code 接收设计选区、打开文件或全局 Design、在会话面板审阅修改提案和对照 Git 版本。涉及 lloom.read、lloom.propose 或插件入口时使用。
---

# 在 Codex 使用 lloom

先按当前客户端实际提供的工具和入口选择路径。理解设计用 `lloom`，编辑设计稿用 `lloom-design`，依稿开发和验收用 `lloom-implement`。本技能补充插件操作。

## 先判断任务边界

- 只问概念、工具含义或架构时直接回答，不调用 lloom 工具，不读取仓库，不修改文件。
- 只看视觉效果时优先调用一次 `lloom.render`，不先调用 `outline`。
- 只找一个对象时优先调用一次 `lloom.query` 或 `lloom.outline`，随后只在确有需要时 `inspect`。
- 只改一个已知目标时读取目标附近源码后直接修改并做一次验证，不执行全项目扫描。
- 简单修改最多三次 lloom 调用，分别用于定位、修改和验证。任一步已经得到足够信息时立即停止。
- 提交、推送、安装插件或修改 MCP 配置必须有明确请求。分析和评估请求默认只读。
- 完成目标后停止。不要为了证明工具可用而额外构建、回归或读取无关会话。

## 工具优先级

当前会话发现完整的 lloom MCP（通常显示为 `lloom-workspace`）时，只使用这一组通用工具完成文件读取、检查、渲染和编辑。若同时发现另一组提供相同 `lloom.*` 能力的 MCP，忽略重复组，不要在两组之间重试同一操作。不要为这些操作调用 CLI 或自行编写临时脚本。

- 读取和定位使用 `lloom.outline`、`lloom.inspect`、`lloom.query`。大稿先用 `outline` 的 `depth: 0`，再沿返回的精确 `target` 深入。
- 检查和预览使用 `lloom.check`、`lloom.render`。要看多个状态时传 `states: ["StateA", "StateB"]`，要看全部状态时传 `states: "all"`，使用 `comparison.nextOffset` 分页。需要图片时传 `format: "png"`。
- 修改使用 `lloom.propose`。先保留读取到的 `revision`，再用返回的 `proposalId` 调用 `lloom.check` 和 `lloom.render` 检查草稿。只有用户授权写回时调用 `lloom.apply`。
- 临时源码使用 `lloom.render_source`，组件实现验收使用 `lloom.preview.*`。`lloom.guide` 提供工程、语法、编辑和验收参考。

`lloom.show` 用于在当前对话中展示可交互 Region。只有当前客户端没有完整 lloom MCP 时，才使用插件的 `lloom.read`、`lloom.propose`，或将 CLI 作为最后的降级路径。降级时说明验证范围。

## 交付 lloom 原型

Codex 的 lloom 设计或原型任务以可编辑的 lloom 原型为唯一最终交付物。验收后在最终回复中链接 `.lloom` 入口，工程稿同时链接 `lloom.design.json`，注明起始页面或状态。不要另做 HTML 原型或 HTML 预览，也不要附上或链接 PNG、SVG、截图、离线画廊及其他导出文件。用 `lloom.show` 或 Design 直接检查和操作原型。

## 查看和引用

- 接收 VS Code 交接时，核对工作区、保存版本、文件、Region、状态、尺寸及选区路径。工程再核对页面、平台、空间、视口和条件。插件读取可访问的文件，不能假设拿到了编辑器未保存的内容。只请求任务所需的目录权限。
- 对话里用 `lloom.show` 展示一个 Region。工作区文件传绝对路径 `file`，按需加 `target`、`state`、`width`、`height`。临时预览传 `source`，仅在解析导入时指定 `baseDir`。两个入口互斥。核对返回的实际目标、状态、尺寸和诊断。交互视图不可用时，可在检查阶段查看返回的 PNG 或使用 CLI 渲染，并注明验证范围。
- 客户端提供文件查看器时可打开 .lloom，在状态与图层中选择对象，核对引用后加入对话草稿。全局 Design 打开 lloom.design.json 浏览画板，并通过固定评论工具条框选、绘制和点选评论。完成后将完整画布和整批标注一并加入当前对话草稿。会话面板用于审阅、版本对照和验收。这些入口由宿主打开。加入草稿后由用户决定何时发送。

## 通过会话面板审阅改稿

1. 仅预览时停在查看阶段。需要修改时，先对目标文件调用插件的 `lloom.read`，核对 `revision`、可用 Region、状态和诊断。查设计约束另读相关声明，保留每条同名注解。
2. 调用同一插件的 `lloom.propose`，传同一 `file`、以该次 `revision` 为值的 `baseRevision`、1 到 100 项 `operations`，可用 `label` 说明目的。返回提案 ID 后在会话面板审阅，说明受影响的状态和实例。由用户核对并确认写入。
3. 提案不代表写入成功。基线改变时重新读取并核对差异。确认写入后再查版本和预览。不要将插件提案 ID 传给其他 MCP 服务的 apply。

对照 Git 时标明工作区、暂存区或提交版本，保持相同状态和取景。比较实际应用时使用明确提供的截图或运行结果。静态对照无法验证滚动和键盘焦点。

---
name: lloom-document
description: 用 lloom 创建、审阅、重设计、拆分和渲染 .lloom 设计稿或 lloom.design.json 工程。适用于多宿主 UI、组件、默认状态、交互原型、页面跳转、选区修改及视觉验收。
---

# 用 lloom 设计和审阅界面

先按用户最新要求确定交付范围。只做评估时报告发现和定位，保留原稿。只要 UI 时用画板和状态展示关键操作。需要可运行原型或实现时，再在相应宿主中实现并实际操作验证。

## 局部改稿先定位

- 从用户指定的文件、选区、Region 或状态开始。只有截图时，先在当前工程的 `.lloom` 中搜索画面上的特征文案。多个候选会影响修改范围且无法区分时，列出候选让用户选择。不要递归扫描父目录或相邻项目。
- 用 `outline` 找 Region，大文件先用 `depth: 0`。用 `inspect` 查看目标实例、定义和引用，或只读命中附近的源码。确定修改位置和受影响的状态后停止扩大搜索。
- 只做 UI 时，按需追踪相关导入、调用方和工程配置。仅在有具体疑问或仓库明确要求时查实现、历史或语言文档。核对多个候选文件时先查目标引用，避免逐个通读。

## 按任务选参考

以下是按需查询的索引。局部修改需要补丁细节时先查 `editing`，遇到其他问题再查相应主题。同一主题选本地参考或 MCP `guide` 其中一种。

- **创建或接手工程、适配多个宿主、拆分大文件** → [工程与多文件示例](references/project.md)。先找最近的 `lloom.design.json` 和已有页面。单个图标或独立组件可直接写带尺寸的 Region。
- **新设计、改版、根据截图或反馈评审** → [设计与走查](references/design.md)。明确用户当前要做的事和必须保留的上下文，先看关键画面，再扩展相同模式。
- **编写 DSL** → [组合与语法](references/composition.md)。父级给外框，子 Region 管理内部空间。先定前后遮挡关系，再安排同层几何。
- **制作交互原型** → [状态与事件](references/composition.md)和[可运行工程](references/project.md)。用 `default state` 指定初态，`on` 声明事件，`->` 命名输出。Design 用 `@setState` 切换当前实例，用 `flows` 的 `event` 连接页面。
- **修改已有对象或共享组件** → [定位与补丁](references/editing.md)。从选中画面追到声明，区分单状态、实例和共享定义，记录不能改变的内容。
- **验证与交付** → [渲染验收](references/verification.md)。检查源码和实际画面。改稿时保持原稿与草稿的取景、尺寸和状态一致。

## 工具和交付

- MCP 使用绝对路径。`lloom.guide` 可返回单文件模板，指定 `topic` 可查对应参考（文件名去掉 `.md`）。已有稿用当前 `revision` 生成 `propose`，用 `proposalId` 做 `check` 和 `render`，按用户授权 `apply`。基线变化时重新核对目标。保留未编辑的 Token、锚点和注解。
- 无 MCP 时用 `lloom` CLI 的 `outline`、`check`、`render`。已构建的源码仓库可用 `node apps/cli/cli.cjs`，没有本地 CLI 时可用 `npx -y @lonyi/lloom-cli`。用 `--target` 选 Region，渲染时用 `--state` 指定状态，SVG 另存。验证草稿时保留相对导入关系。
- 仅在对话里试稿时，用 `render_source` 预览完整源码或用临时文件运行 CLI。独立 Region 显式给出宽高并包含依赖的 Region 和 Token。返回可复制源码和预览，用户要求保存时再写入工程。

交付设计时给可编辑的 `.lloom` 链接。多文件工程同时链接 `lloom.design.json`，保留相对目录和资产，指出从哪个页面、状态开始看。说明改动范围、已验证项和仍需确认的部分。预览优先用 PNG，注明 Region、实际状态和画布尺寸。按需附关键预览或导出 PNG、SVG、离线画廊 HTML。

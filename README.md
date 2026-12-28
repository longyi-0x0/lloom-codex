# lloom for Codex

在 Codex 中预览、检查和修改 `.lloom` 设计。插件提供三个通用技能、一个 Codex 操作技能和插件专用 MCP 服务。

[Codex 设计稿](docs/README.md)包含对话、单文件和全局入口的画板、外框和视口配置。

## 安装

需要 Node.js 22 或更新版本。Git 视觉对照使用本机 Git。在总工作区先运行 `pnpm install --frozen-lockfile` 和 `pnpm run build`，然后在本目录构建并安装插件。独立检出时，将 `LLOOM_UI_ROOT` 指向已构建的 lloom-ui 仓库。

```sh
npm ci
codex plugin marketplace add "$PWD"
codex plugin add lloom@lloom
```

在本仓库运行 `node scripts/install-local-plugin.mjs --setup` 可启用本地 Git hook。本地 `main` 指向的提交发生变化时，hook 会构建并安装该提交，无论变动来自提交、拉取还是重置。检出其他分支时更新 `main` 也会触发。运行 `node scripts/install-local-plugin.mjs` 可立即安装当前 `HEAD`。可用 `LLOOM_CODEX_BIN` 指定 Codex CLI 路径。

### 启用工作区验证工具

插件服务提供 Codex 的交互式入口。Codex 直接搜索、读取和编辑本地源文件。启用工作区 MCP 后，默认只提供 `lloom.check`、`lloom.render` 和 `lloom.verify_flows`。插件本身不会再注册第二套通用 MCP，避免同名工具重复出现。

```sh
pnpm run build
codex mcp add lloom-workspace -- node "$PWD/tools/lloom-mcp/server.mjs"
```

使用已发布的服务时可以改用 `npx -y @lonyi/lloom-mcp`。需要更多工具时在服务参数末尾加 `--profile extended`、`--profile preview`、`--profile gallery` 或 `--profile full`。配置后开启新会话，让 Codex 重新发现工具。多状态预览使用 `lloom.render` 的 `states: "all"` 或状态 ID 数组。`lloom.show` 仍用于在对话中展示交互式 Region。

打开独立文件和预览临时源码可直接开始。需要读取导入或按路径打开工程时，插件优先使用 Codex 提供的工作区权限。Design 缺少权限时，Windows 和 macOS 用户可以在系统对话框确认项目目录。无法使用系统对话框时，由支持确认的 MCP 宿主显示授权表单。授权保存在插件数据目录，之后可以继续使用该项目。写入仍须单独确认。

直接运行 MCP 或使用不支持确认的宿主时，可选用 `LLOOM_WORKSPACE_ROOTS` 或插件根目录下的 `workspace-roots.local.json` 预设允许访问的目录。两者都接受绝对目录的 JSON 数组，例如 `["C:/Projects/designs"]`。

新建 Codex 会话，通过 `@lloom` 调用插件，或按任务指定技能。

- `$lloom:lloom` 只读分析稿件、约束和状态路径。
- `$lloom:lloom-design` 创建、修改和审阅设计稿。
- `$lloom:lloom-implement` 按稿实现应用，在真实宿主逐项验证。
- `$lloom:lloom-codex` 使用对话预览、选区引用和提案审阅。

从 VS Code 交接时，先核对保存版本、文件、Region、状态和尺寸。工程还要给出平台、空间和视口。示例请求见[技能选择与交接](https://github.com/longyi-0x0/lloom/blob/main/docs/skills.md)。

## 使用

- 对话中请 Codex 用 `lloom.show` 展示 Region。传入 `source` 预览临时源码，或用 `file`、`target` 和 `state` 引用工作区。临时组合用 `baseDir` 解析相对导入。可从「查看引用」核对工程来源。宿主支持全屏时，可从画面右上角放大全屏，退出后回到原状态和选区。工具提供 PNG 回退。
- 从 Codex 打开 `.lloom`，查看 Region、状态和图层。用 `@gallery("组名")` 为组件分组。选区在右侧核对，可复制或加入当前对话草稿。
- 全局 Design 用于打开工程、浏览画板和评论。画布顶部的「评论」打开固定工具条，支持框选、画笔、箭头和点选评论。「完成评论」将带标注的画板 PNG、页面名、当前状态和编号评论加入当前 Codex 草稿。工作区保存后，Design 自动更新画板；评论和流程预演期间保留当前画面，退出后继续更新。
- 会话面板提供审阅和验收。仅在要求面板审阅提案时，先用 `lloom.read` 取版本，再用 `lloom.propose` 生成提案。在审阅中输入提案 ID，核对并确认写入。验收可以比较工作区中的 PNG、检查状态与尺寸矩阵、复查暂存版本及预演工程配置的页面流程。
- 全局 Design 打开 `lloom.design.json`，可在「平台」「画布」「画廊」间切换。「画廊」列出工程内的组件，支持按分组、组件和状态搜索。点击组件对照状态，点击状态单独预览。
- 使用底部按钮切换最近项目或查看配置。点击「新建页面」并确认创建后，空白页面绑定当前视口并写入项目目录。应用深链接使用 `codex://plugins/lloom@lloom/app/lloom.design?path=…`，将包含 `project`、`page` 和可选的 `platform`、`surface`、`viewport`、`state`、`object` 的应用内路径整体编码为 `path` 参数。

入口与草稿交接依赖客户端公开的 MCP Apps 扩展。维护进度与桌面验证范围见[主仓 Wiki](https://github.com/longyi-0x0/lloom/blob/main/docs/wiki/codex-plugin-slots.md)，对应[设计走查](https://github.com/longyi-0x0/lloom/blob/main/apps/design/docs/guides/interaction.md#作为插件)。CLI 检查仍可使用 [lloom CLI](https://github.com/longyi-0x0/lloom/tree/main/apps/cli)。

## 技能同步

请在 [lloom-skills](https://github.com/longyi-0x0/lloom-skills) 修改三个通用技能和参考文档。`host/lloom-codex/scripts/sync-skills.mjs` 会在插件构建时从工作区 `skills/` 生成插件副本。[lloom-codex](skills/lloom-codex/SKILL.md) 在本仓库维护。本仓库的 [同步工作流](.github/workflows/sync-lloom-skill.yml) 在 `main` 收到推送时和每天 UTC 03:17 运行，也可在 Actions 中手动触发。

工作流从 lloom-skills 的 `main` 镜像三个通用技能。有差异时由 GitHub Actions 提交到本仓库的 `main`。工程解析器由 `@lonyi/lloom-project` 提供。画廊、工程导航和画布组件由 `@lonyi/lloom-ui` 提供。

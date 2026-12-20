# lloom for Codex

在 Codex 中预览、检查和修改 `.lloom` 设计。插件提供 `lloom-document` 技能、品牌图标和建议提示词。

## 安装

在此目录运行

```sh
codex plugin marketplace add "$PWD"
codex plugin add lloom@lloom
```

新建 Codex 会话，在输入框通过 `@lloom` 选择插件，或用 `$lloom:lloom-document` 调用技能。可以试试「预览这个项目中的 .lloom 设计」。

技能使用 lloom CLI 检查文件和生成 SVG。已有通用 lloom MCP 连接时，也可以使用结构化查询、PNG 和提案工具。[CLI](https://github.com/longyi-0x0/lloom/tree/main/apps/cli) · [通用 MCP](https://github.com/longyi-0x0/lloom/tree/main/apps/mcp)

自定义文件侧窗、独立窗口和消息内交互预览是设计稿定义的宿主体验。[Codex 插件设计](docs/README.md)

## 技能同步

请在 [lloom 主仓库](https://github.com/longyi-0x0/lloom/tree/main/skills/lloom-document) 修改技能和参考文档。本仓库的 [同步工作流](.github/workflows/sync-lloom-skill.yml) 在 `main` 收到推送时和每天 UTC 03:17 运行，也可在 Actions 中手动触发。

工作流从主仓库的 `main` 镜像 `skills/lloom-document`，包括删除已移除的文件。有差异时使用 GitHub 自动提供的 `GITHUB_TOKEN` 提交到本仓库的 `main`，分支规则需允许直接推送。无需另配密钥。

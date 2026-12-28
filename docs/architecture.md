# Codex 插件边界

Codex 插件的 Codex 集成功能由 `host/lloom-codex` 自己实现。`server.mjs` 是插件自己的 MCP 入口，`src/` 下的模块负责预览 UI、工作区授权、项目导航、提案审阅和 Codex 草稿交接。

插件通过 `mcp.json` 启动自己的 `${PLUGIN_ROOT}/server.mjs`，同时注册外部的 `@lonyi/lloom-mcp` 服务。

`tools/lloom-mcp` 是独立的通用 MCP 服务。它面向 Codex CLI 和其他 MCP 客户端提供设计文件工具，可以单独通过 `codex mcp add` 注册。它不承载 Codex 插件的 UI、草稿交接或工作区授权流程。

通用的设计文件工具由外部 MCP 提供，插件不再复制这套通用工具实现。两套服务可以共享 lloom 的底层 npm 包，例如解析器、渲染器和项目模型。

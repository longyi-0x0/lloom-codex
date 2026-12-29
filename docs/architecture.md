# Codex 插件边界

插件通过 `mcp.json` 启动自己的 `${PLUGIN_ROOT}/server.mjs`。会话可调用 `lloom.show`、`lloom.check` 和 `lloom.verify_flows`。文件查看器、全局 Design 和会话面板通过 MCP Apps 调用界面专用工具。

Codex 直接编辑工作区源文件，设计检查沿用插件的工作区读权限。会话面板接受文件路径作为 Git 对照和验收的输入。

插件构建从工作区通用 MCP 同步流程检查逻辑，独立检出时使用插件随附的副本。独立 MCP 面向其他客户端及需要额外工具的工作流。[lloom MCP](https://github.com/longyi-0x0/lloom-mcp)

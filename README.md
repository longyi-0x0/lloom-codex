# lloom-codex

## 技能同步

请在 [lloom 主仓库](https://github.com/longyi-0x0/lloom/tree/main/skills/lloom-document) 修改技能和参考文档。本仓库的 [同步工作流](.github/workflows/sync-lloom-skill.yml) 在 `main` 收到推送时和每天 UTC 03:17 运行，也可在 Actions 中手动触发。

工作流从主仓库的 `main` 镜像 `skills/lloom-document`，包括删除已移除的文件。有差异时使用 GitHub 自动提供的 `GITHUB_TOKEN` 提交到本仓库的 `main`，分支规则需允许直接推送。无需另配密钥。

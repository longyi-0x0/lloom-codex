# lloom for Codex 设计

用户可以直接在 Codex 对话中生成、渲染和迭代 lloom 源码，需要时再保存为文件。已有设计可以从右侧「文件」进入组件画廊或项目画布。

## 插槽

| Codex 扩展点 | lloom 用法 | 范围 |
| --- | --- | --- |
| 右侧「文件」的默认打开视图 | `*.lloom` → lloom Gallery，精确文件名 `lloom.design.json` → lloom Design。保留「查看源码」入口。 | 目标体验，依赖宿主文件打开和嵌入面板能力 |
| 插件目录及输入框入口 `interface` | 名称用 `lloom`，描述说明可以预览、检查和修改 `.lloom`。用同一品牌图形提供 `logo` 和 `composerIcon`。用户可以在桌面端输入 `@` 选择插件。 | 首版 |
| 建议提示词 `interface.defaultPrompt` | 「预览这个项目中的 .lloom 设计」「检查 .lloom 文件并定位问题」。点击后由宿主发起对话。遇到多个候选文件时先请用户选择。 | 首版 |
| 技能 `skills/lloom-document/SKILL.md` | 指导 Codex 定位文件和 Region，处理状态、尺寸和导入，按「检查 → 渲染 → 预览草稿 → 写回」组织结果。技能也能从对话中显式调用。 | 首版 |
| 打包 MCP `mcp.json` | 通过 `npx -y @lonyi/lloom-mcp` 启动本地服务。实现时选定并锁定验证过的版本。工具调用传入绝对文件路径，导入仍按来源文件解析。 | 首版 |
| 对话中的即时渲染 | 从自然语言或粘贴的 `lloom` 源码直接生成会话内预览。以源码为准，支持复制、追改和按需保存。 | 首版设计，需要新增源码渲染入口 |
| 已有文件的工具结果 | `lloom.render` 的 PNG 作为预览，回答带源码链接、Region、状态和画布尺寸。`lloom.check` 的警告用文本列出。多状态用 `states` 请求，按声明顺序和相同比例输出，必要时分页。 | 首版 |
| 上手技能 `onboardingSkill` | 首次使用遇到 Node.js 缺失、MCP 启动失败或工作区里找不到文件时，由工作流说明下一步。独立的安装后引导待部署验证后再评估。 | 后续 |
| MCP App UI 与 `apps` 映射 | 可以探索用于切换 Region、状态或尺寸的交互预览。`apps` 指向已注册的 MCP 服务映射。该方案需要额外验证本地工作区文件的访问方式和宿主支持。 | 后续 |
| 生命周期 hooks | 本地安装的桌面插件可以注册生命周期事件。当前预览、诊断和写回均有明确的用户请求入口，首版无需随会话或工具事件运行。 | 暂缓 |

Codex 绘制插件详情页、安装按钮、建议提示词卡片和对话框。lloom 通过插件清单提供名称、简介、图标和建议提示词。设计稿展示 lloom 提供的内容和状态，宿主区域用示意布局。官方文档：[Codex 插件](https://developers.openai.com/codex/plugins)、[插件打包](https://developers.openai.com/codex/plugins/build)、[MCP 配置](https://developers.openai.com/codex/mcp)。

## 对话内生成与渲染

工程配置的 `surfaces` 列出四个宿主空间。每个空间用 `viewport` 指定一个局部视口。「Codex 对话页」提供 860 × 514 的宿主外框。标题、请求气泡和输入框来自宿主背景。消息内预览独立设计为 764 × 316 的局部画布，放在宿主的 (48, 98)。结果区包含渲染内容和全屏、查看源码等操作。

用户说「画一幅山湖晨雾，有日出和雪峰」，或直接粘贴一段 `lloom` 代码。Codex 将完整源码直接交给渲染工具，画面铺满消息结果区。右上角常驻「全屏」。指针进入画面时浮现「查看源码」和「另存为」，控件叠在画面上，避免画面移位。键盘焦点进入画面或轻触画面也会显示操作。用户可以全屏看图，再继续说「给天空换成淡紫色」。插画、流程图、布局草图和界面设计都可以用这条流程，无需工作区、工程配置或临时文件。

全屏后画布占据视口。移动指针、触摸画面或按 Tab 可唤出「返回对话」「查看源码」和悬浮输入框。提交修改后在同一画布更新结果，可查看上一版。输入框编辑期间保持可见，Esc 返回原消息。山景预览按比例铺满并从中心裁切，复制与保存仍使用完整源码。带标签或需要完整边界的画面采用适配视口的完整显示。

| 状态 | 行为 |
| --- | --- |
| `Preview` | 消息内直接展示渲染结果，只显示「全屏」。 |
| `PreviewHover` | 悬浮时显示「查看源码」和「另存为」，「全屏」固定在同一位置。 |
| `Source` | 源码铺满同一结果区，右上角常驻「返回画面」。 |
| `SourceHover` | 悬浮时显示「复制源码」和「另存为」。两项操作使用当前版本的完整文本。 |
| `Revised` | 后续指令基于用户引用的版本生成新源码与新预览。旧消息仍可查看原来的版本。 |
| `Invalid` | 当前源码有错误时，展示行列和原因，保留源码供修正。修复失败时仍可回看旧版本，不把旧图标为新结果。 |
| `InvalidHover` | 在报错结果上悬浮时显示「复制源码」，方便修正。 |
| `Saved` | 用户明确给出保存指令后，写入所选路径并返回可打开的 `.lloom` 链接。目标已存在时按用户意图处理覆盖。 |
| `Focus` | 全屏看图，暂时收起对话和控件。 |
| `FocusEditing` | 唤出悬浮控件和输入框，留在画布上继续画。 |
| `FocusRevised` | 新版本原位替换画面，提供「上一版」入口。 |

建议新增只读工具 `lloom.render_source`，以 `source` 字符串为必填输入，复用渲染选项 `target`、`state`、`width` 和 `height`。Core 在内存中读取文本，渲染器返回预览。工具结果包含实际 Region、状态、画布尺寸和诊断。会话素材使用显式尺寸和同段源码内的 Region、Token。若源码引用外部文件或依赖工程视窗，缺少解析上下文时提示具体依赖，并让用户提供内容或改走工作区文件流程。

现有 `lloom.render` 接受文件或提案。新增源码入口后，可先用 MCP 图片结果和标为 `lloom` 的代码块把画面与源码一起交付在同一条回复。设计稿中的「预览／源码」切换、复制与保存按钮代表交互预览界面，具体控件需要验证 Codex 对 MCP App 的支持。公开插件清单暂未发现注册自定义 Markdown 代码块渲染器的入口，技能可将 `lloom` 代码块显式送去渲染。 [现有 MCP 工具](https://github.com/longyi-0x0/lloom/tree/main/apps/mcp#工具使用工作流) · [Codex 插件文档](https://developers.openai.com/codex/plugins#build-your-own-plugin)

[对话内设计稿](inline.lloom) 展示上述十一种状态。画面、源码和错误状态统一使用深色圆角浮层按钮。单独渲染 `MountainLake` 可查看完整山景插画。内嵌与全屏状态有意按比例裁切，`check` 会报告超出画布。

## 右侧文件视图

在 Design Web 中打开本插件的根目录，即可按页面和 Surface查看文件视图。组件画廊和项目画布都在 [files.lloom](files.lloom) 中维护。对话侧窗提供 666 × 626 的局部画布，独立窗口收起对话栏后提供 966 × 626。视窗外框为 1180 × 682，由 [工程配置](../lloom.design.json) 引用的 SVG 提供。

用户点击右侧「文件」中的文件即可查看设计，无需先在对话中调用技能。切换文件时，右侧标题和内容跟随选中的真实文件。侧栏保持当前文件选中，关闭预览回到文件列表。普通文件沿用宿主的打开方式，同一工作区的同名文件按完整路径区分。

| 文件 | 默认视图 | 操作 |
| --- | --- | --- |
| `*.lloom` | lloom Gallery，按 `@gallery` 路径分组展示当前文件的 Region，保留未分组内容。 | 筛选组件或状态。点击多状态组件先看状态对照，再打开单张预览；单状态直接打开预览。返回恢复筛选和滚动位置。 |
| `lloom.design.json` | lloom Design，以该配置所在目录为项目范围，按 `@page` 路径分组，同一页面的视窗版本并排展示。 | 筛选页面或视窗，点击画板打开预览。从「编辑工程配置」在画布内修改 JSON，预览视窗尺寸和画板数量，再保存并应用。 |

两种视图都提供「查看源码」。打开 `lloom.design.json` 的源码显示原始 JSON，打开组件或画板的源码定位到对应文件及 Region。若组件没有结果，显示空态并保留清除筛选入口。文件解析失败时在右侧显示位置和原因，并保留源码入口。项目中的局部错误与有效画板可同时展示。

画廊沿用 VS Code 最新版的顶部面包屑。预览时点击「全部 Region」回到总览，点击 Region 名回到状态对照。Esc 返回上一级。总览与状态对照分别记住网格缩放档位和滚动位置，缩放调整列宽和缩略图高度，标签字号保持固定。单张预览右侧按声明顺序列出状态缩略图，切换时同步更新面包屑和选中标记，无需返回对照。 [VS Code 画廊缩放与状态缩略图](https://github.com/longyi-0x0/lloom-vscode/commit/2c2230e7f6cd1e2c06eda22d2cb79bca5e58ce32)

配置编辑在项目画布上保留草稿。校验通过时，草稿驱动视窗和画板预览。无效时保留最近有效画面、显示诊断并禁用「保存并应用」。取消恢复已保存配置。保存将有效配置写回原文件并刷新画布。若磁盘版本已变，保留草稿，提示重新加载后再应用，避免覆盖外部改动。

### 宿主接入

VS Code 通过 `contributes.customEditors` 为两类文件注册默认视图。查阅 Codex 公开插件清单，暂未发现等效的文件名关联、接管「文件」点击或注册右侧自定义编辑器的接口。这里的默认打开行为需要 Codex 宿主提供扩展点，或通过宿主改动实现。现有插件可用对话入口提供预览，MCP App 可继续验证交互预览能力。 [VS Code 设计稿](https://github.com/longyi-0x0/lloom/blob/main/apps/design-web/docs/vscode.lloom) · [Codex 插件清单](https://developers.openai.com/codex/plugins/build#manifest-fields)

### 画面

[文件视图设计稿](files.lloom) 包含九种状态。

| 状态 | 画面 |
| --- | --- |
| `Gallery` | 选中 `.lloom`，显示筛选框、网格缩放和 Region 缩略图。 |
| `Compare` | 从顶部面包屑导航，在 100% 网格比较默认和提交中状态。 |
| `CompareCompact` | 同一状态网格缩小到 75%。 |
| `Preview` | 预览提交中状态，右侧显示可直接切换的状态缩略图。 |
| `PreviewDefault` | 直接切到默认状态，缩略图高亮与面包屑同步。 |
| `Project` | 选中 `lloom.design.json`，显示同一页面的视窗画板。 |
| `Config` | 工程配置抽屉打开，有效草稿实时更新画板尺寸。 |
| `ConfigInvalid` | 标出无效视窗宽度，保留最近有效预览并禁用保存。 |
| `Source` | 从项目画布切换到原始 JSON。 |

## 已有文件的对话流程

「Codex 工具结果」视窗展示 Codex 对话中的工具输出。当前预览和待确认草稿共用 [工具结果预览页](codex.lloom) 的 740 × 210 内容区。对话框架、标题和结果元数据作为宿主示意，内容区由 lloom 绘制。

| 设计状态 | 用户看到的内容 | 工具与行为 |
| --- | --- | --- |
| `Preview` | 文件、Region、状态、尺寸和当前 PNG。 | 需要时用 `lloom.outline` 确认目标，再用 `lloom.check` 和 `lloom.render` 读取当前版本。 |
| `Draft` | 草稿 PNG、修改摘要、检查结果和待确认提示。 | 用 `lloom.propose` 生成 `proposalId`，再对该提案运行 `lloom.check` 和 `lloom.render`。用户通过对话确认写回。 |
| `Applied` | 已写回的源码链接和改动摘要。 | `lloom.apply` 成功后报告结果。 |
| `Stale` | 源文件或导入已变化，说明需要重新预览。 | 原提案过期时从当前版本重新读取、生成和检查提案，再交用户确认。 |
| `CheckFailed` | 文件、出错位置、错误和处理方式。 | 检查出错时报告最相关的诊断。可渲染的警告仍随预览附上。 |

文件引用应使用 Codex 支持的可打开路径。遇到多个候选状态时报告状态列表，预览应标明实际渲染的状态和尺寸。用户授权写回后才应用提案。独立设计文件、PNG 和 SVG 的导出按请求提供。工具输入输出详见 [lloom MCP](https://github.com/longyi-0x0/lloom/tree/main/apps/mcp#工具使用工作流)。

## 渲染设计稿

设计稿使用仓库内置语法，可独立渲染。以下命令在 lloom 仓库根目录运行。将 `--state` 替换为表中的 ID 可查看其他状态，`--width 1040` 可查看宽屏效果。

```powershell
node apps/cli/cli.cjs check .lib/lloom-plugin/codex/docs/codex.lloom
node apps/cli/cli.cjs check .lib/lloom-plugin/codex/docs/files.lloom
node apps/cli/cli.cjs check .lib/lloom-plugin/codex/docs/inline.lloom
node apps/cli/cli.cjs render .lib/lloom-plugin/codex/docs/inline.lloom --state Preview
node apps/cli/cli.cjs render .lib/lloom-plugin/codex/docs/inline.lloom --state PreviewHover
node apps/cli/cli.cjs render .lib/lloom-plugin/codex/docs/inline.lloom --state SourceHover
node apps/cli/cli.cjs render .lib/lloom-plugin/codex/docs/files.lloom --target GallerySide --state Gallery
node apps/cli/cli.cjs render .lib/lloom-plugin/codex/docs/files.lloom --target ProjectSide --state ConfigInvalid
node apps/cli/cli.cjs render .lib/lloom-plugin/codex/docs/codex.lloom --state Draft --width 1040
```

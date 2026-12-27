# 从选区到局部补丁

## 确定范围

从选区或截图确认文件、页面、Surface、视口、状态、条件、实际尺寸和要保持不变的内容。只取与任务有关的上下文。MCP 用 `outline` 获取目标和版本，大文件可先用 `depth: 0` 看 Region 清单，再按目标展开。`query` 可按类型、名称、状态或局部矩形缩小范围。`inspect` 的 `sourceOffset: 0` 可读取局部 DSL，按 `nextOffset` 继续。改写时以原文件为准。

以仓库 `examples/wave/application.lloom` 中主窗口播放页的封面为例，分别检查三个目标。

| inspect 目标 | 怎样使用结果 |
| --- | --- |
| 实例 `Player.Content.art22_124` | 看 `object.definition`、`sharedBy`、坐标和属性。只改这一处时优先改父层中的外框、实例参数或实例选择的子状态。 |
| 所属层 `Player.Content` | 看 `object.states`。播放、暂停、缓冲都包含该层时，改一次实例会改变三个状态。只改暂停时，将差异拆到专用层，调整对应状态，避免原对象和替代对象同时绘制。 |
| 共享定义 `Cover0` | 看 `definitionReferences` 和 `sites`，再按 `query` 的 `type: "Cover0"` 找调用点。沿父组件追到画板，检查实例参数、状态和实际尺寸。 |

`sites` 针对目标所属 Region，最多列出 32 处。工具统计已加载文档内的直接引用，编组内、其他入口、未选条件或其他文件中的使用还需核查源码和导入方。`query` 可受默认状态过滤，查其他状态时显式传 `state`，用 `outline` 核对全部声明。不要把引用次数当作画板数。若不同解释会改变修改范围且现有上下文无法判断，先澄清。未核实的影响要说明。

## 修改交互时

用 `inspect` 查看 Region 的 `object.states` 中的 `default: true` 和 `object.events`。改默认状态还会影响未指定状态的实例与初始事件。重命名对象或状态后，核对 `on` 的目标和 `in`、实例的 `state`、`@setState`、父级接收的事件名及工程中的 `flows.event`。注解参数和跨文件配置需要单独检查。MCP 的 `state` 操作用于编辑状态成员和名称，新增默认标记或事件声明可编辑源码或替换对应 Region。

## MCP 草稿

以 `project` 主题的书架工程为例。要修改第一张卡片的标题，用 `inspect` 读取 `Main.lloom` 的 `Library.Content.first`，把返回的 `revision` 填到 `baseRevision`，替换绝对路径后调用 `propose`。

```json
{
  "file": "/path/Main.lloom",
  "baseRevision": "替换为原稿 revision",
  "operations": [
    { "op": "update", "target": "Library.Content.first", "set": { "title": "新标题" } }
  ]
}
```

返回的 `proposalId` 代表未保存的草稿。分别用原稿 `file` 和草稿 `proposalId` 调用 `check`、`render`，每次二选一。验证 `Library` 两个状态下第二张卡片都保持原样。需要看源码差异时在提案中传 `includeSource: true`。仅在任务授权写回时 `apply`，只审阅或试方案时保留原稿。版本变化或提案失效时重新定位并生成，避免覆盖新编辑。

单次提案只针对一个文件。共享定义应在声明文件中编辑。检查多文件改动时在隔离的工程副本中保留配置、资产和相对路径，从消费组件的页面重新渲染。MCP 的版本可包含依赖，CLI 的版本来自当前源文件，分别读取，避免混用。

## CLI 与操作格式

复用 `outline` 或 `query` 返回的 `target`。定义路径从 Region、图层开始，可通过具名编组定位元素，各段以点分隔，id 中自带的点编码为 `%2E`。匿名元素用图层内从零开始的下标，例如首个元素匿名时写 `@0`。下标在插入、移动和删除后会变化，批量删除匿名元素时按下标降序处理。

以仓库的 `packages/lloom-ui/docs/components/panel.lloom` 为例，在其所在目录从 `lloom outline panel.lloom` 的 JSON 结果取 `revision`，写入 `edit.json` 的 `baseRevision`。

```json
{
  "baseRevision": "替换为原稿 revision",
  "operations": [
    { "op": "update", "target": "Panel.Dashboard.reviews", "dx": 4 }
  ]
}
```

```sh
lloom propose panel.lloom --operations edit.json > proposal.json
```

结果的 `after` 是完整草稿。检查或渲染时可将 `after` 写到另一个 `.lloom` 文件。使用 JavaScript 时直接调用 `proposePatch({ source, baseRevision, operations })`，用 `await revision(source)` 计算版本。原稿有变化时，基于新版本重新定位并生成补丁。

保留未修改的 Token、锚点、百分比、注解和事件。检查草稿差异，避免把求值后的预览坐标写死。

一次提案可包含 1 至 100 项操作，每项按上一项完成后的结构定位，最终文档整体验证。只更新元素字段或替换 SVG 局部时，未触及的源文本保持原样。结构操作可能规范化整份文档的排版。

| 操作 | 用法 |
| --- | --- |
| `update` | `dx`、`dy` 相对移动。用 `set` 更新元素 id、坐标、尺寸、内容、样式或实例参数，属性值为 `null` 时移除覆盖。还可改 Region 尺寸和已声明参数默认值，或改图层的显示名。 |
| `svg` | 目标为一个 SVG 元素。用 `text` 替换唯一匹配的 `before`。 |
| `insert` | `source` 为单个 DSL 片段。向 `$` 插入 Region，向 Region 插入图层，向图层插入元素。`index` 从零开始，省略时追加。 |
| `replace` | 用 `source` 替换同类片段。改名时同步处理引用。 |
| `move` | 在同一 Region 内用 `to` 指向目标容器。移出后再按 `index` 插入。 |
| `remove` | 移除目标并同步更新引用和状态。移除第一个 Region 会改变入口。 |
| `state` | 目标为 Region，`id` 指定状态，`layers` 从底到顶排列。可附 `name`。`layers: null` 删除状态。 |
| `extract` | 目标为图层，以 `start` 和 `count` 选择连续的矩形、圆或实例。`name` 是新 Region id，`id` 是替代实例 id。自动换算坐标后检查裁剪，尤其是边缘描边。含文字、路径或 SVG 的组件需要手工确定边界并换算坐标。 |

## 保留约束来源

查看所属 Region 的源码，必要时从 `inspect` 的 `sourceOffset: 0` 开始按 `nextOffset` 续读。按声明、原文和次序定位一条约束，保留其余同名项和 `///` 说明。不能将注解数组转换为按名称覆盖的字典。

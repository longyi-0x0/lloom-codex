# DSL 与组合

试稿时按空间直接画，允许在同一画布上反复调整。画面成形后按功能复查 Region。文件树与编辑区即使各只出现一次，也应分别有自己的 Region。一个功能内部的背景、文字和选中效果可以分层绘制。源码的声明顺序只约束写法，无需按这个顺序做设计决定。

使用 UTF-8。第一个 Region 是文件入口。可单独声明 Token。每个 Region 至少包含一个普通图层或浮层。当前绑定下的 Region ID 在模块中唯一，普通层和浮层共用一个 ID 空间，状态 ID 在 Region 内唯一。同一层或编组内的直接子元素 ID 不得重复。给需要选中、编辑或触发事件的对象稳定命名。图层和状态可在 ID 后加带引号的显示名。

```lloom
region Workspace (200, 120) {
  layer Panel "信息面板" {
    rect surface (12, 12, 176, 96) { fill: #ffffff stroke: #7b9a91 radius: 8 }
    text title (24, 40) "发布状态" { size: 16 color: #183746 }
    Status release (24, 56, 152, 32) { label: "待审核" state: "Named" }
  }
  layer Background "工作区背景" {
    rect canvas (0, 0, 200, 120) { fill: #dce9e4 }
  }
  default state Full { Background Panel }
  state BackgroundOnly { Background }
  on press Panel.release in Full -> openStatus
}

region Status (152, 32) {
  prop label = "状态"
  layer Label {
    text title (12, 21) label { size: 14 color: #183746 }
  }
  layer Boundary {
    rect boundary (0.5, 0.5, 151, 31) { fill: #e0f2fe stroke: #5c86a2 }
  }
  state Named { Boundary Label }
  on click -> press
}
```

- 普通图层共享 Region 的整张画布。默认靠前的层在上，同层元素靠后的在上。状态按从底到顶的顺序列出可见图层和浮层。
- 实例使用父 Region 的局部坐标，原点在左上角。子 Region 按实例实际宽高计算内部坐标。需要整体缩放的缩略图用 `scale Status thumb (0, 0, 76, 16)`。支持前向引用及多次实例化，禁止循环引用。每个 Region 的展开深度上限为 32，图层和元素总数上限为 20,000。
- 在图层前声明 `prop`。裸参数名可用于文本、路径、样式和向子实例传值。实例的 `state` 使用固定的子状态 id。宽、高和半径为正数。
- 百分比按本轴的画布尺寸计算。`center` 居中，`end(16)` 保持右边距或下边距 16，尺寸 `toEnd(16)` 从起点延伸至末端向内 16。同轴使用 `toEnd` 时，起点不能是 `center` 或 `end`。
- 在参数之后、图层之前可声明 `minSize (480, 320)` 或 `maxSize (1200, _)`，`_` 表示该轴不限。默认尺寸必须符合范围，普通实例越界时仅提示，`scale` 按缩放前尺寸检查。
- 在参数之后、图层之前可独立声明 `col (12, 24, 16)` 和 `row (8, 20, 10)`，依次指定该轴的数量、单侧边距和间距。`(5c, 2r, 4c, 3r)` 从第 5 列、第 2 行开始，跨 4 列、3 行。行列均从 1 开始，子 Region 需要自行声明栅格。
- 图元包括 `rect (x,y,w,h)`、`circle (cx,cy,r)`、`text (x,y) "内容"`、`path "M0 0 L10 10"`，也能用 `svg """…"""` 嵌入静态片段。图元样式支持 `fill`、`color`、`stroke`、`strokeWidth`、`radius`、`size`、`weight`、`align`、`opacity`。两项坐标的文本以 y 为基线。四项坐标指定文本框左上角和宽高，例如 `text intro (12, 24, 180, 48) { content: "项目说明" wrap: true size: 14 lineHeight: 20 }`。换行按估算字宽，框外会裁剪。
- 内置图标使用 `icon add (x,y,width,height) { name: "add" color: #243142 }`，可通过 MCP 的 `lloom.icons` 查询名称。连接器使用 `connector link { from: "card.right" to: "details.left" route: "orthogonal" end: "arrow" }`，端点引用同一层或编组内的具名元素，支持 `straight`、`orthogonal` 和 `curve` 路线。
- 用空白分隔元素和属性。普通字符串采用 JSON 转义，三引号保留原始文本。标识符以中文、英文字母或下划线开头，可包含数字和连字符。带空格的元素 id 写作 `rect @"画布 背景" (0,0,80,40)`。坐标不支持通用算式。

## 选择组合方式

- 普通层表达遮挡。同层对象用位置、尺寸和间距表达对齐与并列。上例的面板底色先画，标题与状态实例后画。坐标不会自动避让，调整侧栏后检查邻接主区。允许有意的重叠与留空。
- `group item (12, 16) { rect bg (0, 0, 80, 24) }` 平移原点，沿用所在画布的尺寸和栅格。需要独立边界、局部布局或状态时用子 Region，即使只用一次。
- 菜单要越过祖先裁剪时，在 Region 中与普通层并列写 `portal Menu (12, 52, 160, 96) { … }`，用 `state Open { Panel Menu }` 显示。浮层位置相对所属 Region，内部坐标相对浮层，内容受自身边界裁剪。所有普通内容绘完后再合成浮层。
- 跨组件共享视觉值用 `token Accent = #167552`，样式里写 `fill: Accent`。实例需要分别传值时用 `prop`。跨文件用 `import { Accent, Button } from "./controls.lloom"`，避免循环引用。
- 普通注解 `@name` 由宿主解释。条件注解如 `@!theme("Dark")` 选择 Region 或 Token 声明，互斥选项应提供同名同类声明。状态控制图层，几何按实际尺寸计算。调宽不会自动切状态或选主题。

## 初态和事件

每个 Region 最多一个 `default state`。预览或运行时显式选择的状态优先，其次是实例的 `state: "Named"`，再用组件声明的默认状态。三者都没有时，Core 合成所有普通层并隐藏本 Region 的浮层。声明顺序、`state Default` 和 `state default` 都不会指定初态。需要确定初始画面时用 `default state`，无需 `@initial`。

`on 事件类型 [目标路径] [in 状态ID] [-> 对外名称]` 与图层、状态同级。目标相对当前 Region，从层开始，经具名编组到图元或实例。省略目标表示整个 Region。不能用匿名下标或穿过实例访问组件内部。

- 上例中 `Status` 用 `on click -> press` 对外传出 `press`。父级用 `on press Panel.release in Full -> openStatus` 接收，向外传出 `openStatus`。箭头只给事件命名，后面不写动作或脚本。
- 没有箭头时，`on click Panel.title` 输出 `Panel.title.click`，`on click` 输出 `click`。跨组件和工程流程建议用稳定别名。
- `in Full` 限定事件在哪个状态生效。隐藏层上的目标不会触发。同一类型和目标在同一作用域只绑定一次，当前状态专用的绑定优先于通用绑定。
- Core 解析可用事件及其注解。Design 运行时解释 `@setState("状态ID")` 并派发页面事件，其他宿主可以自行处理。完整示例见 `project` 主题。

## 插槽

当多个实例共用空间安排，内部元素却由各自的调用方决定时，可以用插槽。比如同样的卡片外框里，一张放头像和简介，另一张放图表。可以从直接绘制的版本逐渐提取，或继续保留独立画法。

在参数区写 `slot Content`、`slot Actions = Action`，在层内用 `Content body (16, 16, toEnd(16), toEnd(64))` 放置。一个槽可放置多次，每处独立布局，跟随所在图层的状态和绘制顺序。调用方每个槽只能填一次。

```lloom
Card profile (20, 20, 360, 200) {
  Content { text title (0, 20) username }
  Actions: Action { label: "关注" }
}
```

内联的 `username` 取调用方参数。也可写 `Content: ProfileContent`，其局部画布同样是 328 × 120。省略 Actions 使用 Action，写 `Actions {}` 则留空。空位不引起其他元素重排。

内联元素的事件在调用方声明，例如 `on click Main.profile.Actions.follow -> followUser`。Actions 是调用处的插槽名。若按钮自己发布 press，调用方接收 press。Design 优先匹配调用方对内联目标的绑定，否则尝试容器放置点。独立 Region 的内部路径不可穿透。

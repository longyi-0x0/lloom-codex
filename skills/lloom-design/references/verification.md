# 渲染验收

## 选择检查方式

- **版本**。编辑前记录基准。用相同的文件依赖环境、Region、状态、条件、尺寸与取景对照原稿和草稿。先看整个页面，再看局部。检查指定对象、周围未授权改动的内容和复用它的页面。拆分或重构时逐状态比对，像素差异需结合实际画面判断。
- **状态**。先省略 `state` 渲染初态，对照显式指定的 `default state`。没有显式状态和默认状态才合成所有普通层。再检查受影响的状态。浮层用 `viewport: "visible"` 看完整范围，用 `"design"` 看画布内裁剪。这个参数控制取景，工程中的 `@viewport` 绑定宿主空间。
- **交互**。静态渲染不会派发事件。用 Design 运行工程，从 `@entry` 实际触发局部切换、取消、跳转和返回，核对其他实例未被误改。点击无效时依次查当前状态和目标可见性、子组件输出与父级接收名、`@setState` 所属实例、根 Region 输出与当前 Surface 的 `flows.event`。只验证了静态图时说明运行行为尚未验证。
- **尺寸**。检查默认尺寸、实际实例尺寸及有代表性的窄宽布局。用同样的 `width`、`height` 检查和渲染。独立组件预览无法替代父级里的实际参数、裁剪与遮挡。
- **工程**。检查受影响的文件和引用入口。核对页面与 Surface、具名视口、起始页、流程两端。文件级 `check` 不覆盖整套流程。独立页面可能提示“入口未引用”，结合页面或画廊用途判断，保留有意的留白、重叠与越界。

## MCP 批量预览

以下请求中的 `file` 换成工程主稿的绝对路径。使用工程参考中的书架示例。

```json
{"file":"/path/Main.lloom","target":"Library","states":"all","format":"png"}
```

将上面的参数传给 `render`。单个 Region 可传 `states: "all"` 或状态 ID 数组，默认每页 4 项。用 `comparison.nextOffset` 作为下一次的 `offset`，保持其余参数相同，直到为 null。单独看细节用 `state`。两者都要求 Region 目标或默认入口，不能与图层、元素目标混用。没有状态的 Region 省略两者。

```json
{"file":"/path/Main.lloom","states":"all","format":"png","pageSize":6}
```

启用画廊工具时，将第二组参数传给 `gallery`，按顶层 `nextOffset` 翻页，不传 `format` 可先列清单。只收录该文件本地声明且带 `@gallery` 的 Region。其他页面需在对应文件逐一选取。先看联系表，再放大关键状态检查文字、对齐和细节。提供 `analyze` 时可辅助检查遮挡和文本溢出。能渲染、已目视检查和已在宿主中操作是不同结论，交付时按实际覆盖说明。

## CLI 和渲染 API

以下命令在仓库的 `packages/ui/docs` 目录使用发布面板示例。

```sh
lloom check panel.lloom
lloom render panel.lloom --target Panel --state Full > panel.svg
lloom render panel.lloom --target Panel.Dashboard.trend > trend.svg
```

读取 `check` 输出的 `rows`，其中会报告入口未引用的定义、越界对象、超出适用尺寸范围的实例和非等比缩放。检查响应式布局时，给 `check` 和 `render` 传入相同的 `--width` 或 `--height`。渲染实例用实际参数并裁到实例矩形，渲染父 Region 则能检查实例与周边的间距和遮挡。

用 `@lonyi/lloom-renderer-svg` 的 JavaScript API 选取状态、矩形或图层。

```js
import { readDocument } from "@lonyi/lloom-core";
import { renderPlan } from "@lonyi/lloom-renderer-svg";

const document = readDocument(source);
const comparison = renderPlan(document, { target: "Panel", states: ["Full", "DashboardOnly", "BackgroundOnly"] });
const crop = renderPlan(document, { target: "Panel", area: [24, 96, 632, 104], labels: true });
```

这两个调用使用发布面板示例的状态和坐标。用返回值的 `markup` 预览 SVG。单个状态用 `state`，图层选择用从顶到底的 `layers`。用 `states` 对照多个状态，或用 `tiles: true` 平铺图层，一次最多 16 项。对照和平铺分别调用，裁剪、编号和单实例渲染需要另行调用。编号最多 60 个，与返回的 `legend` 一一对应。

对照原稿和草稿，检查文字截断、遮挡、描边裁剪、对齐和状态是否清晰。区域检查用圆的包围盒、两项坐标文字的基线锚点或四项坐标文字的文本框，路径与嵌入式 SVG 没有自动边界。视觉结果以实际渲染为准。展示含内嵌 SVG 的文档时，使用隔离的图片上下文。

## 区分画面和行为

静态渲染检查外观，原型检查触发路径。按稿实现时还要在真实宿主逐条验收约束，例如使用长列表验证独立滚动、用短列表验证滚动条隐藏。保留每一条同名要求的结果和证据，无法操作的标明未验证。

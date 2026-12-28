# 设计工程与多文件组织

接手工程时从目标文件向上找最近的 `lloom.design.json`。在工程内查找 `@page` 和 `@viewport`，沿相对导入追到组件。先确定本次要看的页面、宿主空间、视口、状态与文件。CLI 和 MCP 可以按工程配置解析尺寸，单个文件的 `outline` 或 `gallery` 只能覆盖其中一部分。

## 划分宿主背景和产品内容

先根据宿主接口确认产品能提供什么。纯宿主页面没有产品内容时不建 Surface，整页由产品绘制时可直接用完整画板。部分嵌入时，把宿主界面做成相对工程配置路径引用的 `background`，留出产品内容的位置。

例如插件只提供图标、简介和两条建议语时，宿主绘制的标题、按钮底板、箭头和分隔线放进背景。用 `viewports` 为分散的内容分别指定矩形，各 Region 共享同一个 `@page`，通过不同的 `@viewport` 绑定。只有一个连续区域时用 `viewport`。不要把宿主按钮的点击行为写进产品组件。

「仅看内容」应只剩产品的图标和文字。「显示宿主」时检查各区域的相对位置、裁剪和文字是否重复。单独渲染 Region 只能验证局部内容。

## 选择画板和状态

- **页面**用 `@page("完整路径")` 收集。同一页面在不同 Surface 复用路径。配置里无需列出 pages。用 `@entry` 标注 Surface 的起始页。
- **平台**用 `surface` 定义一个未命名的界面空间，或用 `surfaces` 定义主窗口、菜单栏弹窗或插件侧窗等具名空间。两者同时出现时只读取 `surfaces`。页面路径、平台和空间共同标识一张画板。仅宽度不同且布局相同时，可共用自适应子 Region。内容或导航变化时分别设计。
- **视口**决定内容在 Surface 内的位置。整面使用时省略视口配置。只有一块局部区域时用 `"viewport": {"x":20,"y":40,"width":320,"height":480}`。两种情况下，`surface` 写 `@viewport("桌面端")`，`surfaces` 写 `@viewport("Codex/侧窗")`。具名视口用 `viewports`，引用时追加 `/视口名`。矩形须在外框内，内容从各自的 (0,0) 开始。同页同 Surface 的各视口合成一张画板，按配置顺序绘制。
- **状态**表达同一画面的变化，如抽屉展开、选中或弹窗。Design 对照画板时各视口优先匹配同名状态，找不到时依次使用自己的默认状态、首个状态，无状态则合成普通层。运行时每个视口和组件实例各自维护状态。
- 同时有 `@page` 和 `@viewport` 时可省略尺寸，继承配置中对应的视口。预设值如 `mobile` 只用于配置。显式宽高优先。独立组件和无视口的页面自行声明宽高。`@gallery` 仅用于画廊收录。

## 让 Design 运行交互

- 用 `@entry` 选起始页，用 `default state` 选 Region 初态。没有显式状态和默认状态时，带 `in` 的绑定不会自动启用。
- 将一个 `@setState("Selected")` 写在对应的 `on` 上方，参数指向声明该绑定的 Region 内的状态 ID。子组件发出 `press`，父级接收时附带注解，即可只切换当前父实例。进入其他页面或退出运行后，本页运行状态结束。
- 跨页时让子组件的事件逐层传到页面根 Region。在平台下配置 `flows`。每项包含 `from`、`to` 和 `label`，两个端点都填写完整的 `page` 路径。平台使用 `surfaces` 时，端点还要填写 `surface` 空间名。`event` 匹配出发页根 Region 的对外事件名。同一 Surface 的同一出发页每个事件只绑定一次。省略 `event` 时，运行预览保留底部跳转按钮。
- Design 运行预览接收 `click`、`pointerEnter`、`pointerLeave` 和画板聚焦后的 `keydown`、`keyup`。自定义事件名需由组件或宿主发出。

## 可直接保存的三文件工程

按以下相对路径保存，在 Design 中从「书架」运行。点击「沿河散步」选中第一张卡片，再点一次取消。选中后点「打开笔记」进入阅读页，点「返回书架」回到浏览状态。第二张卡片用来对照复用效果。

### lloom.design.json

```json
{
  "name": "读书笔记",
  "platforms": {
    "桌面端": {
      "surface": { "width": 480, "height": 280 },
      "flows": [
        {
          "from": { "page": "书架" },
          "to": { "page": "笔记/阅读" },
          "event": "openNote",
          "label": "打开笔记"
        },
        {
          "from": { "page": "笔记/阅读" },
          "to": { "page": "书架" },
          "event": "back",
          "label": "返回书架"
        }
      ]
    }
  }
}
```

### components/Note.lloom

```lloom
token Ink = #24352e

region Note (432, 64) {
  prop title = "未命名笔记"
  layer Body {
    rect paper (0, 0, 100%, 100%) { fill: #edf3ef radius: 8 }
    text caption (16, 38) title { color: Ink size: 17 }
  }
  on click -> press
}
```

### Main.lloom

```lloom
import { Note, Ink } from "./components/Note.lloom"

@entry
@page("书架")
@viewport("桌面端")
@gallery("页面")
region Library {
  layer Content {
    rect canvas (0, 0, 100%, 100%) { fill: #ffffff }
    text heading (24, 48) "书架" { color: Ink size: 24 weight: 700 }
    Note first (24, 76, toEnd(24), 64) { title: "沿河散步" }
    Note second (24, 152, toEnd(24), 64) { title: "潮汐表" }
  }
  layer Selection {
    rect mark (24, 88, 4, 40) { fill: #167552 radius: 2 }
    text action (24, 254) "打开笔记" { color: #167552 size: 15 }
  }
  default state Browse "浏览" { Content }
  state Selected "已选中" { Content Selection }

  @setState("Selected")
  on press Content.first in Browse -> selectNote
  @setState("Browse")
  on press Content.first in Selected -> clearSelection
  on click Selection.action in Selected -> openNote
}

@page("笔记/阅读")
@viewport("桌面端")
@gallery("页面")
region Reader {
  layer Body {
    rect canvas (0, 0, 100%, 100%) { fill: #ffffff }
    text heading (24, 48) "沿河散步" { color: Ink size: 24 weight: 700 }
    text paragraph (24, 88) "退潮后，桥下露出一条石阶。" { color: Ink size: 16 }
    text back (24, 254) "返回书架" { color: #167552 size: 15 }
  }
  on click Body.back -> back
}
```

用 `check` 检查 `Main.lloom`。这里的 `Reader` 是通过流程打开的独立页面，文件入口没有实例化它，出现“入口未引用”提示符合预期。提供画廊工具时，用 `gallery` 传 `states: "all", format: "png"` 可一次预览三个画面。完整交付包含工程配置、主稿和组件目录。

## 控制文件规模

多页面项目先按功能划分文件。入口保留页面组合、状态和跨页面关系，把反复出现的导航、工具栏、视觉变量及复杂插画分到组件、主题和素材文件。可独立修改的业务面板各自成稿，局部简单内容保留在所属页面。多个文件可以直接声明页面，避免为总览重复注册相同页面和视口。

用具名导入，路径相对当前文件。每个文件直接导入自己使用的 Region 和 Token，保持依赖单向。只放 Token 的文件通过消费它的画面验证。分批生成时先让一个页面及其依赖通过检查，避免批量复制错误或重复 ID。

拆分现有稿前记录页面、状态及渲染基准。移动声明时保留注解、参数、状态和相对路径，修正所有导入。抽出子 Region 会改变原点、百分比参照和裁剪边界。拆分后逐状态对照，尤其检查边界描边、阴影和浮层。只拆文件时保持画面和交互含义一致。

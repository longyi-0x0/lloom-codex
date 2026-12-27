import { renderProjectTree } from "@lonyi/lloom-ui/project-tree";
import { button, element, text } from "./ui.mjs";

export const pageKey = item => JSON.stringify([item.platform, item.surface, item.name, item.page]);
const pageName = item => item.page.split("/").at(-1);

export function projectNavigation(state, { render, toPage, activateProject, choose, create, mode, switchMode }) {
  const { project, page, busy, navigation: nav } = state;
  const byPage = mode === "canvas";
  const gallery = mode === "gallery";
  const queries = nav.queries ??= {};
  const prompt = byPage ? "搜索页面" : "搜索平台、空间或页面";
  const list = element("nav", { class: "project-tree", "aria-label": "工程导航",
    "data-project": project.path, "data-grouping": mode });
  const search = element("input", { type: "search", value: queries[mode] ?? "", placeholder: prompt, "aria-label": prompt,
    oninput(event) {
      queries[mode] = event.currentTarget.value;
      list.scrollTop = 0;
      fillTree();
    },
  });

  function fillTree() {
    renderProjectTree(list, project.pages, {
      grouping: byPage ? "page" : "platform",
      platforms: Object.keys(project.platforms),
      space: board => board,
      key: pageKey,
      label: item => [pageName(item), item.name].filter(Boolean).join(" · "),
      current: page,
      disabled: busy,
      query: queries[mode] ?? "",
      collapsed: nav.folded,
      select: toPage,
    });
  }
  if (!gallery) fillTree();

  function show(panel, focus) {
    nav.panel = panel;
    render();
    if (focus) list.ownerDocument.querySelector(".project-sidebar " + focus)?.focus();
  }
  const trigger = { create: ".project-add", recent: ".project-switch", settings: ".project-settings" };
  const close = () => {
    if (nav.panel === "create") state.error = "";
    show(undefined, trigger[nav.panel]);
  };
  function toggle(panel, focus) {
    if (nav.panel === panel) { close(); return; }
    if (panel === "create") nav.draft = "";
    show(panel, focus);
  }
  const modes = element("div", { class: "project-sidebar-modes", role: "group", "aria-label": "工作区视图" },
    [["platform", "平台"], ["canvas", "画布"], ["gallery", "画廊"]].map(([value, label]) =>
      button(label, () => switchMode(value), { disabled: busy, "data-project-view": value, "aria-pressed": String(mode === value) })));
  const add = button("+", () => toggle("create", ".project-create input"), {
    class: "project-add", disabled: busy, "aria-label": "新建页面", "aria-expanded": String(nav.panel === "create"),
  });
  const badge = item => element("span", {
    class: "project-badge", "data-warm": item.name.codePointAt(0) % 2 ? "" : undefined, "aria-hidden": "true",
  }, [...item.name][0]?.toLocaleUpperCase());
  const switcher = button([badge(project), element("span", {}, project.name)], () => toggle("recent", ".project-recent button"), {
    class: "project-switch", disabled: busy, "aria-label": "切换项目，" + project.name, "aria-expanded": String(nav.panel === "recent"),
  });
  const settings = button("⚙", () => toggle("settings", ".project-settings-panel button"), {
    class: "project-settings", disabled: busy, "aria-label": "工程设置", "aria-expanded": String(nav.panel === "settings"),
  });

  let panel;
  if (nav.panel === "create") {
    const submit = element("button", { type: "submit", disabled: busy || !nav.draft.trim() }, "创建");
    const input = element("input", { "aria-label": "页面名称", placeholder: "页面名称", value: nav.draft, maxlength: 80,
      required: true, disabled: busy, oninput(event) {
        nav.draft = event.target.value;
        submit.disabled = !nav.draft.trim();
      },
    });
    panel = element("form", { class: "project-popover project-create", "aria-label": "新建页面", onsubmit(event) {
      event.preventDefault();
      if (!busy && nav.draft.trim()) create(nav.draft.trim());
    } }, element("h3", {}, "新建页面"), input,
    state.error && element("p", { class: "error", role: "alert" }, state.error),
    element("div", { class: "project-create-actions" }, button("取消", close, { disabled: busy }), submit));
  } else if (nav.panel === "recent") {
    const recent = state.recent.some(item => item.path === project.path) ? state.recent : [project, ...state.recent];
    panel = element("div", { class: "project-popover project-recent", role: "group", "aria-label": "最近项目" },
      element("h3", {}, "最近项目"),
      element("div", { class: "project-recent-list" }, recent.map(item => button([badge(item), element("span", {}, item.name)],
        () => item.path === project.path ? close() : activateProject(item.path), {
          disabled: busy, title: item.path, "aria-label": item.name, "aria-current": item.path === project.path ? "true" : undefined,
        }))),
      element("hr"), button([element("span", { class: "project-folder", "aria-hidden": "true" }), "打开项目…"], choose, { disabled: busy }));
  } else if (nav.panel === "settings") {
    panel = element("section", { class: "project-popover project-settings-panel", "aria-label": "工程设置" },
      element("h3", {}, "工程设置"),
      element("label", {}, "项目名称", element("input", { readonly: true, value: project.name })),
      element("label", { title: project.path }, "配置文件", element("input", { readonly: true, value: "lloom.design.json" })),
      button("完成", close));
  }

  return element("aside", { class: "project-sidebar", onkeydown(event) {
    if (event.key === "Escape" && nav.panel && !busy) { event.preventDefault(); close(); }
  } },
  element("header", { class: "project-tree-brand" }, element("img", { src: LLOOM_LOGO, alt: "" }), element("strong", {}, gallery ? project.name : "lloom"), modes),
  !gallery && element("div", { class: "project-search" }, search),
  !gallery && element("div", { class: "project-tree-heading" }, element("h2", {}, byPage ? "页面" : "平台"), add),
  !gallery && list,
  element("footer", { class: "project-footer" }, switcher, settings),
  panel && element("div", { class: "project-dismiss", "aria-hidden": "true", onclick() { if (!busy) close(); } }), panel);
}

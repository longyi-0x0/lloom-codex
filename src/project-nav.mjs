import { button, element, text } from "./ui.mjs";

export const pageKey = item => JSON.stringify([item.platform, item.surface, item.name, item.page]);
const pageName = item => item.page.split("/").at(-1);

export function projectNavigation(state, { render, toPage, activateProject, choose, create }) {
  const { project, page, busy, navigation: nav } = state;
  const byPage = nav.grouping === "page";
  const mode = byPage ? "按页面" : "按平台";
  const prompt = byPage ? "搜索页面" : "搜索平台、空间或页面";
  const list = element("nav", { class: "project-tree", "aria-label": "工程导航",
    "data-project": project.path, "data-grouping": nav.grouping });
  const search = element("input", { type: "search", value: nav.query, placeholder: prompt, "aria-label": prompt,
    oninput(event) {
      nav.query = event.currentTarget.value;
      list.scrollTop = 0;
      fillTree();
    },
  });

  function row(item, selected, label = pageName(item), compact = false) {
    return button(element("span", {}, label), () => toPage(item), {
      class: "project-page" + (compact ? " compact-page" : ""), disabled: busy,
      title: [item.page, item.platform, item.surface, item.name].filter(Boolean).join(" · "),
      "aria-current": selected ? "page" : undefined,
    });
  }

  function fillTree() {
    const query = nav.query.trim().toLocaleLowerCase();
    const matches = value => value.toLocaleLowerCase().includes(query);
    list.replaceChildren();
    if (byPage) {
      const pages = Map.groupBy(project.pages.filter(item => matches(item.page)), item => item.page);
      for (const [path, boards] of pages) {
        const item = boards.find(item => page && pageKey(item) === pageKey(page)) ??
          boards.find(item => page && item.platform === page.platform && item.surface === page.surface) ??
          boards.find(item => page && item.platform === page.platform) ?? boards[0];
        list.append(row(item, path === page?.page));
      }
    } else {
      for (const [name, platform] of Object.entries(project.platforms)) {
        const boards = project.pages.filter(item => item.platform === name);
        const matching = boards.filter(item => matches(name) || matches(item.surface) || matches(item.page));
        if (!matching.length && (boards.length || !matches(name))) continue;
        const count = new Set(boards.map(item => JSON.stringify([item.surface, item.page]))).size;
        const summary = element("summary", {}, element("span", {}, name), element("small", {}, count));
        const branch = element("details", { class: "project-platform", open: !!query || !nav.folded.has(name) }, summary);
        summary.addEventListener("click", event => {
          if (query) event.preventDefault();
          else if (branch.open) nav.folded.add(name);
          else nav.folded.delete(name);
        });
        const surfaces = Object.keys(platform.surfaces);
        for (const surface of surfaces) {
          const items = matching.filter(item => item.surface === surface);
          if (!items.length) continue;
          const group = element("section", { class: "project-space" });
          if (surfaces.length > 1) {
            const count = new Set(boards.filter(item => item.surface === surface).map(item => item.page)).size;
            group.append(element("h3", {}, element("span", {}, surface), element("small", {}, count)));
          }
          for (const item of items) group.append(row(item, !!page && pageKey(item) === pageKey(page),
            [pageName(item), item.name].filter(Boolean).join(" · "), true));
          branch.append(group);
        }
        list.append(branch);
      }
    }
    if (!list.childElementCount && query) list.append(text("没有匹配的页面。"));
  }
  fillTree();

  function show(panel, focus) {
    nav.panel = panel;
    render();
    if (focus) list.ownerDocument.querySelector(".project-sidebar " + focus)?.focus();
  }
  const trigger = { grouping: ".project-mode", create: ".project-add", recent: ".project-switch", settings: ".project-settings" };
  const close = () => {
    if (nav.panel === "create") state.error = "";
    show(undefined, trigger[nav.panel]);
  };
  function toggle(panel, focus) {
    if (nav.panel === panel) { close(); return; }
    if (panel === "create") nav.draft = "";
    show(panel, focus);
  }
  const grouping = button(element("span", {}, mode), () => toggle("grouping", ".project-mode-options button"), {
    class: "project-mode", disabled: busy, "aria-label": "分组方式，" + mode, "aria-expanded": String(nav.panel === "grouping"),
  });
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
  if (nav.panel === "grouping") {
    panel = element("div", { class: "project-popover project-mode-options", role: "group", "aria-label": "分组方式" },
      [["platform", "按平台"], ["page", "按页面"]].map(([value, label]) => button(label, () => {
        nav.grouping = value;
        close();
      }, { "aria-pressed": String(nav.grouping === value) })));
  } else if (nav.panel === "create") {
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
  element("header", { class: "project-tree-brand" }, element("img", { src: LLOOM_LOGO, alt: "" }), element("strong", {}, "lloom"), grouping),
  element("div", { class: "project-search" }, search),
  element("div", { class: "project-tree-heading" }, element("h2", {}, byPage ? "页面" : "平台"), add), list,
  element("footer", { class: "project-footer" }, switcher, settings),
  panel && element("div", { class: "project-dismiss", "aria-hidden": "true", onclick() { if (!busy) close(); } }), panel);
}

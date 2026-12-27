import { mountStateRail } from "@lonyi/lloom-ui/page-workspace";
import { mountGallery } from "@lonyi/lloom-ui/gallery";
import { buildFileCatalog } from "@lonyi/lloom-ui/gallery-catalog";
import { documentOptions } from "./design.mjs";
import { createSceneIndex } from "@lonyi/lloom-scene";
import { createCommentBatch } from "./comments.mjs";
import { pageKey, projectNavigation } from "./project-nav.mjs";
import { mountProjectGallery } from "./project-gallery.mjs";
import { machineView, ordinary, projectOverview, spatialView } from "./page-workspace.mjs";
import { mountReview, mountAcceptance } from "./review-view.mjs";
import { artwork, button, checkList, code, createView, element, group, heading, inputForm, layerList, reference, replace, revisionLabel, select, sourceAt, text } from "./ui.mjs";

function loadState(state, render, callback) {
  const request = Symbol();
  state.request = request;
  state.busy = true;
  state.error = "";
  render();
  return Promise.resolve().then(() => callback(request)).catch(error => {
    if (state.request === request) state.error = error.message;
  }).finally(() => {
    if (state.request !== request) return;
    state.busy = false;
    render();
  });
}

const feedback = state => state.error ? element("p", { class: "error", role: "alert" }, state.error) :
  state.busy ? text("正在加载…", "feedback") : undefined;
const shortPath = value => value?.split(/[\\/]/).at(-1);

function changeView(view, target, state, size, instanceStates = view.instanceStates) {
  const next = createView(view.snapshot, { ...view.size, ...size, target, state, instanceStates, initialState: view.initialState });
  next.mode = view.mode;
  if (next.target === view.target) {
    Object.assign(next, { selected: view.selected, comments: view.comments, crop: view.crop, zoom: view.zoom, pan: view.pan, camera: view.camera, expandedLayers: view.expandedLayers });
  }
  return next;
}

function inspector(view, onSelection, projectPage, action) {
  const selected = reference(view);
  const key = selected.objects.at(-1);
  const bounds = key && createSceneIndex(view.runtime.scene).getWorldBounds(key);
  return [
    element("div", { class: "inspector-heading" }, heading(projectPage?.page.split("/").at(-1) ?? selected.target), action),
    projectPage
      ? element("div", { class: "project-viewport" }, text(projectPage.surface || projectPage.platform), text(selected.width + " × " + selected.height))
      : text(selected.width + " × " + selected.height + " · " + (selected.state ?? "默认状态")),
    !projectPage && text(view.snapshot.name ?? shortPath(view.snapshot.file), "path"),
    !projectPage && text("版本 " + revisionLabel(selected.revision)),
    element("hr"),
    element("h3", {}, "图层"),
    layerList(view, onSelection),
    key && element("h3", {}, "属性"),
    key && text(key, "path"),
    bounds && (projectPage ? element("dl", { class: "object-bounds" }, bounds.map((value, index) => element("div", {},
      element("dt", {}, ["X", "Y", "W", "H"][index]), element("dd", {}, Number(value.toFixed(1)))))) :
      text(bounds.map((value, index) => ["X", "Y", "W", "H"][index] + " " + Number(value.toFixed(1))).join("   "))),
    projectPage && element("div", { class: "project-viewport" }, text(selected.state ?? ""), text(revisionLabel(selected.revision))),
  ];
}

function canvasView(view, state, render, { onState, output, tools = true, extra = [], leading = [], sidePanel, projectPage, inspectorAction, workspace, commentBatch, commentsButton, quote = () => reference(view) } = {}) {
  const marking = !!commentBatch?.toolbar;
  function activate(paths, append) {
    if (marking) return;
    const next = new Set(append ? view.selected : []);
    for (const path of paths) next.has(path) ? next.delete(path) : next.add(path);
    view.selected = next;
    render();
  }
  const states = workspace && !view.initialState ? [ordinary, ...view.design.states] : view.design.states;
  const ticks = projectPage && tools && onState && workspace?.mode !== "machine" && states.length > 0;
  const rail = ticks && mountStateRail(document.createDocumentFragment(), states, view.state, value => {
    onState(value);
    document.querySelector('.page-state-rail [aria-pressed="true"]')?.focus({ preventScroll: true });
  }, marking);
  const focusObject = projectPage && tools ? path => {
    if (marking) return;
    const bounds = createSceneIndex(view.runtime.scene).getVisibleBounds(path);
    if (workspace?.mode !== "machine" && workspace?.mode !== "spatial" && bounds?.[2] && bounds[3]) {
      view.inspection ??= { crop: view.crop, zoom: view.zoom, pan: view.pan };
      Object.assign(view, { crop: bounds, zoom: 1, pan: [0, 0] });
    }
    activate([path], false);
  } : undefined;
  function leaveInspection() {
    Object.assign(view, view.inspection, { inspection: undefined });
    render();
  }
  const scale = projectPage && text("");
  const selectMode = (mode, name) => button(name, () => { view.mode = mode; render(); },
    { class: view.mode === mode ? "active" : "", "aria-pressed": String(view.mode === mode) });
  const machine = workspace?.mode === "machine" && workspace.graph();
  const stage = machine ? machine.diagram :
    workspace?.mode === "spatial" ? spatialView(view, activate) : artwork(view, {
    activate, update: render, output,
    interactive: !marking,
    decorate: commentBatch?.decorate,
    fit: view.inspection ? Infinity : workspace ? 0.726 : 0.8,
    onScale: scale ? value => { scale.textContent = Math.round(value * 100) + "%"; } : undefined,
    annotate([x, y], path) { state.note = { x, y, path }; render(); },
  });
  const controls = group(
    tools && selectMode("select", "选择"),
    tools && selectMode("pan", "平移"),
    tools && selectMode("annotate", "批注"),
    selectMode("run", "运行"),
    tools && stage.redraw && button("−", () => { view.zoom = Math.max(0.25, view.zoom / 1.25); stage.redraw(); }, { "aria-label": "缩小" }),
    tools && stage.redraw && button("+", () => { view.zoom = Math.min(6, view.zoom * 1.25); stage.redraw(); }, { "aria-label": "放大" }),
    tools && stage.redraw && button("适应画布", () => {
      if (view.inspection) { leaveInspection(); return; }
      view.zoom = 1;
      view.pan = [0, 0];
      view.crop = undefined;
      stage.redraw();
    }),
    !projectPage && states.length && onState ? select("状态", states, view.state, onState) : undefined,
    ...extra
  );
  const quoteButton = () => button("引用选区", () => { state.quote = quote(); state.added = false; render(); }, { class: "primary" });
  const sourceButton = () => button("定位源码", () => {
    try { state.source = sourceAt(view, [...view.selected].at(-1)); }
    catch (error) { state.error = error.message; }
    render();
  });
  const selectionInfo = () => {
    const selected = [...view.selected].at(-1);
    const bounds = selected && createSceneIndex(view.runtime.scene).getWorldBounds(selected);
    return selected && element("div", { class: "project-selection-info" },
      text(selected, "path"), bounds && text(bounds.map((value, index) =>
        ["X", "Y", "W", "H"][index] + " " + Number(value.toFixed(1))).join(" · ")),
      group(sourceButton(), quoteButton()));
  };
  return element("section", { class: "workspace" + (workspace ? " global-page-workspace" : "") },
    element("div", { class: "stage" + (projectPage ? " project-stage" : "") + (ticks ? " with-state-ticks" : "") +
      (view.inspection ? " inspecting" : "") + (marking ? " marking" : "") },
      projectPage ? element("div", { class: "project-artwork-header" }, workspace ? element("div", { class: "project-page-title" },
        element("h3", {}, projectPage.page.split("/").at(-1)), text([projectPage.platform, projectPage.surface].join(" / ") +
          " · " + view.dimensions.join(" × "))) : text([view.target, view.state].filter(Boolean).join(" / ")), !workspace && scale,
        workspace && group(commentsButton, ...[["machine", "状态机"], ["overhead", "俯瞰"], ["spatial", "3D"]].map(([mode, name]) =>
          button(name, () => workspace.change(mode), { class: "project-view-mode", disabled: marking,
            "aria-pressed": String(workspace.mode === mode) }))))
        : group(...leading, ...controls.childNodes),
      stage,
      workspace && workspace.mode !== "machine" && layerList(view, focusObject, marking),
      rail,
      !marking && view.inspection && stage.redraw && button("返回画板", leaveInspection, { class: "project-return-board" }),
      !marking && projectPage && stage.redraw && element("details", { class: "project-artwork-tools" }, element("summary", {}, "画布工具"), controls),
      state.note && inputForm("批注内容", "添加批注", comment => {
        view.comments.push({ ...state.note, comment });
        state.note = undefined;
        render();
      }, "", button("取消", () => { state.note = undefined; render(); })),
      !marking && view.comments.length ? element("ul", { class: "notes" }, view.comments.map((note, index) =>
        element("li", {}, (index + 1) + ". " + note.comment))) : undefined,
      commentBatch?.toolbar, commentBatch?.feedback),
    sidePanel ?? (workspace ? workspace.panel(
      machine ? machine.inspector : [
        heading("预览状态"), text(states.find(item => item.id === view.initialState)?.name ?
          states.find(item => item.id === view.initialState).name + "为初态" : "普通图层"), element("hr"),
        element("div", { class: "project-preview-states" }, states.map(item => button([
          element("span", {}, item.name || item.id), item.id && element("small", {}, item.id),
        ], () => onState(item.id), { disabled: marking, "aria-pressed": String(view.state === item.id) }))),
      ], selectionInfo()) :
      element("aside", { class: "inspector" }, inspector(view, focusObject ?? (path => activate([path], false)), projectPage, inspectorAction),
        group(sourceButton(), quoteButton()))));
}

function overlay(state, render, host, validateQuote) {
  if (state.source !== undefined) return element("section", { class: "source-panel desktop-source" }, heading("源码"), code(state.source),
    group(button("复制源码", async () => {
      try { await host.copy(state.source); state.error = ""; }
      catch (error) { state.error = error.message; }
      render();
    }), button("返回", () => { state.source = undefined; state.error = ""; render(); })), feedback(state));
  if (!state.quote) return;
  const close = () => { state.quote = undefined; state.added = false; state.error = ""; render(); };
  return element("aside", { class: "inspector quote-panel", "aria-label": "核对选区" },
    heading("引用选区"),
    text("原文件只读"),
    element("div", { class: "quote-details" },
      element("strong", {}, state.quote.objects.join("、") || state.quote.target),
      text(state.quote.state ?? "默认状态", "tag"),
      text([shortPath(state.quote.file), revisionLabel(state.quote.revision)].filter(Boolean).join(" · ")),
      text(state.quote.width + " × " + state.quote.height)),
    state.quote.comments?.length && element("ul", { class: "notes" }, state.quote.comments.map(note => element("li", {}, note.comment))),
    state.added ? text("已交给 Codex，等待发送", "success") :
      group(state.quote.comments?.length && button("移除批注", () => { delete state.quote.comments; render(); }),
        state.quote.objects.length > 1 && button("仅保留首个对象", () => { state.quote.objects = state.quote.objects.slice(0, 1); render(); })),
    group(button(state.added ? "返回原选区" : "取消", close, { disabled: state.busy }),
      button("复制引用", () => loadState(state, render, () => host.copy(JSON.stringify(state.quote, null, 2))), { disabled: state.busy }),
      !state.added && button("加入对话草稿", () => loadState(state, render, async () => {
        await validateQuote?.(state.quote);
        await host.draft(state.quote);
        state.added = true;
      }), { class: "primary", disabled: state.busy })),
    feedback(state));
}

export function mountFile(root, file, host) {
  const state = {};
  let sequence = 0;
  let disposed = false;
  const footer = element("footer", { class: "file-gallery-footer" }, button("重新加载文件", () => reload()));
  const gallery = mountGallery(root, {
    footer,
    defaultView: "inspect",
    emptyMessage: { title: "此文件没有可预览的 Region。" },
    views: [{
      id: "inspect",
      label: "检查画布",
      available: ({ component, state }) => Boolean((state ?? component).preview),
      mount(panel, { component, state: selected }) {
        try {
          const prior = state.view;
          const view = createView(state.snapshot, { target: component.id, state: selected?.id });
          if (prior?.target === view.target && prior.state === view.state) {
            Object.assign(view, { zoom: prior.zoom, pan: prior.pan, mode: prior.mode });
            const index = createSceneIndex(view.runtime.scene);
            view.selected = new Set([...prior.selected].filter(path => index.findById(path)));
            if (view.selected.size !== prior.selected.size) state.error = "部分选区在新版中无法定位。";
          }
          state.view = view;
          renderCanvas();
        } catch (error) {
          panel.replaceChildren(text(error.message, "error"));
        }
        function renderCanvas() {
          const sidePanel = overlay(state, renderCanvas, host);
          if (state.source !== undefined) { replace(panel, sidePanel); return; }
          replace(panel, feedback(state), canvasView(state.view, state, renderCanvas, {
            onState(value) {
              const params = new URLSearchParams({ file: component.path, region: component.id, view: "inspect" });
              if (value != null) params.set("state", value);
              gallery.open("#" + params);
            },
            tools: false,
            sidePanel,
          }));
        }
        return () => { replace(panel); state.source = state.quote = undefined; };
      },
    }],
  });

  async function reload(background = false) {
    const run = ++sequence;
    const refresh = footer.querySelector("button");
    state.busy = true;
    refresh.disabled = true;
    if (!state.snapshot) gallery.showMessage({ title: "正在读取文件…", busy: true });
    try {
      const source = await host.read(file.resourceUri);
      const snapshot = await host.call("file_snapshot", { source, name: file.name });
      if (disposed || run !== sequence) return;
      if (background && (state.source !== undefined || state.quote || state.snapshot?.revision === snapshot.revision)) return;
      const catalog = buildFileCatalog(snapshot.file ?? file.name, snapshot.source, documentOptions(snapshot));
      Object.assign(state, { snapshot, error: "" });
      gallery.update(catalog, { resetMissingSelection: true });
    } catch (error) {
      if (disposed || run !== sequence || (background && state.snapshot)) return;
      gallery.showMessage({
        title: "无法打开文件",
        detail: error.message,
        action: error.workspace ? button("授权项目并重试", async () => {
          try { await host.authorize(error.workspace); await reload(); }
          catch (failure) { gallery.showMessage({ title: "无法授权项目", detail: failure.message }); }
        }) : button("重试", () => reload()),
        icon: "refresh",
      });
    } finally {
      if (!disposed && run === sequence) {
        state.busy = false;
        refresh.disabled = false;
      }
    }
  }
  const poll = () => {
    if (!document.hidden && !state.busy && state.source === undefined && !state.quote) void reload(true);
  };
  const unsubscribe = host.subscribe(file.resourceUri, poll);
  const refreshTimer = setInterval(poll, 1500);
  void reload();
  return () => { disposed = true; clearInterval(refreshTimer); unsubscribe(); gallery.destroy(); };
}

export function mountThread(root, host) {
  const state = { tab: "review", review: {}, acceptance: {}, proposals: [] };
  let child;
  function render() {
    const title = element("header", { class: "toolbar thread-toolbar" },
      element("div", { class: "thread-brand" }, element("img", { class: "mark", alt: "", src: LLOOM_LOGO }),
        element("strong", {}, "lloom"), state.view && text("/  " + state.view.target)),
      element("nav", { class: "thread-tabs", "aria-label": "会话视图" },
        [["review", "审阅"], ["acceptance", "验收"]].map(([key, label]) =>
          button(label, () => { state.tab = key; render(); }, { class: key === state.tab ? "active" : "", "aria-pressed": String(key === state.tab) }))),
      state.written && element("span", { class: "tag" }, "快照 " + revisionLabel(state.written.revision)));
    const previous = child;
    child = element("section", { class: "thread-content " + state.tab + "-content" });
    replace(root, title, child);
    if (previous) replace(previous);
    if (state.tab === "review") {
      mountReview(child, state.review, host, {
        view: state.view, proposals: state.proposals,
        written(result) {
          state.written = result;
          state.view = createView(result.snapshot);
          render();
        },
        verify() { state.tab = "acceptance"; render(); },
      });
    } else {
      mountAcceptance(child, state.acceptance, host, {
        view: state.view, written: state.written,
        back() { state.tab = "review"; render(); },
      });
    }
  }
  render();
}

export function mountGlobal(root, host) {
  const state = { screen: "starting", recent: [], available: [], mode: "overhead", overview: false,
    navigation: { queries: {}, folded: new Set() } };
  const visited = new Map();
  const views = new Map();
  const graphLayouts = new Map();
  const overviewPositions = new Map();
  const commentSessions = new Map();
  const previews = new Map();
  const galleries = new Map();
  const navigationScroll = new Map();
  let activeGallery;
  let disposed = false;
  let refreshing = false;
  const viewKey = (project, page) => JSON.stringify([project.path, pageKey(page)]);
  const rememberView = () => {
    if (!state.running && state.project && state.page && state.view) views.set(viewKey(state.project, state.page), state.view);
  };
  async function loadPreviews(project) {
    const queue = project.pages.filter(page => !previews.has(viewKey(project, page)));
    async function fetchPreview() {
      for (let page = queue.shift(); page && !disposed && state.project === project && state.overview; page = queue.shift()) {
        const key = viewKey(project, page);
        previews.set(key, null);
        try {
          const { view } = await loadPage(page);
          if (state.project === project) previews.set(key, view);
        } catch {
          if (state.project === project) previews.delete(key);
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, fetchPreview));
    if (!disposed && state.project === project && state.overview && !state.busy) render();
  }
  async function loadPage(page, options = {}) {
    if (!page) return {};
    const snapshot = await host.call("canvas_file", { file: page.file, target: page.target, width: page.width, height: page.height });
    const saved = options.saved;
    const unchanged = saved?.snapshot.revision === snapshot.revision;
    const view = createView(snapshot, { width: page.width, height: page.height, state: options.state,
      target: page.target, instanceStates: unchanged ? saved.instanceStates : undefined });
    if (unchanged) Object.assign(view, {
      selected: new Set(saved.selected), comments: saved.comments, crop: saved.crop,
      zoom: saved.zoom, pan: saved.pan, inspection: saved.inspection, camera: saved.camera, expandedLayers: saved.expandedLayers,
    });
    const missing = options.object && !createSceneIndex(view.runtime.scene).findById(options.object);
    if (options.object && !missing) view.selected.add(options.object);
    return { page, view, error: missing ? "无法定位 " + options.object : "" };
  }
  function canRefresh() {
    return !disposed && !document.hidden && state.screen === "project" && state.project && !state.busy &&
      !state.comments && !state.running && state.source === undefined && !state.quote && !state.navigation.panel &&
      (!root.querySelector("input:focus, textarea:focus") || state.gallery && root.querySelector(".lloom-gallery input[type=search]:focus"));
  }
  async function refreshProject() {
    if (refreshing || !canRefresh()) return;
    const { project, page, view, request, overview, flow, gallery } = state;
    const current = () => canRefresh() && state.project === project && state.request === request &&
      state.page === page && state.view === view && state.overview === overview && state.flow === flow && state.gallery === gallery;
    refreshing = true;
    try {
      const updated = await host.call("open_project", { path: project.path, revision: project.revision });
      if (!current() || updated.unchanged) return;
      if (gallery) {
        const focused = root.querySelector(".lloom-gallery input[type=search]:focus");
        const selection = focused && [focused.selectionStart, focused.selectionEnd];
        state.project = updated;
        state.canvasChangedInGallery = true;
        previews.clear();
        render();
        if (selection) {
          const input = root.querySelector(".lloom-gallery input[type=search]");
          input?.focus({ preventScroll: true });
          input?.setSelectionRange(...selection);
        }
        return;
      }
      const nextPage = page && (updated.pages.find(item => pageKey(item) === pageKey(page)) ??
        updated.pages.find(item => item.file === page.file && item.target === page.target &&
          item.platform === page.platform && item.surface === page.surface && item.name === page.name));
      // An incomplete save can temporarily remove the current page from the index.
      if (page && !nextPage && updated.diagnostics.some(item => item.file === page.file)) return;
      const selection = await loadPage(nextPage, {
        saved: view,
        state: nextPage?.states.some(candidate => candidate.id === view?.state) ? view.state : undefined,
      });
      if (!current()) return;
      if (view && selection.view && view.snapshot.revision !== selection.view.snapshot.revision) {
        Object.assign(selection.view, { zoom: view.zoom, pan: view.pan, mode: view.mode });
        const index = createSceneIndex(selection.view.runtime.scene);
        selection.view.selected = new Set([...view.selected].filter(path => index.findById(path)));
      }
      previews.clear();
      Object.assign(state, { page: undefined, view: undefined, ...selection, project: updated,
        overview: overview || !nextPage && !flow, note: undefined, graphScope: undefined });
      render();
      if (state.overview) void loadPreviews(updated);
    } catch {
      // Keep the last valid view and retry after the next save/check.
    } finally {
      refreshing = false;
    }
  }
  async function open(path, requested, request) {
    rememberView();
    const gallery = !requested && !!state.gallery;
    const project = await host.open("open_project", { path });
    const previous = state.running ?? state;
    const saved = state.project?.path === project.path && previous.page ?
      { key: pageKey(previous.page), state: previous.view?.state } : visited.get(project.path);
    const restored = saved && project.pages.find(item => pageKey(item) === saved.key);
    const page = requested ? project.pages.find(item => item.page === requested.page &&
      (!requested.platform || item.platform === requested.platform) && (!requested.surface || item.surface === requested.surface) &&
      (!requested.viewport || item.name === requested.viewport)) : restored ?? project.pages[0];
    if (!page && requested) throw new Error("工程找不到深链接指定的页面。");
    const storedView = page && views.get(viewKey(project, page));
    let selection = { page };
    if (!gallery) {
      try {
        selection = await loadPage(page, requested ?? {
          saved: storedView, state: page?.states.some(item => item.id === storedView?.state) ? storedView.state : undefined,
        });
      } catch (error) {
        if (requested) throw error;
        selection.error = error.message;
      }
    }
    if (state.request !== request) return;
    const first = project.pages[0];
    const preview = first && { file: first.file, target: first.target, width: first.width, height: first.height };
    let record = { name: project.name, path: project.path };
    let error;
    try { record = await host.call("remember_project", { ...record, preview }); }
    catch (cause) { error = cause.message; }
    if (state.request !== request) return;
    if (state.project && previous.page) visited.set(state.project.path, { key: pageKey(previous.page), state: previous.view?.state });
    if (state.project?.path !== project.path) Object.assign(state.navigation, { queries: {}, folded: new Set() });
    state.navigation.panel = undefined;
    previews.clear();
    Object.assign(state, { page: undefined, view: undefined, ...selection, project, screen: "project", running: undefined,
      overview: !requested && !gallery, gallery, canvasChangedInGallery: gallery, flow: false,
      sideTab: undefined, graphScope: undefined, overviewSelected: page && pageKey(page),
      error: selection.error || error, note: undefined, source: undefined, quote: undefined, comments: false });
    state.recent = [record, ...state.recent.filter(item => item.path !== record.path)].slice(0, 8);
    if (state.overview) void loadPreviews(project);
  }
  const activateProject = path => loadState(state, render, request => open(path, undefined, request));
  const toPage = item => loadState(state, render, async request => {
    rememberView();
    const saved = !state.running && views.get(viewKey(state.project, item));
    const selection = await loadPage(item, {
      saved, state: item.states.some(candidate => candidate.id === saved?.state) ? saved.state : undefined,
    });
    if (state.request !== request) return;
    if (state.running) selection.view.mode = "run";
    Object.assign(state, selection, { note: undefined, overview: false, gallery: false, canvasChangedInGallery: false,
      flow: false, sideTab: undefined, graphScope: undefined, overviewSelected: pageKey(item), comments: false });
  });
  const create = title => loadState(state, render, async request => {
    const { project, page } = state;
    const platform = page?.platform ?? Object.keys(project.platforms)[0];
    const surfaces = project.platforms[platform].surfaces;
    const surface = page?.surface ?? Object.keys(surfaces)[0];
    const viewport = page?.name ?? (surfaces[surface].viewportMode === "named" ? Object.keys(surfaces[surface].viewports)[0] : undefined);
    const result = await host.call("create_project_page", { path: project.path, title, platform, surface, viewport });
    const selection = await loadPage(result.page);
    if (state.request !== request) return;
    state.navigation.panel = undefined;
    state.navigation.queries.canvas = "";
    state.navigation.folded.delete("platform:" + platform);
    Object.assign(state, selection, { project: result.project, running: undefined, note: undefined, overview: false, graphScope: undefined, comments: false });
  });
  function show(screen) {
    state.screen = screen;
    state.error = "";
    render();
  }
  function choose() {
    state.navigation.panel = undefined;
    state.pickerBack = state.screen;
    state.screen = "picker";
    state.selected = state.selected ?? state.project?.path ?? state.recent[0]?.path;
    return loadState(state, render, async () => {
      state.available = (await host.call("projects")).projects;
      if (!state.available.some(item => item.path === state.selected)) state.selected = undefined;
    });
  }
  async function chooseWorkspace() {
    if (state.busy) return;
    await loadState(state, render, async request => {
      const selection = await host.call("pick_project_file", {}, { timeout: 310_000 });
      if (state.request !== request) return;
      state.enterProjectPath = !selection.supported;
      if (selection.path) {
        if (!/[\\/]lloom\.design\.json$/.test(selection.path)) throw new Error("请选择 lloom.design.json。");
        await open(selection.path, undefined, request);
      }
    });
    if (state.screen === "recent" && !state.busy) {
      const target = state.enterProjectPath ? ".project-entry-actions input" : "[data-choose-workspace]";
      root.querySelector(target)?.focus();
    }
  }
  function projectLink(url) {
    if (!url || url === "/" || !url.startsWith("/") || url.startsWith("//")) return;
    const link = new URL(url, "https://lloom.invalid");
    if (link.searchParams.get("project")) return Object.fromEntries(link.searchParams);
  }
  function navigate(url) {
    const link = projectLink(url);
    if (!link) return;
    return loadState(state, render, async request => {
      try { await open(link.project, link.page ? link : undefined, request); }
      finally {
        if (state.request === request && state.screen === "starting") state.screen = "recent";
      }
    });
  }
  function render() {
    if (activeGallery && (state.screen !== "project" || !state.gallery || activeGallery.path !== state.project?.path)) {
      activeGallery.view.destroy();
      activeGallery = undefined;
    }
    if (state.screen === "starting") {
      replace(root, text("正在打开 lloom…", "feedback"));
      return;
    }
    const overlayPanel = overlay(state, render, host, async quote => {
      const { file, target, width, height } = quote;
      const latest = await host.call("canvas_file", { file, target, width, height });
      if (latest.revision !== quote.revision) throw new Error("设计已变化。请重新打开页面并选择引用。");
    });
    if (overlayPanel) { replace(root, overlayPanel); return; }
    const project = state.project;
    const logo = () => element("img", { class: "project-entry-mark", src: LLOOM_LOGO, alt: "" });
    if (state.screen === "recent") {
      replace(root, element("section", { class: "project-entry" },
        element("div", { class: "recent-home" },
          element("header", { class: "project-entry-brand" }, logo(), element("h1", {}, "Design")),
          heading("最近工程"),
          element("div", { class: "recent-cards" }, state.recent.map(item =>
            element("article", { class: "recent-card" },
              item.thumbnail ? element("img", { class: "recent-cover", alt: "", src: "data:image/png;base64," + item.thumbnail }) :
                element("div", { class: "recent-cover fallback-cover" }, logo()),
              element("div", { class: "recent-title" }, element("h3", {}, item.name),
                element("p", { class: "muted", title: item.path }, "本地工作区  /  " + item.name + "  /  lloom.design.json")),
              button("继续设计  →", () => activateProject(item.path), {
                class: "primary", disabled: state.busy, "aria-label": "继续设计 " + item.name,
              })))),
          !state.recent.length && text("暂无最近工程。"),
          element("div", { class: "project-entry-actions" },
            state.enterProjectPath ? inputForm("工程目录或 lloom.design.json", "打开路径", path => {
              if (!state.busy) activateProject(path);
            }, root.querySelector(".project-entry-actions input")?.value) :
              button("选择工作区…", chooseWorkspace, { class: "active", disabled: state.busy, "data-choose-workspace": true })),
          feedback(state))));
      return;
    }
    if (state.screen === "picker") {
      const priorList = root.querySelector(".workspace-choices");
      const scrollTop = priorList?.scrollTop;
      const manualPath = root.querySelector(".project-picker-panel input")?.value;
      const openButton = button("打开工程", () => activateProject(state.selected), {
        class: "primary", disabled: !state.selected || state.busy,
      });
      const choices = element("div", { class: "workspace-choices" }, state.available.map(item =>
        button(element("span", {},
          element("strong", {}, item.name),
          text("lloom.design.json" + (item.surfaces === undefined ? "" : " · " + item.surfaces + " 个空间"))),
        event => {
          const previous = choices.querySelector('[aria-pressed="true"]');
          previous?.classList.remove("active");
          previous?.setAttribute("aria-pressed", "false");
          event.currentTarget.classList.add("active");
          event.currentTarget.setAttribute("aria-pressed", "true");
          state.selected = item.path;
          openButton.disabled = false;
        }, {
          class: item.path === state.selected ? "active" : "", title: item.path,
          "aria-pressed": String(item.path === state.selected), disabled: state.busy,
        })));
      replace(root, element("section", { class: "project-picker" },
        element("div", { class: "project-picker-panel", role: "dialog", "aria-label": "选择工作区" },
          heading("选择工作区"), text("本机  /  项目"),
          choices,
          element("details", { open: state.manual }, element("summary", {
            onclick() { state.manual = !state.manual; },
          }, "输入工程路径…"),
          inputForm("工程目录或 lloom.design.json", "打开路径", path => {
            if (!state.busy) activateProject(path);
          }, manualPath)),
          feedback(state),
          group(button("取消", () => show(state.pickerBack), { disabled: state.busy }), openButton))));
      if (scrollTop !== undefined) choices.scrollTop = scrollTop;
      const selected = choices.querySelector('[aria-pressed="true"]');
      if (selected) {
        const bounds = choices.getBoundingClientRect();
        const row = selected.getBoundingClientRect();
        if (row.top < bounds.top) choices.scrollTop += row.top - bounds.top;
        else if (row.bottom > bounds.bottom) choices.scrollTop += row.bottom - bounds.bottom;
      }
      return;
    }
    const page = state.page;
    const current = state.view;
    const transitions = page ? project.platforms[page.platform].flows.filter(flow => flow.from.page === page.page && flow.from.surface === page.surface) : [];
    function transition(flow) {
      const next = project.pages.find(item => item.page === flow.to.page && item.platform === page.platform && item.surface === flow.to.surface);
      if (!next) { state.error = "流程目标缺失 · " + flow.to.page; render(); return; }
      return toPage(next);
    }
    const priorTree = root.querySelector(".project-tree");
    const treeKey = list => JSON.stringify([list.dataset.project, list.dataset.grouping]);
    if (priorTree) navigationScroll.set(treeKey(priorTree), priorTree.scrollTop);
    const previousSelection = priorTree?.querySelector('[aria-current="page"]')?.title;
    const navigationMode = state.gallery ? "gallery" : state.overview || state.flow ? "platform" : "canvas";
    function switchMode(next) {
      if (navigationMode === next) return;
      if (state.running) {
        ({ page: state.page, view: state.view } = state.running);
        state.running = undefined;
      }
      rememberView();
      Object.assign(state, { gallery: next === "gallery", overview: next === "platform", flow: false,
        comments: false, sideTab: undefined });
      state.navigation.panel = undefined;
      if (next === "canvas" && state.canvasChangedInGallery) {
        const selected = state.page && project.pages.find(item => pageKey(item) === pageKey(state.page));
        const page = selected ?? project.pages[0];
        if (page) {
          void toPage(page).then(() => {
            if (!state.gallery && !state.overview && !state.flow && state.page === page)
              root.querySelector('[data-project-view="canvas"]')?.focus({ preventScroll: true });
          });
          return;
        }
        Object.assign(state, { page: undefined, view: undefined, canvasChangedInGallery: false });
      }
      render();
      root.querySelector(`[data-project-view="${next}"]`)?.focus({ preventScroll: true });
      if (state.overview) void loadPreviews(project);
    }
    const tree = projectNavigation(state, { render, toPage, activateProject, choose, create, mode: navigationMode, switchMode });
    if (state.gallery) {
      if (!activeGallery) {
        let session = galleries.get(project.path);
        if (!session) galleries.set(project.path, session = {});
        const content = element("div", { class: "codex-gallery" });
        activeGallery = { path: project.path, revision: project.revision, content, view: mountProjectGallery(content, project, session, host) };
      } else if (activeGallery.revision !== project.revision) {
        activeGallery.view.update(project);
        activeGallery.revision = project.revision;
      }
      replace(root, element("div", { class: "global-layout gallery-layout" }, tree, element("section", { class: "global-main" },
        feedback(state), project.truncated && text("目录较大，部分组件未索引。"), activeGallery.content)));
      return;
    }
    const list = tree.querySelector(".project-tree");
    function showOverview() {
      rememberView();
      Object.assign(state, { overview: true, flow: false, sideTab: undefined, comments: false });
      render();
      void loadPreviews(project);
    }
    const canComment = current && page && !state.running && !state.overview && !state.flow && state.mode === "overhead";
    const context = () => ({ ...reference(current), project: project.path, page: page.page, platform: page.platform,
      surface: page.surface, ...(page.name && { viewport: page.name }),
      ...(current.instanceStates?.size && { instanceStates: Object.fromEntries(current.instanceStates) }) });
    const commentKey = canComment && JSON.stringify([viewKey(project, page), current.snapshot.revision,
      current.state, [...current.instanceStates ?? []]]);
    const session = commentSessions.get(commentKey);
    function renderComment(focus) {
      if (disposed || state.view !== current || state.overview || state.flow) return;
      render();
      if (focus) root.querySelector(focus)?.focus({ preventScroll: true });
    }
    const commentBatch = session && (state.comments || session.pending.length) ? createCommentBatch(current, page.page, session, {
      active: state.comments,
      render: renderComment,
      exit() {
        if (disposed || state.view !== current || state.overview || state.flow) return;
        state.comments = false;
        renderComment(".project-comments-open");
      },
      submit: batch => host.draft(batch),
    }) : undefined;
    const commentsButton = canComment && button("➤ 评论", () => {
      if (state.comments) { commentBatch.cancel(); return; }
      if (!session) commentSessions.set(commentKey, { marks: [], pending: [], nextId: 1, tool: "box" });
      else session.added = false;
      state.comments = true;
      state.note = undefined;
      renderComment('.canvas-comment-tools [aria-pressed="true"]');
    }, { class: "project-comments-open", "aria-label": "评论", "aria-pressed": String(state.comments),
      disabled: session?.submitting || state.busy });
    const run = current && button(state.running ? "退出流程" : [element("span", { "aria-hidden": "true" }, "▷"), "运行流程"], () => {
      if (state.running) {
        ({ page: state.page, view: state.view } = state.running);
        state.running = undefined;
      } else {
        state.running = { page, view: current };
        state.view = createView(current.snapshot, { ...current.size, state: current.state ?? undefined, target: current.target });
        state.view.mode = "run";
      }
      render();
    }, { class: "active project-run", disabled: state.comments, "aria-label": state.running ? "退出流程" : "运行流程" });
    function changeState(value, scope) {
      const instanceStates = new Map(current.instanceStates);
      if (scope && value !== null) instanceStates.set(scope, value);
      const next = changeView(current, current.target, (scope ? current.state : value) ?? undefined, undefined, instanceStates);
      if (current.inspection && !scope && next.state !== current.state) Object.assign(next, current.inspection);
      else next.inspection = current.inspection;
      const index = createSceneIndex(next.runtime.scene);
      next.selected = new Set([...next.selected].filter(path => index.findById(path)));
      state.view = next;
      render();
    }
    function graph() {
      const scope = state.graphScope && createSceneIndex(current.runtime.scene).findById(state.graphScope)?.type === "instance"
        ? state.graphScope : undefined;
      const key = JSON.stringify([viewKey(project, page), scope]);
      if (!graphLayouts.has(key)) graphLayouts.set(key, { zoom: 1, left: 0, top: 0 });
      return machineView(current, (value, instance) => {
        state.mode = "overhead";
        changeState(value, instance);
      }, graphLayouts.get(key), scope, next => {
        state.graphScope = next === current.runtime.scene.id ? undefined : next;
        render();
      });
    }
    function panel(content, selection) {
      const defaultTab = state.overview ? "Agent" : state.mode === "machine" || state.flow ? "交互" : "属性";
      const active = state.sideTab ?? defaultTab;
      return element("aside", { class: "project-side-panel" },
        element("div", { class: "project-side-tabs" },
          ["Agent", "属性", "交互"].map(label => button(label === "Agent" ?
            [element("img", { src: LLOOM_LOGO, alt: "" }), label] : label, () => {
            state.sideTab = label === defaultTab ? undefined : label;
            render();
            root.querySelector('.project-side-tabs [aria-pressed="true"]')?.focus({ preventScroll: true });
          }, { "aria-pressed": String(active === label), disabled: label !== "Agent" && !current }))),
        element("div", { class: "project-side-content" }, active === defaultTab ? content :
          active === "Agent" ? [heading("Agent"), text(selection ? "将当前选区加入会话草稿。" : "在画布中选中对象后可以引用选区。")] :
            active === "属性" ? [heading("属性"), text(current?.dimensions.join(" × "))] :
              [heading("交互"), button("查看页面流程", showFlow)], selection));
    }
    const flows = Object.entries(project.platforms).flatMap(([platform, value]) => value.flows.map(flow => ({ platform, ...flow })));
    const showFlow = () => { state.overview = false; state.flow = true; state.sideTab = undefined; render(); };
    const overviewPage = project.pages.find(item => pageKey(item) === state.overviewSelected);
    const overview = state.overview && projectOverview(project, toPage, item => {
      const preview = previews.get(viewKey(project, item));
      return preview && artwork(preview, { interactive: false, compact: true, inset: 0 });
    }, {
      grouping: state.overviewGrouping ?? "page",
      changeGrouping(grouping) { state.overviewGrouping = grouping; render(); },
      selected: state.overviewSelected, key: pageKey,
      select(item, selectedCard) {
        state.overviewSelected = pageKey(item);
        for (const card of root.querySelectorAll(".project-overview .application-board")) card.setAttribute("aria-pressed", String(card === selectedCard));
        const open = root.querySelector(".project-overview-open");
        if (open) open.disabled = false;
      },
      onScroll(event) { overviewPositions.set(project.path, [event.currentTarget.scrollLeft, event.currentTarget.scrollTop]); },
    });
    const board = overview ? element("section", { class: "workspace global-page-workspace" }, overview, panel([
      heading("工程"), element("div", { class: "project-overview-profile" },
        element("img", { src: LLOOM_LOGO, alt: "" }), element("strong", {}, project.name)),
      text(new Set(project.pages.map(item => item.page)).size + " 个页面 · " + project.pages.length + " 张画板"),
      element("hr"), button("查看页面流程", showFlow),
      button("打开选中画板", () => {
        const item = project.pages.find(candidate => pageKey(candidate) === state.overviewSelected);
        if (item) toPage(item);
      }, { class: "project-overview-open", disabled: !overviewPage }),
    ])) : state.flow ? element("section", { class: "workspace global-page-workspace" },
      element("section", { class: "project-flow-list" }, heading("页面流程"), flows.length ?
        flows.map(flow => element("article", {}, text(flow.platform + " / " + flow.from.surface),
          element("strong", {}, flow.from.page.split("/").at(-1) + " → " + flow.to.page.split("/").at(-1)),
          text(flow.label ?? flow.event))) : text("工程没有声明页面流程。")),
      panel([heading("交互"), text(flows.length + " 条页面流程")])) : current ? canvasView(current, state, render, {
      tools: !state.running,
      commentBatch, commentsButton,
      projectPage: page, inspectorAction: run,
      onState: value => changeState(value),
      workspace: !state.running && { mode: state.mode, graph, panel(content, selection) {
        return panel(state.mode === "machine" && flows.length ? [...content, button("查看页面流程", showFlow, { class: "project-flow-link primary" })] : content, selection);
      }, change(mode) {
        state.mode = state.mode === "machine" && mode === "machine" ? "overhead" : mode;
        state.sideTab = undefined;
        render();
        root.querySelector('.project-artwork-header [aria-pressed="true"]')?.focus({ preventScroll: true });
      } },
      quote: context,
      output(name) {
        const flow = transitions.find(item => item.event === name);
        if (state.running && flow) return transition(flow);
      },
    }) : element("section", { class: "empty" }, text("工程没有已绑定视口的页面。"));
    replace(root, element("div", { class: "global-layout" }, tree, element("section", { class: "global-main" },
      element("header", { class: "project-global-header" },
        element("div", { class: "project-global-trail" },
          state.overview ? element("strong", {}, "全景") : button("‹ 全景", showOverview),
          !state.overview && element("span", {}, state.flow ? "页面流程" : page?.page.split("/").at(-1))),
        !state.running && state.overview && button("查看流程", showFlow, { class: "project-flow-open" }),
        run),
      state.navigation.panel !== "create" && feedback(state),
      board, state.running && group(transitions.filter(flow => !flow.event).map(flow => button(flow.label, () => transition(flow)))),
      project.truncated && text("目录较大，部分页面未索引。"),
      checkList(project.diagnostics, item => shortPath(item.file) + " · " + item.message))));
    if (overview) overview.scrollTo(...(overviewPositions.get(project.path) ?? [0, 0]));
    list.scrollTop = navigationScroll.get(treeKey(list)) ?? 0;
    const selected = list.querySelector('[aria-current="page"]');
    if (selected && previousSelection !== selected.title) {
      const bounds = list.getBoundingClientRect();
      const row = selected.getBoundingClientRect();
      if (row.top < bounds.top) list.scrollTop += row.top - bounds.top;
      else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
    }
  }
  const unsubscribe = host.onNavigate(navigate);
  const refreshTimer = setInterval(refreshProject, 1500);
  document.addEventListener("visibilitychange", refreshProject);
  loadState(state, render, async request => {
    try {
      const { projects } = await host.call("recent_projects");
      if (state.request !== request) return;
      state.recent = projects;
      const link = projectLink(host.deepLink);
      if (link) await open(link.project, link.page ? link : undefined, request);
      else if (projects.length) await open(projects[0].path, undefined, request);
    } finally {
      if (state.request === request && state.screen === "starting") state.screen = "recent";
    }
  });
  return () => {
    disposed = true;
    activeGallery?.view.destroy();
    state.request = undefined;
    clearInterval(refreshTimer);
    document.removeEventListener("visibilitychange", refreshProject);
    unsubscribe?.();
  };
}

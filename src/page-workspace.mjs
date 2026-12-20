import { resolveEvents, resolveStateId } from "@lonyi/lloom-core";
import { compileScene, createSceneIndex } from "@lonyi/lloom-scene";
import { stateAction } from "../vendor/prototype.mts";
import { artwork, button, element, group, heading, text } from "./ui.mjs";

export const ordinary = { id: null, name: "普通图层" };

export function stateGraph(region, initial = resolveStateId(region)) {
  const states = initial === undefined ? [ordinary, ...region.states] : region.states;
  const edges = [];
  const outputs = [];
  const diagnostics = [];
  for (const state of states) {
    for (const binding of resolveEvents(region, state.id ?? undefined)) {
      const target = stateAction(region, binding);
      const label = [binding.type, binding.target, binding.name].filter(Boolean).join(" · ");
      if (typeof target === "string") edges.push({ from: state.id, to: target, label });
      if (target === null) diagnostics.push(label + " · 无效的 @setState");
      if (binding.alias || target === undefined) outputs.push(label);
    }
  }
  return { states, initial, edges, outputs: [...new Set(outputs)], diagnostics: [...new Set(diagnostics)] };
}

function artworkFromScene(view, scene, selected = new Set()) {
  return artwork({
    ...view, runtime: { scene }, selected, comments: [], crop: undefined, zoom: 1, pan: [0, 0],
  }, { compact: true, interactive: false, inset: 0 });
}

export function projectOverview(project, openPage, previews, options) {
  const { grouping, changeGrouping, select, selected, key } = options;
  const pages = Map.groupBy(project.pages, page => page.page);
  const groups = grouping === "platform" ? Map.groupBy(project.pages, page => page.platform) :
    Map.groupBy(project.pages, page => page.page.split("/").slice(0, -1).join("/"));
  return element("section", { class: "project-overview", onscroll: options.onScroll },
    element("header", { class: "project-overview-heading" },
      element("div", {}, heading(project.name), text([pages.size + " 个页面",
        ...Object.keys(project.platforms), project.pages.length + " 张画板"].join(" / "))),
      group(button("按页面", () => changeGrouping("page"), { "aria-pressed": String(grouping === "page") }),
        button("按平台", () => changeGrouping("platform"), { "aria-pressed": String(grouping === "platform") }))),
    !pages.size && text("工程没有已绑定视口的页面。"),
    [...groups].map(([name, boards]) => element("div", { class: "project-overview-row" },
      grouping === "platform" && element("h3", { class: "overview-platform" }, name),
      [...Map.groupBy(boards, page => page.page)].map(([path, items]) =>
        element("section", { "aria-label": path }, element("h3", {}, path.split("/").at(-1)),
          element("div", { class: "project-overview-cards" }, items.map(page => {
            const control = button([
              text([page.surface, page.name].filter(Boolean).join(" / ")),
              element("span", { class: "project-card-preview" }, previews(page)),
            ], event => select(page, event.currentTarget), { title: path + " · " + page.surface, "aria-pressed": String(selected === key(page)),
              ondblclick: () => openPage(page), onkeydown(event) {
                if (event.key === "Enter") { event.preventDefault(); openPage(page); }
              },
            });
            control.style.setProperty("--board-ratio", page.width + " / " + page.height);
            return control;
          })))))));
}

export function spatialView(view, activate) {
  const scene = view.runtime.scene;
  const planes = [...scene.children, ...scene.portals];
  const camera = view.camera ??= { pitch: 60, roll: 0, distance: 30, x: 0, y: 0 };
  let drag;
  const viewport = element("div", { class: "project-planes", tabindex: "0", "aria-label": "3D 图层",
    onpointerdown(event) {
      if (event.button !== 0) return;
      drag = { ...camera, clientX: event.clientX, clientY: event.clientY, pan: event.shiftKey };
      viewport.setPointerCapture(event.pointerId);
    },
    onpointermove(event) {
      if (!drag) return;
      const x = event.clientX - drag.clientX;
      const y = event.clientY - drag.clientY;
      if (drag.pan) Object.assign(camera, { x: drag.x + x, y: drag.y + y });
      else Object.assign(camera, { pitch: Math.max(-70, Math.min(70, drag.pitch - y / 2)), roll: drag.roll + x / 2 });
      update();
    },
    onlostpointercapture() { drag = undefined; },
    onkeydown(event) {
      const offsets = { ArrowLeft: [-6, 0], ArrowRight: [6, 0], ArrowUp: [0, -6], ArrowDown: [0, 6] };
      const offset = offsets[event.key];
      if (!offset) return;
      event.preventDefault();
      const [x, y] = offset;
      if (event.shiftKey) Object.assign(camera, { x: camera.x + x, y: camera.y + y });
      else Object.assign(camera, { pitch: Math.max(-70, Math.min(70, camera.pitch - y)), roll: camera.roll + x });
      update();
    },
  }, planes.map((layer, index) => {
      const projection = { ...scene, children: layer.type === "layer" ? [layer] : [],
        portals: layer.type === "portal" ? [layer] : [] };
      const layerIndex = createSceneIndex(projection);
      const selected = [...view.selected].filter(path => layerIndex.findById(path));
      const plane = element("div", { class: "project-plane" + (selected.length || view.selected.has(layer.id) ? " active" : "") },
        artworkFromScene(view, projection, new Set(selected)));
      plane.style.setProperty("--depth", index - (planes.length - 1) / 2);
      return plane;
    }));
  function update() {
    for (const [key, value] of Object.entries(camera)) viewport.style.setProperty("--" + key, value);
  }
  update();
  return element("div", { class: "project-spatial" }, viewport,
    element("label", { class: "project-layer-distance" }, "层距", element("input", {
      type: "range", min: 0, max: 45, value: camera.distance,
      oninput(event) { camera.distance = event.currentTarget.valueAsNumber; update(); },
    })),
    element("div", { class: "project-plane-labels" }, ...[...planes].reverse().map(layer => button(layer.name || layer.id.split(".").at(-1),
      () => activate([layer.id], false), { "aria-pressed": String(view.selected.has(layer.id)) }))));
}

function graphPaths(edges, positions, width, height) {
  const namespace = "http://www.w3.org/2000/svg";
  const paths = document.createElementNS(namespace, "svg");
  paths.setAttribute("viewBox", `0 0 ${width} ${height}`);
  paths.setAttribute("aria-hidden", "true");
  for (const { from, to } of edges) {
    const start = positions.get(from);
    const end = positions.get(to);
    const line = document.createElementNS(namespace, "path");
    const direction = Math.sign(end.x - start.x) || 1;
    const fromX = start.x + direction * 65;
    const toX = end.x - direction * 65;
    const fromY = start.y + (direction > 0 ? 132 : 203);
    const toY = end.y + (direction > 0 ? 132 : 203);
    const path = from === to
      ? `M ${fromX} ${fromY + 16} C ${fromX + 26} ${fromY + 30} ${fromX + 26} ${fromY - 30} ${fromX} ${fromY - 16} l 7 -1 m -7 1 l 4 -6`
      : `M ${fromX} ${fromY} C ${fromX + direction * 28} ${fromY} ${toX - direction * 28} ${toY} ${toX} ${toY} l ${-direction * 5} -4 m ${direction * 5} 4 l ${-direction * 5} 4`;
    line.setAttribute("d", path);
    paths.append(line);
  }
  return paths;
}

export function machineView(view, change, layout, scope, selectScope) {
  const root = view.runtime.scene.id;
  const sceneIndex = createSceneIndex(view.runtime.scene);
  const instance = scope && sceneIndex.findById(scope);
  const region = instance?.type === "instance" ? view.design.regions.find(item => item.id === instance.region) : view.design;
  const selected = region === view.design ? view.state : instance.state;
  const originalScene = instance && compileScene(view.design, { ...view.size, state: view.state ?? undefined });
  const original = originalScene && createSceneIndex(originalScene).findById(instance.id);
  const graph = stateGraph(region, region === view.design ? view.initialState : original?.state ?? instance.state ?? undefined);
  const names = new Map(graph.states.map(item => [item.id, item.name || item.id]));
  const columns = Math.min(3, graph.states.length);
  const width = 582;
  const height = Math.ceil(graph.states.length / columns) * 350 + 10;
  const positions = new Map(graph.states.map((item, index) => [item.id, {
    x: columns === 1 ? 291 : 69 + (index % columns) * (444 / (columns - 1)),
    y: 24 + Math.floor(index / columns) * 350,
  }]));
  const diagram = element("div", { class: "machine-diagram" });
  diagram.style.width = width + "px";
  diagram.style.height = height + "px";
  diagram.append(graphPaths(graph.edges, positions, width, height));
  for (const edge of graph.edges) {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    if (from === to || from.y !== to.y || Math.abs(from.x - to.x) > 230) continue;
    const label = element("span", { class: "machine-edge-label", "aria-hidden": "true" }, edge.label.split(" · ").filter((_, index) => index !== 1).join(" → "));
    label.style.left = (from.x + to.x) / 2 + "px";
    label.style.top = from.y + (from.x < to.x ? 110 : 181) + "px";
    diagram.append(label);
  }
  for (const item of graph.states) {
    const at = positions.get(item.id);
    const compiled = compileScene(view.design, { ...view.size,
      state: region === view.design ? item.id ?? undefined : view.state ?? undefined,
      instanceState: id => id === instance?.id ? item.id ?? undefined : view.instanceStates?.get(id),
    });
    const child = instance && createSceneIndex(compiled).findById(instance.id);
    const preview = child ? { ...compiled, children: child.children, portals: [],
      id: child.id, state: child.state, frame: child.clip, clip: child.clip, bounds: child.clip } : compiled;
    const node = button([element("span", { class: "machine-state-name" }, names.get(item.id),
      item.id === graph.initial && element("small", {}, "初态")),
      artworkFromScene(view, preview), element("span", { class: "machine-open-state" }, "俯瞰 ↗")],
    () => change(item.id, scope), { "aria-label": names.get(item.id), "aria-pressed": String(item.id === selected) });
    Object.assign(node.style, { left: at.x + "px", top: at.y + "px" });
    diagram.append(node);
  }
  const scroll = element("div", { class: "machine-scroll", tabindex: "0", "aria-label": "状态机图",
    onscroll(event) { [layout.left, layout.top] = [event.currentTarget.scrollLeft, event.currentTarget.scrollTop]; },
  }, diagram);
  function scale() {
    diagram.style.zoom = layout.zoom;
  }
  scale();
  requestAnimationFrame(() => scroll.scrollTo(layout.left, layout.top));
  const component = [...view.selected].reverse().map(path => sceneIndex.findById(path)).find(item => item?.type === "instance");
  const diagramView = element("div", { class: "project-machine" },
    element("header", { class: "machine-heading" }, heading("状态机"),
      text(region.states.length + " 个状态 · " + graph.edges.length + " 条转换")),
    scope && text(scope, "path"), scroll,
    group(
      button("缩小状态机", () => { layout.zoom = Math.max(0.5, layout.zoom / 1.25); scale(); }),
      button("放大状态机", () => { layout.zoom = Math.min(2.5, layout.zoom * 1.25); scale(); })));
  const inspector = [heading((region.name || region.id.split(".").at(-1)) + " 的对外事件"),
    text(graph.edges.length + " 条状态连线"), element("hr"),
    graph.edges.length ? element("ul", { class: "machine-bindings", "aria-label": "局部转换" },
      graph.edges.map(edge => element("li", {}, element("strong", {}, edge.label.split(" · ").at(-1)),
        text(names.get(edge.from) + " → " + names.get(edge.to))))) :
      text("没有局部状态转换"),
    graph.outputs.length && element("details", {}, element("summary", {}, "事件输出"),
      element("ul", {}, graph.outputs.map(output => element("li", {}, output)))),
    scope && button("返回页面状态机", () => selectScope(root)),
    !scope && component && button("打开组件状态机", () => selectScope(component.id)),
    ...graph.diagnostics.map(diagnostic => text(diagnostic, "error"))];
  return { diagram: diagramView, inspector };
}

import { mountBoardCard, mountBoardGroups } from "@lonyi/lloom-ui/project-overview";
import { compileScene, createSceneIndex } from "@lonyi/lloom-scene";
import { mountMachine, mountMachineBindings, mountSpatial, stateGraph } from "@lonyi/lloom-ui/page-workspace";
import { button, element, group, heading, text } from "./ui.mjs";

export const ordinary = { id: null, name: "普通图层" };

export function projectOverview(project, openPage, previews, options) {
  const { grouping, changeGrouping, select, selected, key } = options;
  const pages = new Set(project.pages.map(page => page.page));
  const content = element("div");
  mountBoardGroups(content, project.pages, {
    grouping,
    space: page => page,
    empty: "工程没有已绑定视口的页面。",
    mountCard(parent, page) {
      const width = Math.min(164, page.width, 165 * page.width / page.height);
      const label = grouping === "page" ? [page.surface, page.name].filter(Boolean).join(" / ") : page.page.split("/").at(-1);
      const card = mountBoardCard(parent, {
        key: key(page), label, title: page.page + " · " + page.surface, selected: selected === key(page), width,
        select: card => select(page, card),
        open: () => openPage(page),
      });
      const frame = element("span", { class: "project-card-preview" }, previews(page));
      frame.style.setProperty("--board-ratio", page.width + " / " + page.height);
      card.append(frame);
    },
  });
  return element("section", { class: "project-overview", onscroll: options.onScroll },
    element("header", { class: "project-overview-heading" },
      element("div", {}, heading(project.name), text([pages.size + " 个页面",
        ...Object.keys(project.platforms), project.pages.length + " 张画板"].join(" / "))),
      group(button("按页面", () => changeGrouping("page"), { "aria-pressed": String(grouping === "page") }),
        button("按平台", () => changeGrouping("platform"), { "aria-pressed": String(grouping === "platform") }))),
    content);
}

export function spatialView(view, activate) {
  const panel = element("div", { class: "codex-spatial" });
  const camera = view.camera ??= { pitch: 63, rotation: 0, distance: 38, x: 0, y: 0 };
  mountSpatial(panel, view.runtime.scene, camera, view.selected, id => activate([id], false));
  return panel;
}

export function machineView(view, change, layout, scope, selectScope) {
  const scene = view.runtime.scene;
  const sceneIndex = createSceneIndex(scene);
  const candidate = scope && sceneIndex.findById(scope);
  const instance = candidate?.type === "instance" && !candidate.inline ? candidate : undefined;
  const definition = instance && view.design.regions.find(item => item.id === instance.region);
  const region = definition ?? view.design;
  const original = instance && createSceneIndex(compileScene(view.design, {
    ...view.size, state: view.state ?? undefined,
  })).findById(instance.id);
  const initial = instance ? original?.state ?? instance.state ?? "" : view.initialState ?? "";
  const graph = stateGraph(region, initial);
  const diagram = element("div", { class: "page-machine" });
  const bindings = element("div", { class: "codex-machine-bindings" });
  const selectedEvent = element("p", { "aria-live": "polite" });
  function inspect(binding) {
    selectedEvent.textContent = [binding.type, binding.target, binding.name].filter(Boolean).join(" · ");
  }
  mountMachine(diagram, graph, id => {
    const compiled = compileScene(view.design, {
      ...view.size, state: instance ? view.state ?? undefined : id || undefined,
      instanceState: path => path === instance?.id ? id || undefined : view.instanceStates?.get(path),
    });
    const box = instance && createSceneIndex(compiled).getVisibleBounds(instance.id);
    return { scene: compiled, box: box?.[2] && box[3] ? box : compiled.frame };
  }, (instance ? instance.state : view.state) ?? "", layout, id => change(id || null, instance?.id), inspect);
  mountMachineBindings(bindings, graph, {
    name: region.name || region.id.split(".").at(-1),
    scope: instance ? "组件" : "页面",
    inspect,
  });
  bindings.append(selectedEvent);
  const component = [...view.selected].reverse().map(path => sceneIndex.findById(path))
    .find(item => item?.type === "instance" && !item.inline);
  return { diagram, inspector: [bindings,
    instance ? button("返回页面状态机", () => selectScope(scene.id)) :
      component && button("打开组件状态机", () => selectScope(component.id)),
  ] };
}

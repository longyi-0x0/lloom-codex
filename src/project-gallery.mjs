import { mountGallery } from "@lonyi/lloom-ui/gallery";
import { renderComponentPreview } from "@lonyi/lloom-ui/preview";
import { openDocument } from "./design.mjs";
import { artwork, button, createView, text } from "./ui.mjs";

export function mountProjectGallery(container, project, session, host) {
  const snapshots = new Map();
  function snapshot(component) {
    const key = JSON.stringify([component.path, component.id]);
    if (!snapshots.has(key)) {
      const request = host.call("canvas_file", { file: component.path, target: component.id });
      snapshots.set(key, request);
      void request.catch(() => { if (snapshots.get(key) === request) snapshots.delete(key); });
      if (snapshots.size > 32) snapshots.delete(snapshots.keys().next().value);
    }
    return snapshots.get(key);
  }
  const gallery = mountGallery(container, {
    query: session.query,
    onQueryChange(query) { session.query = query; },
    navigation: {
      read: () => session.hash,
      go(hash) { session.hash = hash; },
      subscribe: () => () => {},
    },
    emptyMessage: { title: "当前工程还没有组件。" },
    async loadPreview({ component, state }) {
      const data = await snapshot(component);
      const { document } = openDocument(data, component.id);
      return renderComponentPreview(document, state?.id);
    },
    views: [{
      id: "run",
      label: "运行",
      available: () => true,
      mount(panel, { component, state }, signal) {
        let canvas;
        async function render() {
          panel.replaceChildren(text("正在加载预览…", "muted"));
          try {
            const data = await snapshot(component);
            if (signal.aborted) return;
            const view = createView(data, { target: component.id, state: state?.id });
            view.mode = "run";
            canvas = artwork(view, { fit: 1 });
            panel.replaceChildren(canvas);
          } catch (error) {
            if (!signal.aborted) panel.replaceChildren(text(error.message, "error"), button("重试", render));
          }
        }
        void render();
        return () => canvas?.dispose();
      },
    }],
  });
  function update(project) {
    snapshots.clear();
    gallery.update({
      components: [...(project.components ?? [])].sort((a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true }))
        .map(({ file, target, name, group, states }) => ({
          path: file, id: target, name, group, source: "", line: 1,
          states: states.map(state => ({ ...state, name: state.name || state.id })),
        })),
      diagnostics: project.diagnostics.map(item => ({ path: item.file, message: item.message })),
    }, { resetMissingSelection: true });
  }
  update(project);
  return { update, destroy: gallery.destroy };
}

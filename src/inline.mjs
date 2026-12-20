import { createSceneIndex } from "@lonyi/lloom-scene";
import { artwork, button, checkList, code, createView, element, group, heading, inputForm, reference, replace, revisionLabel, select, text } from "./ui.mjs";

export function mountInline(root, data, host) {
  let { snapshot, diagnostics, fallback, token } = data;
  let view = snapshot && createView(snapshot);
  let page = "preview";
  let status = "";
  let failure = false;
  let busy = false;
  let added = false;
  let expandedStates = false;
  const brand = element("header", { class: "brand" },
    element("img", { class: "mark", alt: "", src: LLOOM_LOGO }), element("strong", {}, "lloom"),
    element("span", { class: "tag" }, snapshot?.kind === "file" || fallback?.file ? "工程引用" :
      snapshot?.kind === "composition" || fallback?.baseDir ? "临时组合" : "会话试稿"));

  function report(message, error = false) {
    status = message;
    failure = error;
  }

  async function action(callback) {
    if (busy) return;
    busy = true;
    report("");
    render();
    try { await callback(); }
    catch (error) { report(error.message, true); }
    finally { busy = false; render(); }
  }

  function display(next) {
    page = next;
    report("");
    render();
  }

  function state(value) {
    const next = createView(snapshot, { state: value });
    Object.assign(next, { selected: view.selected, zoom: view.zoom, pan: view.pan, mode: view.mode, crop: view.crop });
    view = next;
    added = false;
    render();
  }

  function detail() {
    if (view.crop) view.crop = undefined;
    else {
      const index = createSceneIndex(view.runtime.scene);
      const path = [...view.selected][0];
      view.crop = (path && index.getVisibleBounds(path)) || view.runtime.scene.frame;
    }
    render();
  }

  function refresh(authorize = false) {
    return action(async () => {
      if (authorize) await host.authorize(fallback.workspace);
      const selection = view ? { target: view.target, state: view.state ?? undefined, ...view.size } : {};
      const next = await host.call("refresh", { token, ...selection });
      fallback = next.fallback;
      if (next.snapshot) {
        snapshot = next.snapshot;
        diagnostics = next.diagnostics;
        if (view) {
          const previous = view;
          view = createView(snapshot);
          Object.assign(view, { selected: previous.selected, zoom: previous.zoom, pan: previous.pan, mode: previous.mode, crop: previous.crop });
          const index = createSceneIndex(view.runtime.scene);
          if ([...view.selected].some(path => !index.findById(path))) report("原选区已失效，请确认对象路径。", true);
        } else view = createView(snapshot);
      }
    });
  }

  function render() {
    const feedback = (status || busy) && text(status || "处理中…", failure ? "error" : "feedback");
    if (page === "source" || page === "reference") {
      const content = page === "source" ? (snapshot?.source ?? fallback?.source ?? "") : JSON.stringify(reference(view), null, 2);
      replace(root, brand, element("section", { class: "source-panel" }, code(content),
        group(button(page === "source" ? "复制源码" : "复制引用", () => action(async () => {
          await host.copy(content);
          report("已复制");
        }), { disabled: busy }), button("返回预览", () => display("preview")))), feedback);
      return;
    }
    if (fallback || !view) {
      replace(root, brand, element("section", { class: "inline-layout" },
        element("div", { class: "empty", role: "alert" }, heading("无法预览"), text(fallback?.error, "error")),
        element("aside", { class: "details" }, heading(fallback?.target ?? snapshot?.target ?? "Region"),
          text(fallback?.file, "path"),
          group(button("重新加载", () => refresh(), { class: "active", disabled: busy }),
            fallback?.workspace && button("授权项目并重试", () => refresh(true), { disabled: busy }),
            fallback?.source && button("查看源码", () => display("source"))))), feedback);
      return;
    }
    const states = view.design.states;
    const file = snapshot.kind === "file";
    const composition = snapshot.kind === "composition";
    const visibleStates = states.slice(0, 3);
    const moreStates = states.slice(3);
    const stateChoice = item => button(item.name || item.id, () => state(item.id), {
      class: item.id === view.state ? "active" : "", "aria-pressed": String(item.id === view.state),
    });
    const quote = () => action(async () => {
      await host.draft(reference(view));
      added = true;
    });
    const dimensions = text(view.dimensions.join(" × "));
    const canvas = artwork(view, {
      update: render,
      fit: file && !view.crop ? 0.4 : view.crop ? Infinity : 1,
      onScale: scale => { dimensions.textContent = view.dimensions.join(" × ") + " · " + Math.round(scale * 100) + "%"; },
      activate(paths, append) { view.selected = new Set([...(append ? view.selected : []), ...paths]); render(); },
    });
    replace(root, brand, element("section", { class: "inline-layout" }, canvas,
      element("aside", { class: "details" },
        heading(view.target), dimensions,
        element("div", { class: "origin" }, text(file ? "原稿 · " + revisionLabel(snapshot.revision) : "来源"),
          text(file ? snapshot.name : snapshot.kind === "composition" ? "临时导入" : "本条回复中的源码", "path")),
        states.length > 0 && !added && element("div", { class: "state-row" },
          element("div", { class: "state-label" }, text("状态"), moreStates.length > 0 && button("更多状态", () => {
            expandedStates = !expandedStates;
            render();
          }, { class: "quiet", "aria-expanded": String(expandedStates) })),
          group(visibleStates.map(stateChoice)),
          (expandedStates || moreStates.some(item => item.id === view.state)) &&
            select("更多状态", [{ id: "", name: "选择其他状态" }, ...moreStates], view.state, value => {
              if (value) state(value);
            })),
        !file && !states.length && !composition && text("可预览或另存为独立文件。"),
        element("div", { class: "preview-tools" }, group(button(view.mode === "run" ? "退出运行" : "运行", () => {
          view.mode = view.mode === "run" ? "select" : "run";
          render();
        }), !composition && button(view.crop ? "查看完整画板" : "放大", () => {
          if (view.selected.size || view.crop) detail();
          else { view.zoom = view.zoom > 1 ? 1 : 1.5; render(); }
        }))),
        page === "save" ? inputForm("保存为 .lloom", "确认另存", path => action(async () => {
          const result = await host.call("save", { token, path });
          page = "preview";
          report("已另存为 " + result.file);
        }), view.target + ".lloom", button("取消", () => display("preview"))) :
          element("div", { class: "stack" },
            added ? text("✓ 已交给 Codex，等待发送", "success") : composition
              ? button(view.crop ? "查看完整画板" : "放大", () => {
                  if (view.selected.size || view.crop) detail();
                  else { view.zoom = view.zoom > 1 ? 1 : 1.5; render(); }
                })
              : button(file ? "将选区加入对话草稿" : "另存试稿…", file ? quote : () => display("save"), { class: "primary", disabled: busy }),
            added ? button("返回预览", () => { added = false; render(); }) :
            button(file ? "查看引用" : snapshot.kind === "composition" ? "查看组合源码" : "查看源码",
              () => display(file ? "reference" : "source"), { class: file ? "" : "active" })),
        feedback
      )), checkList(diagnostics?.filter(item => item.warning !== "入口未引用") ?? []));
  }
  render();
}

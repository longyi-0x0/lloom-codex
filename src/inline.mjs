import { createSceneIndex } from "@lonyi/lloom-scene";
import { artwork, button, checkList, code, createView, element, group, heading, inputForm, reference, replace, select, text } from "./ui.mjs";

export function mountInline(root, data, host, input) {
  let { snapshot, diagnostics, fallback, token } = data;
  let view = snapshot && createView(snapshot);
  let page = "preview";
  let status = "";
  let failure = false;
  let busy = false;
  let added = false;
  let expandedStates = false;
  let fullscreen = host.displayMode === "fullscreen";
  let changingMode = false;
  let displayError = "";
  let disposed = false;

  const unsubscribe = host.onDisplayMode(mode => {
    if (mode) fullscreen = mode === "fullscreen";
    if (!changingMode) render();
  });

  async function changeDisplay(mode) {
    if (changingMode) return;
    changingMode = true;
    displayError = "";
    render();
    try {
      const actual = await host.setDisplayMode(mode);
      fullscreen = actual === "fullscreen";
      if (actual !== mode) displayError = "宿主未切换到请求的显示模式。";
    } catch (error) { displayError = error.message; }
    finally {
      changingMode = false;
      render();
      root.querySelector(fullscreen ? ".inline-exit-fullscreen" : ".inline-expand")?.focus();
    }
  }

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
      const next = await host.call("refresh", { token, input, ...selection });
      token = next.token;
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
    if (disposed) return;
    const displayFeedback = displayError && element("p", { class: "error", role: "alert" }, displayError);
    if (fullscreen && view) {
      const panel = element("section", { class: "inline-fullscreen", "aria-label": "全屏预览" },
        artwork(view, { update: render, fit: snapshot.kind === "source" && !view.crop ? 2 : Infinity }),
        button([element("span", { "aria-hidden": "true" }, "×"), "退出全屏"], () => changeDisplay("inline"), {
          class: "inline-exit-fullscreen", disabled: changingMode,
        }), displayFeedback);
      panel.addEventListener("keydown", event => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          changeDisplay("inline");
        }
      }, true);
      replace(root, panel);
      return;
    }
    const feedback = (status || busy) && text(status || "处理中…", failure ? "error" : "feedback");
    if (busy && !view && !fallback) {
      replace(root, element("p", { role: "status" }, "正在恢复预览…"));
      return;
    }
    if (page === "source" || page === "reference") {
      const content = page === "source" ? (snapshot?.source ?? fallback?.source ?? "") : JSON.stringify(reference(view), null, 2);
      replace(root, element("section", { class: "source-panel", "aria-label": page === "source" ? "源码" : "工程引用" }, code(content),
        group(button(page === "source" ? "复制源码" : "复制引用", () => action(async () => {
          await host.copy(content);
          report("已复制");
        }), { disabled: busy }), button("返回预览", () => display("preview")))), feedback);
      return;
    }
    if (fallback || !view) {
      replace(root, element("section", { class: "inline-layout" },
        element("div", { class: "empty", role: "alert" }, heading("无法预览"), text(fallback?.error, "error")),
        element("aside", { class: "details" }, heading(fallback?.target ?? snapshot?.target ?? input?.target ?? "Region"),
          text(fallback?.file ?? input?.file, "path"),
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
      fit: view.crop ? Infinity : 1,
      onScale: scale => { dimensions.textContent = view.dimensions.join(" × ") + " · " + Math.round(scale * 100) + "%"; },
      activate(paths, append) { view.selected = new Set([...(append ? view.selected : []), ...paths]); render(); },
    });
    replace(root, element("section", { class: "inline-layout" }, element("div", { class: "inline-well" }, canvas,
      (host.availableDisplayModes?.includes("fullscreen") ?? true) && button("⛶", () => changeDisplay("fullscreen"), {
        class: "inline-expand", "aria-label": "全屏预览", title: "全屏预览", disabled: changingMode,
      })),
      element("aside", { class: "details" },
        heading(view.target), dimensions,
        !file && !composition && text("本条回复中的源码"),
        states.length > 0 && !added && element("div", { class: "state-row" }, group(visibleStates.map(stateChoice))),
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
          element("div", { class: "inline-actions" },
            added ? text("✓ 已交给 Codex，等待发送", "success") : composition
              ? button(view.crop ? "查看完整画板" : "放大", () => {
                  if (view.selected.size || view.crop) detail();
                  else { view.zoom = view.zoom > 1 ? 1 : 1.5; render(); }
                })
              : button(file ? "将选区加入草稿" : "另存试稿…", file ? quote : () => display("save"), { disabled: busy }),
            added ? button("返回预览", () => { added = false; render(); }) :
            button(file ? "查看引用" : snapshot.kind === "composition" ? "查看组合源码" : "查看源码",
              () => display(file ? "reference" : "source"), { class: file ? "quiet" : "" })),
        !added && moreStates.length > 0 && element("div", { class: "state-row" },
          button("更多状态", () => {
            expandedStates = !expandedStates;
            render();
          }, { class: "quiet inline-more-states", "aria-expanded": String(expandedStates) }),
          (expandedStates || moreStates.some(item => item.id === view.state)) &&
            select("更多状态", [{ id: "", name: "选择其他状态" }, ...moreStates], view.state, value => {
              if (value) state(value);
            })),
        feedback, displayFeedback
      )), checkList(diagnostics?.filter(item => item.warning !== "入口未引用") ?? []));
  }
  if (!view && !fallback) refresh();
  else render();
  return () => { disposed = true; unsubscribe(); };
}

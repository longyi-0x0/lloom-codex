import { part, read, resolveStateId } from "@lonyi/lloom-core";
import { compileDrawing } from "@lonyi/lloom-drawing";
import { createCanvasRenderer } from "@lonyi/lloom-renderer-canvas";
import { renderScene } from "@lonyi/lloom-renderer-svg";
import { createSceneIndex } from "@lonyi/lloom-scene";
import { createPrototype } from "../vendor/prototype.mts";
import { openDocument } from "./design.mjs";

export function element(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (name === "class") node.className = value;
    else if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value === true ? "" : value);
  }
  node.append(...children.flat().filter(child => child !== undefined && child !== null && child !== false));
  return node;
}

export const button = (label, click, options = {}) => element("button", { type: "button", onclick: click, ...options }, label);
export const group = (...children) => element("div", { class: "actions" }, ...children);
export const text = (value, className = "muted") => element("p", { class: className }, value);
export const heading = value => element("h2", {}, value);
export const checkList = (warnings, key = item => item.target + " · " + item.warning) =>
  warnings.length ? element("ul", { class: "warnings" }, warnings.map(item => element("li", {}, key(item)))) : undefined;
export const code = source => element("pre", { class: "source", tabindex: "0" }, source);
export const revisionLabel = value => value?.slice(0, 7) ?? "";

export function select(label, items, current, change) {
  return element("select", { "aria-label": label, onchange: event => change(event.target.value) },
    items.map(item => element("option", { value: item.id, selected: item.id === current }, item.name || item.id)));
}

export function inputForm(label, submitLabel, submit, value = "", extra) {
  const input = element("input", { "aria-label": label, placeholder: label, value, required: true });
  return element("form", { class: "form", onsubmit(event) {
    event.preventDefault();
    const path = input.value.trim();
    if (path) submit(path);
  } }, input, element("button", { type: "submit", class: "primary" }, submitLabel), extra);
}

export function createView(snapshot, options = {}) {
  const { document: design } = openDocument(snapshot, options.target);
  const size = { width: options.width ?? snapshot.width, height: options.height ?? snapshot.height };
  const defaultState = snapshot.target === part(design.id) ? snapshot.state : undefined;
  const runtime = createPrototype(design, { ...size, state: options.state ?? defaultState, instanceStates: options.instanceStates });
  return {
    snapshot, design, runtime, size, instanceStates: options.instanceStates,
    initialState: options.initialState ?? resolveStateId(design, defaultState),
    selected: new Set(), comments: [], zoom: 1, pan: [0, 0], mode: "select",
    get state() { return runtime.scene.state; },
    get target() { return part(design.id); },
    get dimensions() { return runtime.scene.frame.slice(2); },
  };
}

export function sourceAt(view, selection) {
  if (!selection) return view.snapshot.source;
  const item = createSceneIndex(view.runtime.scene).findById(selection);
  if (!item?.source) throw new Error("所选对象在当前状态中不可见。");
  return read(view.design, { target: item.source }).source;
}

export function reference(view) {
  return {
    ...(view.snapshot.file && { file: view.snapshot.file }),
    target: view.target, state: view.state, revision: view.snapshot.revision,
    width: view.dimensions[0], height: view.dimensions[1], objects: [...view.selected],
    ...(view.comments.length && { comments: view.comments }),
  };
}

export function layerList(view, change) {
  const scene = view.runtime.scene;
  return element("div", { class: "layer-list" }, [...scene.children, ...scene.portals].map(layer =>
    element("details", { open: layer.children.some(item => view.selected.has(item.id)) },
      element("summary", {}, layer.name || layer.id.split(".").at(-1)),
      ...layer.children.map(node => button(node.id.split(".").at(-1), () => change(node.id), {
        class: view.selected.has(node.id) ? "active" : "", title: node.id,
      })))));
}

function paint(surface, scene, box) {
  const canvas = element("canvas", { "aria-hidden": "true" });
  surface.replaceChildren(canvas);
  try {
    const { width, height } = surface.getBoundingClientRect();
    if (!width || !height) throw new Error("画板尚未布局。");
    createCanvasRenderer(canvas).render(compileDrawing(scene, box), {
      width, height, fontFamily: "system-ui, sans-serif",
      pixelRatio: Math.min(devicePixelRatio, 2, 4096 / Math.max(width, height)),
    });
  } catch {
    surface.replaceChildren(element("img", {
      alt: "", draggable: "false",
      src: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(renderScene(scene, box).toWellFormed()),
    }));
  }
}

export function artwork(view, { update, activate, annotate, output, onScale, decorate, compact = false, interactive = true, fit = Infinity, inset = 12 } = {}) {
  const viewport = element("div", {
    class: "artwork" + (compact ? " compact" : ""),
    "data-tool": view.mode,
    ...(interactive && { role: "group", tabindex: "0", "aria-label": view.target + " 预览" }),
  });
  const figure = element("div", { class: "artboard" });
  const surface = element("div", { class: "paint" });
  const overlay = element("div", { class: "overlay", "aria-hidden": "true" });
  figure.append(surface, overlay);
  viewport.append(figure);
  const positionDecoration = decorate?.(figure, viewport, view.crop ?? view.runtime.scene.frame);
  let pointer;
  let index;
  let box;
  let scale;
  let hover;

  function rect(value, className, label) {
    const [x, y, width, height] = value;
    const node = element("span", { class: className }, label);
    Object.assign(node.style, {
      left: (x - box[0]) * scale + "px", top: (y - box[1]) * scale + "px", width: width * scale + "px", height: height * scale + "px",
    });
    return node;
  }
  function draw() {
    const { clientWidth, clientHeight } = viewport;
    if (!clientWidth || !clientHeight) return;
    const scene = view.runtime.scene;
    box = view.crop ?? scene.frame;
    scale = Math.min((clientWidth - inset * 2) / box[2], (clientHeight - inset * 2) / box[3], fit) * view.zoom;
    if (scale <= 0) return;
    onScale?.(scale);
    figure.style.width = box[2] * scale + "px";
    figure.style.height = box[3] * scale + "px";
    figure.style.transform = "translate(" + view.pan[0] + "px," + view.pan[1] + "px)";
    paint(surface, scene, box);
    index = createSceneIndex(scene);
    highlights();
    positionDecoration?.();
  }

  function highlights(drag) {
    if (!index) return;
    const selections = [...view.selected].map(path => index.getVisibleBounds(path)).filter(Boolean);
    overlay.replaceChildren(...selections.map(bounds => rect(bounds, "selection")),
      ...view.comments.map((note, index) => rect([note.x, note.y, 0, 0], "annotation", String(index + 1))),
      ...(drag ? [rect(drag, "selection drag")] : []));
  }
  const observer = new ResizeObserver(draw);
  observer.observe(viewport);
  viewport.dispose = () => observer.disconnect();
  viewport.redraw = draw;

  const point = event => {
    const { left, top } = figure.getBoundingClientRect();
    return [(event.clientX - left) / scale + box[0], (event.clientY - top) / scale + box[1]];
  };
  const boundsOf = (first, second) => [Math.min(first[0], second[0]), Math.min(first[1], second[1]), Math.abs(first[0] - second[0]), Math.abs(first[1] - second[1])];
  const inside = ([x, y], [left, top, width, height]) => x >= left && y >= top && x <= left + width && y <= top + height;
  const candidates = () => view.runtime.scene.children.flatMap(layer => layer.children);
  const dispatch = (type, path) => {
    const result = view.runtime.dispatch(type, path);
    if (result.output && output?.(result.output)) return;
    if (result.changed) {
      if (update) update();
      else draw();
    }
  };

  if (interactive) {
    viewport.addEventListener("pointerdown", event => {
      if (!index || event.button !== 0) return;
      pointer = { start: point(event), client: [event.clientX, event.clientY], pan: [...view.pan] };
      viewport.setPointerCapture(event.pointerId);
    });
    viewport.addEventListener("pointermove", event => {
      if (!index) return;
      if (pointer && view.mode === "pan") {
        view.pan = [pointer.pan[0] + event.clientX - pointer.client[0], pointer.pan[1] + event.clientY - pointer.client[1]];
        figure.style.transform = "translate(" + view.pan[0] + "px," + view.pan[1] + "px)";
        positionDecoration?.();
      } else if (pointer && view.mode === "select") highlights(boundsOf(pointer.start, point(event)));
      else if (view.mode === "run") {
        const item = view.runtime.hit(point(event), ["pointerEnter", "pointerLeave"]);
        if (item !== hover) {
          if (hover) dispatch("pointerLeave", hover);
          hover = item;
          if (hover) dispatch("pointerEnter", hover);
        }
      }
    });
    viewport.addEventListener("pointerleave", () => {
      if (hover && view.mode === "run") dispatch("pointerLeave", hover);
      hover = undefined;
    });
    viewport.addEventListener("pointercancel", () => { pointer = undefined; highlights(); });
    viewport.addEventListener("pointerup", event => {
      if (!pointer || !index) return;
      const start = pointer.start;
      pointer = undefined;
      const end = point(event);
      const path = index.hitTest(end, { include: node => node.type === "instance" || node.type === "image" || node.type === "group" })?.id
        ?? index.hitTest(end)?.id;
      if (view.mode === "run") {
        const target = view.runtime.hit(end, ["click"]);
        if (target) dispatch("click", target);
      } else if (view.mode === "annotate" && inside(end, view.runtime.scene.frame)) annotate?.(end, path);
      else if (view.mode === "select" && activate) {
        const range = boundsOf(start, end);
        if (Math.max(range[2], range[3]) * scale > 5) {
          const [x, y, width, height] = range;
          activate(candidates().filter(node => {
            const bounds = index.getVisibleBounds(node.id);
            return bounds && bounds[0] < x + width && bounds[0] + bounds[2] > x &&
              bounds[1] < y + height && bounds[1] + bounds[3] > y;
          }).map(node => node.id), event.shiftKey);
        } else activate(path ? [path] : [], event.shiftKey);
      }
      highlights();
    });
    viewport.addEventListener("wheel", event => {
      if (view.mode !== "pan" && !event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) view.zoom = Math.max(0.25, Math.min(6, view.zoom * Math.exp(-event.deltaY * 0.005)));
      else view.pan = [view.pan[0] - event.deltaX, view.pan[1] - event.deltaY];
      draw();
    }, { passive: false });
    viewport.addEventListener("keydown", event => {
      if (view.mode === "run" && !event.repeat) dispatch("keyDown");
      if (event.key === "Escape" && activate) activate([], false);
    });
    viewport.addEventListener("keyup", () => { if (view.mode === "run") dispatch("keyUp"); });
  }
  return viewport;
}

export function replace(root, ...children) {
  for (const panel of root.querySelectorAll(".artwork")) panel.dispose?.();
  root.replaceChildren(...children.filter(Boolean));
}

import { renderScene } from "@lonyi/lloom-renderer-svg";
import { button, element } from "./ui.mjs";

const blue = "#1876ee";
const red = "#e95242";
const tools = [
  ["box", "□", "框选"], ["pen", "✎", "画笔"], ["arrow", "↗", "箭头"], ["comment", "➤", "点选评论"],
];

function svg(tag, attrs) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function geometry(tool, points) {
  const [start, end] = [points[0], points.at(-1)];
  if (tool === "pen") return { tool, points, color: red };
  if (tool === "arrow") return { tool, start, end, color: red };
  return { tool, x: Math.min(start[0], end[0]), y: Math.min(start[1], end[1]),
    width: Math.abs(end[0] - start[0]), height: Math.abs(end[1] - start[1]), color: blue };
}

function shape(mark, [x, y]) {
  const stroke = { stroke: mark.color, "stroke-width": 2.5, fill: "none",
    "stroke-linecap": "round", "stroke-linejoin": "round", "vector-effect": "non-scaling-stroke" };
  if (mark.tool === "box") return svg("rect", {
    x: mark.x + x, y: mark.y + y, width: mark.width, height: mark.height, ...stroke,
  });
  if (mark.tool === "pen") return svg("polyline", {
    points: mark.points.map(([px, py]) => [px + x, py + y].join(",")).join(" "), ...stroke,
  });
  const [x0, y0] = [mark.start[0] + x, mark.start[1] + y];
  const [x1, y1] = [mark.end[0] + x, mark.end[1] + y];
  const a = Math.atan2(y1 - y0, x1 - x0);
  const left = [x1 - 11 * Math.cos(a - 0.48), y1 - 11 * Math.sin(a - 0.48)];
  const right = [x1 - 11 * Math.cos(a + 0.48), y1 - 11 * Math.sin(a + 0.48)];
  return svg("path", { d: `M${x0} ${y0}L${x1} ${y1} M${left.join(" ")}L${x1} ${y1}L${right.join(" ")}`, ...stroke });
}

async function annotatedScreenshot(scene, marks) {
  const [originX, originY, width, height] = scene.frame;
  const scale = Math.min(2, 1600 / Math.max(width, height));
  const overlay = svg("g", {});
  for (const mark of marks) {
    if (mark.tool !== "comment") {
      overlay.append(shape(mark, scene.frame));
      continue;
    }
    const x = Math.max(9 / scale, Math.min(width - 9 / scale, mark.x)) + originX;
    const y = Math.max(9 / scale, Math.min(height - 9 / scale, mark.y)) + originY;
    const marker = svg("g", { transform: `translate(${x} ${y}) scale(${1 / scale})` });
    const label = svg("text", { x: 0, y: 4, fill: "white", "text-anchor": "middle",
      "font-family": "sans-serif", "font-size": 11, "font-weight": 700 });
    label.textContent = mark.id;
    marker.append(svg("circle", { r: 8, fill: blue, stroke: "white" }), label);
    overlay.append(marker);
  }
  const markup = renderScene(scene, scene.frame, new XMLSerializer().serializeToString(overlay));
  const image = new Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(markup.toWellFormed());
  await image.decode();
  const canvas = element("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png").split(",")[1];
}

export function createCommentBatch(view, page, session, { active, render, exit, submit }) {
  const scene = view.runtime.scene;
  const [originX, originY, width, height] = scene.frame;
  const marks = session.marks;
  const batches = active && marks.length ? [...session.pending, marks] : session.pending;
  const editor = active ? session.editor : undefined;
  const opened = session.opened;
  let drag;

  function update(focus) { render(focus); }

  function save(text) {
    const value = text.trim();
    if (!value) return;
    const index = marks.findIndex(mark => mark.id === editor.id);
    const note = { ...editor, tool: "comment", text: value };
    if (index >= 0) marks[index] = note;
    else marks.push(note);
    session.editor = undefined;
    update('[data-comment-tool="comment"]');
  }

  async function finish() {
    if (!marks.length || session.submitting || session.editor) return;
    session.submitting = true;
    session.error = "";
    update();
    try {
      const title = "画布评论 · " + page;
      const state = view.design.states.find(item => item.id === view.state);
      const heading = (state?.name || view.state) ? title + " · " + (state?.name || view.state) : title;
      const notes = marks.filter(mark => mark.tool === "comment").map(mark => mark.id + ". " + mark.text);
      const image = await annotatedScreenshot(scene, marks);
      await submit({ kind: "lloom.canvas-review", title, text: [heading, ...notes].join("\n"), image });
      session.pending.push(marks);
      session.marks = [];
      session.added = true;
      session.submitting = false;
      exit();
    } catch (error) {
      session.error = error.message;
      session.submitting = false;
      update(".comment-finish");
    }
  }

  function cancel() {
    if (session.submitting) return;
    session.marks = [];
    session.editor = session.opened = undefined;
    session.error = "";
    exit();
  }

  const toolbar = active && element("div", { class: "canvas-comment-dock" },
    element("div", { class: "canvas-comment-tools", role: "group", "aria-label": "评论工具" },
      tools.map(([tool, icon, label]) => button([element("span", { "aria-hidden": "true" }, icon), label], () => {
        session.tool = tool;
        session.editor = session.opened = undefined;
        update(`[data-comment-tool="${tool}"]`);
      }, { "data-comment-tool": tool, "aria-pressed": String(session.tool === tool), disabled: session.submitting || !!editor })),
      button("↶ 撤销", () => { marks.pop(); session.opened = undefined; update(".canvas-comment-undo"); },
        { class: "canvas-comment-undo", disabled: !marks.length || session.submitting || !!editor }),
      element("span", { class: "canvas-comment-spacer" }),
      button("取消", cancel, { disabled: session.submitting }),
      button(session.submitting ? "正在加入草稿…" : "完成评论", finish,
        { class: "primary comment-finish", disabled: !marks.length || session.submitting || !!editor })),
    session.error && element("p", { class: "error", role: "alert" }, session.error));

  function decorate(figure, viewport, box) {
    const layer = element("div", { class: "canvas-comment-layer", "data-tool": active && !session.submitting && !editor ? session.tool : undefined });
    if (active) {
      layer.tabIndex = 0;
      layer.setAttribute("role", "group");
      layer.setAttribute("aria-label", "标注画布");
    }
    const drawing = svg("svg", { viewBox: box.join(" "), "aria-hidden": "true" });
    layer.append(drawing);
    figure.append(layer);
    const [left, top, w, h] = box;
    const visible = note => note.x + originX >= left && note.x + originX <= left + w &&
      note.y + originY >= top && note.y + originY <= top + h;

    function repaint() {
      drawing.replaceChildren();
      for (const batch of batches) {
        for (const mark of batch) {
          if (mark.tool !== "comment") drawing.append(shape(mark, scene.frame));
        }
      }
      if (drag && drag.tool !== "comment" && drag.points.length > 1)
        drawing.append(shape(geometry(drag.tool, drag.points), scene.frame));
    }
    repaint();
    const notes = batches.flatMap(batch => batch.filter(mark => mark.tool === "comment"));
    if (editor && !notes.some(note => note.id === editor.id)) notes.push(editor);
    for (const note of notes.filter(visible)) {
      const marker = button([element("span", { "aria-hidden": "true" }, "➤"), element("small", {}, String(note.id))], () => {
        if (session.submitting || editor) return;
        if (active && marks.includes(note)) {
          session.editor = { ...note };
          update(".canvas-comment-text");
        } else {
          session.opened = session.opened === note ? undefined : note;
          update(session.opened ? ".canvas-comment-close" : `[data-comment-id="${note.id}"]`);
        }
      }, { class: "canvas-comment-marker", "data-comment-id": note.id, "aria-label": "评论 " + note.id });
      marker.addEventListener("pointerdown", event => event.stopPropagation());
      marker.style.left = (note.x + originX - left) / w * 100 + "%";
      marker.style.top = (note.y + originY - top) / h * 100 + "%";
      layer.append(marker);
    }

    function point(event) {
      const rect = figure.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width * w + left - originX;
      const y = (event.clientY - rect.top) / rect.height * h + top - originY;
      return [Math.round(Math.max(0, Math.min(width, x))), Math.round(Math.max(0, Math.min(height, y)))];
    }
    function appendPoint(event) {
      const next = point(event);
      const last = drag.points.at(-1);
      if (next[0] === last[0] && next[1] === last[1]) return;
      if (drag.tool === "pen") drag.points.push(next);
      else drag.points[1] = next;
    }
    function cancelDrag() {
      if (!drag) return;
      const pointer = drag.pointer;
      drag = undefined;
      if (layer.hasPointerCapture(pointer)) layer.releasePointerCapture(pointer);
      repaint();
    }
    if (active && !session.submitting && !editor) {
      layer.onpointerdown = event => {
        if (drag || event.button !== 0 || event.target.closest("button")) return;
        layer.focus({ preventScroll: true });
        layer.setPointerCapture(event.pointerId);
        drag = { pointer: event.pointerId, tool: session.tool, points: [point(event)] };
      };
      layer.onpointermove = event => {
        if (drag?.pointer !== event.pointerId) return;
        appendPoint(event);
        repaint();
      };
      layer.onpointerup = event => {
        if (drag?.pointer !== event.pointerId) return;
        appendPoint(event);
        const { tool, points } = drag;
        cancelDrag();
        const [x, y] = points[0];
        const last = points.at(-1);
        if (tool === "comment") {
          if (Math.hypot(last[0] - x, last[1] - y) > 4) return;
          session.opened = undefined;
          session.editor = { id: session.nextId++, x, y, text: "" };
          update(".canvas-comment-text");
        } else if (points.length > 1) {
          const mark = geometry(tool, points);
          if (tool === "box" && (mark.width < 4 || mark.height < 4)) return;
          if (tool === "arrow" && Math.hypot(last[0] - x, last[1] - y) < 4) return;
          marks.push(mark);
          update(".canvas-comment-layer");
        }
      };
      layer.onpointercancel = layer.onlostpointercapture = event => {
        if (drag?.pointer === event.pointerId) cancelDrag();
      };
      layer.onkeydown = event => {
        if (event.key === "Escape" && drag) { event.preventDefault(); cancelDrag(); }
      };
    }

    const shown = editor ?? opened;
    if (!shown || !visible(shown)) return;
    const close = () => {
      session.editor = session.opened = undefined;
      update(editor ? '[data-comment-tool="comment"]' : `[data-comment-id="${shown.id}"]`);
    };
    const input = editor && element("textarea", { class: "canvas-comment-text", "aria-label": "评论文字",
      placeholder: "添加评论…", required: true }, editor.text);
    const heading = element("header", {}, editor ? "添加评论" : "评论 " + shown.id,
      button("×", close, { class: "canvas-comment-close", "aria-label": "关闭评论" }));
    const popup = editor ? element("form", { class: "canvas-comment-popup", onsubmit: event => {
      event.preventDefault();
      if (!input.value.trim()) { input.focus(); return; }
      save(input.value);
    } }, heading, input, element("button", { type: "submit", class: "active" }, "添加到本次标注")) :
      element("div", { class: "canvas-comment-popup" }, heading, element("p", {}, shown.text));
    if (input) input.oninput = () => { editor.text = input.value; };
    popup.onkeydown = event => {
      if (event.key === "Escape") { event.stopPropagation(); close(); }
    };
    viewport.append(popup);
    return () => {
      const art = figure.getBoundingClientRect();
      const area = viewport.getBoundingClientRect();
      const x = art.left - area.left + (shown.x + originX - left) / w * art.width;
      const y = art.top - area.top + (shown.y + originY - top) / h * art.height;
      const beside = x + popup.offsetWidth + 16 <= area.width ? x + 16 : x - popup.offsetWidth - 12;
      popup.style.left = Math.max(6, Math.min(area.width - popup.offsetWidth - 6, beside)) + "px";
      popup.style.top = Math.max(6, Math.min(area.height - popup.offsetHeight - 6, y - 26)) + "px";
    };
  }
  const feedback = !active && session.added && element("p", { class: "canvas-comment-feedback", role: "status" }, "已加入对话草稿");
  return { toolbar, decorate, cancel, feedback };
}

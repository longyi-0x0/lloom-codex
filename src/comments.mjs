import { renderScene } from "@lonyi/lloom-renderer-svg";
import { strToU8, zipSync } from "fflate";
import { button, element } from "./ui.mjs";

const blue = "#1876ee";
const colors = ["#ff624d", blue, "#22222b", "#ffffff"];
const shapes = [["rectangle", "□", "矩形"], ["circle", "○", "椭圆"], ["text", "T", "文字"], ["arrow", "↗", "箭头"]];
const fullFrame = scene => scene.frame.map(Number);
const svgURL = markup => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(markup.toWellFormed());
const regionText = ([x, y, width, height]) => `X  ${x}    Y  ${y}    ${width} × ${height}`;

function svgElement(name, attrs) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function pin(id, x, y, radius) {
  const group = svgElement("g", { transform: `translate(${x} ${y})` });
  const dot = svgElement("circle", { r: radius, fill: blue, stroke: "white", "stroke-width": 1 });
  const label = svgElement("text", { y: radius * 0.34, "text-anchor": "middle", fill: "white",
    "font-size": radius * 1.1, "font-family": "sans-serif", "font-weight": 650 });
  label.textContent = id;
  group.append(dot, label);
  return group;
}

function boxBetween(first, last) {
  return [Math.min(first[0], last[0]), Math.min(first[1], last[1]), Math.abs(first[0] - last[0]), Math.abs(first[1] - last[1])].map(Math.round);
}

function annotation({ tool, start, end, color, label }) {
  const [x, y, width, height] = boxBetween(start, end);
  const stroke = { stroke: color, "stroke-width": 2.5, fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round" };
  if (tool === "rectangle") return svgElement("rect", { x, y, width, height, ...stroke });
  if (tool === "circle") return svgElement("ellipse", { cx: x + width / 2, cy: y + height / 2, rx: width / 2, ry: height / 2, ...stroke });
  if (tool === "text") {
    const node = svgElement("text", { x: start[0], y: start[1], fill: color, "font-size": 16, "font-weight": 700,
      "font-family": "system-ui, sans-serif", stroke: "white", "stroke-width": 2, "paint-order": "stroke" });
    node.textContent = label;
    return node;
  }
  const [x0, y0] = start, [x1, y1] = end;
  const angle = Math.atan2(y1 - y0, x1 - x0);
  const left = [x1 - 12 * Math.cos(angle - 0.45), y1 - 12 * Math.sin(angle - 0.45)];
  const right = [x1 - 12 * Math.cos(angle + 0.45), y1 - 12 * Math.sin(angle + 0.45)];
  return svgElement("path", { d: `M ${x0} ${y0} L ${x1} ${y1} M ${left.join(" ")} L ${x1} ${y1} L ${right.join(" ")}`, ...stroke });
}

function addMask(layer, frame, bounds) {
  const [, , w, h] = frame;
  const [x, y, width, height] = bounds;
  const mask = svgElement("path", {
    d: `M0 0H${w}V${h}H0Z M${x} ${y}h${width}v${height}h-${width}Z`,
    "fill-rule": "evenodd", fill: "#111526", "fill-opacity": 0.34,
  });
  layer.append(mask, svgElement("rect", { x, y, width, height, fill: "none", stroke: blue, "stroke-width": 2 }));
}

async function png(markup, width, height) {
  const image = new Image();
  image.src = svgURL(markup);
  await image.decode();
  const scale = Math.min(2, 2560 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(resolve => canvas.toBlob(resolve));
  if (!blob) throw new Error("无法生成标注图片。");
  return new Uint8Array(await blob.arrayBuffer());
}

async function exportComments(scene, reference, notes) {
  const frame = fullFrame(scene);
  const serialize = node => new XMLSerializer().serializeToString(node);
  function image(box, markings) {
    const content = svgElement("g", {});
    content.append(...markings);
    return png(renderScene(scene, box, serialize(content)), box[2], box[3]);
  }
  const overview = notes.map(note => pin(note.id, note.bounds[0] + note.bounds[2] - 10, note.bounds[1] + 10, 10));
  const files = { "page.png": await image(frame, overview) };
  const comments = [];
  for (const note of notes) {
    const path = `comments/${note.id}.png`;
    files[path] = await image(note.bounds, note.shapes.map(annotation));
    const [x, y, width, height] = note.bounds;
    comments.push({ id: note.id, text: note.text, x, y, width, height, image: path, annotations: note.shapes });
  }
  files["comments.json"] = strToU8(JSON.stringify({ ...reference, coordinateSpace: "page", image: "page.png", comments }, null, 2));
  const url = URL.createObjectURL(new Blob([zipSync(files, { level: 0 })], { type: "application/zip" }));
  const link = element("a", { download: "lloom-comments.zip", href: url });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function commentWorkspace(view, page, reference, session, { render, exit, overview }) {
  const { notes } = session;
  const scene = view.runtime.scene;
  const frame = fullFrame(scene);
  const [, , width, height] = frame;
  const title = page.page.split("/").at(-1);
  const draft = session.draft;
  let drag;
  const root = element("section", { class: "comment-workspace", "aria-label": "页面评论" });
  const heading = element("header", {},
    element("div", { class: "comment-trail" }, button("全景", overview), element("span", {}, "›"), element("strong", {}, title)),
    element("div", { class: "comment-mode" }, element("span", {}, "➤ 评论"), button("退出评论", exit)));
  const image = element("img", { src: svgURL(renderScene(scene, frame)), alt: title, draggable: "false" });
  const layer = svgElement("svg", { viewBox: frame.join(" "), "aria-hidden": "true" });
  const artwork = element("div", { class: "comment-artwork",
    "aria-label": "框选评论区域", tabindex: "0", role: "group" }, image, layer);
  artwork.style.setProperty("--comment-aspect", width / height);
  const begin = bounds => {
    session.draft = { id: session.nextId, bounds, shapes: [], text: "" };
    session.tool = undefined;
    render();
    document.querySelector(".comment-text")?.focus();
  };
  function edit(note) {
    session.draft = { ...note, shapes: [...note.shapes] };
    session.tool = undefined;
    session.preview = false;
    render();
    document.querySelector(".comment-text")?.focus();
  }
  function repaint() {
    layer.replaceChildren();
    const picked = draft?.bounds ?? (drag && !draft ? boxBetween(drag.start, drag.end) : undefined);
    if (picked) addMask(layer, frame, picked);
    if (draft) layer.append(...draft.shapes.map(annotation), ...(drag?.tool ? [annotation(drag)] : []));
  }
  repaint();
  for (const note of notes) {
    if (note.id === draft?.id) continue;
    const [x, y, w] = note.bounds;
    const marker = button(String(note.id), () => edit(note), { class: "comment-pin", "aria-label": "编辑评论 " + note.id });
    Object.assign(marker.style, { left: Math.min(96, (x + w) / width * 100) + "%", top: Math.max(3, y / height * 100) + "%" });
    artwork.append(marker);
  }
  function point(event) {
    const box = artwork.getBoundingClientRect();
    return [Math.round(Math.max(0, Math.min(width, (event.clientX - box.left) / box.width * width))),
      Math.round(Math.max(0, Math.min(height, (event.clientY - box.top) / box.height * height)))];
  }
  artwork.onpointerdown = event => {
    if (event.button !== 0 || event.target.closest("button") || session.preview || (draft && !session.tool)) return;
    artwork.setPointerCapture(event.pointerId);
    const start = point(event);
    drag = { start, end: start, tool: draft && session.tool, color: session.color, label: session.label };
    repaint();
  };
  artwork.onpointermove = event => {
    if (!drag) return;
    drag.end = point(event);
    repaint();
  };
  artwork.onpointerup = event => {
    if (!drag) return;
    drag.end = point(event);
    const bounds = boxBetween(drag.start, drag.end);
    if (draft && (drag.tool === "text" ? drag.label.trim() : Math.max(bounds[2], bounds[3]) >= 4)) {
      draft.shapes.push(drag);
    }
    drag = undefined;
    repaint();
    if (!draft && bounds[2] >= 4 && bounds[3] >= 4) begin(bounds);
    else if (draft) render();
  };
  artwork.onpointercancel = () => { drag = undefined; repaint(); };
  artwork.onkeydown = event => {
    if (event.target !== artwork || draft || session.preview || event.key !== "Enter") return;
    event.preventDefault();
    begin(frame);
  };
  const stage = element("div", { class: "comment-stage" + (draft ? " comment-editing" : "") }, artwork,
    element("p", { class: "comment-help" }, "拖动框选添加评论 · 点击编号编辑 · Enter 评论整页"));
  const sidebar = element("aside", { class: "comment-sidebar" },
    element("h2", {}, "页面评论"), element("p", { class: "comment-context" }, [page.platform, page.surface, page.name, title].filter(Boolean).join(" › ")));
  const list = element("div", { class: "comment-list" });
  sidebar.append(list);
  const draftRow = () => {
    const input = element("textarea", { class: "comment-text", "aria-label": "评论文字", placeholder: "添加评论…" });
    input.value = draft.text;
    input.oninput = () => { draft.text = input.value; };
    return element("div", { class: "comment-editor" },
      element("header", {}, element("span", { class: "comment-number" }, draft.id), "正在编辑"), input,
      element("small", {}, regionText(draft.bounds)));
  };
  for (const note of notes) list.append(note.id === draft?.id ? draftRow() :
    button([element("span", { class: "comment-number" }, note.id), element("span", {}, note.text,
      element("small", {}, regionText(note.bounds)))], () => edit(note), { class: "comment-row" }));
  if (draft && !notes.some(note => note.id === draft.id)) list.append(draftRow());
  if (!draft && !notes.length) list.append(element("p", { class: "comment-context" }, "框选页面区域以添加评论。"));

  const footer = element("footer", { class: "comment-footer" });
  sidebar.append(footer);
  if (session.preview) {
    const error = element("p", { role: "status" });
    footer.append(element("h3", {}, "AI 附件"), element("p", {}, "整页编号图 × 1"),
      element("p", {}, "局部标注图 × " + notes.length), element("p", {}, "评论文字与页面坐标 × " + notes.length),
      error, button("返回编辑", () => { session.preview = false; render(); }),
      button("导出 AI 附件", async event => {
        const control = event.currentTarget;
        control.disabled = true;
        try { await exportComments(scene, reference, notes); error.textContent = "附件已生成。"; }
        catch (cause) { error.textContent = cause.message; }
        finally { control.disabled = false; }
      }, { class: "comment-primary" }));
  } else if (notes.length && !draft) {
    footer.append(button("预览 AI 附件 · " + notes.length, () => { session.preview = true; render(); }, { class: "comment-primary" }));
  }
  if (draft) {
    const finish = accepted => {
      if (accepted) {
        const input = list.querySelector("textarea");
        if (!draft.text.trim() && !draft.shapes.length) {
          input.setCustomValidity("请输入评论或添加标注。");
          input.reportValidity();
          input.oninput = () => { input.setCustomValidity(""); draft.text = input.value; };
          return;
        }
        const existing = notes.findIndex(note => note.id === draft.id);
        if (existing >= 0) notes[existing] = draft;
        else { notes.push(draft); session.nextId++; }
      }
      session.draft = session.tool = undefined;
      render();
      document.querySelector(accepted ? `[aria-label="编辑评论 ${draft.id}"]` : ".comment-artwork")?.focus();
    };
    const tools = element("div", { class: "comment-tools", role: "group", "aria-label": "标注工具" });
    for (const [key, icon, label] of shapes) tools.append(button(icon, () => {
      session.tool = session.tool === key ? undefined : key;
      render();
      document.querySelector(key === "text" && session.tool ? ".comment-label" : `[aria-label="${label}"]`)?.focus();
    }, { "aria-label": label, "aria-pressed": String(session.tool === key) }));
    const color = element("select", { "aria-label": "标注颜色" }, colors.map((value, index) =>
      element("option", { value, selected: value === session.color }, ["红色", "蓝色", "黑色", "白色"][index])));
    color.onchange = () => { session.color = color.value; };
    tools.append(color, button("↶", () => { draft.shapes.pop(); render(); }, { "aria-label": "撤销标注", disabled: !draft.shapes.length }),
      button("×", () => finish(false), { "aria-label": "取消评论" }),
      button("✓", () => finish(true), { class: "comment-primary", "aria-label": "保存评论" }));
    if (session.tool === "text") {
      const label = element("input", { class: "comment-label", "aria-label": "标注文字", value: session.label });
      label.oninput = () => { session.label = label.value; };
      tools.prepend(label);
    }
    stage.append(tools);
    stage.querySelector(".comment-help")?.remove();
  }
  root.append(heading, stage, sidebar);
  return root;
}

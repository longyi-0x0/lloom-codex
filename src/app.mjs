import "./app.css";
import "@lonyi/lloom-ui/gallery.css";
import "@lonyi/lloom-ui/ui.css";
import "@lonyi/lloom-ui/page-workspace.css";
import "@lonyi/lloom-ui/project-overview.css";
import "@lonyi/lloom-ui/project-tree.css";
import { App } from "@modelcontextprotocol/ext-apps";
import { z } from "zod";
import manifest from "../plugin.json" with { type: "json" };
import { mountInline } from "./inline.mjs";
import { mountFile, mountGlobal, mountThread } from "./desktop.mjs";
import { checkList, replace, text } from "./ui.mjs";

const root = document.querySelector("#app");
const mode = document.body.dataset.mode;
const app = new App({ name: "lloom", version: manifest.version });
const extensions = () => ({ ...app.getHostCapabilities()?.experimental, ...app.getHostCapabilities()?.extensions });
const filesChanged = new Set();
const navigation = new Set();
const displayChanged = new Set();
app.onhostcontextchanged = context => {
  if (context.displayMode || context.availableDisplayModes) for (const update of displayChanged) update(context.displayMode);
};
app.setNotificationHandler("notifications/resources/updated", { params: z.object({ uri: z.string() }) }, ({ params }) => {
  for (const change of filesChanged) change(params.uri);
});
app.setNotificationHandler("openai/notifications/navigate", { params: z.object({ url: z.string() }) }, ({ params }) => {
  for (const change of navigation) change(params.url);
});

const host = {
  async call(name, args = {}, options) {
    const result = await app.callServerTool({ name: "lloom." + name, arguments: args }, options);
    if (result.isError) {
      const error = new Error(result.structuredContent?.message ?? result.content?.find(item => item.type === "text")?.text ?? "操作失败。");
      error.workspace = result.structuredContent?.workspace;
      throw error;
    }
    return result.structuredContent;
  },
  async authorize(path) {
    const result = await this.call("authorize_workspace", { path });
    if (!result.path) throw new Error("已取消项目授权。");
  },
  async open(name, args) {
    try { return await this.call(name, args); }
    catch (error) {
      if (!error.workspace) throw error;
      await this.authorize(error.workspace);
      return this.call(name, args);
    }
  },
  async copy(value) {
    if (!navigator.clipboard) throw new Error("宿主未提供剪贴板。可选中内容后手动复制。");
    await navigator.clipboard.writeText(value);
  },
  async draft(value) {
    const review = value.kind === "lloom.canvas-review";
    if (!("openai/message" in extensions()))
      throw new Error(review ? "当前宿主无法加入对话草稿。标注已保留。" : "当前宿主无法加入对话草稿。可以复制引用。");
    const title = review ? value.title : value.target + " · lloom";
    const text = { type: "text", text: review ? value.text : JSON.stringify(value, null, 2), _meta: { "openai/title": title } };
    const result = await app.sendMessage({
      role: "user",
      content: review ? [text, { type: "image", mimeType: "image/png", data: value.image }] : [text],
      _meta: { "openai/message": { target: "active", send: false } },
    });
    if (result.isError) throw new Error("Codex 拒绝加入草稿。");
  },
  async read(uri) {
    const response = await app.readServerResource({ uri, _meta: { "openai/resource": { representation: "text" } } });
    const content = response.contents.find(item => item.uri === uri) ?? response.contents[0];
    if (content?.text !== undefined) return content.text;
    if (content?.blob !== undefined) return new TextDecoder().decode(Uint8Array.from(atob(content.blob), value => value.charCodeAt(0)));
    throw new Error("宿主没有返回文件内容。");
  },
  subscribe(uri, callback) {
    const handle = resource => { if (resource === uri) callback(); };
    filesChanged.add(handle);
    app.request({ method: "resources/subscribe", params: { uri } }, z.object({}).passthrough()).catch(() => {});
    return () => {
      filesChanged.delete(handle);
      app.request({ method: "resources/unsubscribe", params: { uri } }, z.object({}).passthrough()).catch(() => {});
    };
  },
  onNavigate(callback) {
    navigation.add(callback);
    return () => navigation.delete(callback);
  },
  onDisplayMode(callback) {
    displayChanged.add(callback);
    return () => displayChanged.delete(callback);
  },
  async setDisplayMode(mode) { return (await app.requestDisplayMode({ mode })).mode; },
  get displayMode() { return app.getHostContext()?.displayMode; },
  get availableDisplayModes() { return app.getHostContext()?.availableDisplayModes; },
  get deepLink() { return app.getHostContext()?.["openai/deepLink"]?.url; },
};

let input;
let result;
let connected = false;
let started = false;
let dispose;
function begin() {
  if (!connected || started) return;
  const previewData = result?._meta;
  if (mode === "inline" && (!result || (!previewData?.snapshot && !previewData?.fallback && !input))) return;
  if (mode === "file" && !input?.file) return;
  started = true;
  root.removeAttribute("aria-busy");
  if (mode === "inline") dispose = mountInline(root, previewData ?? {}, host, input);
  else if (mode === "file") dispose = mountFile(root, input.file, host);
  else if (mode === "thread") mountThread(root, host);
  else if (mode === "global") dispose = mountGlobal(root, host);
}

app.ontoolinput = params => { input = params.arguments; begin(); };
app.ontoolresult = params => { result = params; begin(); };
app.ontoolcancelled = () => {
  dispose?.();
  dispose = undefined;
  replace(root, text("已取消预览。"));
};
app.onteardown = async () => {
  dispose?.();
  replace(root);
  return {};
};
app.connect().then(() => {
  connected = true;
  begin();
}).catch(error => {
  root.removeAttribute("aria-busy");
  replace(root, checkList([{ warning: error.message }], item => item.warning));
});

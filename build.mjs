import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

await import("./scripts/check-boundaries.mjs");
await import("./scripts/sync-skills.mjs");
await import("./scripts/sync-flow-verifier.mjs");

const root = fileURLToPath(new URL(".", import.meta.url));
const uiRoot = resolve(root, process.env.LLOOM_UI_ROOT || "../../packages/lloom-ui");
if (!existsSync(resolve(uiRoot, "dist/project.js")))
  throw new Error("Build lloom-ui first or set LLOOM_UI_ROOT to a built lloom-ui checkout.");
const fromUi = createRequire(resolve(uiRoot, "package.json"));
const shared = Object.fromEntries([
  "gallery", "gallery-catalog", "gallery.css", "ui.css", "preview", "prototype", "artwork",
  "page-workspace", "page-workspace.css", "project-overview", "project-overview.css", "project-tree", "project-tree.css",
].map(entry => {
  const name = "@lonyi/lloom-ui/" + entry;
  return [name, fromUi.resolve(name)];
}));
const logo = await readFile(new URL("assets/lloom.svg", import.meta.url));
const result = await build({
  absWorkingDir: root,
  entryPoints: ["src/app.mjs"],
  outfile: "app.js",
  alias: shared,
  bundle: true,
  write: false,
  format: "iife",
  target: "chrome120",
  define: { LLOOM_LOGO: JSON.stringify("data:image/svg+xml;base64," + logo.toString("base64")) },
});
const script = result.outputFiles.find(file => file.path.endsWith(".js")).text.replace(/<\/script/gi, "<\\/script");
const css = result.outputFiles.find(file => file.path.endsWith(".css")).text;
const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>lloom</title><style>${css}</style></head>
<body><main id="app" aria-busy="true">正在打开 lloom…</main><script>${script}</script></body></html>`;
await mkdir(new URL("dist/", import.meta.url), { recursive: true });
await writeFile(new URL("dist/app.html", import.meta.url), html);

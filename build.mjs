import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL(".", import.meta.url));
const logo = await readFile(new URL("assets/lloom.svg", import.meta.url));
const result = await build({
  absWorkingDir: root,
  entryPoints: ["src/app.mjs"],
  bundle: true,
  write: false,
  format: "iife",
  target: "chrome120",
  define: { LLOOM_LOGO: JSON.stringify("data:image/svg+xml;base64," + logo.toString("base64")) },
});
const script = result.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const css = await readFile(new URL("src/app.css", import.meta.url), "utf8");
const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>lloom</title><style>${css}</style></head>
<body><main id="app" aria-busy="true">正在打开 lloom…</main><script>${script}</script></body></html>`;
await mkdir(new URL("dist/", import.meta.url), { recursive: true });
await writeFile(new URL("dist/app.html", import.meta.url), html);

import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { renderScene } from "@lonyi/lloom-renderer-svg";

const worker = fileURLToPath(new URL("png-worker.mjs", import.meta.url));

export function previewPng(scene, limit = 1600, box = scene.bounds) {
  const [, , width, height] = box;
  const mode = width >= height ? "width" : "height";
  const size = Math.max(1, Math.min(limit, Math.ceil(Math.max(width, height))));
  const svg = renderScene(scene, box);
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, [worker, mode, String(size)], {
      encoding: "buffer", timeout: 5000, killSignal: "SIGKILL", maxBuffer: 72 * 1024 * 1024,
    }, (error, output) => {
      if (error) {
        const reason = error.killed ? "超时" : error.signal ?? error.code;
        reject(new Error("PNG 渲染进程失败（" + reason + "）。"));
      } else resolve(output);
    });
    child.stdin.on("error", reject);
    child.stdin.end(svg);
  });
}

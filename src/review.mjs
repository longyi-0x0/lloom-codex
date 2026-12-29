import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { basename, dirname, relative, resolve, sep } from "node:path";
import pngjs from "pngjs";
import { maxBytes, validatePreview } from "./design.mjs";
import { previewPng } from "./png.mjs";
import { authorizedPath, readLocal, readSnapshot, within } from "./workspace.mjs";

function git(folder, ...args) {
  return execFileSync("git", ["--no-optional-locks", "-C", folder, ...args], {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 5000, maxBuffer: maxBytes,
  });
}

export function gitSnapshot(roots, input) {
  if (input.snapshot === "working") return readSnapshot(input, roots);
  const requested = authorizedPath(roots, dirname(input.file));
  const repo = realpathSync(git(requested, "rev-parse", "--show-toplevel").trim());
  const tree = input.snapshot === "index" ? "" : git(repo, "rev-parse", "--verify", "--end-of-options", (input.ref ?? "HEAD") + "^{tree}").trim();
  const reader = {
    canonical(path) {
      const actual = resolve(path);
      if (!within(repo, actual) || !roots.some(root => within(root, actual))) throw new Error("Git 路径在授权范围以外。");
      const key = relative(repo, actual).split(sep).join("/");
      const object = tree + ":" + key;
      try {
        if (git(repo, "cat-file", "-t", object).trim() === "blob") return actual;
      } catch {}
      throw Object.assign(new Error("版本中找不到 " + key), { code: "ENOENT" });
    },
    read(path) {
      const key = relative(repo, path).split(sep).join("/");
      return git(repo, "cat-file", "blob", tree + ":" + key);
    },
  };
  return readSnapshot({ ...input, file: resolve(requested, basename(input.file)) }, roots, reader);
}

export async function compareScreenshot(roots, input) {
  const path = authorizedPath(roots, input.screenshot);
  if (!/\.png$/i.test(path)) throw new Error("请选择 PNG 截图。");
  const { scene, snapshot } = validatePreview(input.snapshot, input);
  const [, , width, height] = scene.frame;
  if (width > 4096 || height > 4096) throw new Error("像素对照支持最大 4096 × 4096。");
  const expected = await previewPng(scene, 4096);
  const actual = readLocal(path);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (actual.length < 24 || !actual.subarray(0, 8).equals(signature)) throw new Error("无法读取 PNG 截图。");
  const actualWidth = actual.readUInt32BE(16);
  const actualHeight = actual.readUInt32BE(20);
  const base = { revision: snapshot.revision, target: snapshot.target, state: snapshot.state, width, height, actualWidth, actualHeight };
  if (actualWidth !== expected.readUInt32BE(16) || actualHeight !== expected.readUInt32BE(20))
    return { ...base, status: "size-mismatch", expectedWidth: expected.readUInt32BE(16), expectedHeight: expected.readUInt32BE(20) };
  const left = pngjs.PNG.sync.read(expected);
  const right = pngjs.PNG.sync.read(actual);
  let pixels = 0;
  const mask = new pngjs.PNG({ width: left.width, height: left.height });
  for (let offset = 0; offset < left.data.length; offset += 4) {
    if (left.data.readUInt32BE(offset) === right.data.readUInt32BE(offset)) continue;
    pixels++;
    mask.data.set([100, 66, 230, 255], offset);
  }
  return { ...base, pixels, ratio: pixels / (left.width * left.height), status: pixels ? "different" : "passed",
    expected: expected.toString("base64"), actual: actual.toString("base64"),
    diff: pngjs.PNG.sync.write(mask).toString("base64") };
}

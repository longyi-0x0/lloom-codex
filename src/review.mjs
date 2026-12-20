import { execFileSync } from "node:child_process";
import { realpathSync, statSync } from "node:fs";
import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, relative, resolve, sep } from "node:path";
import { proposePatch, revision } from "@lonyi/lloom-core";
import pngjs from "pngjs";
import { maxBytes, openDocument, validatePreview } from "./design.mjs";
import { previewPng } from "./png.mjs";
import { authorizedPath, readLocal, readSnapshot, within } from "./workspace.mjs";

export function createReview() {
  const proposals = new Map();
  const saving = new Set();
  const history = new Map();
  function get(roots, id) {
    const proposal = proposals.get(id);
    if (!proposal) throw new Error("找不到此提案，可能已经过期。");
    authorizedPath(roots, proposal.original.file);
    return proposal;
  }
  function current(roots, proposal) {
    const snapshot = readSnapshot({ file: proposal.original.file }, roots);
    if (proposal.original.revision !== snapshot.revision)
      throw new Error("文件或导入已变化。请基于当前版本生成新提案。");
    return snapshot;
  }
  function publicProposal(proposal) {
    const { id, original, next, label } = proposal;
    return { id, original, next, label, target: proposal.target };
  }
  function remember(proposal) {
    proposals.set(proposal.id, proposal);
    if (proposals.size > 8) proposals.delete(proposals.keys().next().value);
    return { proposalId: proposal.id, baseRevision: proposal.original.revision, revision: proposal.next.revision };
  }
  const service = {
    async propose(roots, input) {
      const original = readSnapshot({ file: input.file }, roots);
      if (original.revision !== input.baseRevision) throw new Error("基线已变化。请重新读取。");
      const { options } = openDocument(original);
      const { after } = await proposePatch({
        source: original.source, baseRevision: await revision(original.source), operations: input.operations,
      }, undefined, options);
      const next = readSnapshot({ file: original.file, replacement: after }, roots);
      const targets = new Set(input.operations.flatMap(operation => [operation.target, operation.to])
        .filter(value => typeof value === "string").map(value => value.split(".")[0]));
      const target = targets.size === 1 ? original.regions.find(region => targets.has(region.id))?.id : undefined;
      const proposal = { id: globalThis.crypto.randomUUID(), original, next, label: input.label, operations: input.operations, target };
      return remember(proposal);
    },
    async combine(roots, ids) {
      const chosen = ids.map(id => get(roots, id));
      const { original } = chosen[0];
      if (chosen.some(item => item.original.file !== original.file || item.original.revision !== original.revision || !item.operations))
        throw new Error("只能组合基于同一文件和版本的编辑提案。");
      const targets = operation => [operation.target, operation.to].filter(value => typeof value === "string");
      for (const [index, item] of chosen.entries()) {
        const earlier = chosen.slice(0, index).flatMap(other => other.operations.flatMap(targets));
        const touches = item.operations.flatMap(targets);
        if (touches.some(target => earlier.some(prior => target === prior || target.startsWith(prior + ".") || prior.startsWith(target + "."))))
          throw new Error("所选方案修改了相同或相邻的对象范围。请生成独立组合提案。");
      }
      return service.propose(roots, {
        file: original.file, baseRevision: original.revision, label: chosen.map(item => item.label || "草稿").join(" × "),
        operations: chosen.flatMap(item => item.operations),
      });
    },
    restore(roots, id) {
      const snapshot = history.get(id);
      if (!snapshot) throw new Error("快照已过期。");
      const file = snapshot.original.file;
      const original = readSnapshot({ file }, roots);
      const next = readSnapshot({ file, replacement: snapshot.original.source }, roots);
      return remember({ id: globalThis.crypto.randomUUID(), original, next,
        label: "恢复 " + snapshot.original.revision.slice(0, 7), target: snapshot.target });
    },
    read(roots, id) {
      const proposal = get(roots, id);
      return {
        ...publicProposal(proposal),
        stale: readSnapshot({ file: proposal.original.file }, roots).revision !== proposal.original.revision,
      };
    },
    async apply(roots, id) {
      const proposal = get(roots, id);
      const file = proposal.original.file;
      if (saving.has(file)) throw new Error("正在写入该文件。");
      saving.add(file);
      let temporary;
      try {
        current(roots, proposal);
        temporary = await mkdtemp(resolve(dirname(file), ".lloom-"));
        const staged = resolve(temporary, basename(file));
        await writeFile(staged, proposal.next.source, { flag: "wx", mode: statSync(file).mode & 0o777 });
        current(roots, proposal);
        await rename(staged, file);
        proposals.delete(id);
        const historyId = globalThis.crypto.randomUUID();
        history.set(historyId, proposal);
        if (history.size > 8) history.delete(history.keys().next().value);
        return { file, revision: proposal.next.revision, previousRevision: proposal.original.revision,
          snapshot: { ...proposal.next, target: proposal.target }, historyId };
      } finally {
        saving.delete(file);
        if (temporary) await rm(temporary, { recursive: true, force: true });
      }
    },
  };
  return service;
}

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

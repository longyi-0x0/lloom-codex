import { readdirSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { createSceneIndex } from "@lonyi/lloom-scene";
import { validatePreview } from "./design.mjs";
import { previewPng } from "./png.mjs";
import { authorizedPath, digest, readLocal, readSnapshot, within } from "./workspace.mjs";

const limit = 8;

async function cover(roots, project, input) {
  if (!input) return undefined;
  const file = authorizedPath(roots, input.file);
  if (!within(dirname(project), file)) return undefined;
  const { scene } = validatePreview(readSnapshot(input, roots), input);
  const index = createSceneIndex(scene);
  const square = scene.children.flatMap(layer => layer.children)
    .filter(node => node.type === "instance")
    .map(node => index.getVisibleBounds(node.id))
    .filter(box => box && Math.abs(box[2] - box[3]) <= Math.max(1, box[2] * 0.02))
    .sort((left, right) => right[2] - left[2])[0];
  return (await previewPng(scene, 104, square)).toString("base64");
}

export function createRecentProjects() {
  const storage = process.env.PLUGIN_DATA && resolve(process.env.PLUGIN_DATA, "recent-projects");
  const temporary = new Map();

  function list(roots) {
    const records = new Map(temporary);
    if (storage) {
      let entries;
      try { entries = readdirSync(storage); }
      catch (error) { if (error.code !== "ENOENT") throw error; }
      for (const entry of entries ?? []) {
        if (!/^[0-9a-f]{24}\.json$/.test(entry)) continue;
        try {
          const record = JSON.parse(readLocal(resolve(storage, entry), 128 * 1024).toString("utf8"));
          records.set(record.path, record);
        } catch { continue; }
      }
    }
    return [...records.values()].filter(record => {
      try { return !!authorizedPath(roots, record.path); }
      catch { return false; }
    }).sort((left, right) => right.opened - left.opened).slice(0, limit);
  }

  async function remember(roots, input) {
    const path = authorizedPath(roots, input.path);
    let thumbnail;
    try { thumbnail = await cover(roots, path, input.preview); }
    catch (error) { console.error("lloom.remember_project: " + error.message); }
    const record = { path, name: input.name, thumbnail, opened: Date.now() };
    if (!storage) {
      temporary.delete(path);
      temporary.set(path, record);
      if (temporary.size > limit) temporary.delete(temporary.keys().next().value);
      return record;
    }
    await mkdir(storage, { recursive: true });
    const destination = resolve(storage, digest(path) + ".json");
    const staging = resolve(storage, randomUUID() + ".tmp");
    try {
      await writeFile(staging, JSON.stringify(record), { flag: "wx", mode: 0o600 });
      await rename(staging, destination);
    } finally {
      await rm(staging, { force: true });
    }
    return record;
  }

  return { list, remember };
}

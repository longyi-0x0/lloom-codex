import { access, cp, mkdir, readFile, readdir, rm, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const pluginRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceRoot = resolve(pluginRoot, "../../skills");
const targetRoot = resolve(pluginRoot, "skills");
const generated = ["lloom", "lloom-design", "lloom-implement"];

try {
  await access(sourceRoot);
} catch {
  // The plugin is also built from its standalone repository, where the workspace
  // skills checkout is unavailable. Keep the packaged copies in that case.
  process.exit(0);
}

async function files(root, prefix = "") {
  const result = [];
  for (const name of await readdir(resolve(root, prefix))) {
    const relative = prefix ? `${prefix}/${name}` : name;
    const path = resolve(root, relative);
    if ((await stat(path)).isDirectory()) result.push(...await files(root, relative));
    else result.push(relative);
  }
  return result;
}

async function digest(path) {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

if (process.argv.includes("--check")) {
  const mismatches = [];
  for (const name of generated) {
    const sourceFiles = await files(resolve(sourceRoot, name));
    const targetFiles = await files(resolve(targetRoot, name));
    const all = new Set([...sourceFiles, ...targetFiles]);
    for (const relative of all) {
      const source = resolve(sourceRoot, name, relative);
      const target = resolve(targetRoot, name, relative);
      const [sourceHash, targetHash] = await Promise.all([
        digest(source).catch(() => null), digest(target).catch(() => null),
      ]);
      if (sourceHash !== targetHash) mismatches.push(`${name}/${relative}`);
    }
  }
  if (mismatches.length) {
    console.error("Generated skill copies are stale:\n" + mismatches.join("\n"));
    process.exitCode = 1;
  }
} else {

  await mkdir(targetRoot, { recursive: true });
  for (const name of generated) {
    const source = resolve(sourceRoot, name);
    const target = resolve(targetRoot, name);
    await rm(target, { recursive: true, force: true });
    await cp(source, target, { recursive: true });
  }

  const sourceNames = new Set(await readdir(sourceRoot));
  for (const name of await readdir(targetRoot)) {
    if (name !== "lloom-codex" && !sourceNames.has(name)) {
      await rm(resolve(targetRoot, name), { recursive: true, force: true });
    }
  }
}

import { existsSync, realpathSync, readFileSync, statSync, readdirSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { readDocument, readSourceRegions } from "@lonyi/lloom-core";
import { annotation, designFile, maxBytes, projectName } from "./design.mjs";
import project from "@lonyi/lloom-project";

const virtual = "__lloom_preview__.lloom";
const skipped = new Set(["node_modules", "vendor", "dist", "build"]);
export const digest = value => createHash("sha256").update(value).digest("hex").slice(0, 24);
export const within = (root, path) => {
  const rest = relative(root, path);
  return rest !== ".." && !rest.startsWith(".." + sep) && !isAbsolute(rest);
};

export class WorkspaceAccessError extends Error {
  constructor(path) {
    super("需要授权项目目录后才能读取 " + path + "。");
    this.path = path;
  }
}

function directory(path) {
  const actual = realpathSync(path);
  if (!statSync(actual).isDirectory()) throw new Error("需要工作区目录。");
  return actual;
}

export function readLocal(path, limit = maxBytes) {
  const info = statSync(path);
  if (!info.isFile() || info.size > limit) throw new Error("文件需要是普通文件且大小在允许范围内。");
  const data = readFileSync(path);
  if (data.length > limit) throw new Error("文件超出大小限制。");
  return data;
}

function installedRoots() {
  let configured = process.env.LLOOM_WORKSPACE_ROOTS;
  if (configured === undefined) {
    try { configured = readLocal(new URL("../workspace-roots.local.json", import.meta.url), 64 * 1024).toString("utf8"); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  const paths = configured ? JSON.parse(configured) : [];
  if (!Array.isArray(paths) || paths.some(path => typeof path !== "string" || !isAbsolute(path)))
    throw new Error("工作区配置需要绝对路径的 JSON 数组。");
  return paths;
}

function defaultRoots() {
  const cwd = directory(process.cwd());
  const home = directory(homedir());
  const plugin = directory(fileURLToPath(new URL("..", import.meta.url)));
  return cwd === home || dirname(cwd) === cwd || within(plugin, cwd) ? [] : [cwd];
}

export function workspaceDirectory(path) {
  if (!isAbsolute(path)) throw new Error("请选择绝对项目路径。");
  const selected = realpathSync(path);
  if (statSync(selected).isDirectory()) return selected;
  const start = dirname(selected);
  const home = directory(homedir());
  for (let folder = start; folder !== home && dirname(folder) !== folder; folder = dirname(folder)) {
    if (existsSync(resolve(folder, projectName)) || existsSync(resolve(folder, ".git"))) return folder;
  }
  return start;
}

export function createWorkspaceAccess(server) {
  const granted = new Set();
  const store = process.env.PLUGIN_DATA && resolve(process.env.PLUGIN_DATA, "workspace-access");

  function savedRoots() {
    if (!store || !existsSync(store)) return [];
    return readdirSync(store, { withFileTypes: true }).filter(entry => entry.isFile() && /^[0-9a-f]{24}\.json$/.test(entry.name))
      .map(entry => {
        const path = JSON.parse(readLocal(resolve(store, entry.name), 64 * 1024).toString("utf8"));
        return typeof path === "string" && isAbsolute(path) && existsSync(path) && directory(path) === path ? path : undefined;
      }).filter(Boolean);
  }

  async function roots() {
    const provided = server.getClientCapabilities()?.roots ? (await server.listRoots()).roots
      .filter(root => root.uri.startsWith("file:")).map(root => fileURLToPath(root.uri)) : [];
    const supplied = [...provided, ...installedRoots(), ...savedRoots(), ...granted];
    return [...new Set((supplied.length ? supplied : defaultRoots()).filter(path => existsSync(path)).map(directory))];
  }

  async function authorize(path, options = {}, confirm) {
    const root = workspaceDirectory(path);
    if (root === directory(homedir()) || dirname(root) === root) throw new Error("请选择具体工程目录。");
    if ((await roots()).some(allowed => within(allowed, root))) return root;
    const message = "允许 lloom 读取以下项目中的设计及其依赖？写入仍需另行确认。\n" + root;
    let accepted = await confirm?.(message, options.signal);
    if (accepted === undefined) {
      if (!server.getClientCapabilities()?.elicitation)
        throw new Error("当前 Codex 连接不支持项目授权确认。请从支持确认的会话打开此项目。");
      const reply = await server.elicitInput({
        mode: "form",
        message,
        requestedSchema: { type: "object", properties: {} },
      }, { relatedRequestId: options.requestId, signal: options.signal });
      accepted = reply.action === "accept";
    }
    if (!accepted) return undefined;
    options.signal?.throwIfAborted();
    if (store) {
      await mkdir(store, { recursive: true });
      await writeFile(resolve(store, digest(root) + ".json"), JSON.stringify(root), { flag: "wx", mode: 0o600 })
        .catch(error => { if (error.code !== "EEXIST") throw error; });
    }
    granted.add(root);
    return root;
  }

  return { roots, authorize };
}

export function authorizedPath(roots, path) {
  if (!isAbsolute(path) && roots.length !== 1) throw new Error("请在已授权工作区内使用绝对路径。");
  const expected = isAbsolute(path) ? resolve(path) : resolve(roots[0], path);
  if (!roots.some(root => within(root, expected))) throw new WorkspaceAccessError(expected);
  const actual = realpathSync(expected);
  if (!roots.some(root => within(root, actual))) throw new WorkspaceAccessError(actual);
  return actual;
}

const localReader = roots => ({
  canonical: path => authorizedPath(roots, path),
  resolvePackage: (specifier, importer) => createRequire(importer).resolve(specifier),
  read: path => readLocal(path).toString("utf8"),
});

export function readSnapshot(input, roots, reader = localReader(roots)) {
  const { source, baseDir, file } = input;
  if ((source === undefined) === (file === undefined)) throw new Error("需要且只能提供 source 或 file。");
  if (baseDir !== undefined && file !== undefined) throw new Error("baseDir 只适用于临时源码。");
  if (file !== undefined && !designFile(file)) throw new Error("需要 .lloom 文件。");
  const folder = baseDir === undefined ? undefined : directory(authorizedPath(roots, baseDir));
  const id = file === undefined ? (folder ? resolve(folder, virtual) : virtual) : reader.canonical(file);
  if (!designFile(id)) throw new Error("路径需要指向 .lloom 文件。");
  const text = source ?? input.replacement ?? reader.read(id);
  const modules = new Map();
  const configs = new Map();
  let bytes = 0;

  function account(value) {
    bytes += Buffer.byteLength(value);
    if (bytes > maxBytes) throw new Error("源码与导入合计超过 8 MiB。");
  }

  function add(path, raw) {
    account(raw);
    const module = { id: path, source: raw, imports: [] };
    modules.set(path, module);
    return module;
  }

  add(id, text);
  const options = {
    id,
    resolveImport(specifier, importer) {
      if (!folder && file === undefined) {
        if (input.hostFile) throw new WorkspaceAccessError(input.hostFile);
        throw new Error("临时源码的外部导入需要已授权工作区内的 baseDir。");
      }
      const relative = /^\.\.?\//.test(specifier);
      if (!designFile(specifier) || (!relative && !/^(?:@[\w.-]+\/)?[\w-][\w.-]*\//.test(specifier)))
        throw new Error("需要相对 .lloom 导入或 npm 包公开路径 " + specifier);
      if (!relative && !reader.resolvePackage) throw new Error("当前快照无法解析 npm 包导入 " + specifier);
      const path = reader.canonical(relative ? resolve(dirname(importer), specifier) : reader.resolvePackage(specifier, importer));
      if (!designFile(path)) throw new Error("导入需要指向 .lloom 文件。");
      const imported = modules.get(path) ?? add(path, reader.read(path));
      const edges = modules.get(importer).imports;
      if (!edges.some(([name]) => name === specifier)) edges.push([specifier, path]);
      return imported;
    },
    resolveRegionSize(region, importer) {
      if (input.hostFile && file === undefined) throw new WorkspaceAccessError(input.hostFile);
      let folder = dirname(importer);
      while (roots.some(root => within(root, folder))) {
        const candidate = resolve(folder, projectName);
        let path;
        let raw;
        try {
          path = reader.canonical(candidate);
          raw = configs.get(path) ?? reader.read(path);
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
        if (raw !== undefined) {
          if (!configs.has(path)) account(raw);
          configs.set(path, raw);
          modules.get(importer).config = path;
          return project.projectSizeResolver(project.readDesignProject(raw).platforms)(region);
        }
        const parent = dirname(folder);
        if (parent === folder) break;
        folder = parent;
      }
      return project.projectSizeResolver()(region);
    },
  };
  const regions = readSourceRegions(text).map(region => ({
    id: region.id, name: region.name, states: region.states,
    gallery: annotation(region, "gallery"),
  }));
  if (regions.length) readDocument(text, input.target, options);
  else if (input.target) throw new Error("文件中找不到 Region " + input.target);
  const dependencies = [...modules.values()].filter(module => module.id !== id)
    .map(module => [module.id, module.source]).concat([...configs]).sort(([left], [right]) => left.localeCompare(right));
  return {
    id, source: text,
    kind: file ? "file" : folder ? "composition" : "source",
    ...(file ? { file: id, name: basename(id) } : folder ? { baseDir: folder } : {}),
    revision: digest(JSON.stringify([text, dependencies])),
    regions, modules: [...modules.values()],
    configs: [...configs].map(([id, source]) => ({ id, source })),
  };
}

export function readOpenedSnapshot(source, name, path, roots) {
  if (typeof path === "string" && isAbsolute(path) && designFile(path)) {
    const expected = resolve(path);
    let file;
    try { file = authorizedPath(roots, expected); }
    catch (error) {
      if (!(error instanceof WorkspaceAccessError) && error.code !== "ENOENT") throw error;
    }
    if (file) return readSnapshot({ file, replacement: source }, roots);
    return { ...readSnapshot({ source, hostFile: expected }, []), kind: "file", file: expected, name };
  }
  return { ...readSnapshot({ source }, []), kind: "file", name };
}

export async function saveSource(roots, destination, source) {
  if (!designFile(destination)) throw new Error("另存路径需要使用 .lloom 扩展名。");
  const requested = isAbsolute(destination) ? destination : resolve(roots.length === 1 ? roots[0] : "", destination);
  const parent = authorizedPath(roots, dirname(requested));
  const path = resolve(parent, basename(requested));
  if (Buffer.byteLength(source) > maxBytes) throw new Error("源码超过 8 MiB。");
  await writeFile(path, source, { flag: "wx" });
  return path;
}

function scan(root, accept, { nestedProjects = true, limit = 2500 } = {}) {
  const files = [];
  const pending = [root];
  let visited = 0;
  while (pending.length && visited < limit) {
    const folder = pending.shift();
    const entries = readdirSync(folder, { withFileTypes: true });
    if (folder !== root && !nestedProjects && entries.some(entry => entry.isFile() && entry.name === projectName)) continue;
    for (const entry of entries) {
      if (entry.name.startsWith(".") || skipped.has(entry.name)) continue;
      if (++visited > limit) break;
      const path = resolve(folder, entry.name);
      if (entry.isDirectory()) pending.push(path);
      if (entry.isFile() && accept(entry.name)) files.push(path);
    }
  }
  return { files: files.sort(), truncated: !!pending.length || visited > limit };
}

export function listProjects(roots) {
  return roots.flatMap(root => scan(root, name => name === projectName).files)
    .filter((path, index, files) => files.indexOf(path) === index)
    .map(path => {
      try {
        const { name, platforms } = project.readDesignProject(readLocal(path).toString());
        const surfaces = Object.values(platforms).reduce((count, platform) => count + Object.keys(platform.surfaces).length, 0);
        return { path, name, surfaces };
      }
      catch { return { path, name: basename(dirname(path)) }; }
    });
}

export function openProject(roots, input, knownRevision) {
  let path = authorizedPath(roots, input);
  if (statSync(path).isDirectory()) path = authorizedPath(roots, resolve(path, projectName));
  if (basename(path) !== projectName) throw new Error("请选择 lloom.design.json 或工程目录。");
  const { files, truncated } = scan(dirname(path), designFile, { nestedProjects: false });
  const revision = digest(JSON.stringify([truncated, ...[path, ...files].map(file => {
    const info = statSync(file);
    return [file, info.size, info.mtimeMs, info.ctimeMs];
  })]));
  if (revision === knownRevision) return { unchanged: true };
  const metadata = project.readDesignProject(readLocal(path).toString());
  const pages = [];
  const components = [];
  const diagnostics = [];
  for (const file of files) {
    try {
      const regions = readSourceRegions(readLocal(file).toString());
      const seen = new Set();
      for (const region of regions) {
        const page = annotation(region, "page");
        if (!page) {
          if (seen.has(region.id)) continue;
          seen.add(region.id);
          const gallery = annotation(region, "gallery");
          const group = typeof gallery === "string" ? gallery.split("/").map(segment => segment.trim()).filter(Boolean) : [];
          components.push({ file, target: region.id, name: region.name || region.id, group, states: region.states });
          continue;
        }
        const reference = project.projectViewport(region, metadata.platforms);
        if (!reference) continue;
        const viewport = project.resolveProjectViewport(metadata.platforms, reference);
        pages.push({ ...reference, page, file, target: region.id, width: viewport.width, height: viewport.height, states: region.states });
      }
    } catch (error) {
      diagnostics.push({ file, message: error.message });
    }
  }
  return { ...metadata, path, pages, components, diagnostics, truncated, revision };
}

export async function createProjectPage(roots, { path, title, platform, surface, viewport: name }) {
  title = title.trim();
  if (!title || /^[.]/.test(title) || /[\u0000-\u001f/\\:*?"<>|]/.test(title))
    throw new Error("请输入有效的页面名称。");
  const current = openProject(roots, path);
  const { width, height } = project.resolveProjectViewport(current.platforms, { platform, surface, name });
  if (current.pages.some(item => item.page === title && item.platform === platform && item.surface === surface && item.name === name))
    throw new Error("该视口已有同名页面。");

  const reference = [platform, surface, name].filter(Boolean).join("/");
  const source = [
    "@page(" + JSON.stringify(title) + ")",
    "@viewport(" + JSON.stringify(reference) + ")",
    "region Page {",
    "  layer Content {",
    "    rect (0,0,100%,100%) { fill: #ffffff }",
    "  }",
    "}",
    "",
  ].join("\n");
  const suffix = digest(JSON.stringify([title, reference])).slice(0, 12);
  const filename = [...title].slice(0, 48).join("") + "-" + suffix + ".lloom";
  let file;
  try { file = await saveSource(roots, resolve(dirname(current.path), filename), source); }
  catch (error) {
    if (error.code === "EEXIST") throw new Error("该页面的文件已存在。");
    throw error;
  }
  const page = { platform, surface, name, page: title, file, target: "Page", width, height, states: [] };
  current.pages.push(page);
  // The next check should include the newly written file.
  delete current.revision;
  return { project: current, page };
}

export function projectForFile(roots, input) {
  const file = authorizedPath(roots, input);
  for (let folder = dirname(file); roots.some(root => within(root, folder)); folder = dirname(folder)) {
    const candidate = resolve(folder, projectName);
    if (existsSync(candidate)) return openProject(roots, candidate);
    if (dirname(folder) === folder) break;
  }
  throw new Error("此文件没有可用的 lloom.design.json 工程。");
}

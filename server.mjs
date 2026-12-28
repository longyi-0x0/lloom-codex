import { readFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema, ListResourcesRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import { designFile, maxBytes, validatePreview } from "./src/design.mjs";
import {
  authorizedPath, createProjectPage, createWorkspaceAccess, listProjects, openProject, projectForFile, readOpenedSnapshot, readSnapshot, saveSource, WorkspaceAccessError,
} from "./src/workspace.mjs";
import { compareScreenshot, createReview, gitSnapshot } from "./src/review.mjs";
import { previewPng } from "./src/png.mjs";
import { createRecentProjects } from "./src/recent.mjs";
import { confirmProjectDirectory, pickProjectFile } from "./src/project-picker.mjs";
import manifest from "./plugin.json" with { type: "json" };

const text = z.string().min(1).max(4096);
const raw = z.string().min(1).max(maxBytes);
const layout = {
  target: text.optional(), state: text.optional(),
  width: z.number().positive().max(16384).optional(), height: z.number().positive().max(16384).optional(),
};
const preview = z.strictObject({ ...layout, source: raw.optional(), file: text.optional(), baseDir: text.optional() })
  .refine(input => (input.source === undefined) !== (input.file === undefined), "Provide exactly one of source or file.");
const renderFile = z.strictObject({ file: text, ...layout });
const version = z.enum(["working", "index", "commit"]);
const empty = z.strictObject({});
const viewModes = ["inline", "file", "thread", "global"];
const resource = mode => "ui://lloom/" + mode + ".html";
const resourceMeta = mode => ({
  ui: { csp: {}, prefersBorder: false },
  "openai/ui": {
    availableDisplayModes: mode === "inline" ? ["inline", "fullscreen"] : ["fullscreen"],
    preferredDisplayMode: mode === "inline" ? "inline" : "fullscreen",
  },
});
const response = (result, appData) => ({
  content: [{ type: "text", text: typeof result === "string" ? result : JSON.stringify(result) }],
  ...(typeof result !== "string" && { structuredContent: result }),
  ...(appData && { _meta: appData }),
});

export function createServer() {
  const html = readFileSync(new URL("dist/app.html", import.meta.url), "utf8");
  const server = new Server({ name: "lloom", version: manifest.version }, {
    capabilities: { tools: {}, resources: {} },
    instructions: "Use lloom.show to display one Region in the current conversation. For an interactive file preview, pass file and optional target/state. For a scratch preview, pass source and use baseDir only for imports. Read and edit local files directly. Only for requested thread app draft reviews, use lloom.read and lloom.propose, then share the proposal ID. The user confirms applying it in the app.",
  });
  const tools = new Map();
  const previews = new Map();
  const review = createReview();
  const workspace = createWorkspaceAccess(server);
  const recent = createRecentProjects();

  async function readWithApproval(input, roots, context, read) {
    try { return read(roots); }
    catch (error) {
      if (!(error instanceof WorkspaceAccessError)) throw error;
      if (!server.getClientCapabilities()?.elicitation) throw error;
      const root = await workspace.authorize(input.file ?? input.baseDir, context);
      if (!root) throw error;
      return read([...roots, root]);
    }
  }

  function add(name, title, description, schema, run, { mode, appOnly = false, write = false, entrypoint } = {}) {
    const inputSchema = z.toJSONSchema(schema, { io: "input" });
    delete inputSchema.$schema;
    const meta = {
      ...((mode || appOnly) && {
        ui: { ...(mode && { resourceUri: resource(mode) }), ...(appOnly && { visibility: ["app"] }) },
      }),
      ...(entrypoint && { "openai/ui": { entrypoints: [entrypoint] } }),
    };
    tools.set(name, { schema, run, definition: {
      name, title, description, inputSchema,
      annotations: { readOnlyHint: !write, destructiveHint: write, openWorldHint: false },
      ...(Object.keys(meta).length && { _meta: meta }),
    } });
  }

  async function makePreview(input, roots, token, context) {
    let snapshot;
    try {
      const read = scope => readSnapshot(input, scope);
      const inputSnapshot = context ? await readWithApproval(input, roots, context, read) : read(roots);
      if (!inputSnapshot.regions.length) throw new Error("源码没有可预览的 Region。请选择声明 Region 的文件。");
      const result = validatePreview(inputSnapshot, input);
      snapshot = result.snapshot;
      return { snapshot, diagnostics: result.diagnostics, scene: result.scene, token };
    } catch (error) {
      return { fallback: { ...input, error: error.message, ...(error instanceof WorkspaceAccessError && { workspace: error.path }) }, token };
    }
  }

  function rememberPreview(input) {
    const token = globalThis.crypto.randomUUID();
    previews.set(token, input);
    if (previews.size > 64) previews.delete(previews.keys().next().value);
    return token;
  }

  add("lloom.show", "预览 lloom", "Show one interactive lloom Region. Use source for a scratch sketch; use file for a workspace design.", preview, async (input, roots, _meta, context) => {
    const token = rememberPreview(input);
    const { scene, ...view } = await makePreview(input, roots, token, context);
    if (!scene) return { ...response(view.fallback.error, view), isError: true };
    const [, , width, height] = scene.frame;
    const result = response({ target: view.snapshot.target, state: view.snapshot.state ?? null, width, height, diagnostics: view.diagnostics }, view);
    try { result.content.push({ type: "image", mimeType: "image/png", data: (await previewPng(scene)).toString("base64") }); }
    catch (error) { result.content.push({ type: "text", text: "PNG 回退渲染失败。 " + error.message }); }
    return result;
  }, { mode: "inline" });

  add("lloom.read", "读取设计引用", "Read a workspace design revision, Region IDs and states before proposing changes.", renderFile, async (input, roots, _meta, context) => {
    const snapshotInput = await readWithApproval(input, roots, context, scope => readSnapshot(input, scope));
    const { snapshot, diagnostics } = validatePreview(snapshotInput, input);
    return response({ file: snapshot.file, revision: snapshot.revision, regions: snapshot.regions, diagnostics });
  });
  add("lloom.propose", "生成 lloom 提案", "Create a temporary, reviewed patch based on the revision from lloom.read. Returns an ID for the thread app.", z.strictObject({
    file: text, baseRevision: text, label: text.optional(), operations: z.array(z.record(z.string(), z.unknown())).min(1).max(100),
  }), async (input, roots) => response(await review.propose(roots, input)));

  add("lloom.file", "lloom 文件查看器", "Display Regions and states in the file opened by the host.", z.strictObject({
    file: z.strictObject({ name: text, resourceUri: text }),
  }), input => {
    if (!designFile(input.file.name)) throw new Error("需要 .lloom 文件。");
    return response("lloom 文件查看器");
  }, { mode: "file", appOnly: true, entrypoint: { type: "file", extensions: [".lloom"] } });
  add("lloom.thread", "lloom", "Open visual review and acceptance for the conversation.", empty,
    () => response("lloom 会话面板"), { mode: "thread", appOnly: true, entrypoint: { type: "thread" } });
  add("lloom.design", "lloom Design", "Open lloom projects in the global Design view.", empty,
    () => response("lloom Design"), { mode: "global", appOnly: true, entrypoint: { type: "global" } });

  function privateTool(name, schema, run, write = false) {
    add("lloom." + name, name, "lloom application operation.", schema, run, { appOnly: true, write });
  }

  function previewInput(token) {
    const input = previews.get(token);
    if (!input) throw new Error("预览已过期。请在对话中重新打开。");
    return input;
  }
  privateTool("refresh", z.strictObject({ token: text.optional(), input: preview.optional(), ...layout }), async ({ token, input, ...selection }, roots) => {
    const cached = previews.get(token);
    const original = cached ?? input;
    if (!original) throw new Error("预览已过期。请在对话中重新打开。");
    const { scene, ...view } = await makePreview({ ...original, ...selection }, roots, cached ? token : rememberPreview(original));
    return response(view);
  });
  privateTool("save", z.strictObject({ token: text, path: text }), async ({ token, path }, roots) => {
    const input = previewInput(token);
    if (input.source === undefined) throw new Error("只能另存会话源码。");
    const destination = !isAbsolute(path) && input.baseDir ? resolve(input.baseDir, path) : path;
    const resolvedDestination = isAbsolute(destination) ? destination : resolve(roots.length === 1 ? roots[0] : "", destination);
    if (input.baseDir && authorizedPath(roots, dirname(resolvedDestination)) !== authorizedPath(roots, input.baseDir))
      throw new Error("带相对导入的试稿须保存到原 baseDir，以保留导入关系。");
    validatePreview(readSnapshot(input, roots), input);
    return response({ file: await saveSource(roots, destination, input.source) });
  }, true);
  privateTool("file_snapshot", z.strictObject({ source: z.string().max(maxBytes), name: text }), (input, roots, meta) => {
    return response(readOpenedSnapshot(input.source, input.name, meta?.["openai/resource"]?.path, roots));
  });
  privateTool("authorize_workspace", z.strictObject({ path: text }), async ({ path }, _roots, _meta, context) => {
    return response({ path: await workspace.authorize(path, context, confirmProjectDirectory) ?? null });
  }, true);
  privateTool("canvas_file", renderFile, (input, roots) => {
    return response(validatePreview(readSnapshot(input, roots), input).snapshot);
  });
  privateTool("projects", empty, (_, roots) => response({ projects: listProjects(roots) }));
  privateTool("pick_project_file", empty, async (_input, _roots, _meta, { signal }) => response(await pickProjectFile(signal)));
  privateTool("recent_projects", empty, (_, roots) => response({ projects: recent.list(roots) }));
  privateTool("remember_project", z.strictObject({ path: text, name: text, preview: renderFile.optional() }),
    async (input, roots) => response(await recent.remember(roots, input)), true);
  privateTool("open_project", z.strictObject({ path: text, revision: text.optional() }),
    (input, roots) => response(openProject(roots, input.path, input.revision)));
  privateTool("create_project_page", z.strictObject({
    path: text, title: z.string().min(1).max(80), platform: text, surface: z.string().max(4096), viewport: text.optional(),
  }), async (input, roots) => response(await createProjectPage(roots, input)), true);
  privateTool("project_for_file", z.strictObject({ file: text }), (input, roots) => response(projectForFile(roots, input.file)));
  privateTool("review_proposal", z.strictObject({ id: text }), ({ id }, roots) => response(review.read(roots, id)));
  privateTool("apply_proposal", z.strictObject({ id: text }), async ({ id }, roots) => response(await review.apply(roots, id)), true);
  privateTool("combine_proposals", z.strictObject({ ids: z.array(text).min(2).max(8) }), async ({ ids }, roots) => {
    if (new Set(ids).size !== ids.length) throw new Error("请选择不同的方案。");
    return response(await review.combine(roots, ids));
  });
  privateTool("restore_snapshot", z.strictObject({ id: text }), ({ id }, roots) => response(review.restore(roots, id)));
  privateTool("git_version", z.strictObject({ file: text, snapshot: version, ref: text.optional() }),
    (input, roots) => response(gitSnapshot(roots, input)));
  privateTool("verify", z.strictObject({
    file: text, ...layout, screenshot: text, revision: text.optional(),
  }), async ({ file, revision, ...input }, roots) => {
    const snapshot = readSnapshot({ file, target: input.target }, roots);
    if (revision && revision !== snapshot.revision) throw new Error("设计已变化。请重新选择验收版本。");
    return response(await compareScreenshot(roots, { ...input, snapshot }));
  });
  privateTool("matrix", z.strictObject({
    file: text, target: text, snapshot: version.optional(), revision: text.optional(),
    cases: z.array(z.strictObject({ state: text.optional(), width: layout.width, height: layout.height })).min(1).max(36),
  }), ({ cases, revision, ...input }, roots) => {
    const snapshot = gitSnapshot(roots, { ...input, snapshot: input.snapshot ?? "working" });
    if (revision && revision !== snapshot.revision) throw new Error("设计已变化。请重新选择验收版本。");
    const rows = cases.map(size => {
      try {
        const { scene, diagnostics } = validatePreview(snapshot, { ...size, target: input.target });
        return { state: scene.state, width: scene.frame[2], height: scene.frame[3], diagnostics };
      } catch (error) { return { ...size, error: error.message }; }
    });
    return response({ revision: snapshot.revision, rows });
  });

  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [...tools.values()].map(tool => tool.definition) }));
  server.setRequestHandler(ListResourcesRequestSchema, () => ({
    resources: viewModes.map(mode => ({ uri: resource(mode), name: "lloom " + mode, mimeType: RESOURCE_MIME_TYPE })),
  }));
  server.setRequestHandler(ReadResourceRequestSchema, ({ params }) => {
    const mode = viewModes.find(mode => resource(mode) === params.uri);
    if (!mode) throw new Error("Unknown resource " + params.uri);
    const markup = html.replace("<body>", '<body data-mode="' + mode + '">');
    return { contents: [{ uri: params.uri, text: markup, mimeType: RESOURCE_MIME_TYPE, _meta: resourceMeta(mode) }] };
  });
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, context) => {
    try {
      const tool = tools.get(params.name);
      if (!tool) throw new Error("Unknown tool " + params.name);
      const input = tool.schema.parse(params.arguments ?? {});
      const roots = await workspace.roots();
      return await tool.run(input, roots, params._meta, context);
    } catch (error) {
      if (error instanceof WorkspaceAccessError)
        return { ...response({ message: error.message, workspace: error.path }), isError: true };
      return { ...response(error.message), isError: true };
    }
  });
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await createServer().connect(new StdioServerTransport());

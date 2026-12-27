import { check, part, readDocument, resolveStateId } from "@lonyi/lloom-core";
import { compileScene } from "@lonyi/lloom-scene";
import project from "@lonyi/lloom-project";

export const maxBytes = 8 * 1024 * 1024;
export const projectName = "lloom.design.json";
export const designFile = path => /\.lloom$/i.test(path);
export const annotation = project.annotation;

export function documentOptions(snapshot) {
  const modules = new Map(snapshot.modules.map(module => [module.id, module]));
  const configs = new Map(snapshot.configs.map(({ id, source }) => [id, () => project.readDesignProject(source)]));
  return {
    id: snapshot.id,
    resolveImport(specifier, importer) {
      const id = modules.get(importer)?.imports.find(([name]) => name === specifier)?.[1];
      const imported = modules.get(id);
      if (!imported) throw new Error("无法解析导入 " + specifier);
      return imported;
    },
    resolveRegionSize(region, importer) {
      const config = configs.get(modules.get(importer)?.config)?.();
      return project.projectSizeResolver(config?.platforms)(region);
    },
  };
}

export function openDocument(snapshot, target = snapshot.target) {
  const options = documentOptions(snapshot);
  return { document: readDocument(snapshot.source, target, options), options };
}

export function validatePreview(snapshot, input = {}) {
  const { document } = openDocument(snapshot, input.target);
  const size = { width: input.width, height: input.height };
  const state = resolveStateId(document, input.state);
  const scene = compileScene(document, { ...size, state });
  const target = part(document.id);
  const checked = state === undefined ? document : {
    ...document,
    states: document.states.map(item => ({ ...item, default: item.id === state })),
  };
  const diagnostics = check(checked, target, size);
  return { snapshot: { ...snapshot, ...size, target, state }, scene, diagnostics };
}

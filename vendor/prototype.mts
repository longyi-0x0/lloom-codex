import { part, resolveEvents, type Document, type Region, type ResolvedEvent } from "@lonyi/lloom-core";
import { compileScene, createSceneIndex, type Point, type SceneNode } from "@lonyi/lloom-scene";

interface Scope {
  id: string;
  region: Region;
  bindings: ResolvedEvent[];
  state?: string;
}
interface Delivery {
  scope: Scope;
  binding: ResolvedEvent;
}

export function stateAction(region: Region, binding: ResolvedEvent) {
  const actions = binding.annotations?.filter(note => note.name === "setState") ?? [];
  if (!actions.length) return undefined;
  const target = actions[0].argument;
  return actions.length === 1 && typeof target === "string" && region.states.some(state => state.id === target)
    ? target : null;
}

export function createPrototype(document: Document, options: { state?: string; width?: number; height?: number; instanceStates?: ReadonlyMap<string, string> } = {}) {
  const states = new Map(options.instanceStates);
  const definitions = new Map(document.regions.map(region => [region.id, region]));
  const root = part(document.id);
  const scopes = new Map<string, Scope>();
  let scene = build();
  let index = createSceneIndex(scene);

  function build() {
    const result = compileScene(document, { ...options, state: states.get(root) ?? options.state, instanceState: id => states.get(id) });
    scopes.clear();
    function add(id: string, region: Region, state: string | null) {
      scopes.set(id, { id, region, state: state ?? undefined, bindings: resolveEvents(region, state ?? undefined) });
    }
    function visit(node: SceneNode) {
      if (node.type === "instance") {
        add(node.id, definitions.get(node.region)!, node.state);
        for (const layer of node.children) layer.children.forEach(visit);
      } else if (node.type === "group") node.children.forEach(visit);
    }
    add(root, document, result.state);
    for (const layer of [...result.children, ...result.portals]) layer.children.forEach(visit);
    return result;
  }

  function route(type: string, target: string) {
    const deliveries: Delivery[] = [];
    let output: string | undefined;
    let current = target;
    let path = target;
    while (path) {
      const scope = scopes.get(path);
      if (scope) {
        const relative = current === path ? undefined : current.slice(path.length + 1);
        // After crossing an instance, only the instance's published name is visible to the parent.
        const binding = scope.bindings.filter(binding => binding.type === type &&
          (!binding.target || relative === binding.target ||
            (deliveries.length === 0 && relative?.startsWith(binding.target + "."))))
          .reduce<ResolvedEvent | undefined>((best, next) =>
            !best || (next.target?.length ?? 0) > (best.target?.length ?? 0) ? next : best, undefined);
        if (binding) {
          deliveries.push({ scope, binding });
          type = binding.name;
          if (path === root) output = type;
        } else if (deliveries.length) break;
        current = path;
      }
      path = path.slice(0, Math.max(0, path.lastIndexOf(".")));
    }
    return { deliveries, output };
  }

  function hit(point: Point, types: string[]) {
    const node = index.hitTest(point, {
      include: node => types.some(type => route(type, node.id).deliveries.length > 0),
      localBounds(node) {
        // Point text stores a baseline anchor in Core. Give it a hit area in the preview.
        if (node.type === "text") {
          const [x, y] = node.coords;
          const size = Number(node.attrs.size) || 16;
          const width = [...node.content].reduce((sum, ch) => sum + (/[^\u0000-\u00ff]/u.test(ch) ? size : size * 0.6), 0);
          const align = node.attrs.align;
          return [x - (align === "center" || align === "middle" ? width / 2 : align === "end" ? width : 0), y - size, width, size * 1.25];
        }
        return "frame" in node ? node.frame : node.bounds;
      },
    });
    if (node) return node.id;
    const [x, y, width, height] = scene.frame;
    if (point[0] >= x && point[0] <= x + width && point[1] >= y && point[1] <= y + height) return root;
  }

  return {
    get scene() { return scene; },
    hit,
    dispatch(type: string, target = root) {
      if (target !== root && !index.findById(target)) target = root;
      const { deliveries, output } = route(type, target);
      let changed = false;
      const diagnostics: string[] = [];
      for (const { scope, binding } of deliveries) {
        const next = stateAction(scope.region, binding);
        if (next === undefined) continue;
        if (next === null) {
          diagnostics.push(scope.region.id + " 的 @setState 需要一个本 Region 的状态 ID。");
          continue;
        }
        if (scope.state !== next) {
          states.set(scope.id, next);
          changed = true;
        }
      }
      if (changed) {
        scene = build();
        index = createSceneIndex(scene);
      }
      return { changed, output, diagnostics };
    },
    /** Use the actual bound object as the hover/focus target across changes to its decoration. */
    target(type: string, id?: string) {
      if (!id) return;
      const delivery = route(type, id).deliveries[0];
      if (!delivery) return;
      const { scope, binding } = delivery;
      return binding.target ? scope.id + "." + binding.target : scope.id;
    },
  };
}

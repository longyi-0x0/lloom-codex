// Generated from tools/lloom-mcp/src/refactor.ts by scripts/sync-flow-verifier.mjs.

// refactor.ts
import { locate, referenceMap, resolveStateLayers } from "@lonyi/lloom-core";
var file = { type: "string", minLength: 1, description: "Local .lloom path. Use an absolute path when possible." };
var target = { type: "string", minLength: 1, description: "Region ID from the source file." };
var localReadOnly = { readOnlyHint: true, openWorldHint: false };
var planRefactorDefinition = {
  name: "lloom.plan_refactor",
  description: "Find the states, events, instances and references affected by renaming or replacing a Region, layer or element target. This is a read-only impact plan.",
  annotations: localReadOnly,
  inputSchema: {
    type: "object",
    properties: {
      file,
      from: { ...target, description: "Existing exact target or target prefix to replace." },
      to: { ...target, description: "Proposed target or target prefix." }
    },
    required: ["file", "from", "to"],
    additionalProperties: false
  },
  outputSchema: {
    type: "object",
    properties: { revision: { type: "string" }, plan: { type: "object", additionalProperties: true } },
    required: ["revision", "plan"]
  }
};
function setState(event) {
  const annotation = event.annotations?.find((item) => item.name === "setState");
  return typeof annotation?.argument === "string" ? annotation.argument : void 0;
}
function eventTarget(region, event) {
  return event.target ? `${region.id}.${event.target}` : void 0;
}
function stateName(region, id) {
  return id ? region.states.find((state) => state.id === id)?.name ?? id : void 0;
}
function inspectRegion(document, region, includeReferences, externallySelected = /* @__PURE__ */ new Set()) {
  const stateIds = new Set(region.states.map((state) => state.id));
  const issues = [];
  const transitions = [];
  const events = (region.events ?? []).map((event, eventIndex) => {
    const absoluteTarget = eventTarget(region, event);
    const destination = setState(event);
    const eventIssues = [];
    if (absoluteTarget) {
      try {
        locate(document, absoluteTarget);
      } catch {
        eventIssues.push({
          code: "missing-event-target",
          severity: "error",
          message: `Event target does not resolve: ${event.target}`,
          region: region.id,
          eventIndex,
          target: event.target,
          state: event.state
        });
      }
    }
    if (event.state && !stateIds.has(event.state)) {
      eventIssues.push({
        code: "missing-event-state",
        severity: "error",
        message: `Event refers to an unknown state: ${event.state}`,
        region: region.id,
        eventIndex,
        state: event.state
      });
    }
    if (destination && !stateIds.has(destination)) {
      eventIssues.push({
        code: "missing-set-state",
        severity: "error",
        message: `@setState refers to an unknown state: ${destination}`,
        region: region.id,
        eventIndex,
        state: destination
      });
    }
    if (event.state && stateIds.has(event.state) && event.target) {
      const layerId = event.target.split(".")[0];
      const layers = resolveStateLayers(region, event.state);
      if (layers && !layers.some((layer) => layer.id === layerId)) {
        eventIssues.push({
          code: "hidden-event-target",
          severity: "warning",
          message: `Event target is not visible in state ${event.state}: ${event.target}`,
          region: region.id,
          eventIndex,
          target: event.target,
          state: event.state
        });
      }
    }
    issues.push(...eventIssues);
    if (destination && stateIds.has(destination)) {
      transitions.push({
        from: event.state ?? null,
        to: destination,
        eventIndex,
        type: event.type,
        target: event.target,
        alias: event.alias
      });
    }
    return {
      index: eventIndex,
      type: event.type,
      target: event.target ?? null,
      state: event.state ?? null,
      alias: event.alias ?? null,
      setState: destination ?? null,
      setStateName: stateName(region, destination) ?? null,
      issues: eventIssues
    };
  });
  const initial = region.states.find((state) => state.default)?.id ?? region.states[0]?.id ?? null;
  const reachable = /* @__PURE__ */ new Set();
  if (initial) {
    const queue = [initial];
    while (queue.length) {
      const current = queue.shift();
      if (reachable.has(current)) continue;
      reachable.add(current);
      for (const transition of transitions) {
        if (transition.from === null || transition.from === current) {
          if (!reachable.has(transition.to)) queue.push(transition.to);
        }
      }
    }
  }
  const unreachableStates = region.states.filter((state) => initial && !reachable.has(state.id) && !externallySelected.has(state.id)).map((state) => ({ id: state.id, name: state.name }));
  for (const state of unreachableStates) {
    issues.push({
      code: "unreachable-state",
      severity: "warning",
      message: `State cannot be reached from ${initial}: ${state.id}`,
      region: region.id,
      state: state.id
    });
  }
  return {
    id: region.id,
    name: region.name ?? null,
    size: [region.width, region.height],
    states: region.states.map((state) => ({
      id: state.id,
      name: state.name,
      default: Boolean(state.default),
      layers: state.layers
    })),
    events,
    transitions,
    initialState: initial,
    reachableStates: [...reachable],
    externallySelectedStates: [...externallySelected],
    unreachableStates,
    issues,
    ...includeReferences ? { references: referenceMap(document).references.filter((reference) => reference.from === region.id) } : {}
  };
}
function inspectGraph(document, targetRegion, includeReferences = true) {
  const selected = targetRegion ? locate(document, targetRegion).r : void 0;
  const mappedReferences = referenceMap(document);
  const regions = document.regions.filter((region) => !selected || region === selected).map((region) => inspectRegion(
    document,
    region,
    includeReferences,
    new Set(mappedReferences.references.filter((reference) => reference.to === region.id && reference.state).map((reference) => reference.state))
  ));
  const references = includeReferences ? mappedReferences : void 0;
  return {
    entryRegion: document.regions[0]?.id ?? null,
    regions,
    ...references ? { definitions: references.definitions, references: references.references } : {},
    issues: regions.flatMap((region) => region.issues)
  };
}
function verifyFlows(document, targetRegion) {
  const graph = inspectGraph(document, targetRegion, true);
  const issues = graph.issues;
  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warnings = issues.filter((issue) => issue.severity === "warning").length;
  return {
    passed: errors === 0,
    issues,
    summary: {
      regions: graph.regions.length,
      states: graph.regions.reduce((sum, region) => sum + region.states.length, 0),
      events: graph.regions.reduce((sum, region) => sum + region.events.length, 0),
      transitions: graph.regions.reduce((sum, region) => sum + region.transitions.length, 0),
      errors,
      warnings
    }
  };
}
export {
  verifyFlows
};

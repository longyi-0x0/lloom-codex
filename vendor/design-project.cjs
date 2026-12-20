const emptyInsets = { top: 0, right: 0, bottom: 0, left: 0 };
const presets = new Map([
  ["desktop", { width: 1280, height: 800 }],
  ["tablet", { width: 820, height: 1180, radius: 18, safeArea: { top: 24, bottom: 20 } }],
  ["mobile", { width: 390, height: 844, radius: 40, safeArea: { top: 47, bottom: 34 }, chrome: "phone" }],
  ["iPhone 16 Pro", { width: 402, height: 874, radius: 48, safeArea: { top: 62, bottom: 34 }, chrome: "phone" }],
]);
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);

const validName = name => typeof name === "string" && !!name && name.trim() === name && !name.includes("/");
const projectSpacePath = (platform, surface) => surface ? platform + "/" + surface : platform;

function readDesignProject(source) {
  let config;
  try {
    config = JSON.parse(source.replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new Error("JSON 无效：" + error.message);
  }
  if (!object(config) || typeof config.name !== "string" || !config.name.trim())
    throw new Error("工程配置需要非空 name。");
  for (const key of ["surfaces", "windows", "devices", "flows"]) {
    if (Object.hasOwn(config, key)) throw new Error("顶层 " + key + " 已停用，请迁移到 platforms。");
  }
  if (Object.hasOwn(config, "surface")) throw new Error("surface 需要定义在 platforms 下的某个平台内。");
  if (!object(config.platforms) || !Object.keys(config.platforms).length)
    throw new Error("工程配置需要非空 platforms 对象。");
  const platforms = Object.create(null);
  for (const [name, settings] of Object.entries(config.platforms)) {
    if (!validName(name)) throw new Error("平台名不能为空、带有首尾空格或包含 /。");
    if (!object(settings))
      throw new Error(name + " 需要包含 surface 或 surfaces 的平台对象。");
    const surfaces = Object.create(null);
    if (Object.hasOwn(settings, "surfaces")) {
      if (!object(settings.surfaces) || !Object.keys(settings.surfaces).length)
        throw new Error(name + " 需要非空 surfaces 对象。");
      for (const [surface, input] of Object.entries(settings.surfaces)) {
        if (!validName(surface)) throw new Error(name + " 的空间名不能为空、带有首尾空格或包含 /。");
        surfaces[surface] = readSurface(name + " / " + surface, input);
      }
    } else if (Object.hasOwn(settings, "surface")) {
      surfaces[""] = readSurface(name + " 的 surface", settings.surface);
    } else throw new Error(name + " 需要 surface 或非空 surfaces 对象。");
    platforms[name] = { surfaces, flows: readFlows(name, surfaces, settings) };
  }
  return { name: config.name.trim(), platforms };
}

function readSurface(name, input) {
  const settings = typeof input === "string" ? { preset: input } : input;
  if (!object(settings)) throw new Error(name + " 需要预设名称或视窗对象。");
  if (Object.hasOwn(settings, "surface"))
    throw new Error(name + " 不再支持嵌套 surface 分组，请在平台下定义宿主空间。");
  const preset = settings.preset === undefined ? {} : presets.get(settings.preset);
  if (!preset) throw new Error(name + " 的视窗预设不存在：" + settings.preset);
  function number(key, value, positive = false) {
    if (!Number.isFinite(value) || value < 0 || (positive && value === 0))
      throw new Error(name + " 的 " + key + (positive ? " 必须大于 0。" : " 必须为非负有限数值。"));
    return value;
  }
  const width = number("width", Object.hasOwn(settings, "width") ? settings.width : preset.width, true);
  const height = number("height", Object.hasOwn(settings, "height") ? settings.height : preset.height, true);
  const single = Object.hasOwn(settings, "viewport");
  const named = Object.hasOwn(settings, "viewports");
  if (single && named) throw new Error(name + " 的 viewport 和 viewports 不能同时使用。");
  const viewports = Object.create(null);
  const viewportMode = named ? "named" : single ? "single" : "full";
  if (single || named) {
    const key = named ? "viewports" : "viewport";
    const input = settings[key];
    if (!object(input) || !Object.keys(input).length)
      throw new Error(name + " 的 " + key + " 需要非空对象。");
    for (const [area, value] of named ? Object.entries(input) : [["default", input]]) {
      if (!area || area.trim() !== area || area.includes("/"))
        throw new Error(name + " 的视口名称不能为空、带有首尾空格或包含 /。");
      const field = named ? "viewports." + area : "viewport";
      if (!object(value)) throw new Error(name + " 的 " + field + " 需要矩形对象。");
      const rect = {
        x: number(field + ".x", value.x),
        y: number(field + ".y", value.y),
        width: number(field + ".width", value.width, true),
        height: number(field + ".height", value.height, true),
      };
      if (rect.x + rect.width > width || rect.y + rect.height > height)
        throw new Error(name + " 的 " + field + " 超出视窗外框。");
      viewports[area] = rect;
    }
  } else viewports.default = { x: 0, y: 0, width, height };
  const radius = number("radius", Object.hasOwn(settings, "radius") ? settings.radius : preset.radius ?? 0);
  if (Object.hasOwn(settings, "safeArea") && !object(settings.safeArea))
    throw new Error(name + " 的 safeArea 需要对象。");
  const safeArea = { ...emptyInsets, ...preset.safeArea };
  for (const edge of Object.keys(safeArea))
    if (Object.hasOwn(settings.safeArea ?? {}, edge)) safeArea[edge] = number("safeArea." + edge, settings.safeArea[edge]);
  const content = viewports.default ?? { width, height };
  if (safeArea.left + safeArea.right >= content.width || safeArea.top + safeArea.bottom >= content.height)
    throw new Error(name + " 的安全区超出画布。");
  const assets = {};
  for (const field of ["overlay", "background"]) {
    if (!Object.hasOwn(settings, field)) continue;
    const path = settings[field];
    if (typeof path !== "string" || !/^(?![\/\\])[^:#?\\]+\.svg$/i.test(path))
      throw new Error(name + " 的 " + field + " 需要相对 SVG 路径。");
    assets[field] = path;
  }
  return { width, height, radius, safeArea, viewports, viewportMode, ...assets,
    ...(preset.chrome && { chrome: preset.chrome }) };
}

function readFlows(platform, surfaces, settings) {
  if (!Object.hasOwn(settings, "flows")) return [];
  if (!Array.isArray(settings.flows)) throw new Error(platform + " 的 flows 需要数组。");
  const unnamed = Object.hasOwn(surfaces, "");
  function endpoint(value) {
    if (!object(value) || typeof value.page !== "string" ||
      value.page.split("/").some(part => !part || part.trim() !== part))
      throw new Error(platform + " 的流程端点需要完整 page 路径。");
    if (unnamed) {
      if (Object.hasOwn(value, "surface"))
        throw new Error(platform + " 使用未命名空间，流程端点请省略 surface。");
      return { surface: "", page: value.page };
    }
    if (!validName(value.surface))
      throw new Error(platform + " 的流程端点需要 surface 和完整 page 路径。");
    if (!Object.hasOwn(surfaces, value.surface))
      throw new Error(platform + " 的流程引用了未知空间「" + value.surface + "」。");
    return { surface: value.surface, page: value.page };
  }
  const triggers = new Set();
  return settings.flows.map(step => {
    if (!object(step) || typeof step.label !== "string" || !step.label.trim())
      throw new Error(platform + " 的流程需要包含 from、to 和 label 的跳转列表。");
    const { label, event } = step;
    const from = endpoint(step.from);
    const to = endpoint(step.to);
    if (event === undefined) return { from, to, label };
    if (typeof event !== "string" || !event.trim())
      throw new Error(platform + " 的流程 event 需要非空字符串。");
    const key = JSON.stringify([from.surface, from.page, event]);
    if (triggers.has(key))
      throw new Error(platform + " 的流程重复绑定「" + (from.surface ? from.surface + " / " : "") + from.page + "」的事件「" + event + "」。");
    triggers.add(key);
    return { from, to, label, event };
  });
}

function annotation(region, name) {
  const value = region.annotations?.find(item => !item.conditional && item.name === name)?.argument;
  return typeof value === "string" ? value.trim() : undefined;
}

function projectViewport(region, platforms) {
  const note = region.annotations?.find(item => !item.conditional && item.name === "viewport");
  if (!note) return;
  const parts = typeof note.argument === "string" ? note.argument.split("/") : [];
  if (!parts.length || parts.length > 3 || !parts.every(validName))
    throw new Error('@viewport 需要有效的平台名、空间名和视口名，按配置用 / 分隔。');
  const [platform, second, third] = parts;
  const surfaces = platforms?.[platform]?.surfaces;
  if (surfaces && Object.hasOwn(surfaces, "")) {
    if (third !== undefined)
      throw new Error(`平台「${platform}」使用未命名空间，请用 @viewport("${platform}") 或 @viewport("${platform}/视口名")。`);
    return { platform, surface: "", name: second };
  }
  if (surfaces && second === undefined)
    throw new Error(`平台「${platform}」使用具名空间，请用 @viewport("平台名/空间名") 或 @viewport("平台名/空间名/视口名")。`);
  return { platform, surface: second ?? "", name: third };
}

function resolveProjectViewport(platforms, reference) {
  const { platform, surface, name } = reference;
  const path = projectSpacePath(platform, surface);
  const definition = platforms?.[platform]?.surfaces?.[surface];
  if (!definition)
    throw new Error(`引用的空间「${path}」缺少有效尺寸，请检查 lloom.design.json 的 platforms。`);
  if (definition.viewportMode === "named" && name === undefined)
    throw new Error(`空间「${path}」使用 viewports，请用 @viewport("${path}/视口名") 明确指定视口。`);
  if (definition.viewportMode !== "named" && name !== undefined)
    throw new Error(`空间「${path}」只有一个未命名视口，请用 @viewport("${path}")。`);
  const viewport = definition.viewports[name ?? "default"];
  if (!viewport) throw new Error(`空间「${path}」未声明视口「${name}」。`);
  return viewport;
}

function projectSizeResolver(platforms) {
  return region => {
    const reference = projectViewport(region, platforms);
    if (!annotation(region, "page") || !reference)
      throw new Error("省略尺寸需要 @page 和 @viewport");
    return resolveProjectViewport(platforms, reference);
  };
}

module.exports = { annotation, projectSpacePath, projectViewport, resolveProjectViewport, projectSizeResolver, readDesignProject };

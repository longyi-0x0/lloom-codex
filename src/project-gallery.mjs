import { artwork, button, createView, element, text } from "./ui.mjs";

const keyFor = item => JSON.stringify([item.file, item.target]);
const byName = (a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true });
const groupFor = item => item.group.length ? item.group : ["未分组"];

function groupsFor(entries) {
  const root = { groups: new Map(), items: [] };
  for (const entry of entries) {
    let branch = root;
    for (const segment of groupFor(entry.item)) {
      if (!branch.groups.has(segment)) branch.groups.set(segment, { groups: new Map(), items: [] });
      branch = branch.groups.get(segment);
    }
    branch.items.push(entry);
  }
  return root;
}

export function projectGallery(project, session, host, render) {
  const items = [...(project.components ?? [])].sort(byName);
  const active = items.find(item => keyFor(item) === session.component);
  const activeStory = active?.states.find(story => story.id === session.story);
  const list = element("nav", { class: "project-tree gallery-directory", "aria-label": "组件目录",
    "data-project": project.path, "data-grouping": "gallery" });
  const search = element("input", { type: "search", value: session.query,
    placeholder: "搜索组件或状态", "aria-label": "搜索组件或状态", oninput(event) {
      session.query = event.currentTarget.value;
      list.scrollTop = 0;
      fillDirectory();
    },
  });
  if (session.revision !== project.revision) {
    session.revision = project.revision;
    session.snapshots.clear();
  }

  function snapshot(item) {
    const key = keyFor(item);
    const cached = session.snapshots.get(key);
    if (cached) return cached;
    const pending = host.call("canvas_file", { file: item.file, target: item.target });
    session.snapshots.set(key, pending);
    if (session.snapshots.size > 32) session.snapshots.delete(session.snapshots.keys().next().value);
    return pending;
  }

  function select(item, story, focus = true) {
    session.component = item && keyFor(item);
    session.story = story?.id;
    render(focus ? JSON.stringify([session.component ?? null, session.story ?? null]) : undefined);
  }

  function directoryRow(label, item, story) {
    const key = JSON.stringify([item ? keyFor(item) : null, story?.id ?? null]);
    const selected = item ? active === item && activeStory?.id === story?.id : !active;
    const marker = story ? "▪" : item ? "◇" : "▦";
    return button([element("span", { class: "gallery-row-marker", "aria-hidden": "true" }, marker), element("span", {}, label)],
      () => select(item, story), { class: "gallery-directory-item",
        title: item && (story ? story.id : item.target + " · " + item.file),
        "data-gallery-row": key, "aria-current": selected ? "true" : undefined });
  }

  function fillDirectory() {
    const query = session.query.trim().toLocaleLowerCase().replace(/\s*\/\s*/g, "/");
    const matches = values => values.some(value => value.toLocaleLowerCase().includes(query));
    const entries = [];
    for (const item of items) {
      const own = matches([item.name, item.target, groupFor(item).join("/")]);
      const stories = own ? item.states : item.states.filter(story => matches([story.name || story.id, story.id]));
      if (own || stories.length) entries.push({ item, stories });
    }
    function appendGroups(parent, node, path) {
      for (const [name, group] of node.groups) {
        const next = [...path, name];
        const key = JSON.stringify(next);
        const summary = element("summary", {}, name);
        const branch = element("details", { class: "gallery-directory-group", open: !!query || !session.folded.has(key) }, summary);
        summary.onclick = event => {
          if (query) event.preventDefault();
          else if (branch.open) session.folded.add(key);
          else session.folded.delete(key);
        };
        appendGroups(branch, group, next);
        parent.append(branch);
      }
      for (const { item, stories } of node.items) {
        parent.append(directoryRow(item.name, item));
        if (stories.length && (query || item === active)) parent.append(element("div", { class: "gallery-directory-stories" },
          stories.map(story => directoryRow(story.name || story.id, item, story))));
      }
    }
    list.replaceChildren(directoryRow("全部组件"));
    appendGroups(list, groupsFor(entries), []);
    if (query && !entries.length) list.append(text("没有匹配的组件或状态。", "muted"));
  }
  fillDirectory();

  let disposed = false;
  let running = 0;
  const tasks = new Map();
  const queue = [];
  function drain() {
    while (!disposed && running < 3 && queue.length) {
      running++;
      void queue.shift()().finally(() => { running--; drain(); });
    }
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting || !tasks.has(entry.target)) continue;
      observer.unobserve(entry.target);
      queue.push(tasks.get(entry.target));
      tasks.delete(entry.target);
    }
    drain();
  }, { rootMargin: "120px" });

  function preview(item, story, single = false) {
    const tile = element("div", { class: "gallery-component-preview" }, text("正在加载…", "muted"));
    const load = async () => {
      try {
        const data = await snapshot(item);
        if (disposed || !tile.isConnected) return;
        const view = createView(data, { target: item.target, state: story?.id });
        if (single) view.mode = "run";
        tile.replaceChildren(artwork(view, { interactive: single, compact: !single, fit: 1 }));
      } catch (error) {
        if (disposed || !tile.isConnected) return;
        tile.replaceChildren(text(error.message, "error"), button("重试", () => {
          session.snapshots.delete(keyFor(item));
          render();
        }));
      }
    };
    tasks.set(tile, load);
    observer.observe(tile);
    return tile;
  }

  function card(item, story) {
    const label = story ? story.name || story.id : item.name;
    return button([preview(item, story), element("strong", {}, label)], () => select(item, story, false),
      { class: "gallery-component-card", title: story ? story.id : item.target });
  }

  let body;
  if (active) {
    body = activeStory || !active.states.length ? preview(active, activeStory, true) :
      element("div", { class: "gallery-component-cards gallery-stories" }, active.states.map(story => card(active, story)));
  } else {
    const grouped = Map.groupBy(items, item => groupFor(item).join(" / "));
    body = items.length ? [...grouped].map(([name, group]) => element("section", { class: "gallery-component-group" },
      element("h3", {}, name), element("div", { class: "gallery-component-cards" }, group.map(item => card(item))))) :
      text("当前工程还没有组件。", "muted");
  }
  const label = activeStory ? [active.name, activeStory.name || activeStory.id].join(" / ") : active?.name ?? "全部组件";
  return { search, list, content: element("section", { class: "project-gallery" },
    element("header", {}, "画廊"),
    element("div", { class: "project-gallery-content" }, element("h2", { tabindex: "-1" }, label),
      active && text([...groupFor(active), active.target].join(" / "), "muted"), body)),
    dispose() { disposed = true; observer.disconnect(); tasks.clear(); queue.length = 0; } };
}

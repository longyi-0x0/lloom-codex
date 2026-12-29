import { artwork, button, checkList, code, createView, element, group, heading, inputForm, replace, revisionLabel, select, text } from "./ui.mjs";

const firstError = state => state.error ? text(state.error, "error") : state.busy ? text("正在检查…", "feedback") : undefined;
const callButton = (label, action, state, attrs = {}) => button(label, action, { disabled: state.busy, ...attrs });

function run(state, render, job) {
  if (state.busy) return;
  state.busy = true;
  state.error = "";
  render();
  return Promise.resolve().then(job).catch(error => { state.error = error.message; }).finally(() => {
    state.busy = false;
    render();
  });
}

function compareViews(left, right) {
  const guard = snapshot => {
    try { return createView(snapshot); }
    catch (error) { return error.message; }
  };
  return [guard(left), guard(right)];
}

function renderComparison(pair, labels, state, render) {
  const preview = (view, compact) => typeof view === "string" ? text(view, "error") :
    artwork(view, { compact, interactive: false });
  function mode(name, label) {
    return button(label, () => { state.mode = name; render(); }, { class: (state.mode ?? "side") === name ? "active" : "" });
  }
  const controls = group(mode("side", "并排"), mode("overlay", "叠加"), mode("slider", "滑动"), mode("source", "源码"));
  if (state.mode === "source") return [controls, element("div", { class: "compare" },
    pair.map((view, index) => element("section", {}, heading(labels[index]),
      typeof view === "string" ? text(view, "error") : code(view.snapshot.source))))];
  if ((state.mode === "overlay" || state.mode === "slider") && pair.every(view => typeof view !== "string")) {
    const top = element("div", { class: "top-version" }, preview(pair[1]));
    const opacity = state.mode === "overlay";
    const range = element("input", { type: "range", min: "0", max: "100", value: String(state.ratio ?? 50),
      "aria-label": opacity ? "叠加透明度" : "对照分割位置", oninput: event => {
        state.ratio = Number(event.target.value);
        update();
      } });
    function update() {
      const ratio = state.ratio ?? 50;
      if (opacity) top.style.opacity = ratio / 100;
      else top.style.clipPath = "inset(0 " + (100 - ratio) + "% 0 0)";
    }
    update();
    return [controls, text(labels.join(" / ")), element("div", { class: "paired" }, preview(pair[0]), top), range];
  }
  return [controls, element("div", { class: "compare" }, pair.map((view, index) =>
    element("section", {}, heading(labels[index]), preview(view))))];
}

export function mountReview(root, state, host) {
  const git = state.git ??= { left: "commit", right: "working", leftRef: "HEAD", rightRef: "HEAD" };
  function render() {
    const choices = [{ id: "commit", name: "提交或分支" }, { id: "index", name: "暂存区" }, { id: "working", name: "当前工作区" }];
    const side = (name, label) => select(label, choices, git[name], value => { git[name] = value; render(); });
    const field = (key, label, fallback = "") => element("input", {
      value: git[key] ?? fallback, placeholder: label, "aria-label": label,
      oninput: event => { git[key] = event.target.value.trim() || fallback; },
    });
    replace(root, heading("Git 视觉对照"), group(side("left", "左侧版本"), side("right", "右侧版本"),
      git.left === "commit" && field("leftRef", "左侧提交或分支", "HEAD"),
      git.right === "commit" && field("rightRef", "右侧提交或分支", "HEAD"),
      field("leftFile", "左侧 .lloom 路径（可选）")),
      inputForm(".lloom 路径", "查看版本", file => run(state, render, async () => {
        git.file = file;
        const sources = [{ file: git.leftFile || file, snapshot: git.left, ref: git.leftRef }, { file, snapshot: git.right, ref: git.rightRef }];
        git.pair = await Promise.all(sources.map(input => host.call("git_version", input)));
        git.labels = sources.map(({ file, snapshot, ref }) => choices.find(item => item.id === snapshot).name +
          (snapshot === "commit" ? " · " + ref : "") + (sources[0].file !== sources[1].file ? " · " + file : ""));
      }), git.file),
      firstError(state), ...(git.pair ? renderComparison(compareViews(...git.pair), git.labels, git, render) : []));
  }
  render();
}

export function mountAcceptance(root, state, host, back) {
  const tab = (name, label) => button(label, () => { state.tab = name; render(); },
    { class: (state.tab ?? "screenshot") === name ? "active" : "" });
  function render() {
    const active = state.snapshot;
    const target = state.target ?? active?.target;
    const file = active?.file;
    const reportKey = JSON.stringify([file, active?.revision, target]);
    if (state.key !== reportKey) {
      state.key = reportKey;
      state.pixel = undefined;
      state.matrixVersion = "working";
      state.flow = undefined;
    }
    async function flowPage(page, useBaseline = false) {
      const useActive = useBaseline && page.file === file && page.target === target;
      const snapshot = useActive ? active : await host.open("canvas_file", { file: page.file, target: page.target });
      const preview = createView(snapshot, { target: page.target, width: page.width, height: page.height });
      preview.mode = "run";
      state.flow.view = preview;
      state.flow.page = page;
    }
    const rail = element("nav", { class: "rail acceptance-rail", "aria-label": "验收范围" },
      heading("验收"),
      inputForm("工作区 .lloom 路径", "加载设计", path => run(state, render, async () => {
        const snapshot = await host.open("canvas_file", { file: path });
        if (snapshot.file !== state.snapshot?.file || !snapshot.regions.some(region => region.id === state.target))
          state.target = undefined;
        state.snapshot = snapshot;
      }), file),
      active && text("版本 " + revisionLabel(active.revision)), element("h3", {}, "验收范围"),
      tab("screenshot", "截图对照"), tab("matrix", "尺寸矩阵"), tab("flow", "流程预演"),
      file && element("div", { class: "acceptance-baseline" }, element("h3", {}, "验收基准"), text(target, "path"),
        active.regions.length > 1 && select("Region", active.regions, target, value => {
          state.target = value;
          render();
        }), text(active.name ?? active.file)),
      element("div", { class: "acceptance-actions" }, element("hr"), tab("staged", "提交前检查…"), button("‹  返回 Git 对照", back)));
    function layout(main, aside) {
      replace(root, element("div", { class: "acceptance-layout" }, rail,
        element("section", { class: "acceptance-stage" + (aside ? " with-inspector" : "") }, ...main,
          aside && element("aside", { class: "inspector acceptance-inspector" }, ...aside))));
    }
    if (!file) {
      layout([element("section", { class: "empty" }, heading("打开设计以开始验收"), firstError(state))]);
      return;
    }
    const summary = text(target + " · 版本 " + revisionLabel(active.revision));
    const options = { file, target, revision: active.revision };
    if (state.tab === "flow") {
      const session = state.flow;
      if (!session) {
        layout([heading("流程预演"), summary, firstError(state),
          callButton("加载工程流程", () => run(state, render, async () => {
            const project = await host.open("project_for_file", { file });
            const pages = project.pages.filter(page => project.platforms[page.platform].flows.some(flow =>
              flow.from.surface === page.surface && flow.from.page === page.page));
            state.flow = { project, pages, results: [] };
          }), state, { class: "primary" })]);
        return;
      }
      const start = index => index !== "" && run(state, render, async () => {
        const page = session.pages[Number(index)];
        if (!page) return;
        await flowPage(page, true);
        session.start = index;
        session.results = [];
      });
      const current = session.page;
      const transitions = current ? session.project.platforms[current.platform].flows.filter(flow =>
        flow.from.page === current.page && flow.from.surface === current.surface) : [];
      function follow(flow) {
        return run(state, render, async () => {
          const next = session.project.pages.find(page =>
            page.platform === current.platform && page.surface === flow.to.surface && page.page === flow.to.page);
          if (!next) throw new Error("流程断开 · " + flow.to.page);
          await flowPage(next);
          session.results.push({ label: flow.label, page: next.page });
        });
      }
      layout([heading("流程预演"), text(session.project.name), firstError(state),
        session.pages.length ? group(select("起始页面", [{ id: "", name: "选择起始页面" }, ...session.pages.map((page, index) => ({
          id: String(index), name: [page.surface, page.page].filter(Boolean).join(" / "),
        }))], session.start ?? "", start), session.view && callButton("重新开始", () => start(session.start), state))
          : text("工程没有配置页面跳转。"),
        session.view && artwork(session.view, { update: render, fit: 0.7, output(name) {
          const transition = transitions.find(flow => flow.event === name);
          if (transition) return follow(transition);
        } }),
        session.view && group(transitions.filter(flow => !flow.event).map(flow => callButton(flow.label, () => follow(flow), state)))],
      current && [heading("运行记录"), text(current.page), element("hr"),
        !session.results.length && text("等待页面跳转"),
        element("ol", { class: "notes" }, session.results.map(result => element("li", {}, result.label + " · " + result.page)))]);
      return;
    }
    if (state.tab === "matrix" || state.tab === "staged") {
      const staged = state.tab === "staged";
      const snap = staged && state.matrixVersion === "index" ? "index" : "working";
      const matrixKey = snap + ":" + (staged ? "staged" : "matrix");
      state.reports ??= new Map();
      const cells = (active.regions.find(item => item.id === target)?.states ?? []).map(item => item.id);
      if (!cells.length) cells.push(undefined);
      const [width, height] = createView(active, { target }).dimensions;
      const cases = cells.slice(0, 12).flatMap(state => [{ state, width, height },
        ...(width && !staged ? [{ state, width: Math.max(1, width - 80), height }, { state, width: width + 80, height }] : [])]);
      const report = state.reports.get(reportKey + ":" + matrixKey);
      layout([heading(staged ? "提交前检查" : "尺寸矩阵"), summary,
        staged && select("检查来源", [{ id: "working", name: "当前文件" }, { id: "index", name: "暂存快照" }],
          state.matrixVersion, value => { state.matrixVersion = value; render(); }),
        callButton(report ? "重新检查" : "开始检查", () => run(state, render, async () => {
          const input = { ...options, cases, snapshot: snap };
          if (snap === "index") delete input.revision;
          state.reports.set(reportKey + ":" + matrixKey, await host.call("matrix", input));
        }), state, { class: "primary" }), firstError(state),
        report && text("报告版本 " + revisionLabel(report.revision)),
        element("div", { class: "matrix" }, (report?.rows ?? cases).map(row =>
          element("section", {}, element("strong", {}, row.state || "默认状态"), text(row.width && row.height ? row.width + " × " + row.height : "声明尺寸"),
            text(row.error ? "失败" : !report ? "未运行" : row.diagnostics?.length ? "警告" : "通过",
              row.error ? "error" : !report ? "muted" : row.diagnostics?.length ? "warning" : "success"),
            row.error && text(row.error, "error"), checkList(row.diagnostics ?? []))))]);
      return;
    }
    const report = state.pixel;
    const shot = (title, value) => element("section", {}, heading(title),
      element("img", { class: "evidence", alt: title, src: "data:image/png;base64," + value }));
    let preview;
    try {
      preview = artwork(createView(active, { target }),
        { interactive: false, fit: 0.7 });
    } catch (error) { preview = text(error.message, "error"); }
    layout([element("div", { class: "acceptance-evidence" },
      element("div", { class: "evidence-pair" },
        report?.expected ? shot("设计稿", report.expected) : element("section", {}, heading("设计稿"), preview),
        report?.actual ? shot("实现截图", report.actual) :
          element("section", {}, heading("实现截图"), element("div", { class: "evidence empty" }, text("未采集")))),
      summary, report?.pixels ? shot("像素差异", report.diff) : undefined)],
    [heading("截图对照"),
      text(active.name ?? active.file), element("hr"),
      !report && text("未采集", "warning"),
      inputForm("工作区 PNG 截图路径", report ? "重新对照" : "开始对照", screenshot => run(state, render, async () => {
        state.screenshot = screenshot;
        state.pixel = await host.call("verify", { ...options, screenshot });
      }), state.screenshot), firstError(state),
      report && text(report.status === "size-mismatch" ?
        "尺寸不一致 · 设计 " + report.expectedWidth + " × " + report.expectedHeight + " · 截图 " + report.actualWidth + " × " + report.actualHeight :
        report.status === "passed" ? "通过" : "存在偏差 · " + report.pixels + " 像素 · " + (report.ratio * 100).toFixed(2) + "%",
      report.status === "passed" ? "success" : "warning")]);
  }
  render();
}

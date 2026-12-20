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

function compareViews(left, right, selection, target) {
  const options = selection ? { target: selection.target, state: selection.state ?? undefined, ...selection.size } : target ? {
    target, state: left.regions.find(region => region.id === target)?.states.find(state => state.default)?.id ??
      left.regions.find(region => region.id === target)?.states[0]?.id,
  } : undefined;
  const guard = snapshot => {
    try { return createView(snapshot, options); }
    catch (error) { return error.message; }
  };
  return [guard(left), guard(right)];
}

function proposalSelection(proposal, view) {
  if (view?.snapshot.file === proposal.original.file && (!proposal.target || proposal.target === view.target)) return view;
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

export function mountReview(root, state, host, context) {
  state.git ??= { left: "commit", right: "working", leftRef: "HEAD", rightRef: "HEAD" };
  state.combine ??= new Set();
  state.history ??= [];
  async function openProposal(id) {
    const result = await host.call("review_proposal", { id });
    if (!context.proposals.some(item => item.id === result.id)) context.proposals.push(result);
    state.proposal = result;
    state.session = "proposal";
    state.confirm = false;
  }
  function selectProposal(id) {
    return run(state, render, () => openProposal(id));
  }
  function render() {
    const proposal = state.proposal;
    const info = firstError(state);
    const sections = group(button("方案", () => { state.session = "options"; render(); },
      { class: ["options", "proposal", "written", undefined].includes(state.session) ? "active" : "" }),
    button("Git 对照", () => { state.session = "git"; render(); }, { class: state.session === "git" ? "active" : "" }),
    button("历史快照", () => { state.session = "history"; render(); }, { class: state.session === "history" ? "active" : "" }));
    function layout(main, aside) {
      replace(root, element("div", { class: "review-layout" },
        element("section", { class: "review-stage" }, ...main),
        element("aside", { class: "inspector review-sidebar" }, ...aside, sections,
          button("‹  返回画布", context.canvas, { class: "panel-return" }))));
    }
    if (state.session === "written") {
      replace(root, sections, element("section", { class: "empty" }, heading("已写入 " + state.written.file),
        text("快照 " + revisionLabel(state.written.revision) + " · 当前工作区"),
        group(button("返回方案", () => { state.session = "options"; render(); }),
          button("验收本次修改", context.verify, { class: "primary" }))));
      return;
    }
    if (state.session === "history") {
      replace(root, sections, heading("历史快照"), info,
        !state.history.length && text("当前会话尚无已写入的快照。"),
        element("div", { class: "project-list" }, state.history.map(item => group(
          text(revisionLabel(item.previousRevision) + " → " + revisionLabel(item.revision) + " · " + item.file, "path"),
          callButton("核对恢复", () => run(state, render, async () => {
            const draft = await host.call("restore_snapshot", { id: item.historyId });
            await openProposal(draft.proposalId);
          }), state)))));
      return;
    }
    if (state.session === "git") {
      const choices = [{ id: "commit", name: "提交或分支" }, { id: "index", name: "暂存区" }, { id: "working", name: "当前工作区" }];
      const git = state.git;
      const side = (name, label) => select(label, choices, git[name], value => { git[name] = value; render(); });
      const field = (key, label, fallback = "") => element("input", {
        value: git[key] ?? fallback, placeholder: label, "aria-label": label,
        oninput: event => { git[key] = event.target.value.trim() || fallback; },
      });
      replace(root, sections, heading("Git 视觉对照"), group(side("left", "左侧版本"), side("right", "右侧版本"),
        git.left === "commit" && field("leftRef", "左侧提交或分支", "HEAD"),
        git.right === "commit" && field("rightRef", "右侧提交或分支", "HEAD"),
        field("leftFile", "左侧 .lloom 路径（可选）")),
      inputForm(".lloom 路径", "查看版本", file => run(state, render, async () => {
        git.file = file;
        const sources = [{ file: git.leftFile || file, snapshot: git.left, ref: git.leftRef }, { file, snapshot: git.right, ref: git.rightRef }];
        git.pair = await Promise.all(sources.map(input => host.call("git_version", input)));
        git.labels = sources.map(({ file, snapshot, ref }) => choices.find(item => item.id === snapshot).name +
          (snapshot === "commit" ? " · " + ref : "") + (sources[0].file !== sources[1].file ? " · " + file : ""));
      }), git.file ?? context.view?.snapshot.file),
      info, ...(git.pair ? renderComparison(compareViews(...git.pair,
        context.view?.snapshot.file === git.pair[1].file ? context.view : undefined), git.labels, git, render) : []));
      return;
    }
    if (state.session === "proposal" && proposal) {
      const selection = proposalSelection(proposal, context.view);
      const compared = compareViews(proposal.original, proposal.next, selection, proposal.target);
      const valid = compared.every(candidate => typeof candidate !== "string");
      const labels = ["原稿 · " + revisionLabel(proposal.original.revision), (proposal.label || "草稿") + " · " + revisionLabel(proposal.next.revision)];
      layout(renderComparison(compared, labels, state, render), [heading("审阅提案"),
        text("待确认 / 仅预览", "tag"), element("hr"), text(proposal.original.file, "path"),
        selection && text([selection.target, selection.state, selection.dimensions.join(" × ")].filter(Boolean).join(" · ")),
        element("hr"), info,
        proposal.stale && text("原稿或导入已变化。请在对话中基于当前版本生成新提案。", "error"),
        state.confirm && element("section", { class: "confirm", "aria-label": "确认写入" },
          heading("确认写入 1 个文件"), text(proposal.original.file, "path"),
          group(callButton("取消，返回对照", () => { state.confirm = false; render(); }, state),
            callButton("确认写入", () => run(state, render, async () => {
              const latest = await host.call("review_proposal", { id: proposal.id });
              if (latest.stale) {
                state.proposal = latest;
                state.confirm = false;
                return;
              }
              const result = await host.call("apply_proposal", { id: proposal.id });
              state.written = result;
              state.history.unshift(result);
              if (state.history.length > 8) state.history.pop();
              state.session = "written";
              state.combine.delete(proposal.id);
              const index = context.proposals.findIndex(item => item.id === proposal.id);
              if (index >= 0) context.proposals.splice(index, 1);
              context.written(result);
            }), state, { class: "primary" }))),
        !state.confirm && group(button("返回方案", () => { state.session = "options"; render(); }),
          callButton("核对范围", () => run(state, render, async () => {
            state.proposal = await host.call("review_proposal", { id: proposal.id });
            state.confirm = !state.proposal.stale;
          }), state, { class: "primary", disabled: state.busy || proposal.stale || !valid }))]);
      return;
    }
    const view = context.view;
    layout([element("header", { class: "panel-heading" }, heading("备选方案"),
      view && text([view.target, view.state, view.dimensions.join(" × ")].filter(Boolean).join("  /  "))),
      !context.proposals.length && element("div", { class: "empty" }, text("输入提案 ID 后可在此对照原稿。")),
      element("div", { class: "cards proposal-cards" }, context.proposals.map(item => {
        const [, view] = compareViews(item.original, item.next, proposalSelection(item, context.view), item.target);
        return element("section", { class: "proposal-card" },
          element("button", { type: "button", class: "card", onclick: () => selectProposal(item.id) },
            typeof view === "string" ? text(view, "error") : artwork(view, { compact: true, interactive: false }),
            element("strong", {}, item.label || "草稿"), text("对照原稿  →", "proposal-action")),
          element("label", {}, element("input", { type: "checkbox", checked: state.combine.has(item.id), onchange: event => {
            if (event.target.checked) state.combine.add(item.id); else state.combine.delete(item.id);
            render();
          } }), "加入组合"));
      }))], [heading("审阅范围"), view && text(view.snapshot.name ?? view.snapshot.file, "path"),
      view && text("原稿 · " + revisionLabel(view.snapshot.revision)), element("hr"),
      inputForm("提案 ID", "打开提案", selectProposal), info, element("hr"),
      state.combine.size >= 2 && callButton("组合所选方案", () => run(state, render, async () => {
        const combined = await host.call("combine_proposals", { ids: [...state.combine] });
        state.combine.clear();
        await openProposal(combined.proposalId);
      }), state, { class: "primary" })]);
  }
  render();
}

export function mountAcceptance(root, state, host, { view, written, back }) {
  const active = written?.snapshot ?? view?.snapshot;
  const selection = view?.snapshot.file === active?.file && (!written?.snapshot.target || written.snapshot.target === view.target) ? view : undefined;
  const target = selection?.target ?? active?.target ?? active?.regions[0]?.id;
  const file = active?.file;
  const reportKey = JSON.stringify([file, active?.revision, target, selection?.state, selection?.dimensions]);
  if (state.key !== reportKey) {
    state.key = reportKey;
    state.pixel = undefined;
    state.matrix = undefined;
    state.matrixVersion = "working";
    state.error = "";
    state.flow = undefined;
  }
  const tab = (name, label) => button(label, () => { state.tab = name; render(); },
    { class: (state.tab ?? "screenshot") === name ? "active" : "" });
  async function flowPage(page, useBaseline = false) {
    const useActive = useBaseline && page.file === file && page.target === target;
    const snapshot = useActive ? active : await host.open("canvas_file", { file: page.file, target: page.target });
    const preview = createView(snapshot, { target: page.target, width: page.width, height: page.height,
      ...(useActive && selection?.state && { state: selection.state }) });
    preview.mode = "run";
    state.flow.view = preview;
    state.flow.page = page;
  }
  function render() {
    const rail = element("nav", { class: "rail acceptance-rail", "aria-label": "验收范围" },
      heading("验收"), active && text((written ? "写入快照 " : "版本 ") + revisionLabel(active.revision)), element("h3", {}, "验收范围"),
      tab("screenshot", "截图对照"), tab("matrix", "尺寸矩阵"), tab("flow", "流程预演"),
      file && element("div", { class: "acceptance-baseline" }, element("h3", {}, "验收基准"), text(target, "path"),
        selection && text(selection.dimensions.join(" × ")), text(active.name ?? active.file)),
      element("div", { class: "acceptance-actions" }, element("hr"), tab("staged", "提交前检查…"), button("‹  返回审阅", back)));
    function layout(main, aside) {
      replace(root, element("div", { class: "acceptance-layout" }, rail,
        element("section", { class: "acceptance-stage" + (aside ? " with-inspector" : "") }, ...main,
          aside && element("aside", { class: "inspector acceptance-inspector" }, ...aside))));
    }
    if (!file) {
      layout([element("section", { class: "empty" }, heading("打开设计以开始验收"))]);
      return;
    }
    const summary = text(target + " · " + (written ? "写入快照 " : "版本 ") + revisionLabel(active.revision));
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
      const cells = (selection?.design.states ?? active?.regions.find(item => item.id === target)?.states ?? []).map(item => item.id);
      if (!cells.length) cells.push(undefined);
      const [width, height] = selection?.dimensions ?? [];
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
      preview = artwork(createView(active, { target, ...selection?.size, state: selection?.state ?? undefined }),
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
        state.pixel = await host.call("verify", { ...options, screenshot, ...selection?.size, state: selection?.state ?? undefined });
      }), state.screenshot), firstError(state),
      report && text(report.status === "size-mismatch" ?
        "尺寸不一致 · 设计 " + report.expectedWidth + " × " + report.expectedHeight + " · 截图 " + report.actualWidth + " × " + report.actualHeight :
        report.status === "passed" ? "通过" : "存在偏差 · " + report.pixels + " 像素 · " + (report.ratio * 100).toFixed(2) + "%",
      report.status === "passed" ? "success" : "warning")]);
  }
  render();
}

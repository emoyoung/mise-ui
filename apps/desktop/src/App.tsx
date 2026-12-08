import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  basketFailure,
  cancelBatch,
  checkOutdated,
  detectMise,
  errorText,
  installItem,
  isMiseMissing,
  isTauri,
  listRemoteVersions,
  listTools,
  loadBasket,
  planBatch,
  planInstall,
  preflightBasket,
  saveBasket,
  startBatch,
  type Basket,
  type BasketItem,
  type BatchEvent,
  type BatchPlan,
  type InstallPlan,
  type InstallResult,
  type MiseInfo,
  type OutdatedTool,
  type PreflightReport,
  type RemoteVersion,
  type Scope,
  type ToolInstall
} from "./api";
import {
  EMPTY_BASKET,
  EMPTY_BATCH,
  EMPTY_PREFLIGHT,
  METHOD_LABEL,
  PREFLIGHT_LABEL,
  PREFLIGHT_TONE,
  SCOPES,
  SCOPE_LABEL,
  addItem,
  applyBatchEvent,
  batchConfirmNote,
  batchPlanNote,
  batchResultNote,
  batchStarted,
  basketKey,
  basketSummary,
  editionGroups,
  editionLabel,
  editionSummary,
  filterTools,
  findItem,
  flattenTools,
  installOutcomeNote,
  installPlanNote,
  itemSpec,
  methodNote,
  needsEditionChoice,
  preflightIndex,
  preflightNote,
  preflightSummary,
  removeItem,
  scopeNote,
  setItemScope,
  shellSummary,
  warningHeadline,
  type BatchDone,
  type BatchState
} from "./viewModel";

type View = "overview" | "tools" | "diagnostics";

type ReadyState = { info: MiseInfo; tools: ToolInstall[]; toolsError: string | null };

type LoadState =
  | { status: "loading" }
  | { status: "browser" }
  | { status: "missing"; message: string }
  | { status: "error"; message: string }
  | ({ status: "ready" } & ReadyState);

/**
 * 清单草稿状态。`blocked` 表示草稿无法读取（多为损坏）：
 * 此时必须保留原文件并停用写入，不能静默重置（ADR-0012）。
 */
type BasketState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; path: string; basket: Basket }
  | { status: "blocked"; path: string; kind: string; message: string };

/**
 * 预检状态。分类在 Rust 侧完成（只读、离线），这里只保留结果；
 * 重新计算时保留上一份结果，避免徽标闪成占位。
 */
type PreflightState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; report: PreflightReport };

/**
 * 单项安装的界面状态。顺序固定：计划 → 确认 → 执行 → 结果。
 * 计划由 Rust 生成（只读），确认后才允许执行；「需确认」的项由核心层再兜一次底。
 */
type InstallPanel =
  | { status: "planning"; key: string }
  | { status: "confirm"; key: string; plan: InstallPlan }
  | { status: "running"; key: string; plan: InstallPlan }
  | { status: "done"; key: string; plan: InstallPlan; result: InstallResult }
  | { status: "error"; key: string; message: string; plan: InstallPlan | null };

const VIEW_META: Record<View, { label: string; title: string; lead: string; badge: string }> = {
  overview: {
    label: "概览",
    title: "本机 mise",
    lead: "先确认 mise 在哪、什么版本、怎么装的；单项安装可在安装清单里先看计划再执行，批量与日志属 M2-05。",
    badge: "只读"
  },
  tools: {
    label: "工具",
    title: "已安装工具",
    lead: "来自 mise ls --json 的真实清单。「加入清单」只把选择写进本机草稿，不执行安装。",
    badge: "只读 mise"
  },
  diagnostics: {
    label: "诊断",
    title: "诊断与环境",
    lead: "安装方式、shell 集成与配置来源都只做解释；不修改 profile，不执行更新。",
    badge: "只读"
  }
};

export default function App() {
  const [view, setView] = useState<View>("overview");
  const [state, setState] = useState<LoadState>({ status: "loading" });

  const [basket, setBasket] = useState<BasketState>({ status: "idle" });
  const [basketOpen, setBasketOpen] = useState(false);
  const [basketNotice, setBasketNotice] = useState<string | null>(null);
  const [basketSaving, setBasketSaving] = useState(false);
  const [preflight, setPreflight] = useState<PreflightState>({ status: "idle" });
  const [install, setInstall] = useState<InstallPanel | null>(null);
  const [batch, setBatch] = useState<BatchState>(EMPTY_BATCH);
  // 保存串行化：连续点击时按点击顺序落盘，磁盘最终状态与最后一次选择一致。
  const saveChain = useRef<Promise<void>>(Promise.resolve());

  const load = useCallback(async () => {
    if (!isTauri()) {
      setState({ status: "browser" });
      return;
    }
    setState({ status: "loading" });
    try {
      const info = await detectMise();
      let tools: ToolInstall[] = [];
      let toolsError: string | null = null;
      try {
        tools = await listTools();
      } catch (error) {
        toolsError = errorText(error);
      }
      setState({ status: "ready", info, tools, toolsError });
    } catch (error) {
      if (isMiseMissing(error)) {
        setState({ status: "missing", message: errorText(error) });
      } else {
        setState({ status: "error", message: errorText(error) });
      }
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const readBasket = useCallback(async () => {
    if (!isTauri()) {
      setBasket({ status: "idle" });
      return;
    }
    setBasket({ status: "loading" });
    try {
      const draft = await loadBasket();
      setBasket({ status: "ready", path: draft.path, basket: draft.basket });
      setBasketNotice(null);
    } catch (error) {
      const failure = basketFailure(error);
      setBasket({
        status: "blocked",
        path: failure?.path ?? "",
        kind: failure?.kind ?? "error",
        message: failure?.message ?? errorText(error)
      });
    }
  }, []);

  useEffect(() => {
    void readBasket();
  }, [readBasket]);

  // 预检：清单或 `mise ls` 快照变化后重新计算。命令只接收已有快照，
  // 不调用任何 mise 子命令，因此不会联网也不会写配置（ADR-0017）。
  useEffect(() => {
    if (state.status !== "ready" || basket.status !== "ready") {
      setPreflight({ status: "idle" });
      return;
    }
    if (basket.basket.items.length === 0) {
      setPreflight({ status: "ready", report: EMPTY_PREFLIGHT });
      return;
    }

    let cancelled = false;
    setPreflight((current) => (current.status === "ready" ? current : { status: "loading" }));
    preflightBasket(basket.basket, state.tools)
      .then((report) => {
        if (!cancelled) setPreflight({ status: "ready", report });
      })
      .catch((error) => {
        if (!cancelled) setPreflight({ status: "error", message: errorText(error) });
      });

    return () => {
      cancelled = true;
    };
  }, [basket, state]);

  useEffect(() => {
    if (!basketOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setBasketOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [basketOpen]);

  /** 生成计划（只读）：把命令、范围与目标配置文件先摆给用户看。 */
  const startInstall = useCallback(async (item: BasketItem) => {
    const key = basketKey(item);
    setInstall({ status: "planning", key });
    try {
      const plan = await planInstall(item);
      setInstall({ status: "confirm", key, plan });
    } catch (error) {
      setInstall({ status: "error", key, message: errorText(error), plan: null });
    }
  }, []);

  /** 确认后才真正写入；成功后立即重读快照，让徽标从「新装/升级」变成「复用」。 */
  const confirmInstall = useCallback(
    async (plan: InstallPlan, key: string) => {
      setInstall({ status: "running", key, plan });
      const item: BasketItem = {
        tool: plan.tool,
        version: plan.version,
        edition: plan.edition,
        scope: plan.scope,
        sources: []
      };
      try {
        const result = await installItem(item, true);
        setInstall({ status: "done", key, plan: result.plan, result });
        void load();
      } catch (error) {
        setInstall({ status: "error", key, message: errorText(error), plan });
      }
    },
    [load]
  );

  // 批量安装：命令只负责启动，进度与日志通过 Tauri 事件推回（ADR-0019）。
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let stop: (() => void) | null = null;
    listen<BatchEvent>("install://batch", (event) => {
      setBatch((current) => applyBatchEvent(current, event.payload));
    })
      .then((unlisten) => {
        if (disposed) unlisten();
        else stop = unlisten;
      })
      .catch(() => {
        // 浏览器预览没有事件通道，不影响其余功能。
      });
    return () => {
      disposed = true;
      stop?.();
    };
  }, []);

  // 批次结束（含取消）后重读快照：成功项应变成「复用」，取消项保持原状。
  useEffect(() => {
    if (batch.status === "done") void load();
  }, [batch.status, load]);

  const startBatchPlan = useCallback(async () => {
    if (basket.status !== "ready" || basket.basket.items.length === 0) return;
    setBatch({ status: "planning" });
    try {
      const plan = await planBatch(basket.basket.items);
      setBatch({ status: "confirm", plan });
    } catch (error) {
      setBatch({ status: "error", message: errorText(error) });
    }
  }, [basket]);

  const launchBatch = useCallback(async (plan: BatchPlan) => {
    const items: BasketItem[] = plan.plans.map((entry) => ({
      tool: entry.tool,
      version: entry.version,
      edition: entry.edition,
      scope: entry.scope,
      sources: []
    }));
    setBatch(batchStarted(plan));
    try {
      await startBatch(items, true);
    } catch (error) {
      setBatch({ status: "error", message: errorText(error) });
    }
  }, []);

  const cancelRunningBatch = useCallback(async () => {
    setBatch((current) =>
      current.status === "running" ? { ...current, cancelRequested: true } : current
    );
    try {
      await cancelBatch();
    } catch {
      // 批次可能刚好自己结束；状态由最后的 done 事件决定。
    }
  }, []);

  /** 失败项重试：重新出计划再确认，不直接复用旧计划。 */
  const retryFailedBatch = useCallback(async (result: BatchDone) => {
    if (result.failedPlans.length === 0) return;
    setBatch({ status: "planning" });
    try {
      const items: BasketItem[] = result.failedPlans.map((entry) => ({
        tool: entry.tool,
        version: entry.version,
        edition: entry.edition,
        scope: entry.scope,
        sources: []
      }));
      const plan = await planBatch(items);
      setBatch({ status: "confirm", plan });
    } catch (error) {
      setBatch({ status: "error", message: errorText(error) });
    }
  }, []);

  const commitBasket = useCallback((next: Basket) => {
    // 先做本地推演给出即时反馈，落盘结果以 Rust 归一后的草稿为准。
    setBasket((current) => (current.status === "ready" ? { ...current, basket: next } : current));
    setBasketSaving(true);
    const run = saveChain.current.then(async () => {
      try {
        const draft = await saveBasket(next);
        setBasket({ status: "ready", path: draft.path, basket: draft.basket });
        setBasketNotice(null);
      } catch (error) {
        setBasketNotice(`保存清单草稿失败：${errorText(error)}`);
        // 落盘失败后以磁盘为准重新读取，避免界面与草稿出现两套事实。
        try {
          const draft = await loadBasket();
          setBasket({ status: "ready", path: draft.path, basket: draft.basket });
        } catch (reloadError) {
          const failure = basketFailure(reloadError);
          setBasket({
            status: "blocked",
            path: failure?.path ?? "",
            kind: failure?.kind ?? "error",
            message: failure?.message ?? errorText(reloadError)
          });
        }
      } finally {
        setBasketSaving(false);
      }
    });
    saveChain.current = run;
  }, []);

  const addToBasket = useCallback(
    (item: BasketItem) => {
      if (basket.status !== "ready") return;
      commitBasket(addItem(basket.basket, item));
    },
    [basket, commitBasket]
  );

  const removeFromBasket = useCallback(
    (key: string) => {
      if (basket.status !== "ready") return;
      commitBasket(removeItem(basket.basket, key));
    },
    [basket, commitBasket]
  );

  const changeScope = useCallback(
    (key: string, scope: Scope) => {
      if (basket.status !== "ready") return;
      commitBasket(setItemScope(basket.basket, key, scope));
    },
    [basket, commitBasket]
  );

  const meta = VIEW_META[view];
  const basketCount = basket.status === "ready" ? basket.basket.items.length : null;
  const basketLabel =
    basket.status === "blocked"
      ? "安装清单 · 需处理"
      : basketCount === null
        ? "安装清单"
        : `安装清单 · ${basketCount}`;

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">&gt;_</span>
          <span>mise ui</span>
          <span className="unofficial">unofficial</span>
        </div>
        <div className="nav-label">工作台</div>
        <nav className="nav">
          {(["overview", "tools", "diagnostics"] as const).map((item) => (
            <button
              key={item}
              className={`nav-item${view === item ? " active" : ""}`}
              onClick={() => setView(item)}
            >
              {VIEW_META[item].label}
              {item === "tools" && state.status === "ready" ? ` · ${state.tools.length}` : ""}
            </button>
          ))}
          <button className="nav-item" disabled>推荐组合 · M3</button>
          <button className="nav-item" disabled>项目 · M5</button>
        </nav>
        <div className="sidebar-foot">
          <div className="readonly-pill">M2 · 单项安装</div>
          <p>写入配置前一定先展示计划；批量安装、升级与日志尚未接入。</p>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="crumb">工作台 <span>/</span> {meta.label}</div>
          <div className="topbar-actions">
            <span className="phase">M2 单项安装</span>
            <button className="btn" data-basket-open onClick={() => setBasketOpen(true)}>
              {basketLabel}
            </button>
            <button className="btn ghost" onClick={() => void load()}>重新检测</button>
          </div>
        </header>

        <div className="content">
          <div className="page-head">
            <div>
              <h1>{meta.title}</h1>
              <p>{meta.lead}</p>
            </div>
            <span className="status-pill">{meta.badge}</span>
          </div>

          {state.status === "loading" && <LoadingCard />}
          {state.status === "browser" && <BrowserCard />}
          {state.status === "missing" && <MissingCard message={state.message} />}
          {state.status === "error" && <ErrorCard message={state.message} onRetry={() => void load()} />}
          {state.status === "ready" && view === "overview" && (
            <OverviewPage state={state} onOpenTools={() => setView("tools")} onOpenDiagnostics={() => setView("diagnostics")} />
          )}
          {state.status === "ready" && view === "tools" && (
            <ToolsPage
              state={state}
              basket={basket.status === "ready" ? basket.basket : EMPTY_BASKET}
              basketWritable={basket.status === "ready"}
              onAdd={addToBasket}
              onOpenBasket={() => setBasketOpen(true)}
            />
          )}
          {state.status === "ready" && view === "diagnostics" && <DiagnosticsPage state={state} />}
        </div>
      </main>

      <BasketDrawer
        state={basket}
        preflight={preflight}
        install={install}
        batch={batch}
        canInstall={state.status === "ready" && basket.status === "ready"}
        open={basketOpen}
        configDir={state.status === "ready" ? state.info.configDir : null}
        notice={basketNotice}
        saving={basketSaving}
        onClose={() => setBasketOpen(false)}
        onRetry={() => void readBasket()}
        onRemove={removeFromBasket}
        onScope={changeScope}
        onPlanInstall={(item) => void startInstall(item)}
        onConfirmInstall={(plan, key) => void confirmInstall(plan, key)}
        onCancelInstall={() => setInstall(null)}
        onStartBatch={() => void startBatchPlan()}
        onConfirmBatch={(plan) => void launchBatch(plan)}
        onCancelBatch={() => void cancelRunningBatch()}
        onRetryFailed={(result) => void retryFailedBatch(result)}
        onCloseBatch={() => setBatch(EMPTY_BATCH)}
        onBrowseTools={() => {
          setBasketOpen(false);
          setView("tools");
        }}
      />
    </div>
  );
}

function LoadingCard() {
  return (
    <section className="card centered">
      <span className="spinner" />
      <b>正在读取 mise…</b>
      <p>执行只读命令：版本、doctor --json 与 ls --json。</p>
    </section>
  );
}

function BrowserCard() {
  return (
    <section className="card centered">
      <span className="card-kicker">浏览器预览</span>
      <h2>需要桌面壳才能检测本机</h2>
      <p>这里不提供假数据。请使用 Tauri 启动，检测与工具列表来自真实 mise CLI。</p>
      <code>pnpm tauri dev</code>
      <p className="muted">桌面壳需要 Rust 与 Tauri 前置；本项目通过 mise 管理 Rust 工具链。</p>
    </section>
  );
}

function MissingCard({ message }: { message: string }) {
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <span className="card-kicker">未检测到 mise</span>
          <h2>先安装 mise，再管理工具</h2>
        </div>
        <span className="pill amber">需要安装</span>
      </div>
      <p className="muted">{message}</p>
      <p>Windows 推荐使用 WinGet。确认后会调用系统包管理器；当前阶段不自动执行。</p>
      <div className="command">
        <code>winget install --id jdx.mise -e</code>
      </div>
      <p className="muted">M4 会把这条命令接入一键安装，并在执行前展示权限与影响范围。</p>
    </section>
  );
}

function ErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <span className="card-kicker">检测失败</span>
          <h2>无法读取 mise</h2>
        </div>
        <span className="pill red">错误</span>
      </div>
      <p className="error-text">{message}</p>
      <button className="btn primary" onClick={onRetry}>重试</button>
    </section>
  );
}

function OverviewPage({
  state,
  onOpenTools,
  onOpenDiagnostics
}: {
  state: ReadyState;
  onOpenTools: () => void;
  onOpenDiagnostics: () => void;
}) {
  const { info, tools, toolsError } = state;
  const installedCount = tools.reduce((sum, tool) => sum + tool.versions.filter((version) => version.installed).length, 0);
  const activeCount = tools.reduce((sum, tool) => sum + tool.versions.filter((version) => version.active).length, 0);

  return (
    <>
      <section className="stats">
        <article className="stat">
          <span>mise 版本</span>
          <b>{info.version.split(/\s+/)[0] || info.version}</b>
          <small>{info.platform ?? "平台未知"}</small>
        </article>
        <article className="stat">
          <span>安装方式</span>
          <b>{METHOD_LABEL[info.installMethod]}</b>
          <small>{info.selfUpdateAvailable ? "允许自更新" : "自更新不可用"}</small>
        </article>
        <article className="stat">
          <span>Shell 集成</span>
          <b>{shellSummary(info.activated, info.shimsOnPath)}</b>
          <small>{info.shimsOnPath ? "shims 在 PATH" : "shims 不在 PATH"}</small>
        </article>
        <article className="stat">
          <span>工具</span>
          <b>{tools.length} <em>个工具</em></b>
          <small>{installedCount} 个版本 · {activeCount} 个激活</small>
        </article>
      </section>

      {info.warnings.length > 0 && (
        <section className="card">
          <div className="card-head">
            <div>
              <span className="card-kicker">mise doctor</span>
              <h2>诊断告警</h2>
            </div>
            <button className="btn" onClick={onOpenDiagnostics}>查看完整诊断</button>
          </div>
          <ul className="notes">
            {info.warnings.map((warning) => (
              <li key={warning}>
                {warningHeadline(warning)}
                <span className="muted">（共 {warning.split("\n").length} 行，见诊断页）</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card method-card">
        <div className="card-head">
          <div>
            <span className="card-kicker">升级策略</span>
            <h2>{METHOD_LABEL[info.installMethod]}</h2>
          </div>
          <span className="pill accent">只读</span>
        </div>
        <p>{methodNote(info.installMethod, info.selfUpdateAvailable)}</p>
        <dl className="kv">
          <div><dt>可执行文件</dt><dd title={info.binaryPath}>{info.binaryPath}</dd></div>
          <div><dt>数据目录</dt><dd title={info.dataDir ?? ""}>{info.dataDir ?? "未报告"}</dd></div>
          <div><dt>配置目录</dt><dd title={info.configDir ?? ""}>{info.configDir ?? "未报告"}</dd></div>
          <div><dt>配置文件</dt><dd title={info.configFiles.join(" · ")}>{info.configFiles.length ? info.configFiles.join(" · ") : "未报告"}</dd></div>
        </dl>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <span className="card-kicker">mise ls --json</span>
            <h2>工具摘要</h2>
          </div>
          <button className="btn" onClick={onOpenTools}>查看全部</button>
        </div>
        {toolsError && <p className="warning">工具列表读取失败：{toolsError}</p>}
        {!toolsError && tools.length === 0 && <p className="muted">mise 没有返回任何工具。</p>}
        {tools.length > 0 && (
          <ul className="notes">
            {tools.slice(0, 6).map((tool) => (
              <li key={tool.name}>
                <span className="mono strong">{tool.name}</span>
                <span className="muted">{tool.versions.map((version) => version.version).join(" · ")}</span>
              </li>
            ))}
            {tools.length > 6 && <li className="muted">另有 {tools.length - 6} 个工具，见工具页。</li>}
          </ul>
        )}
      </section>
    </>
  );
}

function ToolsPage({
  state,
  basket,
  basketWritable,
  onAdd,
  onOpenBasket
}: {
  state: ReadyState;
  basket: Basket;
  basketWritable: boolean;
  onAdd: (item: BasketItem) => void;
  onOpenBasket: () => void;
}) {
  const [query, setQuery] = useState("");
  const [detailTool, setDetailTool] = useState<string | null>(null);
  const { tools, toolsError } = state;

  const rows = useMemo(() => flattenTools(tools), [tools]);
  const filtered = useMemo(() => filterTools(rows, query), [rows, query]);

  const missingPath = rows.filter((row) => !row.version.installPath).length;
  const detail = detailTool ? tools.find((tool) => tool.name === detailTool) ?? null : null;

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <span className="card-kicker">mise ls --json</span>
          <h2>{rows.length} 个版本 / {tools.length} 个工具</h2>
        </div>
        <input
          className="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="过滤工具、版本或来源路径"
          aria-label="过滤工具"
        />
      </div>

      {toolsError && <p className="warning">工具列表读取失败：{toolsError}</p>}
      {!toolsError && rows.length === 0 && <p className="muted">mise 没有返回任何工具。</p>}
      {rows.length > 0 && filtered.length === 0 && <p className="muted">没有匹配 “{query}” 的工具。</p>}
      {!basketWritable && (
        <p className="warning note-line">
          清单草稿当前不可写（读取失败或仍在加载），「加入清单」已停用；请先在安装清单里处理。
        </p>
      )}

      {filtered.length > 0 && (
        <div className="table-wrap">
          <table className="tools-table">
            <thead>
              <tr>
                <th>工具</th>
                <th>版本</th>
                <th>配置请求</th>
                <th>安装路径</th>
                <th>来源</th>
                <th>状态</th>
                <th>清单</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => {
                const inBasket = Boolean(
                  findItem(basket, {
                    tool: row.tool,
                    version: row.version.version,
                    edition: row.version.edition
                  })
                );
                return (
                  <tr key={`${row.tool}-${row.version.version}`}>
                    <td>
                      <button
                        className="btn sm ghost tool-open"
                        data-tool-open={row.tool}
                        title={`查看 ${row.tool} 的可安装版本`}
                        onClick={() => setDetailTool(row.tool)}
                      >
                        <span className="mono strong">{row.tool}</span>
                      </button>
                    </td>
                    <td className="mono">{row.version.version}</td>
                    <td className="mono muted">{row.version.requestedVersion ?? "—"}</td>
                    <td className="mono path">{row.version.installPath ?? "—"}</td>
                    <td className="mono muted path" title={row.version.source?.path}>
                      {row.version.source ? row.version.source.type : "—"}
                    </td>
                    <td>
                      <span className={`pill ${row.version.active ? "green" : row.version.installed ? "out" : "amber"}`}>
                        {row.version.active ? "激活" : row.version.installed ? "已安装" : "未安装"}
                      </span>
                    </td>
                    <td className="basket-cell">
                      {inBasket ? (
                        <button className="btn sm ghost" data-basket-open onClick={onOpenBasket}>已在清单</button>
                      ) : (
                        <button
                          className="btn sm"
                          data-basket-add={`${row.tool}@${row.version.version}`}
                          disabled={!basketWritable}
                          onClick={() =>
                            onAdd({
                              tool: row.tool,
                              version: row.version.version,
                              edition: row.version.edition,
                              scope: "global",
                              sources: ["tools"]
                            })
                          }
                        >
                          加入清单
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {missingPath > 0 && (
        <p className="warning note-line">
          有 {missingPath} 个版本没有安装路径：可能未安装，或 mise 未报告该字段。
        </p>
      )}
      <p className="muted note-line">
        加入清单只记录「工具 + 版本 + 发行版 + 范围」，不执行安装；点工具名可查看可安装版本并把指定版本加入清单。
      </p>

      {detail && (
        <ToolDetailDrawer
          key={detail.name}
          tool={detail}
          basket={basket}
          writable={basketWritable}
          onAdd={onAdd}
          onClose={() => setDetailTool(null)}
        />
      )}
    </section>
  );
}

const REMOTE_ROW_LIMIT = 40;
/** 下拉框里「默认发行版」选项的值：`<option value="">` 已被「请选择」占用。 */
const DEFAULT_EDITION_KEY = "__default__";

type RemoteState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; versions: RemoteVersion[] };

/**
 * 工具详情：已安装版本 + 按需加载的可安装版本。
 *
 * 发行版不在 mise 的 JSON 里，由版本前缀派生（ADR-0016）。是否给下拉框由
 * 「实际存在几个发行版」决定：只有一个时按默认处理；多个时**必须让用户明确选择**，
 * 不允许静默替他挑一个实现——装成 PyPy 还是 CPython 是用户的决定，不是产品的默认。
 */
function ToolDetailDrawer({
  tool,
  basket,
  writable,
  onAdd,
  onClose
}: {
  tool: ToolInstall;
  basket: Basket;
  writable: boolean;
  onAdd: (item: BasketItem) => void;
  onClose: () => void;
}) {
  const [remote, setRemote] = useState<RemoteState>({ status: "idle" });
  // undefined = 还没选；null = 默认发行版（无前缀）。
  const [edition, setEdition] = useState<string | null | undefined>(undefined);

  const load = useCallback(async () => {
    setRemote({ status: "loading" });
    try {
      const versions = await listRemoteVersions(tool.name);
      setRemote({ status: "ready", versions });
    } catch (error) {
      setRemote({ status: "error", message: errorText(error) });
    }
  }, [tool.name]);

  const groups = remote.status === "ready" ? editionGroups(remote.versions) : [];
  const choiceNeeded = needsEditionChoice(groups);
  const activeEdition = choiceNeeded ? edition : (groups[0]?.edition ?? null);
  const activeGroup = groups.find((group) => group.edition === (activeEdition ?? null)) ?? null;
  const blocked = choiceNeeded && edition === undefined;
  const rows = activeGroup ? activeGroup.versions.slice(0, REMOTE_ROW_LIMIT) : [];
  const total = activeGroup ? activeGroup.versions.length : 0;

  return (
    <div
      className="overlay side"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="toolTitle">
        <div className="drawer-head">
          <div>
            <div className="drawer-title" id="toolTitle">
              <span className="mono">{tool.name}</span>
            </div>
            <div className="drawer-sub">
              {tool.versions.length} 个已安装版本；可安装版本按需请求，不自动访问远端。
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭工具详情">×</button>
        </div>

        <div className="drawer-body">
          <section className="detail-section">
            <div className="detail-head">
              <h3>已安装</h3>
              <span className="muted">来自 mise ls --json</span>
            </div>
            <ul className="version-list">
              {tool.versions.map((version) => {
                const spec = { tool: tool.name, version: version.version, edition: version.edition };
                const inBasket = Boolean(findItem(basket, spec));
                return (
                  <li className="version-row" key={version.version}>
                    <div className="version-main">
                      <span className="mono strong">{version.version}</span>
                      {version.edition && <span className="pill">{editionLabel(version.edition)}</span>}
                      <span className="muted">
                        {version.active ? "激活" : version.installed ? "已安装" : "未安装"}
                      </span>
                    </div>
                    {inBasket ? (
                      <span className="muted">已在清单</span>
                    ) : (
                      <button
                        className="btn sm"
                        data-basket-add={`${tool.name}@${version.version}`}
                        disabled={!writable}
                        onClick={() => onAdd({ ...spec, scope: "global", sources: ["tools"] })}
                      >
                        加入清单
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="detail-section">
            <div className="detail-head">
              <h3>可安装版本</h3>
              {remote.status === "ready" && <span className="muted">{remote.versions.length} 个版本</span>}
            </div>

            {remote.status === "idle" && (
              <>
                <p className="muted note-line">
                  读取 mise 的远端版本列表会访问外网，所以不自动请求；加载后才知道这个工具到底有几个发行版。
                </p>
                <button className="btn" data-load-remote onClick={() => void load()}>
                  加载可安装版本
                </button>
              </>
            )}

            {remote.status === "loading" && <p className="muted">正在读取可安装版本…</p>}

            {remote.status === "error" && (
              <>
                <p className="error-text">{remote.message}</p>
                <button className="btn" onClick={() => void load()}>重试</button>
              </>
            )}

            {remote.status === "ready" && (
              <>
                <p className="muted note-line" data-edition-summary>
                  {editionSummary(groups)}
                </p>

                {choiceNeeded && (
                  <label className="field">
                    <span className="field-label">发行版</span>
                    <select
                      className="input"
                      data-edition-select
                      value={edition === undefined ? "" : (edition ?? DEFAULT_EDITION_KEY)}
                      onChange={(event) => {
                        const value = event.target.value;
                        setEdition(value === "" ? undefined : value === DEFAULT_EDITION_KEY ? null : value);
                      }}
                    >
                      <option value="">请选择发行版</option>
                      {groups.map((group) => (
                        <option key={group.label} value={group.edition ?? DEFAULT_EDITION_KEY}>
                          {group.label}（{group.versions.length} 个版本）
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {blocked ? (
                  <p className="warning note-line">
                    同名工具下有多个实现；先选发行版，才能确定要装哪一个。
                  </p>
                ) : null}

                {!blocked && (
                  <>
                    <ul className="version-list" data-remote-list>
                      {rows.map((entry) => {
                        const spec = { tool: tool.name, version: entry.version, edition: activeEdition ?? null };
                        const inBasket = Boolean(findItem(basket, spec));
                        return (
                          <li className="version-row" key={entry.version}>
                            <div className="version-main">
                              <span className="mono">{entry.version}</span>
                              {entry.createdAt && <span className="muted">{entry.createdAt.slice(0, 10)}</span>}
                            </div>
                            {inBasket ? (
                              <span className="muted">已在清单</span>
                            ) : (
                              <button
                                className="btn sm"
                                data-basket-add={`${tool.name}@${entry.version}`}
                                disabled={!writable}
                                onClick={() => onAdd({ ...spec, scope: "global", sources: ["tools"] })}
                              >
                                加入清单
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    {total > rows.length && (
                      <p className="muted note-line">
                        共 {total} 个版本，只显示最新 {rows.length} 个；换成其他发行版可看到对应的版本。
                      </p>
                    )}
                  </>
                )}
              </>
            )}
          </section>
        </div>

        <div className="drawer-foot">
          <span className="muted">加入清单只记录选择；清单里的复用 / 新装 / 升级由预检算出，安装要再点一次并确认计划。</span>
        </div>
      </aside>
    </div>
  );
}

function BasketDrawer({
  state,
  preflight,
  install,
  batch,
  canInstall,
  open,
  configDir,
  notice,
  saving,
  onClose,
  onRetry,
  onRemove,
  onScope,
  onPlanInstall,
  onConfirmInstall,
  onCancelInstall,
  onStartBatch,
  onConfirmBatch,
  onCancelBatch,
  onRetryFailed,
  onCloseBatch,
  onBrowseTools
}: {
  state: BasketState;
  preflight: PreflightState;
  install: InstallPanel | null;
  batch: BatchState;
  canInstall: boolean;
  open: boolean;
  configDir: string | null;
  notice: string | null;
  saving: boolean;
  onClose: () => void;
  onRetry: () => void;
  onRemove: (key: string) => void;
  onScope: (key: string, scope: Scope) => void;
  onPlanInstall: (item: BasketItem) => void;
  onConfirmInstall: (plan: InstallPlan, key: string) => void;
  onCancelInstall: () => void;
  onStartBatch: () => void;
  onConfirmBatch: (plan: BatchPlan) => void;
  onCancelBatch: () => void;
  onRetryFailed: (result: BatchDone) => void;
  onCloseBatch: () => void;
  onBrowseTools: () => void;
}) {
  if (!open) return null;

  // 批次进行中时抽屉只显示批次：执行期间不允许改清单，避免「看到的项」和「正在跑的项」不一致。
  if (batch.status !== "idle") {
    return (
      <div
        className="overlay side"
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <aside
          className="drawer basket-drawer"
          role="dialog"
          aria-modal="true"
          aria-labelledby="batchTitle"
        >
          <div className="drawer-head">
            <div>
              <div className="drawer-title" id="batchTitle">统一安装</div>
              <div className="drawer-sub">
                {batch.status === "running"
                  ? `第 ${Math.min(batch.index + 1, batch.total)} / ${batch.total} 项`
                  : "串行执行，逐项输出；随时可以取消"}
              </div>
            </div>
            <button className="icon-btn" onClick={onClose} aria-label="关闭安装清单">×</button>
          </div>

          <div className="drawer-body">
            <BatchPanelView
              batch={batch}
              onConfirm={onConfirmBatch}
              onCancel={onCancelBatch}
              onRetryFailed={onRetryFailed}
              onClose={onCloseBatch}
            />
          </div>

          <div className="drawer-foot basket-foot">
            <span className="basket-summary">
              {batch.status === "running"
                ? "取消会终止整棵进程树；已完成的项保留，未执行项不会被标记为失败。"
                : "批量执行复用单项安装的计划与预检，不另造一套规则。"}
            </span>
            <button className="btn" onClick={onCloseBatch} disabled={batch.status === "running"}>
              返回清单
            </button>
          </div>
        </aside>
      </div>
    );
  }

  const report = preflight.status === "ready" ? preflight.report : EMPTY_PREFLIGHT;
  const byKey = preflightIndex(report);
  const hasItems = state.status === "ready" && state.basket.items.length > 0;

  return (
    <div
      className="overlay side"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside className="drawer basket-drawer" role="dialog" aria-modal="true" aria-labelledby="basketTitle">
        <div className="drawer-head">
          <div>
            <div className="drawer-title" id="basketTitle">安装清单</div>
            <div className="drawer-sub">
              {state.status === "ready" ? basketSummary(state.basket) : "所有选择都集中在这里，统一安装"}
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭安装清单">×</button>
        </div>

        <div className="drawer-body">
          {notice && <p className="error-text">{notice}</p>}

          {state.status === "idle" && <p className="muted">浏览器预览下不提供清单草稿。</p>}
          {state.status === "loading" && <p className="muted">正在读取清单草稿…</p>}

          {state.status === "blocked" && (
            <section className="card">
              <div className="card-head">
                <div>
                  <span className="card-kicker">草稿无法读取</span>
                  <h2>{state.kind === "corrupt" ? "清单草稿已损坏" : "读取清单草稿失败"}</h2>
                </div>
                <span className="pill red">已停用写入</span>
              </div>
              <p className="error-text">{state.message}</p>
              {state.path && (
                <p className="muted note-line">
                  文件位置：<span className="mono">{state.path}</span>
                </p>
              )}
              <p className="muted note-line">
                原文件未被修改。为避免覆盖你的选择，写入已停用；请先备份或修复该文件，再重新读取。
              </p>
              <button className="btn" onClick={onRetry}>重新读取</button>
            </section>
          )}

          {state.status === "ready" && state.basket.items.length === 0 && (
            <div className="basket-empty">
              <b>安装清单还是空的</b>
              <p>在工具页点「加入清单」；这里只保存选择，不会立刻安装。</p>
              <button className="btn" onClick={onBrowseTools}>去工具页挑选</button>
            </div>
          )}

          {hasItems && preflight.status === "ready" && (
            <p className="basket-preflight-summary" data-preflight-summary>
              {preflightSummary(report)}
            </p>
          )}
          {hasItems && preflight.status === "error" && (
            <p className="error-text">预检失败：{preflight.message}</p>
          )}
          {hasItems && preflight.status === "loading" && (
            <p className="muted note-line">正在计算预检…</p>
          )}
          {hasItems && preflight.status === "idle" && (
            <p className="muted note-line">工具列表不可用（mise 读取失败），暂时无法预检。</p>
          )}

          {hasItems && state.status === "ready" && (
            <div className="basket-list">
              {state.basket.items.map((item) => {
                const key = basketKey(item);
                const spec = itemSpec(item);
                const pre = byKey.get(key);
                return (
                  <div className="basket-item" key={key} data-basket-item={key} data-basket-spec={spec}>
                    <div className="basket-item-main">
                      <div className="basket-item-name mono">{spec}</div>
                      <div className="basket-item-meta">来源：{item.sources.length ? item.sources.join(" · ") : "—"}</div>
                      <div className="seg basket-scope" role="group" aria-label={`${spec} 安装范围`}>
                        {SCOPES.map((scope) => (
                          <button
                            key={scope}
                            className={item.scope === scope ? "on" : ""}
                            data-basket-scope={scope}
                            aria-pressed={item.scope === scope}
                            onClick={() => onScope(key, scope)}
                          >
                            {SCOPE_LABEL[scope]}
                          </button>
                        ))}
                      </div>
                      <p className="basket-note">{scopeNote(item.scope, configDir)}</p>
                      {pre && (
                        <div className="basket-preflight" data-basket-preflight={pre.kind}>
                          <div className="basket-preflight-head">
                            <span className={`pill ${PREFLIGHT_TONE[pre.kind]}`}>{PREFLIGHT_LABEL[pre.kind]}</span>
                            <code className="basket-command">{pre.command}</code>
                          </div>
                          <p className="basket-preflight-note">{preflightNote(pre)}</p>
                        </div>
                      )}
                      {install && install.key === key ? (
                        <InstallPanelView
                          panel={install}
                          onConfirm={onConfirmInstall}
                          onCancel={onCancelInstall}
                        />
                      ) : (
                        <div className="basket-item-actions">
                          <button
                            className="btn sm primary"
                            data-basket-install={key}
                            disabled={!canInstall}
                            onClick={() => onPlanInstall(item)}
                          >
                            安装这一项
                          </button>
                          <span className="muted">先看计划，确认后才写入</span>
                        </div>
                      )}
                    </div>
                    <button
                      className="icon-btn basket-remove"
                      data-basket-remove={key}
                      aria-label={`从清单移除 ${spec}`}
                      onClick={() => onRemove(key)}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
              <p className="muted note-line">
                预检依据应用启动或上次「重新检测」时的 mise ls 快照，只计算不执行；安装需要单独确认计划。
              </p>
            </div>
          )}

          {state.status === "ready" && (
            <p className="muted note-line basket-path">
              草稿保存在 <span className="mono">{state.path}</span>（仅本机，不上传）。
            </p>
          )}
        </div>

        <div className="drawer-foot basket-foot">
          <span className="basket-summary">
            {saving
              ? "正在保存草稿…"
              : "统一安装会先出计划再执行；执行中可取消，取消不算失败。"}
          </span>
          <button
            className="btn primary"
            data-batch-start
            disabled={!hasItems || !canInstall}
            onClick={onStartBatch}
          >
            统一安装{hasItems && state.status === "ready" ? ` · ${state.basket.items.length} 项` : ""}
          </button>
        </div>
      </aside>
    </div>
  );
}

function InstallPanelView({
  panel,
  onConfirm,
  onCancel
}: {
  panel: InstallPanel;
  onConfirm: (plan: InstallPlan, key: string) => void;
  onCancel: () => void;
}) {
  const plan = panel.status === "planning" ? null : panel.plan;

  return (
    <div className="install-panel" data-install-panel={panel.status}>
      {panel.status === "planning" && <p className="muted">正在生成安装计划…</p>}

      {plan && (
        <>
          <p className="install-note">{installPlanNote(plan)}</p>
          <p className="basket-preflight-note">
            执行前预检：{PREFLIGHT_LABEL[plan.preflight.kind]} · {preflightNote(plan.preflight)}
          </p>
          {plan.requiresConfirmation && (
            <p className="warning note-line">预检结论是「需确认」：确认后会立即写入，不会自动回退。</p>
          )}
        </>
      )}

      {panel.status === "confirm" && (
        <div className="install-actions">
          <button className="btn" onClick={onCancel}>取消</button>
          <button
            className="btn primary"
            data-install-confirm
            onClick={() => onConfirm(panel.plan, panel.key)}
          >
            确认安装
          </button>
        </div>
      )}

      {panel.status === "running" && <p className="muted">正在执行，完成后会重新读取快照…</p>}

      {panel.status === "done" && (
        <>
          <p
            className={panel.result.outcome.status === "succeeded" ? "install-ok" : "error-text"}
            data-install-outcome={panel.result.outcome.status}
          >
            {installOutcomeNote(panel.result.outcome)}
          </p>
          {(panel.result.outcome.stdout || panel.result.outcome.stderr) && (
            <pre className="install-output">
              {panel.result.outcome.stdout || panel.result.outcome.stderr}
            </pre>
          )}
          <div className="install-actions">
            <button className="btn" onClick={onCancel}>关闭</button>
          </div>
        </>
      )}

      {panel.status === "error" && (
        <>
          <p className="error-text">{panel.message}</p>
          <div className="install-actions">
            <button className="btn" onClick={onCancel}>关闭</button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * 批量安装面板：计划 → 确认 → 运行（进度 + 滚动日志）→ 汇总。
 *
 * 日志只渲染尾部（`MAX_BATCH_LOG_LINES`），避免长输出把界面拖死；
 * 取消后不把剩余项说成失败——它们是「未执行」（ADR-0019）。
 */
function BatchPanelView({
  batch,
  onConfirm,
  onCancel,
  onRetryFailed,
  onClose
}: {
  batch: BatchState;
  onConfirm: (plan: BatchPlan) => void;
  onCancel: () => void;
  onRetryFailed: (result: BatchDone) => void;
  onClose: () => void;
}) {
  if (batch.status === "planning") {
    return (
      <div className="batch-panel" data-batch-panel="planning">
        <p className="muted">正在生成批量计划…</p>
      </div>
    );
  }

  if (batch.status === "confirm") {
    return (
      <div className="batch-panel" data-batch-panel="confirm">
        <p className="install-note">{batchPlanNote(batch.plan)}</p>
        <p className="basket-preflight-note">{batchConfirmNote(batch.plan)}</p>
        <ul className="batch-plan-list">
          {batch.plan.plans.map((plan) => (
            <li className="batch-plan-row" key={`${plan.spec}-${plan.scope}`}>
              <span className={`pill ${PREFLIGHT_TONE[plan.preflight.kind]}`}>
                {PREFLIGHT_LABEL[plan.preflight.kind]}
              </span>
              <code className="batch-plan-spec">{plan.display}</code>
            </li>
          ))}
        </ul>
        <div className="install-actions">
          <button className="btn" onClick={onClose}>取消</button>
          <button
            className="btn primary"
            data-batch-confirm
            onClick={() => onConfirm(batch.plan)}
          >
            确认执行 {batch.plan.plans.length} 项
          </button>
        </div>
      </div>
    );
  }

  if (batch.status === "running") {
    const percent = batch.total === 0 ? 0 : Math.round((batch.index / batch.total) * 100);
    return (
      <div className="batch-panel" data-batch-panel="running">
        <div className="batch-progress">
          <div className="batch-progress-head">
            <span className="mono">{batch.spec || "准备中…"}</span>
            <span className="muted">
              第 {Math.min(batch.index + 1, batch.total)} / {batch.total} 项
            </span>
          </div>
          <div className="batch-bar" aria-hidden="true">
            <span style={{ width: `${percent}%` }} />
          </div>
        </div>
        <pre className="batch-log" data-batch-log>
          {batch.logs.map((entry) => entry.line).join("\n")}
        </pre>
        <div className="install-actions">
          <button className="btn" data-batch-cancel onClick={onCancel} disabled={batch.cancelRequested}>
            {batch.cancelRequested ? "正在取消…" : "取消执行"}
          </button>
        </div>
      </div>
    );
  }

  if (batch.status === "done") {
    return (
      <div className="batch-panel" data-batch-panel="done" data-batch-outcome={batch.result.cancelled ? "cancelled" : batch.result.failed > 0 ? "partial" : "success"}>
        <p className="install-note">{batchResultNote(batch.result)}</p>
        {batch.result.failedPlans.length > 0 && (
          <p className="muted note-line">
            失败项可以重试：会重新生成计划并再确认一次，不会直接复用旧计划。
          </p>
        )}
        <div className="install-actions">
          {batch.result.failedPlans.length > 0 && (
            <button className="btn" data-batch-retry onClick={() => onRetryFailed(batch.result)}>
              重试失败项（{batch.result.failedPlans.length}）
            </button>
          )}
          <button className="btn" onClick={onClose}>返回清单</button>
        </div>
      </div>
    );
  }

  if (batch.status === "error") {
    return (
      <div className="batch-panel" data-batch-panel="error">
        <p className="error-text">{batch.message}</p>
        <div className="install-actions">
          <button className="btn" onClick={onClose}>关闭</button>
        </div>
      </div>
    );
  }

  return null;
}

type OutdatedState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; list: OutdatedTool[] };

function DiagnosticsPage({ state }: { state: ReadyState }) {
  const { info } = state;
  const [outdated, setOutdated] = useState<OutdatedState>({ status: "idle" });

  const runCheck = useCallback(async () => {
    setOutdated({ status: "loading" });
    try {
      const list = await checkOutdated();
      setOutdated({ status: "done", list });
    } catch (error) {
      setOutdated({ status: "error", message: errorText(error) });
    }
  }, []);

  return (
    <>
      <section className="card method-card">
        <div className="card-head">
          <div>
            <span className="card-kicker">install method</span>
            <h2>{METHOD_LABEL[info.installMethod]}</h2>
          </div>
          <span className="pill accent">只读</span>
        </div>
        <p>{methodNote(info.installMethod, info.selfUpdateAvailable)}</p>
        <dl className="kv">
          <div><dt>可执行文件</dt><dd title={info.binaryPath}>{info.binaryPath}</dd></div>
          <div><dt>版本号</dt><dd>{info.version}</dd></div>
          <div><dt>平台</dt><dd>{info.platform ?? "未报告"}</dd></div>
          <div><dt>自更新可用</dt><dd>{info.selfUpdateAvailable ? "是" : "否"}</dd></div>
        </dl>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <span className="card-kicker">shell integration</span>
            <h2>{shellSummary(info.activated, info.shimsOnPath)}</h2>
          </div>
          <span className={`pill ${info.activated ? "green" : "amber"}`}>
            {info.activated ? "activate" : "未 activate"}
          </span>
        </div>
        <dl className="kv">
          <div><dt>shell</dt><dd>{info.shell ?? "未报告"}</dd></div>
          <div><dt>shims 在 PATH</dt><dd>{info.shimsOnPath ? "是" : "否"}</dd></div>
          <div><dt>shims 目录</dt><dd title={info.shimsDir ?? ""}>{info.shimsDir ?? "未报告"}</dd></div>
          <div><dt>缓存目录</dt><dd title={info.cacheDir ?? ""}>{info.cacheDir ?? "未报告"}</dd></div>
        </dl>
        <p className="muted note-line">当前只解释状态，不写入 shell profile；activate 引导属于 M4-04。</p>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <span className="card-kicker">mise doctor</span>
            <h2>配置文件与告警</h2>
          </div>
          <span className="pill">{info.warnings.length} 条告警</span>
        </div>
        <dl className="kv">
          <div>
            <dt>生效的配置文件</dt>
            <dd title={info.configFiles.join(" · ")}>{info.configFiles.length ? info.configFiles.join(" · ") : "未报告"}</dd>
          </div>
          <div>
            <dt>被忽略的配置</dt>
            <dd title={info.ignoredConfigFiles.join(" · ")}>{info.ignoredConfigFiles.length ? info.ignoredConfigFiles.join(" · ") : "无"}</dd>
          </div>
        </dl>
        {info.warnings.length > 0 ? (
          <details className="warning-details">
            <summary>
              展开完整告警（{info.warnings.reduce((sum, warning) => sum + warning.split("\n").length, 0)} 行）
            </summary>
            <pre className="warning-box">{info.warnings.join("\n\n")}</pre>
          </details>
        ) : (
          <p className="muted note-line">doctor 没有报告告警。</p>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <span className="card-kicker">mise outdated --json</span>
            <h2>更新检查</h2>
          </div>
          <button className="btn" onClick={() => void runCheck()} disabled={outdated.status === "loading"}>
            {outdated.status === "loading" ? "检查中…" : "检查更新"}
          </button>
        </div>
        <p className="muted">
          只读检查，不执行升级。该命令会访问 mise registry 网络端点，因此仅在你点击时运行。
        </p>

        {outdated.status === "idle" && <p className="muted note-line">尚未检查。</p>}
        {outdated.status === "error" && <p className="error-text">{outdated.message}</p>}
        {outdated.status === "done" && outdated.list.length === 0 && <p className="muted note-line">没有可升级项。</p>}
        {outdated.status === "done" && outdated.list.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>工具</th><th>当前</th><th>最新</th><th>请求</th><th>发布页</th></tr>
              </thead>
              <tbody>
                {outdated.list.map((item) => (
                  <tr key={item.name}>
                    <td className="mono strong">{item.name}</td>
                    <td className="mono">{item.current ?? "—"}</td>
                    <td className="mono">{item.latest ?? "—"}</td>
                    <td className="mono muted">{item.requested ?? "—"}</td>
                    <td className="mono path">{item.releaseUrl ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {outdated.status === "done" && outdated.list.length > 0 && (
          <p className="muted note-line">升级入口在 M2/M4 接入；这里只报告现状。</p>
        )}
      </section>
    </>
  );
}

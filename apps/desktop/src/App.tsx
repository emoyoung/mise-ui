import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  basketFailure,
  cancelBatch,
  detectMise,
  errorText,
  installItem,
  isMiseMissing,
  isTauri,
  listTools,
  loadBasket,
  loadUiState,
  markOnboardingDone,
  planBatch,
  planInstall,
  preflightBasket,
  saveBasket,
  scanProject,
  startBatch,
  type Basket,
  type BasketItem,
  type BatchEvent,
  type BatchPlan,
  type InstallPlan,
  type Scope,
  type ToolInstall
} from "./api";
import {
  EMPTY_BASKET,
  EMPTY_BATCH,
  EMPTY_PREFLIGHT,
  addItem,
  addItems,
  applyBatchEvent,
  batchStarted,
  basketKey,
  platformFamily,
  removeItem,
  setItemScope,
  type BatchDone,
  type BatchState
} from "./viewModel";
import {
  APP_PHASE,
  VIEW_META,
  type BasketState,
  type InstallPanel,
  type LoadState,
  type OnboardingState,
  type PreflightState,
  type View
} from "./appTypes";
import { BrowserCard, ErrorCard, LoadingCard, MissingCard } from "./components/StateCards";
import { LifecycleGuide } from "./features/lifecycle/LifecycleGuide";
import { DiagnosticsPage } from "./pages/DiagnosticsPage";
import { OverviewPage } from "./pages/OverviewPage";
import { PresetsPage } from "./pages/PresetsPage";
import { ProjectPage } from "./pages/ProjectPage";
import { ToolsPage } from "./pages/ToolsPage";
import { BasketDrawer } from "./features/basket/BasketDrawer";
import { OnboardingOverlay } from "./features/onboarding/OnboardingOverlay";

/**
 * 应用外壳：只负责「取数、跨页状态、页面切换」。
 *
 * 页面在 `pages/`，功能组件在 `features/`；外壳不再定义它们的内部状态。
 * 新增页面时先在 `appTypes.ts` 的 `View` 与 `VIEW_META` 注册。
 */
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
  const [onboarding, setOnboarding] = useState<OnboardingState>(null);
  // 首启判定是异步的：界面与验收脚本都需要区分「还在读」和「确认不显示」。
  const [onboardingLoaded, setOnboardingLoaded] = useState(false);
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

  // 首启判定：只有「没看过引导」才显示。读取失败也按首次启动处理——
  // 代价只是多看一次引导，不会阻塞任何功能（ADR-0020）。
  useEffect(() => {
    if (!isTauri()) {
      setOnboardingLoaded(true);
      return;
    }
    let cancelled = false;
    loadUiState()
      .then((draft) => {
        if (cancelled) return;
        if (!draft.state.onboardingDone) setOnboarding({ step: "detect", recovered: draft.recovered });
        setOnboardingLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        setOnboarding({ step: "detect", recovered: false });
        setOnboardingLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /** 关闭引导并记录「已看过」；记录失败只影响下次是否再显示，不打断当前操作。 */
  const closeOnboarding = useCallback(() => {
    setOnboarding(null);
    if (!isTauri()) return;
    markOnboardingDone().catch(() => {});
  }, []);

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

  /** 批量加入：一次归并、一次写盘（M3-04），与逐项加入共用 `addItems`。 */
  const addItemsToBasket = useCallback(
    (items: BasketItem[]) => {
      if (basket.status !== "ready") return;
      commitBasket(addItems(basket.basket, items));
    },
    [basket, commitBasket]
  );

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

  /**
   * 项目扫描（只读）：路径由项目页的输入框给出，快照用当前 `mise ls`。
   * 核心层只读配置文件，不调用任何 mise 子命令、不写文件（ADR-0013 / ADR-0023）。
   */
  const scanProjectPath = useCallback(
    (path: string) => {
      if (state.status !== "ready") return Promise.resolve(null);
      return scanProject(path, state.tools);
    },
    [state]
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
    <div
      className="app"
      data-onboarding-state={!onboardingLoaded ? "loading" : onboarding ? onboarding.step : "hidden"}
    >
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">&gt;_</span>
          <span>mise ui</span>
          <span className="unofficial">unofficial</span>
        </div>
        <div className="nav-label">工作台</div>
        <nav className="nav">
          {(["overview", "tools", "presets", "project", "diagnostics"] as const).map((item) => (
            <button
              key={item}
              className={`nav-item${view === item ? " active" : ""}`}
              onClick={() => setView(item)}
            >
              {VIEW_META[item].label}
              {item === "tools" && state.status === "ready" ? ` · ${state.tools.length}` : ""}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="readonly-pill">{APP_PHASE.badge}</div>
          <p>写配置前一定先展示计划；批量安装可取消，取消不算失败。</p>
          <button
            className="btn sm ghost onboarding-reopen"
            data-onboarding-open
            onClick={() => setOnboarding({ step: "detect", recovered: false })}
          >
            重新查看引导
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="crumb">工作台 <span>/</span> {meta.label}</div>
          <div className="topbar-actions">
            <span className="phase">{APP_PHASE.badge}</span>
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
          {/* 安装引导只在检测不到 mise 时出现；已装 mise 时不得出现安装入口（ADR-0020）。 */}
          {state.status === "missing" && (
            <>
              <MissingCard message={state.message} />
              <LifecycleGuide
                action="install"
                platform={platformFamily(navigator.userAgent)}
                onRedetect={() => void load()}
              />
            </>
          )}
          {state.status === "error" && (
            <ErrorCard message={state.message} onRetry={() => void load()} />
          )}
          {state.status === "ready" && view === "overview" && (
            <OverviewPage
              state={state}
              onOpenTools={() => setView("tools")}
              onOpenDiagnostics={() => setView("diagnostics")}
            />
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
          {/* 推荐组合是内置数据，不依赖 mise 检测结果，所以不挂在 ready 分支下。 */}
          {view === "presets" && (
            <PresetsPage
              basket={basket.status === "ready" ? basket.basket : EMPTY_BASKET}
              basketWritable={basket.status === "ready"}
              onAdd={addToBasket}
              onAddMany={addItemsToBasket}
              onOpenBasket={() => setBasketOpen(true)}
            />
          )}
          {state.status === "ready" && view === "diagnostics" && (
            <DiagnosticsPage
              state={state}
              platform={platformFamily(navigator.userAgent)}
              onRedetect={() => void load()}
            />
          )}
          {state.status === "ready" && view === "project" && (
            <ProjectPage state={state} onScan={scanProjectPath} />
          )}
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

      {onboarding && (
        <OnboardingOverlay
          step={onboarding.step}
          recovered={onboarding.recovered}
          state={state}
          basket={basket.status === "ready" ? basket.basket : EMPTY_BASKET}
          basketWritable={basket.status === "ready"}
          onStep={(step) => setOnboarding((current) => (current ? { ...current, step } : current))}
          onRetryDetect={() => void load()}
          onAdd={addToBasket}
          onAddMany={addItemsToBasket}
          onOpenTools={() => {
            closeOnboarding();
            setView("tools");
          }}
          onOpenBasket={() => {
            closeOnboarding();
            setBasketOpen(true);
          }}
          onClose={closeOnboarding}
        />
      )}
    </div>
  );
}

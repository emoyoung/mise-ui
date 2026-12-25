import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  DEFAULT_UPDATE_SETTINGS,
  basketFailure,
  cancelBatch,
  checkToolUpdates,
  clearIgnoredToolUpdates,
  detectMise,
  errorText,
  getNetworkConfig,
  getSettings,
  getUpdateSettings as fetchUpdateSettings,
  ignoreToolUpdates,
  isMiseMissing,
  isTauri,
  listTools,
  loadBasket,
  loadUiState,
  markOnboardingDone,
  planBatch,
  preflightBasket,
  previewNetwork,
  probeNetwork,
  revealPath,
  saveBasket,
  saveMiseLocation,
  saveNetworkConfig,
  saveUpdateSettings as persistUpdateSettings,
  scanProject,
  startBatch,
  type Basket,
  type BasketItem,
  type BatchEvent,
  type BatchPlan,
  type MiseLocation,
  type NetworkConfig,
  type Scope,
  type ToolInstall,
  type IgnoredUpdate,
  type UpdateSettings
} from "./api";
import {
  EMPTY_BASKET,
  EMPTY_BATCH,
  EMPTY_PREFLIGHT,
  addItem,
  addItems,
  applyBatchEvent,
  applyIgnoredUpdates,
  batchStarted,
  basketKey,
  basketAfterBatch,
  currentUpdateReport,
  ignoredMatchesForReport,
  platformFamily,
  removeItem,
  replaceItem,
  setItemScope,
  type BatchDone,
  type BatchState
} from "./viewModel";
import {
  APP_VERSION,
  NAV_GROUPS,
  VIEW_META,
  navGroupOf,
  type BasketState,
  type LoadState,
  type MiseLocationState,
  type NetworkState,
  type OnboardingState,
  type PreflightState,
  type UpdateSettingsState,
  type UpdateState,
  type UpgradeFocus,
  type View
} from "./appTypes";
import { BrowserCard, ErrorCard, LoadingCard, MissingCard } from "./components/StateCards";
import { NavIcon } from "./components/NavIcon";
import { ThemeToggle } from "./components/ThemeToggle";
import { applyTheme, readStoredTheme, type ThemeMode } from "./theme";
import { LifecycleGuide } from "./features/lifecycle/LifecycleGuide";
import { DiagnosticsPage } from "./pages/DiagnosticsPage";
import { InstalledPage } from "./pages/InstalledPage";
import { OverviewPage } from "./pages/OverviewPage";
import { PresetsPage } from "./pages/PresetsPage";
import { ProjectPage } from "./pages/ProjectPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ToolsPage } from "./pages/ToolsPage";
import { BasketDrawer } from "./features/basket/BasketDrawer";
import { PlanDialog } from "./features/install/PlanDialog";
import { OnboardingOverlay } from "./features/onboarding/OnboardingOverlay";
import { UpgradeDialog } from "./features/updates/UpgradeDialog";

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
  const [batch, setBatch] = useState<BatchState>(EMPTY_BATCH);
  const [onboarding, setOnboarding] = useState<OnboardingState>(null);
  // 工具更新（M11）：启动后台检查与手动检查共用一份状态。
  const [updates, setUpdates] = useState<UpdateState>({ status: "idle" });
  const [updateSettings, setUpdateSettings] = useState<UpdateSettingsState>({ status: "idle" });
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeFocus, setUpgradeFocus] = useState<UpgradeFocus | null>(null);
  const [upgradeShowLines, setUpgradeShowLines] = useState(false);
  const [updateActionError, setUpdateActionError] = useState<string | null>(null);
  const updatesRef = useRef<UpdateState>({ status: "idle" });
  const updateChecking = useRef(false);
  const startupCheckRequested = useRef(false);
  // 首启判定是异步的：界面与验收脚本都需要区分「还在读」和「确认不显示」。
  const [onboardingLoaded, setOnboardingLoaded] = useState(false);
  /** 工具页搜索框的聚焦信号：概览「安装新工具」跳转时递增。 */
  const [toolsFocusKey, setToolsFocusKey] = useState(0);
  /** 计划确认弹层：安装最新版 / 切换全局默认都走它（ADR-0018 计划先行）。 */
  const [planTarget, setPlanTarget] = useState<{ item: BasketItem; kind: "install" | "default" } | null>(
    null
  );
  // 主题：默认跟随系统；用户点顶栏按钮后按「系统 → 浅色 → 深色」循环并记住选择。
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => readStoredTheme());
  // 网络设置：只在第一次打开设置页时读取，不在启动时联网或读盘。
  const [network, setNetwork] = useState<NetworkState>({ status: "idle" });
  // 位置与应用数据目录：和网络分开读，两者失败互不影响。
  const [location, setLocation] = useState<MiseLocationState>({ status: "idle" });
  // 设置页要显示「mise 现在用哪个数据目录」。刷新期间 `state` 会短暂进入 loading，
  // 如果直接取 `state.info`，提示会闪回「跟随 mise 自身」，看起来像设置没生效。
  // 这里保留上一次检测到的值，只在确实失败时清空。
  const [lastDataDir, setLastDataDir] = useState<string | null>(null);
  // 保存串行化：连续点击时按点击顺序落盘，磁盘最终状态与最后一次选择一致。
  const saveChain = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    applyTheme(themeMode);
    if (themeMode !== "system") return;
    // 「跟随系统」时要在系统主题变化后重新解析，否则只有首帧是对的。
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [themeMode]);

  const loadLocation = useCallback(async () => {
    setLocation({ status: "loading" });
    try {
      setLocation({ status: "ready", view: await getSettings() });
    } catch (error) {
      setLocation({ status: "error", message: errorText(error) });
    }
  }, []);

  const loadNetwork = useCallback(async () => {
    setNetwork({ status: "loading" });
    try {
      const view = await getNetworkConfig();
      setNetwork({ status: "ready", view });
    } catch (error) {
      setNetwork({ status: "error", message: errorText(error) });
    }
  }, []);

  useEffect(() => {
    updatesRef.current = updates;
  }, [updates]);

  const loadUpdateSettings = useCallback(async () => {
    if (!isTauri()) {
      setUpdateSettings({
        status: "ready",
        view: { path: "", settings: DEFAULT_UPDATE_SETTINGS, recovered: false }
      });
      return;
    }
    setUpdateSettings({ status: "loading" });
    try {
      setUpdateSettings({ status: "ready", view: await fetchUpdateSettings() });
    } catch (error) {
      setUpdateSettings({ status: "error", message: errorText(error) });
    }
  }, []);

  useEffect(() => {
    void loadUpdateSettings();
  }, [loadUpdateSettings]);

  /**
   * 运行一次工具更新检查（M11）。启动触发与手动触发共用：
   * 检查中不重复发起；失败保留上一次结果供界面回退显示。
   */
  const runUpdateCheck = useCallback(async (trigger: "startup" | "manual" = "manual") => {
    if (!isTauri() || updateChecking.current) return;
    updateChecking.current = true;
    const current = updatesRef.current;
    const previous =
      current.status === "ready"
        ? current.report
        : current.status === "checking"
          ? current.previous
          : current.status === "error"
            ? current.previous
            : undefined;
    const checkedAt =
      current.status === "ready" || current.status === "checking" || current.status === "error"
        ? current.checkedAt
        : undefined;
    setUpdates({ status: "checking", previous, checkedAt });
    try {
      const report = await checkToolUpdates();
      setUpdates({
        status: "ready",
        report,
        checkedAt: new Date().toISOString(),
        trigger
      });
    } catch (error) {
      setUpdates({
        status: "error",
        message: errorText(error),
        previous,
        checkedAt,
        trigger
      });
    } finally {
      updateChecking.current = false;
    }
  }, []);

  // 启动检查：等 mise 就绪与设置读取完成后触发一次；设置读取失败时静默跳过，保留手动检查。
  useEffect(() => {
    if (!isTauri() || startupCheckRequested.current) return;
    if (state.status !== "ready") return;
    if (updateSettings.status === "idle" || updateSettings.status === "loading") return;
    startupCheckRequested.current = true;
    if (updateSettings.status === "ready" && updateSettings.view.settings.checkOnStartup) {
      void runUpdateCheck("startup");
    }
  }, [state.status, updateSettings, runUpdateCheck]);

  const saveUpdateSetting = useCallback(async (settings: UpdateSettings) => {
    const view = await persistUpdateSettings(settings);
    setUpdateSettings({ status: "ready", view });
    return view;
  }, []);

  const ignoredUpdates = useMemo(
    () =>
      updateSettings.status === "ready"
        ? updateSettings.view.settings.ignoredUpdates
        : [],
    [updateSettings]
  );
  const visibleUpdates = useMemo(
    () => applyIgnoredUpdates(updates, ignoredUpdates),
    [updates, ignoredUpdates]
  );
  const suppressedUpdateCount = useMemo(() => {
    const report = currentUpdateReport(updates);
    return report ? ignoredMatchesForReport(report, ignoredUpdates).length : 0;
  }, [updates, ignoredUpdates]);

  const ignoreUpdates = useCallback(async (entries: IgnoredUpdate[]) => {
    if (entries.length === 0) return;
    setUpdateActionError(null);
    try {
      const view = await ignoreToolUpdates(entries);
      setUpdateSettings({ status: "ready", view });
    } catch (error) {
      setUpdateActionError(`忽略升级提示失败：${errorText(error)}`);
    }
  }, []);

  const restoreIgnoredUpdates = useCallback(async () => {
    setUpdateActionError(null);
    const view = await clearIgnoredToolUpdates();
    setUpdateSettings({ status: "ready", view });
    return view;
  }, []);

  const openUpgrade = useCallback((focus: UpgradeFocus | null = null, showLines = false) => {
    const current = updatesRef.current;
    const report =
      current.status === "ready"
        ? current.report
        : current.status === "checking"
          ? current.previous
          : current.status === "error"
            ? current.previous
            : undefined;
    if (!report) return;
    setUpgradeFocus(focus);
    setUpgradeShowLines(showLines);
    setUpgradeOpen(true);
  }, []);

  // 启动时读一次本地配置（不联网）：计划与批量要在下载前显示「用的是什么源」。
  useEffect(() => {
    if (network.status === "idle") void loadNetwork();
  }, [network.status, loadNetwork]);

  // 位置只在打开设置页时读：它不参与下载计划，不必占用启动时间。
  useEffect(() => {
    if (view === "settings" && location.status === "idle") void loadLocation();
  }, [view, location.status, loadLocation]);

  /** 任何「下载失败」的现场都跳到同一处设置；同时收起浮层，避免两层遮罩叠在一起。 */
  const openNetworkSettings = useCallback(() => {
    setOnboarding(null);
    setBasketOpen(false);
    setPlanTarget(null);
    setView("settings");
  }, []);

  /**
   * 一键切到国内镜像（并落盘）。
   *
   * 只改 `source.mode`，保留用户已填的代理与自定义地址；调用方负责在成功后重试原操作。
   * 失败时把错误抛回调用方——现场提示比全局 toast 更容易定位。
   */
  const enableMirror = useCallback(async () => {
    const current = await getNetworkConfig();
    const next = await saveNetworkConfig({
      ...current.config,
      source: { ...current.config.source, mode: "mirror" }
    });
    setNetwork({ status: "ready", view: next });
  }, []);

  const networkRows = network.status === "ready" ? network.view.rows : [];

  const load = useCallback(async () => {
    if (!isTauri()) {
      setState({ status: "browser" });
      return;
    }
    setState({ status: "loading" });
    try {
      const info = await detectMise();
      setLastDataDir(info.dataDir ?? null);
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
        setLastDataDir(null);
        setState({ status: "missing", message: errorText(error) });
      } else {
        setState({ status: "error", message: errorText(error) });
      }
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleUpgradeDone = useCallback(() => {
    void load();
    void runUpdateCheck("manual");
  }, [load, runUpdateCheck]);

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

  /**
   * 批量成功项从清单移除（M7-28）。
   *
   * 失败、取消与未执行项必须留下，否则「重试失败项」没有对象。
   * 用第一次见到的成功键集合做去重标记：commit 会更新 basket，effect 会再跑一次。
   */
  const cleanedResult = useRef<string | null>(null);
  useEffect(() => {
    if (batch.status !== "done" || basket.status !== "ready") return;
    const { succeededKeys } = batch.result;
    if (succeededKeys.length === 0) return;
    const stamp = succeededKeys.join("|");
    if (cleanedResult.current === stamp) return;
    cleanedResult.current = stamp;
    const next = basketAfterBatch(basket.basket, succeededKeys);
    if (next === basket.basket) return;
    const removed = basket.basket.items.length - next.items.length;
    commitBasket(next);
    setBasketNotice(`已从清单移除 ${removed} 项已安装`);
  }, [batch, basket, commitBasket]);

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

  /** 改版本：原子替换旧项，保留原范围与来源（ADR-0037）。 */
  const replaceInBasket = useCallback(
    (oldKey: string, item: BasketItem) => {
      if (basket.status !== "ready") return;
      commitBasket(replaceItem(basket.basket, oldKey, item));
    },
    [basket, commitBasket]
  );

  /** 打开计划确认弹层：安装与设为默认共用同一条路径。 */
  const openPlan = useCallback((item: BasketItem, kind: "install" | "default") => {
    setPlanTarget({ item, kind });
  }, []);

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
  /** 面包屑的上级：与侧栏分组同源，避免两处各写一份层级。 */
  const navGroup = navGroupOf(view);
  /** 「安装新工具」跳转：切到工具页并聚焦搜索框（M7-08）。 */
  const browseTools = useCallback(() => {
    setView("tools");
    setToolsFocusKey((current) => current + 1);
  }, []);  const basketCount = basket.status === "ready" ? basket.basket.items.length : null;
  const basketLabel =
    basket.status === "blocked"
      ? "安装清单 · 需处理"
      : basketCount === null
        ? "安装清单"
        : `安装清单 · ${basketCount}`;
  const pendingVerify = preflight.status === "ready" ? preflight.report.summary.verify : 0;

  return (
    <div
      className="app"
      data-onboarding-state={!onboardingLoaded ? "loading" : onboarding ? onboarding.step : "hidden"}
    >
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">&gt;_</span>
          <span className="brand-text">
            <span className="brand-name">mise ui</span>
            <span className="brand-meta">v{APP_VERSION}</span>
          </span>
        </div>

        <nav className="nav" aria-label="主导航">
          {NAV_GROUPS.map((group, index) => (
            <div
              className={`nav-group${index === NAV_GROUPS.length - 1 ? " is-tail" : ""}`}
              key={group.label ?? group.items[0]}
            >
              {group.label && <div className="nav-label">{group.label}</div>}
              {group.items.map((item) => (
                <button
                  key={item}
                  className={`nav-item${view === item ? " active" : ""}`}
                  aria-current={view === item ? "page" : undefined}
                  onClick={() => setView(item)}
                >
                  <NavIcon name={item} />
                  <span className="nav-text">{VIEW_META[item].label}</span>
                  {item === "installed" && state.status === "ready" && state.tools.length > 0 && (
                    <span className="nav-count">{state.tools.length}</span>
                  )}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-foot">
          <button
            className="sidebar-guide"
            data-onboarding-open
            onClick={() => setOnboarding({ step: "detect", recovered: false })}
          >
            <NavIcon name="guide" />
            <span>重新查看引导</span>
          </button>
          <p className="sidebar-note">非官方界面，与 mise 官方无关。</p>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="crumb">
            {navGroup && (
              <>
                {navGroup}
                <span>/</span>
              </>
            )}
            {meta.label}
          </div>
          <div className="topbar-actions">
            <button className="btn" data-basket-open onClick={() => setBasketOpen(true)}>
              {basketLabel}
            </button>
            <button className="btn ghost" onClick={() => void load()}>重新检测</button>
            <ThemeToggle mode={themeMode} onChange={setThemeMode} />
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
              basketCount={basketCount ?? 0}
              pendingVerify={pendingVerify}
              updates={visibleUpdates}
              ignoredCount={suppressedUpdateCount}
              updateActionError={updateActionError}
              onIgnoreUpdates={(entries) => void ignoreUpdates(entries)}
              onOpenUpgrade={openUpgrade}
              onOpenBasket={() => setBasketOpen(true)}
              onBrowseTools={browseTools}
              onOpenInstalled={() => setView("installed")}
              onOpenDiagnostics={() => setView("diagnostics")}
              onOpenSettings={() => setView("settings")}
            />
          )}
          {state.status === "ready" && view === "tools" && (
            <ToolsPage
              state={state}
              basket={basket.status === "ready" ? basket.basket : EMPTY_BASKET}
              basketWritable={basket.status === "ready"}
              onAdd={addToBasket}
              onInstallNow={(item) => openPlan(item, "install")}
              onSetDefault={(item) => openPlan(item, "default")}
              onOpenSettings={openNetworkSettings}
              onEnableMirror={enableMirror}
              focusSearchKey={toolsFocusKey}
            />
          )}
          {state.status === "ready" && view === "installed" && (
            <InstalledPage
              state={state}
              basket={basket.status === "ready" ? basket.basket : EMPTY_BASKET}
              basketWritable={basket.status === "ready"}
              updates={visibleUpdates}
              updateActionError={updateActionError}
              onIgnoreUpdates={(entries) => void ignoreUpdates(entries)}
              onCheckUpdates={() => void runUpdateCheck("manual")}
              onOpenUpgrade={openUpgrade}
              onSetDefault={(item) => openPlan(item, "default")}
              onInstallVersion={(item) => openPlan(item, "install")}
              onAddToBasket={addToBasket}
              onBrowseRegistry={browseTools}
              onReload={() => void load()}
              onOpenSettings={openNetworkSettings}
              onEnableMirror={enableMirror}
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
              updates={visibleUpdates}
              ignoredCount={suppressedUpdateCount}
              onCheckUpdates={() => void runUpdateCheck("manual")}
              onOpenUpgrade={openUpgrade}
              onRedetect={() => void load()}
            />
          )}
          {state.status === "ready" && view === "project" && (
            <ProjectPage state={state} onScan={scanProjectPath} />
          )}
          {/* 设置不挂在 ready 分支下：装 mise 本身就需要代理或镜像。 */}
          {view === "settings" && (
            <SettingsPage
              state={network}
              location={location}
              updateSettings={updateSettings}
              miseDataDir={lastDataDir}
              onReload={() => void loadNetwork()}
              onReloadUpdateSettings={() => void loadUpdateSettings()}
              onSaveUpdateSettings={saveUpdateSetting}
              onRestoreIgnoredUpdates={restoreIgnoredUpdates}
              onReveal={(path) => revealPath(path)}
              onSaveLocation={async (next: MiseLocation) => {
                const view = await saveMiseLocation(next);
                setLocation({ status: "ready", view });
                // 位置会影响「用哪个 mise」与它报告的数据目录，保存后重新检测一次；
                // 不重新检测的话，页面下半部分仍显示旧路径，看起来像没生效。
                void load();
                return view;
              }}
              onPreview={previewNetwork}
              onProbe={probeNetwork}
              onSave={async (config: NetworkConfig) => {
                const next = await saveNetworkConfig(config);
                setNetwork({ status: "ready", view: next });
                return next;
              }}
            />
          )}
        </div>
      </main>

      <BasketDrawer
        state={basket}
        preflight={preflight}
        batch={batch}
        canInstall={state.status === "ready" && basket.status === "ready"}
        open={basketOpen}
        configDir={state.status === "ready" ? state.info.configDir : null}
        notice={basketNotice}
        saving={basketSaving}
        tools={state.status === "ready" ? state.tools : []}
        onClose={() => setBasketOpen(false)}
        onRetry={() => void readBasket()}
        onRemove={removeFromBasket}
        onScope={changeScope}
        onAdd={addToBasket}
        onReplace={replaceInBasket}
        onStartBatch={() => void startBatchPlan()}
        onConfirmBatch={(plan) => void launchBatch(plan)}
        onCancelBatch={() => void cancelRunningBatch()}
        onRetryFailed={(result) => void retryFailedBatch(result)}
        onCloseBatch={() => setBatch(EMPTY_BATCH)}
        onBrowseTools={() => {
          setBasketOpen(false);
          setView("tools");
        }}
        sourceRows={networkRows}
        onOpenSettings={openNetworkSettings}
        onEnableMirror={enableMirror}
      />

      {upgradeOpen && (
        <UpgradeDialog
          key={`${upgradeFocus?.tool ?? "all"}:${upgradeFocus?.candidateLine ?? ""}:${upgradeShowLines ? "lines" : ""}`}
          report={
            currentUpdateReport(visibleUpdates) ?? { items: [], lineCandidates: [], warnings: [] }
          }
          focus={upgradeFocus}
          rows={networkRows}
          showLines={upgradeShowLines}
          onClose={() => {
            setUpgradeOpen(false);
            setUpgradeFocus(null);
            setUpgradeShowLines(false);
          }}
          onDone={handleUpgradeDone}
        />
      )}

      {planTarget && (
        <PlanDialog
          key={`${planTarget.kind}:${basketKey(planTarget.item)}`}
          item={planTarget.item}
          kind={planTarget.kind}
          rows={networkRows}
          onClose={() => setPlanTarget(null)}
          onDone={() => void load()}
        />
      )}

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
          onOpenSettings={openNetworkSettings}
          onClose={closeOnboarding}
        />
      )}
    </div>
  );
}

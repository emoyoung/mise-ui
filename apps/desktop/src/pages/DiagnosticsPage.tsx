import { useCallback, useEffect, useRef, useState } from "react";
import {
  appendShimsToPath,
  clearHistory,
  detectInstallMethod,
  detectShellIntegration,
  errorText,
  exportHistory,
  historyFailure,
  listHistory,
  revealPath,
  type HistoryExport,
  type HistoryFailure,
  type HistoryView,
  type InstallMethodReport,
  type ShellIntegrationReport
} from "../api";
import { Hint } from "../components/Hint";
import { LifecycleGuide } from "../features/lifecycle/LifecycleGuide";
import { AppUpdateCard } from "../features/updater/AppUpdateCard";
import type { ReadyState, UpdateState, UpgradeFocus } from "../appTypes";
import {
  EVIDENCE_KIND_LABEL,
  HISTORY_EMPTY_TEXT,
  HISTORY_EXPORT_WARNING,
  HISTORY_NOTE,
  HISTORY_UNAVAILABLE_NOTE,
  METHOD_LABEL,
  SHELL_EVIDENCE_KIND_LABEL,
  SHELL_MODE_DOT,
  SHELL_MODE_LABEL,
  currentUpdateReport,
  environmentIssues,
  evidenceSummary,
  historyActionText,
  historyClearLabel,
  historyExportDone,
  historyOutcomeLabel,
  historyOutcomeTone,
  historyTimestamp,
  historyUnavailableText,
  parentPath,
  shellEvidenceSummary,
  shellModeBrief,
  shellModeNote,
  shellNameValue,
  shellRepairGuide,
  shellRepairNote,
  updatePathNote,
  updatePolicyText,
  updateSummaryText,
  warningCounts,
  type EnvironmentIssue
} from "../viewModel";

/**
 * 安装方式证据链（M4-01）。与 `info.installMethod` 同源，但证据要单独取：
 * 结论可能变（例如装完更新后），证据链也要跟着刷新。
 */
type MethodState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; report: InstallMethodReport };

/**
 * shell 集成诊断（M4-04）。与 `info.activated` / `info.shimsOnPath` 同源，
 * 但那条路径把「字段缺失」当成 `false`，这里只看观察到的字段，缺了就说无法判定。
 * 只读：不调用 `mise activate`、不写任何 profile。
 */
type ShellState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; report: ShellIntegrationReport };

/**
 * 操作历史（M4-05）。库损坏时进入 `error`：显示原因与文件位置，并停用清空/导出；
 * **不提供「重置数据库」**——那会静默丢掉历史（与 ADR-0012 同一纪律）。
 */
type HistoryState =
  | { status: "loading" }
  | { status: "error"; failure: HistoryFailure | null; message: string }
  | { status: "ready"; view: HistoryView };

/** 诊断页只显示最近 20 条；首屏先给 5 条，其余展开。更早的记录留在库里，由导出查看。 */
const HISTORY_LIMIT = 20;
const HISTORY_PREVIEW = 5;

/**
 * 诊断与环境（M7-22 重构）。
 *
 * 旧版是「一张卡 = 一个数据源」：install method / app update / mise lifecycle /
 * shell integration / mise doctor / outdated / history 七张同权重卡片，每张都带
 * 一段能力说明与免责声明。用户要读完七块才知道「我有没有事」，而真正的结论
 * （正常 / 有问题）从未被写出来。
 *
 * 现在按用户的问题排序：
 * 1. **需要处理**——只有确定的问题才出现，每条一个动作，跳到对应证据；
 * 2. **环境**——mise / shell / 配置三行事实，证据收进展开区；
 * 3. **更新**——mise 本体与本应用各一行，先分清「更新谁」；
 * 4. **工具版本 / 操作历史**——一次性检查与记录，结果给出出口。
 *
 * 文字纪律：正文只留结论与后果，解释进 `Hint` 或折叠区；同一结论只说一次。
 */
export function DiagnosticsPage({
  state,
  platform,
  updates,
  ignoredCount,
  onCheckUpdates,
  onOpenUpgrade,
  onRedetect
}: {
  state: ReadyState;
  platform: string;
  updates: UpdateState;
  /** 当前检查结果里被忽略的提示数；不把「已忽略」说成「最新版本」。 */
  ignoredCount: number;
  onCheckUpdates: () => void;
  onOpenUpgrade: (focus?: UpgradeFocus | null, showLines?: boolean) => void;
  onRedetect: () => void;
}) {
  const { info } = state;
  const [method, setMethod] = useState<MethodState>({ status: "loading" });
  const [shell, setShell] = useState<ShellState>({ status: "loading" });
  const [history, setHistory] = useState<HistoryState>({ status: "loading" });
  const [confirmClear, setConfirmClear] = useState(false);
  const [exported, setExported] = useState<HistoryExport | null>(null);
  const [historyActionError, setHistoryActionError] = useState<string | null>(null);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [revealError, setRevealError] = useState<string | null>(null);
  const [pathFix, setPathFix] = useState<"idle" | "confirm" | "busy" | "done">("idle");
  const [pathFixNote, setPathFixNote] = useState<string | null>(null);

  /**
   * 把 shims 加入用户 PATH（M7-29）：先点一次进入确认，再点一次才写入。
   * 只影响之后新开的终端；已打开的 cmd 不会刷新 PATH。
   */
  const fixShimsPath = useCallback(async () => {
    if (pathFix === "idle") {
      setPathFix("confirm");
      return;
    }
    setPathFix("busy");
    try {
      const result = await appendShimsToPath();
      setPathFix("done");
      setPathFixNote(
        result.changed
          ? `已把 ${result.shims} 加入用户 PATH；本页点「重新检测」会立即反映，已打开的终端仍需新开。`
          : `${result.shims} 已经在用户 PATH 中；本页点「重新检测」会立即反映。`
      );
    } catch (cause) {
      setPathFix("idle");
      setPathFixNote(`加入 PATH 失败：${errorText(cause)}`);
    }
  }, [pathFix]);

  /** 「需要处理」的动作直接打开对应证据，而不是只滚过去让用户自己再点一次。 */
  const shellDetail = useRef<HTMLDetailsElement | null>(null);
  const warningDetail = useRef<HTMLDetailsElement | null>(null);
  const updatePanel = useRef<HTMLElement | null>(null);

  const loadMethod = useCallback(async () => {
    setMethod({ status: "loading" });
    try {
      const report = await detectInstallMethod();
      setMethod({ status: "ready", report });
    } catch (error) {
      setMethod({ status: "error", message: errorText(error) });
    }
  }, []);

  // 只读：进页面读一次，不在应用启动时预取，也不轮询。
  useEffect(() => {
    void loadMethod();
  }, [loadMethod]);

  const loadShell = useCallback(async () => {
    setShell({ status: "loading" });
    try {
      const report = await detectShellIntegration();
      setShell({ status: "ready", report });
    } catch (error) {
      setShell({ status: "error", message: errorText(error) });
    }
  }, []);

  // 只读一次 `mise doctor --json`；顶栏「重新检测」会让本页重挂载，从而重新读取。
  useEffect(() => {
    void loadShell();
  }, [loadShell]);

  const loadHistory = useCallback(async () => {
    setHistory({ status: "loading" });
    setHistoryActionError(null);
    try {
      const view = await listHistory(HISTORY_LIMIT);
      setHistory({ status: "ready", view });
    } catch (error) {
      const failure = historyFailure(error);
      setHistory({ status: "error", failure, message: failure?.message ?? errorText(error) });
    }
  }, []);

  // 历史由命令层在安装结束后写入；进页面读一次即可，失败时不自动重试（避免盖住原因）。
  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const runExport = useCallback(async () => {
    setHistoryActionError(null);
    try {
      setExported(await exportHistory());
    } catch (error) {
      // 命令层返回结构化错误；直接把对象塞进文案会变成「[object Object]」。
      setHistoryActionError(historyFailure(error)?.message ?? errorText(error));
    }
  }, []);

  const runClear = useCallback(async () => {
    // 二次确认：第一次点击只把按钮文案换成「确认清空」，不执行删除。
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    setHistoryActionError(null);
    try {
      setHistory({ status: "ready", view: await clearHistory() });
      setExported(null);
      setShowAllHistory(false);
    } catch (error) {
      const failure = historyFailure(error);
      setHistory({ status: "error", failure, message: failure?.message ?? errorText(error) });
    }
  }, [confirmClear]);

  const binaryDir = parentPath(info.binaryPath);
  const runReveal = useCallback(async () => {
    if (!binaryDir) return;
    setRevealError(null);
    try {
      await revealPath(binaryDir);
    } catch (error) {
      setRevealError(errorText(error));
    }
  }, [binaryDir]);

  /** 结论只来自 `detect_shell_integration`；读取中或失败时不借用 info 的布尔值猜模式。 */
  const shellReady = shell.status === "ready";
  const shellMode = shellReady ? shell.report.mode : "unknown";
  const issues = environmentIssues(info.warnings, shellReady ? shellMode : null);
  const warnings = warningCounts(info.warnings);
  const shortVersion = info.version.split(/\s+/)[0] || info.version;
  const shellDot = SHELL_MODE_DOT[shellMode];

  const focusIssue = useCallback((target: EnvironmentIssue["target"]) => {
    if (target === "shell" && shellDetail.current) {
      shellDetail.current.open = true;
      shellDetail.current.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    if (target === "warnings" && warningDetail.current) {
      warningDetail.current.open = true;
      warningDetail.current.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    const node = updatePanel.current;
    node?.scrollIntoView({ block: "start", behavior: "smooth" });
    // 滚过去之后把焦点落在「生成更新计划」上，键盘用户少按一次 Tab。
    node?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
  }, []);

  const historyEvents = history.status === "ready" ? history.view.events : [];
  const visibleEvents = showAllHistory ? historyEvents : historyEvents.slice(0, HISTORY_PREVIEW);

  const updateReport = currentUpdateReport(updates);
  const updateNote =
    updates.status === "idle"
      ? "尚未检查"
      : updates.status === "checking"
        ? "正在检查…"
        : updates.status === "error"
          ? "检查失败"
          : updateReport && updateReport.items.length === 0 && updateReport.lineCandidates.length === 0 && ignoredCount > 0
            ? `已忽略 ${ignoredCount} 项升级提示`
            : updateSummaryText(updateReport ?? { items: [], lineCandidates: [], warnings: [] });

  return (
    <div className="panel-stack">
      <section className="panel" data-diagnostics-issues>
        <header className="panel-head">
          <div>
            <h2>需要处理</h2>
            <p>{issues.length > 0 ? `${issues.length} 项` : "没有待处理事项"}</p>
          </div>
        </header>

        {issues.length > 0 ? (
          <div className="todo-list is-static">
            {issues.map((issue) => (
              <div className="todo-item" key={`${issue.kind}-${issue.title}`}>
                <span className={`dot${issue.kind === "other" ? "" : " amber"}`} />
                <span className="todo-text">
                  <span className="todo-title">{issue.title}</span>
                  <span className="todo-note">{issue.note}</span>
                </span>
                <button
                  className="btn sm ghost"
                  data-issue-action={issue.target}
                  onClick={() => focusIssue(issue.target)}
                >
                  {issue.action}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="todo-empty">
            <span className="dot green" />
            <div className="todo-text">
              <span className="todo-title">环境正常</span>
              <span className="todo-note">安装方式、shell 与配置都没有需要处理的项目。</span>
            </div>
          </div>
        )}
      </section>

      <section className="panel" data-diagnostics-env data-shell-mode={shellReady ? shellMode : "loading"}>
        <header className="panel-head">
          <div>
            <h2>环境</h2>
          </div>
          <Hint label="关于这一页">
            本页只读：不写 mise 配置、不改 shell profile。检查与更新只在你点击后执行；
            证据来自 mise 对本应用进程环境的观察。
          </Hint>
        </header>

        <div className="fact-list">
          <div className="fact">
            <div className="fact-main">
              <span className="fact-label">mise</span>
              <span className="fact-value mono">{shortVersion}</span>
              <span className="fact-note">
                {METHOD_LABEL[info.installMethod]} ·{" "}
                {updatePathNote(info.installMethod, info.selfUpdateAvailable)}
              </span>
            </div>
            <div className="fact-action">
              <button className="btn sm ghost" onClick={() => void runReveal()} disabled={!binaryDir}>
                打开目录
              </button>
            </div>
          </div>
          {revealError && <p className="error-text">{revealError}</p>}

          <details className="warning-details fact-detail" data-install-evidence>
            <summary>安装方式证据</summary>
            {method.status === "loading" && (
              <p className="muted note-line">正在读取安装方式证据…</p>
            )}
            {method.status === "error" && (
              <>
                <p className="error-text">证据链读取失败：{method.message}</p>
                <div className="actions">
                  <button className="btn sm" onClick={() => void loadMethod()}>
                    重试
                  </button>
                </div>
              </>
            )}
            {method.status === "ready" && (
              <>
                <p className="muted note-line">{evidenceSummary(method.report)}</p>
                <ul className="notes">
                  {method.report.evidence.map((item, index) => (
                    <li key={`${item.kind}-${index}`}>
                      <span className="mono">{EVIDENCE_KIND_LABEL[item.kind]}</span>
                      {item.detail}
                    </li>
                  ))}
                </ul>
                <dl className="kv">
                  <div>
                    <dt>可执行文件</dt>
                    <dd title={info.binaryPath}>{info.binaryPath}</dd>
                  </div>
                  <div>
                    <dt>平台</dt>
                    <dd>{info.platform ?? "未报告"}</dd>
                  </div>
                  <div>
                    <dt>版本号</dt>
                    <dd>{info.version}</dd>
                  </div>
                </dl>
              </>
            )}
          </details>

          <div className="fact">
            <div className="fact-main">
              <span className="fact-label">shell</span>
              <span className="fact-value">
                <span className={`dot${shellDot ? ` ${shellDot}` : ""}`} />
                {shell.status === "loading" ? "正在读取…" : SHELL_MODE_LABEL[shellMode]}
              </span>
              <span className="fact-note">
                {shellReady
                  ? `${shellModeBrief(shellMode)}；shims ${info.shimsOnPath ? "在" : "不在"} PATH`
                  : shell.status === "error"
                    ? "读取失败，展开查看原因"
                    : "正在读取 shell 集成状态…"}
              </span>
            </div>
          </div>

          <details className="warning-details fact-detail" data-shell-evidence ref={shellDetail}>
            <summary>证据与修复命令</summary>
            {shell.status === "error" && (
              <p className="error-text">shell 集成状态读取失败：{shell.message}</p>
            )}
            {shell.status === "ready" && (
              <>
                <p className="muted note-line">
                  {shellModeNote(shellMode, shell.report.shell)}
                </p>
                <p className="muted note-line">{shellEvidenceSummary(shell.report)}</p>
                <ul className="notes">
                  {shell.report.evidence.map((item, index) => (
                    <li key={`${item.kind}-${index}`}>
                      <span className="mono">{SHELL_EVIDENCE_KIND_LABEL[item.kind]}</span>
                      {item.detail}
                    </li>
                  ))}
                </ul>
                <dl className="kv">
                  <div>
                    <dt>shell</dt>
                    <dd>{shellNameValue(info.shell)}</dd>
                  </div>
                  <div>
                    <dt>activate（doctor）</dt>
                    <dd>{info.activated ? "已启用" : "未启用"}</dd>
                  </div>
                  <div>
                    <dt>shims 在 PATH</dt>
                    <dd>{info.shimsOnPath ? "是" : "否"}</dd>
                  </div>
                  <div>
                    <dt>shims 目录</dt>
                    <dd title={info.shimsDir ?? ""}>{info.shimsDir ?? "未报告"}</dd>
                  </div>
                  <div>
                    <dt>缓存目录</dt>
                    <dd title={info.cacheDir ?? ""}>{info.cacheDir ?? "未报告"}</dd>
                  </div>
                </dl>
                {shellMode !== "activated" && (
                  <div data-shell-repair>
                    <p className="muted note-line">{shellRepairNote(shellMode)}</p>
                    <ul className="notes">
                      {shellRepairGuide(shell.report.shell, info.platform).map((step) => (
                        <li key={step.shell}>
                          <span className="muted">
                            {step.shell}：把下面一行加进{" "}
                          </span>
                          <span className="mono">{step.profile}</span>
                          {/* 命令用代码块：整行不折，长命令横向滚动，避免在 token 中间断开。 */}
                          <pre className="command">{step.command}</pre>
                        </li>
                      ))}
                    </ul>
                    {!info.shimsOnPath && (
                      <div data-shims-path-fix>
                        <p className="muted note-line">
                          Windows 的 cmd 不支持 mise activate。把 shims 加入用户 PATH 后，
                          新开的 cmd 才能找到 mise 装好的命令。若系统里已安装同名程序（如 java），
                          系统 PATH 排在用户 PATH 之前，cmd 仍可能命中旧版本；要用 mise 的版本，
                          请改用 PowerShell 并确保 activate 已生效，或移除旧版本。
                        </p>
                        <div className="actions">
                          <button
                            className="btn sm"
                            data-shims-path-append
                            disabled={pathFix === "busy" || pathFix === "done"}
                            onClick={() => void fixShimsPath()}
                          >
                            {pathFix === "idle"
                              ? "把 shims 加入用户 PATH"
                              : pathFix === "confirm"
                                ? "确认加入（只对新终端生效）"
                                : pathFix === "busy"
                                  ? "写入中…"
                                  : "已加入"}
                          </button>
                        </div>
                        {pathFixNote && (
                          <p className="note-line" data-shims-path-note>
                            {pathFixNote}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
                <p className="muted note-line">
                  结论来自 mise doctor 对本应用进程环境的观察，你的终端可能不同。
                </p>
              </>
            )}
          </details>

          <div className="fact">
            <div className="fact-main">
              <span className="fact-label">配置</span>
              <span className="fact-value">
                {info.configFiles.length} 个生效
                {info.ignoredConfigFiles.length > 0
                  ? ` · ${info.ignoredConfigFiles.length} 个忽略`
                  : ""}
              </span>
              <span className="fact-note">
                {warnings.issues > 0
                  ? `${warnings.issues} 条告警${warnings.advisories > 0 ? ` · ${warnings.advisories} 条提示` : ""}`
                  : warnings.advisories > 0
                    ? `${warnings.advisories} 条顺序提示`
                    : "doctor 没有报告告警"}
              </span>
            </div>
          </div>

          <details className="warning-details fact-detail" data-doctor-warnings ref={warningDetail}>
            <summary>配置文件与告警</summary>
            <p className="muted note-line">生效的配置文件</p>
            {info.configFiles.length > 0 ? (
              <ul className="notes">
                {info.configFiles.map((file) => (
                  <li key={file}>
                    <span className="mono">{file}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted note-line">没有生效的配置文件。</p>
            )}

            {info.ignoredConfigFiles.length > 0 && (
              <>
                <p className="muted note-line">被忽略的配置</p>
                <ul className="notes">
                  {info.ignoredConfigFiles.map((file) => (
                    <li key={file}>
                      <span className="mono">{file}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {warnings.advisories > 0 && (
              <p className="muted note-line">
                顺序提示只说明启动本应用的进程 PATH，不代表你的终端。在终端执行{" "}
                <span className="mono">which node</span>（Windows 为{" "}
                <span className="mono">where node</span>），应指向 mise 的 shims。
              </p>
            )}

            {info.warnings.length > 0 ? (
              <pre className="warning-box">{info.warnings.join("\n\n")}</pre>
            ) : (
              <p className="muted note-line">doctor 没有报告告警。</p>
            )}
          </details>
        </div>
      </section>

      <section className="panel" data-diagnostics-update ref={updatePanel}>
        <header className="panel-head">
          <div>
            <h2>更新</h2>
          </div>
        </header>

        <div className="fact-list">
          <LifecycleGuide
            action="update"
            platform={platform}
            onRedetect={onRedetect}
            variant="row"
            currentVersion={shortVersion}
            note="不改变已安装的工具版本。"
          />
          <AppUpdateCard />
        </div>
      </section>

      <section className="panel" data-outdated>
        <header className="panel-head">
          <div>
            <h2>工具版本</h2>
            <p>{updateNote}</p>
          </div>
          <button
            className="btn sm"
            data-diagnostics-check-updates
            onClick={onCheckUpdates}
            disabled={updates.status === "checking"}
          >
            {updates.status === "checking" ? "检查中…" : "检查更新"}
          </button>
        </header>

        <p className="muted note-line">
          只检查全局配置中已安装的工具；项目配置与环境变量管理的不在此处升级。启动检查可在设置里关闭。
        </p>

        {updates.status === "error" && (
          <p className="error-text" data-diagnostics-update-error>
            {updates.message}
          </p>
        )}

        {updates.status === "checking" && (
          <p className="muted note-line" data-diagnostics-update-checking>
            正在调用 mise 解析目标版本…
          </p>
        )}

        {ignoredCount > 0 && (
          <p className="muted note-line" data-diagnostics-ignored>
            已忽略 {ignoredCount} 项升级提示；有新版本时会再次提醒，可在设置页恢复。
          </p>
        )}

        {updateReport && (
          <>
            {updates.status === "error" && (
              <p className="muted note-line">下面保留的是上一次检查的结果，可能已过期。</p>
            )}

            {updateReport.items.length > 0 && (
              <>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>工具</th>
                        <th>当前</th>
                        <th>目标版本</th>
                        <th>配置请求</th>
                      </tr>
                    </thead>
                    <tbody>
                      {updateReport.items.map((item) => (
                        <tr key={item.tool} title={item.releaseUrl ?? undefined}>
                          <td className="mono strong">{item.tool}</td>
                          <td className="mono">{item.current}</td>
                          <td className="mono strong" data-diagnostics-target={item.tool}>
                            {item.target}
                          </td>
                          <td className="mono muted">
                            {item.requested}
                            <span className="diagnostics-policy">{updatePolicyText(item)}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="actions">
                  <button
                    className="btn primary sm"
                    data-diagnostics-upgrade
                    onClick={() => onOpenUpgrade(null)}
                  >
                    一键升级 · {updateReport.items.length} 项
                  </button>
                  <span className="muted note-line">升级前会展示计划并确认；默认不会跨版本线。</span>
                </div>
              </>
            )}

            {updateReport.lineCandidates.length > 0 && (
              <details className="upgrade-section upgrade-secondary diagnostics-lines" data-diagnostics-lines>
                <summary className="upgrade-group-title">
                  其他版本线（可选）· {updateReport.lineCandidates.length} 项
                </summary>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>工具</th>
                        <th>当前</th>
                        <th>目标线</th>
                        <th>目标版本</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {updateReport.lineCandidates.map((candidate) => (
                        <tr key={`${candidate.tool}-${candidate.targetLine}`} title={candidate.releaseUrl ?? undefined}>
                          <td className="mono strong">{candidate.tool}</td>
                          <td className="mono">{candidate.current}</td>
                          <td>
                            <span className="pill amber">{candidate.targetLine}</span>
                          </td>
                          <td className="mono strong">{candidate.target}</td>
                          <td>
                            <button
                              className="btn sm ghost"
                              data-diagnostics-line-upgrade={`${candidate.tool}@${candidate.targetLine}`}
                              onClick={() =>
                                onOpenUpgrade({
                                  tool: candidate.tool,
                                  candidateLine: candidate.targetLine
                                })
                              }
                            >
                              查看
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}

            {updateReport.items.length === 0 &&
              updateReport.lineCandidates.length === 0 &&
              ignoredCount === 0 && (
                <p className="muted note-line" data-outdated-empty>
                  所有全局配置工具都是最新版本。
                </p>
              )}

            {updateReport.warnings.length > 0 && (
              <ul className="notes upgrade-warnings">
                {updateReport.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section className="panel" data-history-card data-history-state={history.status}>
        <header className="panel-head">
          <div>
            <h2>
              操作历史
              <Hint label="操作历史说明">{HISTORY_NOTE}</Hint>
            </h2>
            <p>
              {history.status === "ready"
                ? `${history.view.total} 条记录`
                : history.status === "error"
                  ? "不可用"
                  : "正在读取…"}
            </p>
          </div>
        </header>

        {history.status === "error" && (
          <>
            <p className="error-text" data-history-error>
              {historyUnavailableText(history.message)}
            </p>
            <p className="muted note-line">{HISTORY_UNAVAILABLE_NOTE}</p>
            {history.failure?.path ? (
              <p className="muted note-line mono">数据库位置：{history.failure.path}</p>
            ) : null}
            <div className="actions">
              <button className="btn sm" onClick={() => void loadHistory()}>
                重试
              </button>
              <button className="btn sm" disabled>
                导出
              </button>
              <button className="btn sm" disabled>
                {historyClearLabel(false)}
              </button>
            </div>
          </>
        )}

        {history.status === "ready" && (
          <>
            {historyEvents.length === 0 ? (
              <p className="muted note-line" data-history-empty>
                {HISTORY_EMPTY_TEXT}
              </p>
            ) : (
              <>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>时间</th>
                        <th>动作</th>
                        <th>结果</th>
                        <th>退出码</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleEvents.map((event, index) => (
                        <tr key={`${event.at}-${index}`} data-history-row>
                          <td className="mono">{historyTimestamp(event.at)}</td>
                          <td title={event.message ?? undefined}>{historyActionText(event)}</td>
                          <td>
                            <span className={`pill ${historyOutcomeTone(event.outcome)}`}>
                              {historyOutcomeLabel(event.outcome)}
                            </span>
                          </td>
                          <td className="mono">{event.exitCode ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {historyEvents.length > HISTORY_PREVIEW && (
                  <div className="actions">
                    <button
                      className="btn sm ghost"
                      onClick={() => setShowAllHistory((current) => !current)}
                    >
                      {showAllHistory ? "收起" : `显示更多（${historyEvents.length - HISTORY_PREVIEW} 条）`}
                    </button>
                  </div>
                )}
                {history.view.total > historyEvents.length && (
                  <p className="muted note-line">
                    更早的 {history.view.total - historyEvents.length} 条未载入；导出可看全部。
                  </p>
                )}
              </>
            )}

            {historyActionError && <p className="error-text">{historyActionError}</p>}
            {exported && (
              <p className="muted note-line mono" data-history-export>
                {historyExportDone(exported.path, exported.count)}
              </p>
            )}

            <p className="muted note-line">{HISTORY_EXPORT_WARNING}</p>
            <div className="actions">
              <button
                className="btn sm"
                onClick={() => void runExport()}
                disabled={history.view.total === 0}
              >
                导出为 Markdown
              </button>
              <button
                className="btn sm"
                onClick={() => void runClear()}
                disabled={history.view.total === 0}
              >
                {historyClearLabel(confirmClear)}
              </button>
              {confirmClear && (
                <button className="btn sm ghost" onClick={() => setConfirmClear(false)}>
                  取消清空
                </button>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

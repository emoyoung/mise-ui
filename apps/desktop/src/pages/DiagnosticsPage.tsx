import { useCallback, useEffect, useState } from "react";
import {
  checkOutdated,
  clearHistory,
  detectInstallMethod,
  detectShellIntegration,
  errorText,
  exportHistory,
  historyFailure,
  listHistory,
  type HistoryExport,
  type HistoryFailure,
  type HistoryView,
  type InstallMethodReport,
  type OutdatedTool,
  type ShellIntegrationReport
} from "../api";
import { LifecycleGuide } from "../features/lifecycle/LifecycleGuide";
import { AppUpdateCard } from "../features/updater/AppUpdateCard";
import type { ReadyState } from "../appTypes";
import {
  EVIDENCE_KIND_LABEL,
  HISTORY_EMPTY_TEXT,
  HISTORY_EXPORT_WARNING,
  HISTORY_NOTE,
  HISTORY_UNAVAILABLE_NOTE,
  METHOD_LABEL,
  SHELL_EVIDENCE_KIND_LABEL,
  SHELL_MODE_LABEL,
  SHELL_MODE_PILL,
  SHELL_MODE_TONE,
  evidenceSummary,
  historyActionText,
  historyClearLabel,
  historyExportDone,
  historyOutcomeLabel,
  historyOutcomeTone,
  historySummaryText,
  historyTimestamp,
  historyUnavailableText,
  methodNote,
  shellEvidenceSummary,
  shellModeNote,
  shellRepairGuide,
  shellRepairNote
} from "../viewModel";

type OutdatedState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; list: OutdatedTool[] };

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

/** 诊断页只显示最近 20 条；更早的记录留在库里，由导出查看。 */
const HISTORY_LIMIT = 20;

export function DiagnosticsPage({
  state,
  platform,
  onRedetect
}: {
  state: ReadyState;
  platform: string;
  onRedetect: () => void;
}) {
  const { info } = state;
  const [outdated, setOutdated] = useState<OutdatedState>({ status: "idle" });
  const [method, setMethod] = useState<MethodState>({ status: "loading" });
  const [shell, setShell] = useState<ShellState>({ status: "loading" });
  const [history, setHistory] = useState<HistoryState>({ status: "loading" });
  const [confirmClear, setConfirmClear] = useState(false);
  const [exported, setExported] = useState<HistoryExport | null>(null);
  const [historyActionError, setHistoryActionError] = useState<string | null>(null);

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

  // 只读一次 `mise doctor --json`；点「重新读取状态」才会再跑。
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
    } catch (error) {
      const failure = historyFailure(error);
      setHistory({ status: "error", failure, message: failure?.message ?? errorText(error) });
    }
  }, [confirmClear]);

  const runCheck = useCallback(async () => {
    setOutdated({ status: "loading" });
    try {
      const list = await checkOutdated();
      setOutdated({ status: "done", list });
    } catch (error) {
      setOutdated({ status: "error", message: errorText(error) });
    }
  }, []);

  // 结论只来自 `detect_shell_integration`；读取中或失败时不借用 info 的布尔值猜模式。
  const shellMode = shell.status === "ready" ? shell.report.mode : "unknown";
  const shellName = shell.status === "ready" ? shell.report.shell : info.shell;

  return (
    <>
      <h2 className="section-title">mise 自身</h2>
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

        {method.status === "loading" && <p className="muted note-line">正在读取安装方式证据…</p>}
        {method.status === "error" && (
          <>
            <p className="error-text">证据链读取失败：{method.message}</p>
            <div className="actions">
              <button className="btn sm" onClick={() => void loadMethod()}>重试</button>
            </div>
          </>
        )}
        {method.status === "ready" && (
          <>
            <p className="muted note-line">{evidenceSummary(method.report)}</p>
            <details className="warning-details" data-install-evidence>
              <summary>展开安装方式证据（{method.report.evidence.length} 条）</summary>
              <ul className="notes">
                {method.report.evidence.map((item, index) => (
                  <li key={`${item.kind}-${index}`}>
                    <span className="mono">{EVIDENCE_KIND_LABEL[item.kind]}</span>
                    {item.detail}
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
      </section>

      <AppUpdateCard />

      {/* 按方式更新（M4-03）：入口在这里，但探测与执行都只在你点击后发生。 */}
      <LifecycleGuide action="update" platform={platform} onRedetect={onRedetect} />

      <h2 className="section-title">环境与配置</h2>
      <section className="card" data-shell-mode={shell.status === "ready" ? shellMode : "loading"}>
        <div className="card-head">
          <div>
            <span className="card-kicker">shell integration</span>
            <h2>{shell.status === "loading" ? "正在读取…" : SHELL_MODE_LABEL[shellMode]}</h2>
          </div>
          <span
            className={`pill ${shell.status === "ready" ? SHELL_MODE_TONE[shellMode] : ""}`}
          >
            {shell.status === "ready" ? SHELL_MODE_PILL[shellMode] : "读取中"}
          </span>
        </div>

        {shell.status === "ready" && <p>{shellModeNote(shellMode, shell.report.shell)}</p>}
        {shell.status === "loading" && (
          <p className="muted">正在读取 shell 集成状态…</p>
        )}
        {shell.status === "error" && (
          <p className="error-text">shell 集成状态读取失败：{shell.message}</p>
        )}

        <dl className="kv">
          <div><dt>shell</dt><dd>{info.shell ?? "未报告"}</dd></div>
          <div><dt>activate（doctor）</dt><dd>{info.activated ? "已启用" : "未启用"}</dd></div>
          <div><dt>shims 在 PATH</dt><dd>{info.shimsOnPath ? "是" : "否"}</dd></div>
          <div><dt>shims 目录</dt><dd title={info.shimsDir ?? ""}>{info.shimsDir ?? "未报告"}</dd></div>
          <div><dt>缓存目录</dt><dd title={info.cacheDir ?? ""}>{info.cacheDir ?? "未报告"}</dd></div>
        </dl>

        {shell.status === "ready" && (
          <>
            <p className="muted note-line">{shellEvidenceSummary(shell.report)}</p>
            <details className="warning-details" data-shell-evidence>
              <summary>展开 shell 集成证据（{shell.report.evidence.length} 条）</summary>
              <ul className="notes">
                {shell.report.evidence.map((item, index) => (
                  <li key={`${item.kind}-${index}`}>
                    <span className="mono">{SHELL_EVIDENCE_KIND_LABEL[item.kind]}</span>
                    {item.detail}
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}

        <details className="warning-details" data-shell-repair>
          <summary>手动修复说明（只给命令文本，不执行）</summary>
          <p className="muted note-line">{shellRepairNote(shellMode)}</p>
          {shell.status !== "loading" && shellMode !== "activated" && (
            <ul className="notes">
              {shellRepairGuide(shellName, info.platform).map((step) => (
                <li key={step.shell}>
                  <span className="mono">{step.profile}</span>
                  追加：<span className="mono">{step.command}</span>
                </li>
              ))}
            </ul>
          )}
        </details>

        <div className="actions">
          <button className="btn sm" onClick={() => void loadShell()} disabled={shell.status === "loading"}>
            {shell.status === "loading" ? "读取中…" : "重新读取状态"}
          </button>
        </div>
        <p className="muted note-line">
          结论来自 mise doctor 对本应用进程环境的观察，你的终端可能不同。只解释状态，不写入 shell profile，
          也不调用 mise activate。
        </p>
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

      <h2 className="section-title">工具与记录</h2>
      <section className="card">
        <div className="card-head">
          <div>
            <span className="card-kicker">mise outdated --json</span>
            <h2>工具版本更新检查</h2>
          </div>
          <button className="btn" onClick={() => void runCheck()} disabled={outdated.status === "loading"}>
            {outdated.status === "loading" ? "检查中…" : "检查更新"}
          </button>
        </div>
        <p className="muted">
          只读检查，仅在你点击时访问网络。升级请在「安装」页选择新版本。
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
          <p className="muted note-line">只报告现状。升级请在「安装」页选择新版本。</p>
        )}
      </section>

      <section className="card" data-history-card data-history-state={history.status}>
        <div className="card-head">
          <div>
            <span className="card-kicker">history.sqlite3</span>
            <h2>操作历史</h2>
          </div>
          <span className={`pill ${history.status === "ready" ? "" : "red"}`}>
            {history.status === "ready" ? `${history.view.total} 条记录` : "不可用"}
          </span>
        </div>
        <p className="muted">{HISTORY_NOTE}</p>

        {history.status === "loading" && <p className="muted note-line">正在读取操作历史…</p>}

        {history.status === "error" && (
          <>
            <p className="error-text" data-history-error>{historyUnavailableText(history.message)}</p>
            <p className="muted note-line">{HISTORY_UNAVAILABLE_NOTE}</p>
            {history.failure?.path ? (
              <p className="muted note-line mono">数据库位置：{history.failure.path}</p>
            ) : null}
            <div className="actions">
              <button className="btn sm" onClick={() => void loadHistory()}>重试</button>
              <button className="btn sm" disabled>导出</button>
              <button className="btn sm" disabled>{historyClearLabel(false)}</button>
            </div>
          </>
        )}

        {history.status === "ready" && (
          <>
            <p className="muted note-line">
              {historySummaryText(history.view.total, history.view.events.length)}
            </p>
            {history.view.events.length === 0 ? (
              <p className="muted note-line" data-history-empty>{HISTORY_EMPTY_TEXT}</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>时间</th><th>动作</th><th>结果</th><th>退出码</th></tr>
                  </thead>
                  <tbody>
                    {history.view.events.map((event, index) => (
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
            )}

            {historyActionError && <p className="error-text">{historyActionError}</p>}
            {exported && (
              <p className="muted note-line mono" data-history-export>
                {historyExportDone(exported.path, exported.count)}
              </p>
            )}

            <p className="warning">{HISTORY_EXPORT_WARNING}</p>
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
                <button className="btn sm ghost" onClick={() => setConfirmClear(false)}>取消清空</button>
              )}
            </div>
            <p className="muted note-line mono">数据库：{history.view.path}</p>
          </>
        )}
      </section>
    </>
  );
}

import { useCallback, useEffect, useState } from "react";
import {
  checkOutdated,
  detectInstallMethod,
  detectShellIntegration,
  errorText,
  type InstallMethodReport,
  type OutdatedTool,
  type ShellIntegrationReport
} from "../api";
import type { ReadyState } from "../appTypes";
import {
  EVIDENCE_KIND_LABEL,
  METHOD_LABEL,
  SHELL_EVIDENCE_KIND_LABEL,
  SHELL_MODE_LABEL,
  SHELL_MODE_PILL,
  SHELL_MODE_TONE,
  evidenceSummary,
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

export function DiagnosticsPage({ state }: { state: ReadyState }) {
  const { info } = state;
  const [outdated, setOutdated] = useState<OutdatedState>({ status: "idle" });
  const [method, setMethod] = useState<MethodState>({ status: "loading" });
  const [shell, setShell] = useState<ShellState>({ status: "loading" });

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
          结论来自 mise doctor 对本应用进程环境的观察，你自己的终端可能不同。只解释状态，不写入 shell profile，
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
          <p className="muted note-line">升级入口属于 M4；这里只报告现状。</p>
        )}
      </section>
    </>
  );
}

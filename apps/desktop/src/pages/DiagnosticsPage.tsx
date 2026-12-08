import { useCallback, useState } from "react";
import { checkOutdated, errorText, type OutdatedTool } from "../api";
import type { ReadyState } from "../appTypes";
import { METHOD_LABEL, methodNote, shellSummary } from "../viewModel";

type OutdatedState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; list: OutdatedTool[] };

export function DiagnosticsPage({ state }: { state: ReadyState }) {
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
          <p className="muted note-line">升级入口属于 M4；这里只报告现状。</p>
        )}
      </section>
    </>
  );
}

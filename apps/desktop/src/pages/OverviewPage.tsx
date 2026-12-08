import type { ReadyState } from "../appTypes";
import { METHOD_LABEL, methodNote, shellSummary, warningHeadline } from "../viewModel";

export function OverviewPage({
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


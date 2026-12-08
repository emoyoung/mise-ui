import { useCallback, useEffect, useMemo, useState } from "react";
import {
  checkOutdated,
  detectMise,
  errorText,
  isMiseMissing,
  isTauri,
  listTools,
  type InstallMethod,
  type MiseInfo,
  type OutdatedTool,
  type ToolInstall,
  type ToolVersion
} from "./api";

type View = "overview" | "tools" | "diagnostics";

type ReadyState = { info: MiseInfo; tools: ToolInstall[]; toolsError: string | null };

type LoadState =
  | { status: "loading" }
  | { status: "browser" }
  | { status: "missing"; message: string }
  | { status: "error"; message: string }
  | ({ status: "ready" } & ReadyState);

const METHOD_LABEL: Record<InstallMethod, string> = {
  winget: "WinGet",
  scoop: "Scoop",
  homebrew: "Homebrew",
  standalone: "独立安装",
  unknown: "不确定"
};

const VIEW_META: Record<View, { label: string; title: string; lead: string }> = {
  overview: {
    label: "概览",
    title: "本机 mise",
    lead: "只读检测：先确认 mise 在哪、什么版本、怎么装的；写入能力在 M2 才接入。"
  },
  tools: {
    label: "工具",
    title: "已安装工具",
    lead: "来自 mise ls --json 的真实清单：版本、安装路径、来源与激活状态，全部只读。"
  },
  diagnostics: {
    label: "诊断",
    title: "诊断与环境",
    lead: "安装方式、shell 集成与配置来源都只做解释；不修改 profile，不执行更新。"
  }
};

function methodNote(info: MiseInfo): string {
  if (info.installMethod === "winget") return "由 WinGet 管理；更新由 WinGet 完成，不使用 mise self-update。";
  if (info.installMethod === "scoop") return "由 Scoop 管理；更新由 Scoop 完成。";
  if (info.installMethod === "homebrew") return "由 Homebrew 管理；更新由 Homebrew 完成。";
  if (info.selfUpdateAvailable) return "独立安装；允许 mise self-update。M4 才提供执行入口。";
  return "未识别安装方式；只展示只读信息，不猜测更新命令。";
}

function shellSummary(info: MiseInfo): string {
  if (info.activated) return "activate 已启用";
  if (info.shimsOnPath) return "Shims 模式";
  return "未激活";
}

/** doctor 的告警常带多行 PATH 列表；概览只显示标题行，全文留在诊断页。 */
function warningHeadline(warning: string): string {
  const [headline] = warning.split("\n");
  return headline.length > 160 ? `${headline.slice(0, 160)}…` : headline;
}

export default function App() {
  const [view, setView] = useState<View>("overview");
  const [state, setState] = useState<LoadState>({ status: "loading" });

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

  const meta = VIEW_META[view];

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
          <div className="readonly-pill">M1 · 只读检测</div>
          <p>不安装、不升级、不写配置。</p>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="crumb">工作台 <span>/</span> {meta.label}</div>
          <div className="topbar-actions">
            <span className="phase">M1 scaffold</span>
            <button className="btn" onClick={() => void load()}>重新检测</button>
          </div>
        </header>

        <div className="content">
          <div className="page-head">
            <div>
              <h1>{meta.title}</h1>
              <p>{meta.lead}</p>
            </div>
            <span className="status-pill">只读</span>
          </div>

          {state.status === "loading" && <LoadingCard />}
          {state.status === "browser" && <BrowserCard />}
          {state.status === "missing" && <MissingCard message={state.message} />}
          {state.status === "error" && <ErrorCard message={state.message} onRetry={() => void load()} />}
          {state.status === "ready" && view === "overview" && (
            <OverviewPage state={state} onOpenTools={() => setView("tools")} onOpenDiagnostics={() => setView("diagnostics")} />
          )}
          {state.status === "ready" && view === "tools" && <ToolsPage state={state} />}
          {state.status === "ready" && view === "diagnostics" && <DiagnosticsPage state={state} />}
        </div>
      </main>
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
      <p>Windows 推荐使用 WinGet。确认后会调用系统包管理器；M1 只读阶段不自动执行。</p>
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
          <b>{shellSummary(info)}</b>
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
        <p>{methodNote(info)}</p>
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

type ToolRow = { tool: string; version: ToolVersion };

function flattenTools(tools: ToolInstall[]): ToolRow[] {
  return tools
    .flatMap((tool) => tool.versions.map((version) => ({ tool: tool.name, version })))
    .sort((a, b) => a.tool.localeCompare(b.tool) || a.version.version.localeCompare(b.version.version));
}

function ToolsPage({ state }: { state: ReadyState }) {
  const [query, setQuery] = useState("");
  const { tools, toolsError } = state;

  const rows = useMemo(() => flattenTools(tools), [tools]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter(
      (row) =>
        row.tool.toLowerCase().includes(needle) ||
        row.version.version.toLowerCase().includes(needle) ||
        (row.version.source?.path ?? "").toLowerCase().includes(needle)
    );
  }, [rows, query]);

  const missingPath = rows.filter((row) => !row.version.installPath).length;

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <span className="card-kicker">只读清单</span>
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
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={`${row.tool}-${row.version.version}`}>
                  <td className="mono strong">{row.tool}</td>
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {missingPath > 0 && (
        <p className="warning note-line">
          有 {missingPath} 个版本没有安装路径：可能未安装，或 mise 未报告该字段。
        </p>
      )}
    </section>
  );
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
        <p>{methodNote(info)}</p>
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
            <h2>{shellSummary(info)}</h2>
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
        <p className="muted note-line">M1 只解释当前状态，不写入 shell profile；activate 引导属于 M4-04。</p>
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

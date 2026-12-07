import { useCallback, useEffect, useState } from "react";
import {
  detectMise,
  errorText,
  isMiseMissing,
  isTauri,
  listTools,
  type InstallMethod,
  type MiseInfo,
  type ToolInstall
} from "./api";

type LoadState =
  | { status: "loading" }
  | { status: "browser" }
  | { status: "missing"; message: string }
  | { status: "error"; message: string }
  | { status: "ready"; info: MiseInfo; tools: ToolInstall[]; toolsError: string | null };

const METHOD_LABEL: Record<InstallMethod, string> = {
  winget: "WinGet",
  scoop: "Scoop",
  homebrew: "Homebrew",
  standalone: "独立安装",
  unknown: "不确定"
};

function methodNote(info: MiseInfo): string {
  if (info.installMethod === "winget") return "由 WinGet 管理；更新由 WinGet 完成，不使用 mise self-update。";
  if (info.installMethod === "scoop") return "由 Scoop 管理；更新由 Scoop 完成。";
  if (info.installMethod === "homebrew") return "由 Homebrew 管理；更新由 Homebrew 完成。";
  if (info.selfUpdateAvailable) return "独立安装；允许 mise self-update。";
  return "未识别安装方式；只展示只读信息，不猜测更新命令。";
}

export default function App() {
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
          <button className="nav-item active">概览</button>
          <button className="nav-item" disabled>工具 · M1</button>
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
          <div className="crumb">工作台 <span>/</span> 概览</div>
          <div className="topbar-actions">
            <span className="phase">M1 scaffold</span>
            <button className="btn" onClick={() => void load()}>重新检测</button>
          </div>
        </header>

        <div className="content">
          <div className="page-head">
            <div>
              <h1>本机 mise</h1>
              <p>只读检测：先确认 mise 在哪、什么版本、怎么装的；写入能力在 M2 才接入。</p>
            </div>
            <span className="status-pill">只读</span>
          </div>

          {state.status === "loading" && <LoadingCard />}
          {state.status === "browser" && <BrowserCard />}
          {state.status === "missing" && <MissingCard message={state.message} />}
          {state.status === "error" && <ErrorCard message={state.message} onRetry={() => void load()} />}
          {state.status === "ready" && <ReadyView state={state} />}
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
      <p>执行只读命令：版本与 doctor --json。</p>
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

function ReadyView({ state }: { state: Extract<LoadState, { status: "ready" }> }) {
  const { info, tools, toolsError } = state;
  const activeCount = tools.reduce((sum, tool) => sum + tool.versions.filter((version) => version.active).length, 0);
  const installedCount = tools.reduce((sum, tool) => sum + tool.versions.filter((version) => version.installed).length, 0);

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
          <b>{info.activated ? "activate 已启用" : "Shims / 未激活"}</b>
          <small>{info.shimsOnPath ? "shims 在 PATH" : "shims 不在 PATH"}</small>
        </article>
        <article className="stat">
          <span>工具</span>
          <b>{tools.length} <em>个工具</em></b>
          <small>{installedCount} 个版本 · {activeCount} 个激活</small>
        </article>
      </section>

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
          <div><dt>可执行文件</dt><dd>{info.binaryPath}</dd></div>
          <div><dt>数据目录</dt><dd>{info.dataDir ?? "未报告"}</dd></div>
          <div><dt>配置目录</dt><dd>{info.configDir ?? "未报告"}</dd></div>
          <div><dt>配置文件</dt><dd>{info.configFiles.length ? info.configFiles.join(" · ") : "未报告"}</dd></div>
        </dl>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <span className="card-kicker">mise ls --json</span>
            <h2>已安装与配置工具</h2>
          </div>
          <span className="pill">来自本机</span>
        </div>
        {toolsError && <p className="warning">工具列表读取失败：{toolsError}</p>}
        {!toolsError && tools.length === 0 && <p className="muted">mise 没有返回任何工具。</p>}
        {tools.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>工具</th><th>已安装版本</th><th>配置请求</th><th>来源</th><th>状态</th></tr>
              </thead>
              <tbody>
                {tools.map((tool) => (
                  <tr key={tool.name}>
                    <td className="mono strong">{tool.name}</td>
                    <td className="mono">
                      {tool.versions.map((version) => (
                        <span className="version" key={`${tool.name}-${version.version}`}>
                          {version.version}
                        </span>
                      ))}
                    </td>
                    <td className="mono muted">
                      {tool.versions.map((version) => version.requestedVersion ?? "—").join(" · ")}
                    </td>
                    <td className="mono muted">
                      {tool.versions.map((version) => version.source?.path ?? "—").join(" · ")}
                    </td>
                    <td>
                      {tool.versions.map((version) => (
                        <span
                          className={`pill ${version.active ? "green" : version.installed ? "out" : "amber"}`}
                          key={`${tool.name}-${version.version}-state`}
                        >
                          {version.active ? "激活" : version.installed ? "已安装" : "未安装"}
                        </span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

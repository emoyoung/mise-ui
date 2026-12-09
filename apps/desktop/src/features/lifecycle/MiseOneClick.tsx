import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  installMiseFromGithub,
  planMiseDownload,
  type MiseDownloadPlan,
  type MiseInstallEvent
} from "../../api";
import { Hint } from "../../components/Hint";
import { NetworkHelp } from "../../components/NetworkHelp";
import { formatBytes, MISE_INSTALL_HINT } from "../../viewModel";

type State =
  | { status: "idle" }
  | { status: "planning" }
  | { status: "ready"; plan: MiseDownloadPlan }
  | {
      status: "running";
      phase: "download" | "extract" | "path";
      received: number;
      total: number;
      /** 本次实际使用的下载通道；运行态也要能看见，不能只在计划里说一次。 */
      source: "cdn" | "github";
    }
  | { status: "done"; version: string; pathChanged: boolean }
  | { status: "error"; message: string };

/**
 * 一键安装 mise（M6-03 / ADR-0034）。
 *
 * 交互只有三步：看计划 → 确认 → 看进度。计划里的体积与目标目录是**唯一**需要
 * 用户理解的信息，其余解释收进 `?` 提示。
 *
 * 刻意不做的事：不自动重试、不静默改 PATH、不覆盖已有 mise——三种情况都直接
 * 显示原因，让用户决定下一步。
 */
export function MiseOneClick({
  onInstalled,
  onOpenSettings
}: {
  onInstalled?: () => void;
  onOpenSettings?: () => void;
}) {
  const [state, setState] = useState<State>({ status: "idle" });

  useEffect(() => {
    let stop: (() => void) | undefined;
    let disposed = false;
    listen<MiseInstallEvent>("mise-install://progress", (event) => {
      const payload = event.payload;
      if (payload.phase === "download") {
        setState((prev) =>
          prev.status === "running"
            ? { ...prev, phase: "download", received: payload.received, total: payload.total }
            : {
                status: "running",
                phase: "download",
                received: payload.received,
                total: payload.total,
                source: "cdn"
              }
        );
      } else if (payload.phase === "extract" || payload.phase === "path") {
        setState((prev) =>
          prev.status === "running" ? { ...prev, phase: payload.phase } : prev
        );
      } else if (payload.phase === "done") {
        setState({
          status: "done",
          version: payload.result.version,
          pathChanged: payload.result.pathChanged
        });
        onInstalled?.();
      } else {
        setState({ status: "error", message: payload.message });
      }
    })
      .then((unlisten) => {
        if (disposed) unlisten();
        else stop = unlisten;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      stop?.();
    };
  }, [onInstalled]);

  const startPlan = useCallback(() => {
    setState({ status: "planning" });
    planMiseDownload()
      .then((plan) => setState({ status: "ready", plan }))
      .catch((error: unknown) =>
        setState({ status: "error", message: error instanceof Error ? error.message : String(error) })
      );
  }, []);

  const confirm = useCallback((plan: MiseDownloadPlan) => {
    setState({ status: "running", phase: "download", received: 0, total: 0, source: plan.source });
    installMiseFromGithub(true).catch((error: unknown) =>
      setState({ status: "error", message: error instanceof Error ? error.message : String(error) })
    );
  }, []);

  if (state.status === "idle") {
    return (
      <button className="btn primary" data-mise-install-start onClick={startPlan}>
        一键安装 mise
      </button>
    );
  }

  if (state.status === "planning") {
    return <p className="muted note-line">正在查询最新版本…</p>;
  }

  if (state.status === "error") {
    return (
      <div >
        <p className="error-text" data-mise-install-error>
          {state.message}
        </p>
        <NetworkHelp message={state.message} onOpenSettings={onOpenSettings} />
        <div className="actions">
          <button className="btn" onClick={startPlan}>
            重试
          </button>
        </div>
      </div>
    );
  }

  if (state.status === "ready") {
    const { plan } = state;
    return (
      <div  data-mise-install-plan>
        <p className="strong">
          mise {plan.version}
          <Hint label="一键安装">{MISE_INSTALL_HINT}</Hint>
        </p>
        <p className="muted note-line">
          {plan.asset.bytes > 0 ? `下载 ${formatBytes(plan.asset.bytes)} → ` : "下载 → "}
          安装到 <span className="mono">{plan.binDir}</span>
          <span className="mono"> · {plan.source === "cdn" ? "官方 CDN" : "GitHub"}</span>
        </p>
        {plan.alreadyInstalled ? (
          <p className="warning note-line">{plan.exePath} 已存在，不会覆盖。如需重装，请先移除该文件。</p>
        ) : (
          <div className="actions">
            <button className="btn primary" data-mise-install-confirm onClick={() => confirm(plan)}>
              安装
            </button>
            <button className="btn ghost" onClick={() => setState({ status: "idle" })}>
              取消
            </button>
          </div>
        )}
      </div>
    );
  }

  if (state.status === "running") {
    const percent =
      state.phase === "download" && state.total > 0
        ? Math.min(100, Math.round((state.received / state.total) * 100))
        : null;
    const label =
      state.phase === "download"
        ? percent === null
          ? "正在下载…"
          : `正在下载 ${percent}%`
        : state.phase === "extract"
          ? "正在解压…"
          : "正在写入 PATH…";
    return (
      <div  data-mise-install-running>
        <p className="muted note-line">{label}</p>
        <p className="install-source">
          下载源：{state.source === "cdn" ? "官方 CDN（mise.jdx.dev）" : "GitHub Release"}
        </p>
        {percent !== null && (
          <div className="batch-bar" aria-hidden="true">
            <span style={{ width: `${percent}%` }} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div  data-mise-install-done>
      <p className="install-ok">mise {state.version} 已安装</p>
      <p className="muted note-line">
        {state.pathChanged
          ? "已加入用户 PATH，需要新开终端才能使用 mise 命令。"
          : "PATH 里已有该目录，无需改动。"}
      </p>
    </div>
  );
}

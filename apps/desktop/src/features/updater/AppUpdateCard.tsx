import { useCallback, useState } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { errorText } from "../../api";
import { APP_UPDATE_LABEL, appUpdateTone } from "../../viewModel";

/**
 * 应用自身的更新（M5-03）。
 *
 * 三条约束，都是为了不让"自动更新"变成用户没同意就换掉他们的工具：
 * 1. **只在用户点击时检查**，没有定时器、没有启动时查询（ADR-0006 的同一原则）；
 * 2. 发现新版本后不自动下载，必须先展示版本与说明，再让用户点「下载并安装」；
 * 3. 安装完成后不自动重启，明确告诉用户"下次启动生效"。
 *
 * 更新包由 Tauri 的签名机制校验：公钥在 `tauri.conf.json`，私钥只在发布机上。
 * 验签失败时插件会直接报错，这里原样展示，不吞掉。
 */
type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "current"; checkedAt: string }
  | { kind: "available"; update: Update }
  | { kind: "downloading"; update: Update }
  | { kind: "downloaded"; update: Update }
  | { kind: "installing"; update: Update }
  | { kind: "installed"; version: string }
  | { kind: "error"; message: string };

const NO_TIMER_NOTE = "不会自动检查，也不会在你没点之前下载任何东西。";

export function AppUpdateCard() {
  const [state, setState] = useState<UpdateState>({ kind: "idle" });

  const runCheck = useCallback(async () => {
    setState({ kind: "checking" });
    try {
      const update = await check();
      setState(
        update
          ? { kind: "available", update }
          : { kind: "current", checkedAt: new Date().toLocaleTimeString() }
      );
    } catch (error) {
      setState({ kind: "error", message: errorText(error) });
    }
  }, []);

  /**
   * 下载与安装分成两步，不是交互花活：`download()` 内部完成验签，
   * 失败会直接抛错，所以「下载完成」本身就等于「这个包可以用」。
   * 让用户先看到这一点，再决定装不装——而不是点一次就把应用换掉。
   */
  const runDownload = useCallback(async (update: Update) => {
    setState({ kind: "downloading", update });
    try {
      await update.download();
      setState({ kind: "downloaded", update });
    } catch (error) {
      // 验签失败、网络中断都会走到这里；原因必须原样给出。
      setState({ kind: "error", message: errorText(error) });
    }
  }, []);

  const runInstall = useCallback(async (update: Update) => {
    setState({ kind: "installing", update });
    try {
      await update.install();
      setState({ kind: "installed", version: update.version });
    } catch (error) {
      setState({ kind: "error", message: errorText(error) });
    }
  }, []);

  return (
    <section className="card" data-app-update={state.kind}>
      <div className="card-head">
        <div>
          <span className="card-kicker">app update</span>
          <h2>应用自身更新</h2>
        </div>
        <span className={`pill ${appUpdateTone(state.kind)}`}>{APP_UPDATE_LABEL[state.kind]}</span>
      </div>

      {state.kind === "idle" && <p className="muted">检查 mise-ui 自身是否有新版本。{NO_TIMER_NOTE}</p>}

      {state.kind === "checking" && <p className="muted">正在向发布地址查询最新版本…</p>}

      {state.kind === "current" && (
        <p className="muted">
          已是最新版本（{state.checkedAt} 检查）。{NO_TIMER_NOTE}
        </p>
      )}

      {state.kind === "available" && (
        <>
          <p className="note-line">
            发现新版本 <span className="mono strong">{state.update.version}</span>
            {state.update.date ? ` · 发布于 ${state.update.date}` : ""}
          </p>
          {state.update.body && <p className="muted note-line">{state.update.body}</p>}
          <p className="muted">下载后会先验签，验签不通过不会安装。</p>
        </>
      )}

      {state.kind === "downloading" && (
        <p className="muted">
          正在下载 <span className="mono">{state.update.version}</span> 并校验签名…
        </p>
      )}

      {state.kind === "downloaded" && (
        <p className="muted note-line">
          <span className="mono strong">{state.update.version}</span> 已下载并通过签名校验；
          装不装由你决定。
        </p>
      )}

      {state.kind === "installing" && (
        <p className="muted">
          正在下载并安装 <span className="mono">{state.update.version}</span>…不要关闭应用。
        </p>
      )}

      {state.kind === "installed" && (
        <p className="muted note-line">
          已安装 <span className="mono strong">{state.version}</span>，下次启动生效。
        </p>
      )}

      {state.kind === "error" && <p className="warning note-line">{state.message}</p>}

      <div className="actions">
        {(state.kind === "idle" || state.kind === "current" || state.kind === "error") && (
          <button className="btn" data-app-update-check onClick={() => void runCheck()}>
            {state.kind === "idle" ? "检查更新" : "再检查一次"}
          </button>
        )}
        {state.kind === "available" && (
          <button className="btn primary" data-app-update-download onClick={() => void runDownload(state.update)}>
            下载 · {state.update.version}
          </button>
        )}
        {state.kind === "downloaded" && (
          <button className="btn primary" data-app-update-install onClick={() => void runInstall(state.update)}>
            立即安装 · {state.update.version}
          </button>
        )}
      </div>
    </section>
  );
}

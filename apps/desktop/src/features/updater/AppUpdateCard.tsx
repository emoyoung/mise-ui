import { useCallback, useState } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { errorText } from "../../api";
import { APP_VERSION } from "../../appTypes";
import { APP_UPDATE_LABEL, appUpdateTone } from "../../viewModel";

/**
 * 应用自身的更新（M5-03）。
 *
 * 形态是「一行结论 + 一个动作」（M7-22）：版本号在左，阶段与版本在中间，
 * 右侧只放当前这一步能做的事；说明与发布说明收在展开区，不占首屏。
 *
 * 三条约束，都是为了不让"自动更新"变成用户没同意就换掉他们的工具：
 * 1. **只在用户点击时检查**，没有定时器、没有启动时查询（ADR-0006 的同一原则）；
 * 2. 发现新版本后不自动下载，必须先展示版本与说明，再让用户点「下载」；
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

  const tone = appUpdateTone(state.kind);
  const dot =
    state.kind === "current" || state.kind === "installed" ? " green" : tone ? ` ${tone}` : "";

  // 阶段标签只说状态；版本号与检查时间补在同一行，避免再起一段说明。
  const detail =
    state.kind === "current"
      ? ` · ${state.checkedAt} 检查`
      : state.kind === "available" || state.kind === "downloaded" || state.kind === "downloading" || state.kind === "installing"
        ? ` · ${state.update.version}`
        : state.kind === "installed"
          ? ` · ${state.version}`
          : "";

  return (
    <>
      <div className="fact" data-app-update={state.kind}>
        <div className="fact-main">
          <span className="fact-label">本应用</span>
          <span className="fact-value">
            <span className={`dot${dot}`} />
            <span className="mono">v{APP_VERSION}</span>
          </span>
          <span className="fact-note">
            {APP_UPDATE_LABEL[state.kind]}
            {detail}
          </span>
        </div>
        <div className="fact-action">
          {(state.kind === "idle" || state.kind === "current" || state.kind === "error") && (
            <button className="btn sm" data-app-update-check onClick={() => void runCheck()}>
              {state.kind === "idle" ? "检查更新" : "再检查一次"}
            </button>
          )}
          {state.kind === "available" && (
            <button
              className="btn sm"
              data-app-update-download
              onClick={() => void runDownload(state.update)}
            >
              下载 · {state.update.version}
            </button>
          )}
          {state.kind === "downloading" && (
            <button className="btn sm" disabled>
              下载中…
            </button>
          )}
          {state.kind === "downloaded" && (
            <button
              className="btn sm"
              data-app-update-install
              onClick={() => void runInstall(state.update)}
            >
              安装 · {state.update.version}
            </button>
          )}
          {state.kind === "installing" && (
            <button className="btn sm" disabled>
              安装中…
            </button>
          )}
        </div>
      </div>

      {state.kind === "available" && (
        <div className="fact-expand">
          <p className="muted">
            发现新版本 <span className="mono strong">{state.update.version}</span>
            {state.update.date ? ` · 发布于 ${state.update.date}` : ""}
          </p>
          {state.update.body && <p className="muted note-line">{state.update.body}</p>}
          <p className="muted note-line">下载后会先验签；验签不通过不会安装。</p>
        </div>
      )}

      {state.kind === "error" && (
        <div className="fact-expand">
          <p className="error-text">{state.message}</p>
        </div>
      )}
    </>
  );
}

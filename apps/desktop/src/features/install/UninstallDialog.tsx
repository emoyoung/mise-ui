import { useCallback, useEffect, useRef, useState } from "react";

import {
  errorText,
  executeUninstall,
  planUninstall,
  type UninstallPlan,
  type UninstallResult
} from "../../api";
import { useDialogFocus } from "../../focus";

type Panel =
  | { status: "planning" }
  | { status: "confirm"; plan: UninstallPlan }
  | { status: "running"; plan: UninstallPlan }
  | { status: "done"; result: UninstallResult }
  | { status: "error"; message: string; plan: UninstallPlan | null };

/**
 * 卸载确认（M9-01）。
 *
 * 两个动作必须分开，因为 mise 的两个命令语义不同：
 * - `mise uninstall` 只删已安装文件，不改配置；
 * - `mise unuse --global` 只删配置请求，并顺带清理不再被引用的安装。
 *
 * 只卸载、不移配置时，工具会以「未安装」留在列表里，下次安装又回来——这句必须
 * 在确认前说清楚，而不是等用户发现「删不掉」再来问。
 *
 * `version === null` 表示卸载该工具的全部版本；此时若有全局声明，默认勾选
 * 「同时从全局配置移除」，因为用户的意图是「删掉这个工具」。
 */
export function UninstallDialog({
  tool,
  version,
  onClose,
  onDone
}: {
  tool: string;
  version: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [panel, setPanel] = useState<Panel>({ status: "planning" });
  const [removeConfig, setRemoveConfig] = useState(false);
  const panelRef = useRef<HTMLElement | null>(null);
  useDialogFocus(panelRef, { onEscape: onClose });

  const load = useCallback(
    async (withConfig: boolean) => {
      const plan = await planUninstall(tool, version, withConfig);
      setPanel({ status: "confirm", plan });
      setRemoveConfig(plan.removeConfig);
    },
    [tool, version]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // 先问一次「能不能移除配置」，再决定默认值：工具级卸载默认连配置一起删，
        // 版本级卸载默认只删版本（其他版本可能还要用）。
        const probe = await planUninstall(tool, version, false);
        if (cancelled) return;
        const preferred = version === null && probe.canRemoveConfig;
        setRemoveConfig(preferred);
        if (preferred) {
          const plan = await planUninstall(tool, version, true);
          if (!cancelled) setPanel({ status: "confirm", plan });
        } else {
          setPanel({ status: "confirm", plan: probe });
        }
      } catch (error) {
        if (!cancelled) setPanel({ status: "error", message: errorText(error), plan: null });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tool, version]);

  const toggleConfig = async (next: boolean) => {
    setRemoveConfig(next);
    setPanel({ status: "planning" });
    try {
      await load(next);
    } catch (error) {
      setPanel({ status: "error", message: errorText(error), plan: null });
    }
  };

  const confirm = async (plan: UninstallPlan) => {
    setPanel({ status: "running", plan });
    try {
      const result = await executeUninstall(plan, true);
      setPanel({ status: "done", result });
      onDone();
    } catch (error) {
      setPanel({ status: "error", message: errorText(error), plan });
    }
  };

  const plan =
    panel.status === "done"
      ? panel.result.plan
      : panel.status === "planning"
        ? null
        : panel.plan;
  const title = version ? `卸载 ${tool}@${version}` : `卸载 ${tool} 的全部版本`;

  return (
    <div
      className="overlay center"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={panelRef}
        tabIndex={-1}
        className="card plan-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="uninstallTitle"
        data-uninstall-dialog={panel.status}
      >
        <div className="card-head">
          <div>
            <span className="card-kicker">请确认</span>
            <h2 id="uninstallTitle">{title}</h2>
            <p className="muted note-line">卸载会删除已安装的文件，不影响其他工具。</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">×</button>
        </div>

        <div className="install-panel">
          {panel.status === "planning" && <p className="muted">正在生成计划…</p>}

          {plan && panel.status !== "done" && (
            <>
              <p className="install-note">
                <span className="mono">{plan.display}</span>
              </p>

              {plan.installPaths.length > 0 && (
                <p className="muted note-line" data-uninstall-paths>
                  将删除：
                  {plan.installPaths.slice(0, 2).join("、")}
                  {plan.installPaths.length > 2
                    ? ` 等 ${plan.installPaths.length} 个目录`
                    : ""}
                </p>
              )}

              {plan.active && (
                <p className="warning note-line">
                  这是当前默认版本；卸载后 {tool} 可能没有默认版本，需要重新选择。
                </p>
              )}

              {plan.canRemoveConfig && (
                <label className="check-row" data-uninstall-config-toggle>
                  <input
                    type="checkbox"
                    checked={removeConfig}
                    onChange={(event) => void toggleConfig(event.target.checked)}
                  />
                  <span>
                    同时从全局配置移除
                    {plan.requestedVersion ? `（${tool}@${plan.requestedVersion}）` : ""}
                  </span>
                </label>
              )}

              {plan.canRemoveConfig && !removeConfig && (
                <p className="muted note-line">
                  不移除配置的话，{tool} 会以「未安装」留在列表里，下次安装会重新下载。
                </p>
              )}

              {plan.removeConfig && plan.configDisplay && (
                <p className="muted note-line">
                  第二步：<span className="mono">{plan.configDisplay}</span>
                </p>
              )}

              {plan.otherSources.length > 0 && (
                <p className="warning note-line">
                  以下配置仍请求它：{plan.otherSources.join("、")}。
                  本应用只改全局 config.toml，这些文件需要自行处理，否则重新安装仍会出现。
                </p>
              )}
            </>
          )}

          {panel.status === "confirm" && (
            <div className="install-actions">
              <button className="btn" onClick={onClose}>取消</button>
              <button
                className="btn danger"
                data-uninstall-confirm
                onClick={() => void confirm(panel.plan)}
              >
                确认卸载
              </button>
            </div>
          )}

          {panel.status === "running" && <p className="muted">正在卸载，完成后会重新读取快照…</p>}

          {panel.status === "done" && (
            <>
              <p
                className={
                  panel.result.outcome.status === "succeeded" ? "install-ok" : "error-text"
                }
                data-uninstall-outcome={panel.result.outcome.status}
              >
                {panel.result.outcome.status === "succeeded"
                  ? panel.result.configOutcome
                    ? panel.result.configOutcome.status === "succeeded"
                      ? `已卸载 ${panel.result.plan.spec}，并从全局配置移除`
                      : `已卸载 ${panel.result.plan.spec}，但移除配置失败`
                    : `已卸载 ${panel.result.plan.spec}`
                  : `卸载失败（退出码 ${panel.result.outcome.exitCode ?? "未知"}）`}
              </p>

              {panel.result.configOutcome?.status === "failed" && (
                <p className="warning note-line">{panel.result.configOutcome.stderr}</p>
              )}

              {(panel.result.outcome.stdout ||
                panel.result.outcome.stderr ||
                panel.result.configOutcome?.stdout ||
                panel.result.configOutcome?.stderr) && (
                <pre className="install-output">
                  {[
                    panel.result.outcome.stdout,
                    panel.result.outcome.stderr,
                    panel.result.configOutcome?.stdout,
                    panel.result.configOutcome?.stderr
                  ]
                    .filter(Boolean)
                    .join("\n")
                    .trim()}
                </pre>
              )}

              <div className="install-actions">
                <button className="btn" onClick={onClose}>关闭</button>
              </div>
            </>
          )}

          {panel.status === "error" && (
            <>
              <p className="error-text">{panel.message}</p>
              <div className="install-actions">
                <button className="btn" onClick={onClose}>关闭</button>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

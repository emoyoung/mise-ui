import type { InstallPlan } from "../../api";
import type { InstallPanel } from "../../appTypes";
import { PREFLIGHT_LABEL, installOutcomeNote, installPlanNote, preflightNote } from "../../viewModel";

export function InstallPanelView({
  panel,
  confirmLabel = "确认安装",
  sourceNote,
  onConfirm,
  onCancel
}: {
  panel: InstallPanel;
  /** 确认按钮文案：安装用「确认安装」，切换默认版本用「确认切换」。 */
  confirmLabel?: string;
  /** 本次下载使用的源（M8-03）；为空时不显示，不猜。 */
  sourceNote?: string | null;
  onConfirm: (plan: InstallPlan, key: string) => void;
  onCancel: () => void;
}) {
  const plan = panel.status === "planning" ? null : panel.plan;

  return (
    <div className="install-panel" data-install-panel={panel.status}>
      {panel.status === "planning" && <p className="muted">正在生成计划…</p>}

      {plan && (
        <>
          <p className="install-note">{installPlanNote(plan)}</p>
          {sourceNote && <p className="install-source">下载源：{sourceNote}</p>}
          <p className="basket-preflight-note">
            执行前预检：{PREFLIGHT_LABEL[plan.preflight.kind]} · {preflightNote(plan.preflight)}
          </p>
          {plan.requiresConfirmation && (
            <p className="warning note-line">预检结论是「需确认」：确认后会立即写入，不会自动回退。</p>
          )}
          {plan.configNote && (
            <p className="warning note-line" data-plan-config-note>
              {plan.configNote}
            </p>
          )}
        </>
      )}

      {panel.status === "confirm" && (
        <div className="install-actions">
          <button className="btn" onClick={onCancel}>取消</button>
          <button
            className="btn primary"
            data-install-confirm
            onClick={() => onConfirm(panel.plan, panel.key)}
          >
            {confirmLabel}
          </button>
        </div>
      )}

      {panel.status === "running" && <p className="muted">正在执行，完成后会重新读取快照…</p>}

      {panel.status === "done" && (
        <>
          <p
            className={panel.result.outcome.status === "succeeded" ? "install-ok" : "error-text"}
            data-install-outcome={panel.result.outcome.status}
          >
            {installOutcomeNote(panel.result.outcome)}
          </p>
          {(panel.result.outcome.stdout || panel.result.outcome.stderr) && (
            <pre className="install-output">
              {panel.result.outcome.stdout || panel.result.outcome.stderr}
            </pre>
          )}
          <div className="install-actions">
            <button className="btn" onClick={onCancel}>关闭</button>
          </div>
        </>
      )}

      {panel.status === "error" && (
        <>
          <p className="error-text">{panel.message}</p>
          <div className="install-actions">
            <button className="btn" onClick={onCancel}>关闭</button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * 批量安装面板：计划 → 确认 → 运行（进度 + 滚动日志）→ 汇总。
 *
 * 日志只渲染尾部（`MAX_BATCH_LOG_LINES`），避免长输出把界面拖死；
 * 取消后不把剩余项说成失败——它们是「未执行」（ADR-0019）。
 */

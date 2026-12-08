import type { BatchPlan } from "../../api";
import {
  PREFLIGHT_LABEL,
  PREFLIGHT_TONE,
  batchConfirmNote,
  batchPlanNote,
  batchResultNote,
  type BatchDone,
  type BatchState
} from "../../viewModel";

export function BatchPanelView({
  batch,
  onConfirm,
  onCancel,
  onRetryFailed,
  onClose
}: {
  batch: BatchState;
  onConfirm: (plan: BatchPlan) => void;
  onCancel: () => void;
  onRetryFailed: (result: BatchDone) => void;
  onClose: () => void;
}) {
  if (batch.status === "planning") {
    return (
      <div className="batch-panel" data-batch-panel="planning">
        <p className="muted">正在生成批量计划…</p>
      </div>
    );
  }

  if (batch.status === "confirm") {
    return (
      <div className="batch-panel" data-batch-panel="confirm">
        <p className="install-note">{batchPlanNote(batch.plan)}</p>
        <p className="basket-preflight-note">{batchConfirmNote(batch.plan)}</p>
        <ul className="batch-plan-list">
          {batch.plan.plans.map((plan) => (
            <li className="batch-plan-row" key={`${plan.spec}-${plan.scope}`}>
              <span className={`pill ${PREFLIGHT_TONE[plan.preflight.kind]}`}>
                {PREFLIGHT_LABEL[plan.preflight.kind]}
              </span>
              <code className="batch-plan-spec">{plan.display}</code>
            </li>
          ))}
        </ul>
        <div className="install-actions">
          <button className="btn" onClick={onClose}>取消</button>
          <button
            className="btn primary"
            data-batch-confirm
            onClick={() => onConfirm(batch.plan)}
          >
            确认执行 {batch.plan.plans.length} 项
          </button>
        </div>
      </div>
    );
  }

  if (batch.status === "running") {
    const percent = batch.total === 0 ? 0 : Math.round((batch.index / batch.total) * 100);
    return (
      <div className="batch-panel" data-batch-panel="running">
        <div className="batch-progress">
          <div className="batch-progress-head">
            <span className="mono">{batch.spec || "准备中…"}</span>
            <span className="muted">
              第 {Math.min(batch.index + 1, batch.total)} / {batch.total} 项
            </span>
          </div>
          <div className="batch-bar" aria-hidden="true">
            <span style={{ width: `${percent}%` }} />
          </div>
        </div>
        <pre className="batch-log" data-batch-log>
          {batch.logs.map((entry) => entry.line).join("\n")}
        </pre>
        <div className="install-actions">
          <button className="btn" data-batch-cancel onClick={onCancel} disabled={batch.cancelRequested}>
            {batch.cancelRequested ? "正在取消…" : "取消执行"}
          </button>
        </div>
      </div>
    );
  }

  if (batch.status === "done") {
    return (
      <div className="batch-panel" data-batch-panel="done" data-batch-outcome={batch.result.cancelled ? "cancelled" : batch.result.failed > 0 ? "partial" : "success"}>
        <p className="install-note">{batchResultNote(batch.result)}</p>
        {batch.result.failedPlans.length > 0 && (
          <p className="muted note-line">
            失败项可以重试：会重新生成计划并再确认一次，不会直接复用旧计划。
          </p>
        )}
        <div className="install-actions">
          {batch.result.failedPlans.length > 0 && (
            <button className="btn" data-batch-retry onClick={() => onRetryFailed(batch.result)}>
              重试失败项（{batch.result.failedPlans.length}）
            </button>
          )}
          <button className="btn" onClick={onClose}>返回清单</button>
        </div>
      </div>
    );
  }

  if (batch.status === "error") {
    return (
      <div className="batch-panel" data-batch-panel="error">
        <p className="error-text">{batch.message}</p>
        <div className="install-actions">
          <button className="btn" onClick={onClose}>关闭</button>
        </div>
      </div>
    );
  }

  return null;
}


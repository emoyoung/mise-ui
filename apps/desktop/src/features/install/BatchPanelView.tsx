import { useEffect, useRef, useState } from "react";
import type { BatchPlan, InstallPlan, SourceRow } from "../../api";
import {
  PREFLIGHT_LABEL,
  PREFLIGHT_TONE,
  batchConfirmNote,
  batchPlanNote,
  batchResultNote,
  batchScopeConflicts,
  formatBytes,
  scopeConflictNotes,
  toolSourceNote,
  type BatchDone,
  type BatchState
} from "../../viewModel";

function planRow(plan: InstallPlan, rows: SourceRow[]) {
  // 「复用」不会下载，写下载源只会让人以为还要再下一遍。
  const source = plan.preflight.kind === "reuse" ? null : toolSourceNote(rows, plan.tool);
  return (
    <li className="batch-plan-row" key={`${plan.spec}-${plan.scope}`}>
      <span className={`pill ${PREFLIGHT_TONE[plan.preflight.kind]}`}>
        {PREFLIGHT_LABEL[plan.preflight.kind]}
      </span>
      <div className="batch-plan-body">
        <code className="batch-plan-spec">{plan.display}</code>
        {source && <span className="batch-plan-source">{source}</span>}
      </div>
    </li>
  );
}

export function BatchPanelView({
  batch,
  rows,
  onConfirm,
  onCancel,
  onRetryFailed,
  onClose
}: {
  batch: BatchState;
  rows: SourceRow[];
  onConfirm: (plan: BatchPlan) => void;
  onCancel: () => void;
  onRetryFailed: (result: BatchDone) => void;
  onClose: () => void;
}) {
  /**
   * 需确认项的显式确认（M7-07 / ADR-0038 的第二道）。
   *
   * 核心层仍会拒绝未确认的「需确认」调用（ADR-0018）；这里只是不把风险项
   * 混进「确认执行」的一次点击里。换计划或换阶段时重置。
   */
  const [acknowledged, setAcknowledged] = useState(false);
  const logRef = useRef<HTMLPreElement | null>(null);
  useEffect(() => {
    setAcknowledged(false);
  }, [batch.status]);

  // 安装日志是实时流：新内容必须能看见，否则用户只看到最上面的一段。
  useEffect(() => {
    const element = logRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [batch]);

  if (batch.status === "planning") {
    return (
      <div className="batch-panel" data-batch-panel="planning">
        <p className="muted">正在生成批量计划…</p>
      </div>
    );
  }

  if (batch.status === "confirm") {
    const risky = batch.plan.plans.filter((plan) => plan.preflight.kind === "verify");
    const rest = batch.plan.plans.filter((plan) => plan.preflight.kind !== "verify");
    const needsAck = risky.length > 0;
    // 同工具多版本争默认：确认前再说一次，因为执行顺序就是生效顺序。
    const conflicts = scopeConflictNotes(batchScopeConflicts(batch.plan));
    return (
      <div className="batch-panel" data-batch-panel="confirm">
        <p className="install-note">{batchPlanNote(batch.plan)}</p>
        <p className="basket-preflight-note">{batchConfirmNote(batch.plan)}</p>

        {conflicts.length > 0 && (
          <div className="risk-group" data-batch-conflict>
            {conflicts.map((line) => (
              <div className="risk-group-title" key={line}>{line}</div>
            ))}
          </div>
        )}

        {needsAck && (
          <div className="risk-group" data-batch-risk>
            <div className="risk-group-title">
              需确认（{risky.length} 项）— 确认后会立即写入，不会自动回退
            </div>
            <ul className="batch-plan-group">{risky.map((plan) => planRow(plan, rows))}</ul>
            <label className="batch-ack">
              <input
                type="checkbox"
                data-batch-ack
                checked={acknowledged}
                onChange={(event) => setAcknowledged(event.target.checked)}
              />
              我已确认这 {risky.length} 项
            </label>
          </div>
        )}

        {rest.length > 0 && (
          <ul className="batch-plan-group" data-batch-normal>
            {rest.map((plan) => planRow(plan, rows))}
          </ul>
        )}

        <div className="install-actions">
          <button className="btn" onClick={onClose}>取消</button>
          <button
            className="btn primary"
            data-batch-confirm
            disabled={needsAck && !acknowledged}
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
    const source = batch.spec ? toolSourceNote(rows, batch.spec.split("@")[0]) : null;
    // 当前项的下载进度：按字节的实时值，和上面按「项」的总进度分开。
    const download =
      [...batch.logs].reverse().find((entry) => entry.transient && entry.progress)?.progress ?? null;
    const downloadPercent = download
      ? Math.min(100, Math.round((download.received / download.total) * 100))
      : null;
    return (
      <div className="batch-panel" data-batch-panel="running">
        <div className="batch-progress">
          <div className="batch-progress-head">
            <span className="mono">{batch.spec || "准备中…"}</span>
            <span className="muted">
              第 {Math.min(batch.index + 1, batch.total)} / {batch.total} 项
            </span>
          </div>
          {source && (
            <p className="install-source" data-batch-source>
              下载源：{source}
            </p>
          )}
          <div className="batch-bar" aria-hidden="true">
            <span style={{ width: `${percent}%` }} />
          </div>
          {download && downloadPercent !== null && (
            <div className="batch-download" data-batch-download>
              <div className="batch-bar is-download" aria-hidden="true">
                <span style={{ width: `${downloadPercent}%` }} />
              </div>
              <span className="batch-download-note">
                当前下载 {downloadPercent}% · {formatBytes(download.received)} /{" "}
                {formatBytes(download.total)}
                {download.speed ? ` · ${download.speed}` : ""}
              </span>
            </div>
          )}
        </div>
        <pre className="batch-log" data-batch-log ref={logRef}>
          {batch.logs.map((entry, index) => (
            <span key={index} className={entry.transient ? "batch-log-progress" : "batch-log-line"}>
              {entry.line}
              {index < batch.logs.length - 1 ? "\n" : ""}
            </span>
          ))}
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
        {batch.result.succeeded > 0 && (
          <p className="note-line" data-batch-path-note>
            装好的命令要新开终端才可用。如果仍是旧版本，说明系统 PATH 里已有同名程序排在 mise 的
            shims 之前；到诊断页检查 shims 是否在 PATH，或改用 PowerShell 并确保 activate 已生效。
          </p>
        )}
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

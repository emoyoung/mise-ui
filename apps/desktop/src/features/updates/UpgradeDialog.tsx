import { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  cancelUpgrade,
  errorText,
  isTauri,
  planUpgrade,
  startUpgrade,
  type SourceRow,
  type UpdateReport,
  type UpgradeEvent,
  type UpgradePlan,
  type UpgradeSelection
} from "../../api";
import type { UpgradeFocus } from "../../appTypes";
import { useDialogFocus } from "../../focus";
import {
  applyUpgradeEvent,
  buildUpgradeSelections,
  defaultUpgradeKeys,
  lineCandidateKey,
  toggleUpgradeKey,
  toolSourceNote,
  updateKey,
  updatePolicyText,
  upgradeConfigNotes,
  upgradePlanItemNote,
  upgradePlanNote,
  upgradePlanTargetLocation,
  upgradeResultNote,
  upgradeStarted,
  scopeUpdateReport,
  type ExactUpgradeChoice,
  type UpgradeState
} from "../../viewModel";

/**
 * 升级弹层（M11）：选择目标 → 生成计划 → 确认执行 → 流式结果。
 *
 * 硬规则：
 * - 默认只选“当前请求范围内 / 同版本线”的升级项；跨版本线候选默认不选中；
 * - 精确锁定项默认升级并改为跟随版本线，可逐项改为“保持精确锁定”；
 * - 生成计划后把命令、目标版本与配置请求变化展示出来，确认后才执行（ADR-0018）；
 * - 执行由 Rust 串行完成，取消语义与批量安装一致。
 */
export function UpgradeDialog({
  report,
  focus,
  rows,
  showLines = false,
  onClose,
  onDone
}: {
  report: UpdateReport;
  focus: UpgradeFocus | null;
  rows: SourceRow[];
  /** 从概览的次要提示进入时展开新版本线分组；单工具入口直接显示对应指引。 */
  showLines?: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const scoped = focus !== null;
  const scopedReport = useMemo(() => scopeUpdateReport(report, focus), [report, focus]);
  const [keys, setKeys] = useState<Set<string>>(() => defaultUpgradeKeys(scopedReport, focus));
  const [exactChoice, setExactChoice] = useState<Record<string, ExactUpgradeChoice>>({});
  const [state, setState] = useState<UpgradeState>({ status: "select" });
  const panelRef = useRef<HTMLElement | null>(null);
  const logRef = useRef<HTMLPreElement | null>(null);
  const doneNotified = useRef(false);
  const planCancelled = useRef(false);

  const close = () => {
    if (state.status === "running") return;
    if (state.status === "planning") {
      planCancelled.current = true;
      void cancelUpgrade().catch(() => {
        // 规划可能刚好结束；关闭弹层不依赖取消结果。
      });
    }
    onClose();
  };

  useDialogFocus(panelRef, {
    onEscape: close,
    resetKey: state.status
  });

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let stop: (() => void) | null = null;
    listen<UpgradeEvent>("upgrade://batch", (event) => {
      setState((current) => applyUpgradeEvent(current, event.payload));
    })
      .then((unlisten) => {
        if (disposed) unlisten();
        else stop = unlisten;
      })
      .catch(() => {
        // 浏览器预览没有事件通道；不影响选择与计划阶段。
      });
    return () => {
      disposed = true;
      stop?.();
    };
  }, []);

  useEffect(() => {
    if (state.status === "done" && !doneNotified.current) {
      doneNotified.current = true;
      onDone();
    }
  }, [state.status, onDone]);

  useEffect(() => {
    const element = logRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [state]);

  const selections: UpgradeSelection[] = useMemo(
    () => buildUpgradeSelections(scopedReport, keys, exactChoice),
    [scopedReport, keys, exactChoice]
  );
  const selectedCount = selections.length;

  const makePlan = async () => {
    if (selections.length === 0) return;
    const current = selections;
    planCancelled.current = false;
    setState({ status: "planning", selections: current });
    try {
      const plan = await planUpgrade(current);
      if (planCancelled.current) {
        planCancelled.current = false;
        setState({ status: "select" });
        return;
      }
      setState({ status: "confirm", selections: current, plan });
    } catch (error) {
      if (planCancelled.current) {
        planCancelled.current = false;
        setState({ status: "select" });
        return;
      }
      setState({ status: "error", selections: current, message: errorText(error) });
    }
  };

  const cancelPlanning = async () => {
    planCancelled.current = true;
    try {
      await cancelUpgrade();
    } catch {
      // 规划可能刚好结束；最终状态由 planUpgrade 的结果决定。
    }
  };

  const confirm = async (current: UpgradeSelection[], plan: UpgradePlan) => {
    setState(upgradeStarted(current, plan));
    try {
      await startUpgrade(current, true);
    } catch (error) {
      setState({ status: "error", selections: current, plan, message: errorText(error) });
    }
  };

  const cancelRunning = async () => {
    setState((current) =>
      current.status === "running" ? { ...current, cancelRequested: true } : current
    );
    try {
      await cancelUpgrade();
    } catch {
      // 任务可能刚好自己结束；最终状态由 done 事件决定。
    }
  };

  const scopedTitle =
    focus?.candidateLine
      ? `升级 ${focus.tool} 到 ${focus.candidateLine} 线`
      : focus
        ? `升级 ${focus.tool}`
        : "升级工具";
  const title =
    state.status === "select"
      ? scopedTitle
      : state.status === "planning"
        ? "生成升级计划"
        : state.status === "confirm"
          ? scoped && state.plan.items.length === 1
            ? `确认升级 ${state.plan.items[0].tool}`
            : `确认升级 ${state.plan.items.length} 项`
          : state.status === "running"
            ? "正在升级"
            : state.status === "done"
              ? "升级结束"
              : "升级失败";

  return (
    <div
      className="overlay center"
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <section
        ref={panelRef}
        tabIndex={-1}
        className="card plan-dialog upgrade-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="upgradeTitle"
        aria-describedby="upgradeSub"
        data-upgrade-dialog={state.status}
      >
        <div className="card-head">
          <div>
            <span className="card-kicker">工具更新</span>
            <h2 id="upgradeTitle">{title}</h2>
            <p className="muted note-line" id="upgradeSub">
              {state.status === "select"
                ? scoped
                  ? focus?.candidateLine
                    ? "跨版本线升级会改写配置请求；确认前会展示计划。"
                    : "只处理这个工具；确认前会展示计划。"
                  : "默认只升级当前范围；新版本线属于可选升级，默认不勾选。"
                : state.status === "confirm"
                  ? "确认后执行；改写配置的项会在安装成功后更新请求。"
                  : state.status === "running"
                    ? "串行执行，可随时取消。"
                    : state.status === "done"
                      ? "结果已写入操作历史；界面会重新读取快照。"
                      : "失败前已执行的操作可能改写了配置；请检查升级计划中的目标文件与下方说明。"}
            </p>
          </div>
          <button className="icon-btn" onClick={close} aria-label="关闭升级弹层" disabled={state.status === "running"}>
            ×
          </button>
        </div>

        {state.status === "select" && (
          <UpgradeSelect
            report={scopedReport}
            keys={keys}
            exactChoice={exactChoice}
            selectedCount={selectedCount}
            scoped={scoped}
            scopedTool={focus?.tool ?? null}
            showLines={showLines}
            onToggle={(key) => setKeys((current) => toggleUpgradeKey(scopedReport, current, key))}
            onExactChoice={(tool, choice) =>
              setExactChoice((current) => ({ ...current, [tool.toLowerCase()]: choice }))
            }
            onPlan={() => void makePlan()}
            onClose={onClose}
          />
        )}

        {state.status === "planning" && (
          <div className="install-panel">
            <p className="muted">正在重新读取本机版本并解析目标版本…</p>
            <div className="install-actions">
              <button
                className="btn"
                data-upgrade-plan-cancel
                onClick={() => void cancelPlanning()}
              >
                取消
              </button>
            </div>
          </div>
        )}

        {state.status === "confirm" && (
          <UpgradeConfirm
            plan={state.plan}
            rows={rows}
            onBack={() => setState({ status: "select" })}
            onCancel={onClose}
            onConfirm={() => void confirm(state.selections, state.plan)}
          />
        )}

        {state.status === "running" && (
          <div className="upgrade-running">
            <div className="batch-progress">
              <div className="batch-progress-head">
                <span className="mono">
                  {state.tool ? `${state.tool} @ ${state.current} → ${state.target}` : "准备中…"}
                </span>
                <span className="muted">
                  第 {Math.min(state.index + 1, state.total)} / {state.total} 项
                </span>
              </div>
              <div className="batch-bar" aria-hidden="true">
                <span
                  style={{
                    width: `${state.total === 0 ? 0 : Math.round((state.index / state.total) * 100)}%`
                  }}
                />
              </div>
            </div>
            <pre className="batch-log" data-upgrade-log ref={logRef}>
              {state.logs.map((entry, index) => (
                <span key={index} className={entry.transient ? "batch-log-progress" : "batch-log-line"}>
                  {entry.line}
                  {index < state.logs.length - 1 ? "\n" : ""}
                </span>
              ))}
            </pre>
            <div className="install-actions">
              <button
                className="btn"
                data-upgrade-cancel
                onClick={() => void cancelRunning()}
                disabled={state.cancelRequested}
              >
                {state.cancelRequested ? "正在取消…" : "取消升级"}
              </button>
            </div>
          </div>
        )}

        {state.status === "done" && (
          <div className="install-panel" data-upgrade-outcome={state.result.failed > 0 ? "partial" : "success"}>
            <p className="install-ok">{upgradeResultNote(state.result)}</p>
            {state.result.failedTools.length > 0 && (
              <p className="error-text" data-upgrade-failed>
                失败：{state.result.failedTools.join("、")}。可关闭后在工具页重新检查并重试。
              </p>
            )}
            {state.result.configReports.length > 0 && (
              <ul className="notes upgrade-config-reports" data-upgrade-config-reports>
                {upgradeConfigNotes(state.result.configReports).map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}
            <p className="note-line muted">
              升级成功的项由 mise 改写配置请求并清理旧版本；失败或取消项按上方报告恢复或提示检查。
              如果终端仍显示旧版本，请新开终端。
            </p>
            <div className="install-actions">
              <button className="btn primary" onClick={onClose}>
                完成
              </button>
            </div>
          </div>
        )}

        {state.status === "error" && (
          <div className="install-panel">
            <p className="error-text">{state.message}</p>
            {state.plan && (
              <p className="muted note-line">
                本次计划包含 {state.plan.items.length} 项；失败前未完成的项没有执行。
              </p>
            )}
            {state.plan && state.plan.items.some((item) => item.writesConfig) && (
              <p className="muted note-line" data-upgrade-config-warning>
                涉及配置的项可能已写入，请检查：
                {state.plan.items
                  .filter((item) => item.writesConfig)
                  .map((item) => item.targetConfig ?? "全局配置（路径未报告）")
                  .join("；")}
              </p>
            )}
            <div className="install-actions">
              {state.selections && (
                <button className="btn" onClick={() => setState({ status: "select" })}>
                  返回选择
                </button>
              )}
              <button className="btn" onClick={onClose}>
                关闭
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function UpgradeSelect({
  report,
  keys,
  exactChoice,
  selectedCount,
  scoped,
  scopedTool,
  showLines,
  onToggle,
  onExactChoice,
  onPlan,
  onClose
}: {
  report: UpdateReport;
  keys: Set<string>;
  exactChoice: Record<string, ExactUpgradeChoice>;
  selectedCount: number;
  scoped: boolean;
  scopedTool: string | null;
  showLines: boolean;
  onToggle: (key: string) => void;
  onExactChoice: (tool: string, choice: ExactUpgradeChoice) => void;
  onPlan: () => void;
  onClose: () => void;
}) {
  const empty = report.items.length === 0 && report.lineCandidates.length === 0;
  const single = scoped && report.items.length + report.lineCandidates.length === 1;
  const singleItem = single && report.items.length === 1 ? report.items[0] : null;
  const singleCandidate = single && report.lineCandidates.length === 1 ? report.lineCandidates[0] : null;
  const planLabel = singleItem
    ? `升级 ${singleItem.tool}`
    : singleCandidate
      ? `升级到 ${singleCandidate.targetLine} 线`
      : `升级 ${selectedCount} 项`;

  const candidateList = (
    <ul className="upgrade-list">
      {report.lineCandidates.map((candidate) => {
        const key = lineCandidateKey(candidate);
        const checked = keys.has(key);
        return (
          <li
            className="upgrade-row"
            key={key}
            data-upgrade-candidate={`${candidate.tool}@${candidate.targetLine}`}
          >
            {!single && (
              <input
                type="checkbox"
                checked={checked}
                aria-label={`选择 ${candidate.tool} 新版本线 ${candidate.targetLine}`}
                onChange={() => onToggle(key)}
              />
            )}
            <div className="upgrade-row-main">
              <div className="upgrade-row-head">
                <span className="mono strong">{candidate.tool}</span>
                <span className="upgrade-target mono" title={candidate.releaseUrl ?? undefined}>
                  <span className="muted">{candidate.current}</span>
                  <span aria-hidden="true"> → </span>
                  <span className="strong">{candidate.target}</span>
                </span>
                <span className="pill amber">新版本线 {candidate.targetLine}</span>
              </div>
              <div className="upgrade-meta">
                配置请求：{candidate.requested} → {candidate.targetLine}（跨版本线）
              </div>
              {singleCandidate && (
                <div className="upgrade-meta">跨版本线升级会把配置请求改到 {candidate.targetLine}。</div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="install-panel">
      {empty && (
        <p className="muted note-line" data-upgrade-empty>
          {scoped
            ? scopedTool
              ? `${scopedTool} 的这项更新已变化或已完成，请关闭后重新检查。`
              : "这项更新已变化或已完成，请关闭后重新检查。"
            : report.warnings.length > 0
              ? "没有可升级项；部分工具解析失败，详见下方提示。"
              : "所有工具都是最新版本。"}
        </p>
      )}

      {report.items.length > 0 && (
        <section className="upgrade-section">
          <div className="upgrade-group-title">
            {scoped ? "当前工具升级" : "当前范围可升级"}
          </div>
          <ul className="upgrade-list">
            {report.items.map((item) => {
              const key = updateKey(item.tool);
              const checked = keys.has(key);
              const exact = item.policy === "exact" && Boolean(item.lineRequest);
              const choice = exactChoice[item.tool.toLowerCase()] ?? "keep";
              return (
                <li className="upgrade-row" key={key} data-upgrade-item={item.tool}>
                  {!single && (
                    <input
                      type="checkbox"
                      checked={checked}
                      aria-label={`选择升级 ${item.tool}`}
                      onChange={() => onToggle(key)}
                    />
                  )}
                  <div className="upgrade-row-main">
                    <div className="upgrade-row-head">
                      <span className="mono strong">{item.tool}</span>
                      <span
                        className="upgrade-target mono"
                        data-upgrade-target={item.tool}
                        title={item.releaseUrl ?? undefined}
                      >
                        <span className="muted">{item.current}</span>
                        <span aria-hidden="true"> → </span>
                        <span className="strong">{item.target}</span>
                      </span>
                    </div>
                    <div className="upgrade-meta">{updatePolicyText(item)}</div>
                    {exact && (
                      <div className="upgrade-choice">
                        <div className="seg" role="group" aria-label={`${item.tool} 升级策略`}>
                          <button
                            className={choice === "keep" ? "on" : ""}
                            data-upgrade-exact-choice="keep"
                            aria-pressed={choice === "keep"}
                            onClick={() => onExactChoice(item.tool, "keep")}
                          >
                            保持锁定
                          </button>
                          <button
                            className={choice === "line" ? "on" : ""}
                            data-upgrade-exact-choice="line"
                            aria-pressed={choice === "line"}
                            onClick={() => onExactChoice(item.tool, "line")}
                          >
                            升级后跟随 {item.lineRequest} 线
                          </button>
                        </div>
                        <span className="upgrade-meta">
                          {choice === "line"
                            ? `会改写配置请求为 ${item.lineRequest}，以后由 mise 直接接收同线补丁。`
                            : "配置继续写精确版本；以后同线补丁仍由本应用检查并一键升级。"}
                        </span>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {report.lineCandidates.length > 0 &&
        (scoped ? (
          <section className="upgrade-section" data-upgrade-lines>
            <div className="upgrade-group-title">跨版本线升级</div>
            <p className="muted note-line">
              这会把配置请求改到新版本线；跨版本线不会进入默认升级。
            </p>
            {candidateList}
          </section>
        ) : (
          <details
            className="upgrade-section upgrade-secondary"
            data-upgrade-lines
            open={showLines || undefined}
          >
            <summary className="upgrade-group-title">
              其他版本线（可选）· {report.lineCandidates.length} 项
            </summary>
            <p className="muted note-line">
              默认不升级这些项；需要时展开并勾选，会把配置请求改到新版本线。
            </p>
            {candidateList}
          </details>
        ))}

      {report.warnings.length > 0 && (
        <ul className="notes upgrade-warnings">
          {report.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}

      <div className="install-actions">
        <button className="btn" onClick={onClose}>
          {empty ? "关闭" : "取消"}
        </button>
        {!empty && (
          <button
            className="btn primary"
            data-upgrade-plan
            disabled={selectedCount === 0}
            onClick={onPlan}
          >
            {selectedCount === 0 ? "选择升级项" : planLabel}
          </button>
        )}
      </div>
    </div>
  );
}

function UpgradeConfirm({
  plan,
  rows,
  onBack,
  onCancel,
  onConfirm
}: {
  plan: UpgradePlan;
  rows: SourceRow[];
  onBack: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="install-panel">
      <p className="install-note">{upgradePlanNote(plan)}</p>
      <ul className="upgrade-plan-list">
        {plan.items.map((item) => {
          const source = toolSourceNote(rows, item.tool);
          const location = upgradePlanTargetLocation(item);
          return (
            <li className="upgrade-plan-item" key={item.tool} data-upgrade-plan-item={item.tool}>
              <div className="upgrade-plan-head">
                <span className="mono strong">{item.tool}</span>
                <span className="upgrade-target mono">
                  <span className="muted">{item.current}</span>
                  <span aria-hidden="true"> → </span>
                  <span className="strong">{item.target}</span>
                </span>
                {item.writesConfig && <span className="pill amber">会写配置</span>}
              </div>
              <div className="upgrade-meta">{upgradePlanItemNote(item)}</div>
              <code className="upgrade-command">{item.display}</code>
              {location && <div className="upgrade-meta">{location}</div>}
              {source && <div className="upgrade-meta">下载源：{source}</div>}
            </li>
          );
        })}
      </ul>
      <p className="muted note-line">
        执行前核心层会再次读取本机快照并校验这些目标版本；旧版本清理沿用 mise 的
        upgrade.prune_after 设置。取消后剩余项不会执行、也不会记为失败。
      </p>
      <div className="install-actions">
        <button className="btn" onClick={onBack}>
          返回选择
        </button>
        <button className="btn" onClick={onCancel}>
          取消
        </button>
        <button className="btn primary" data-upgrade-confirm onClick={onConfirm}>
          确认升级 {plan.items.length} 项
        </button>
      </div>
    </div>
  );
}


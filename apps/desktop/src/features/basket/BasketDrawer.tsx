import { useRef } from "react";
import type { BasketItem, BatchPlan, InstallPlan, Scope } from "../../api";
import type { BasketState, InstallPanel, PreflightState } from "../../appTypes";
import {
  EMPTY_PREFLIGHT,
  PREFLIGHT_LABEL,
  PREFLIGHT_TONE,
  SCOPES,
  SCOPE_LABEL,
  basketKey,
  basketSummary,
  itemSpec,
  preflightIndex,
  preflightNote,
  preflightSummary,
  scopeNote,
  sourcesNote,
  type BatchDone,
  type BatchState
} from "../../viewModel";
import { BatchPanelView } from "../install/BatchPanelView";
import { InstallPanelView } from "../install/InstallPanelView";
import { Hint } from "../../components/Hint";
import { useDialogFocus } from "../../focus";

export function BasketDrawer({
  state,
  preflight,
  install,
  batch,
  canInstall,
  open,
  configDir,
  notice,
  saving,
  onClose,
  onRetry,
  onRemove,
  onScope,
  onPlanInstall,
  onConfirmInstall,
  onCancelInstall,
  onStartBatch,
  onConfirmBatch,
  onCancelBatch,
  onRetryFailed,
  onCloseBatch,
  onBrowseTools
}: {
  state: BasketState;
  preflight: PreflightState;
  install: InstallPanel | null;
  batch: BatchState;
  canInstall: boolean;
  open: boolean;
  configDir: string | null;
  notice: string | null;
  saving: boolean;
  onClose: () => void;
  onRetry: () => void;
  onRemove: (key: string) => void;
  onScope: (key: string, scope: Scope) => void;
  onPlanInstall: (item: BasketItem) => void;
  onConfirmInstall: (plan: InstallPlan, key: string) => void;
  onCancelInstall: () => void;
  onStartBatch: () => void;
  onConfirmBatch: (plan: BatchPlan) => void;
  onCancelBatch: () => void;
  onRetryFailed: (result: BatchDone) => void;
  onCloseBatch: () => void;
  onBrowseTools: () => void;
}) {
  // 焦点陷阱与背景 inert：面板在「批次 / 清单」之间切换时重新把焦点放回面板。
  const panelRef = useRef<HTMLElement | null>(null);
  const batchVisible = batch.status !== "idle";
  useDialogFocus(panelRef, {
    active: open,
    onEscape: onClose,
    resetKey: open ? (batchVisible ? `batch:${batch.status}` : "basket") : undefined
  });

  if (!open) return null;

  // 批次进行中时抽屉只显示批次：执行期间不允许改清单，避免「看到的项」和「正在跑的项」不一致。
  if (batch.status !== "idle") {
    return (
      <div
        className="overlay side"
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <aside
          ref={panelRef}
          tabIndex={-1}
          className="drawer basket-drawer"
          role="dialog"
          aria-modal="true"
          aria-labelledby="batchTitle"
          aria-describedby="batchSub"
        >
          <div className="drawer-head">
            <div>
              <div className="drawer-title" id="batchTitle">统一安装</div>
              <div className="drawer-sub" id="batchSub">
                {batch.status === "running"
                  ? `第 ${Math.min(batch.index + 1, batch.total)} / ${batch.total} 项`
                  : "串行执行，逐项输出；随时可以取消"}
              </div>
            </div>
            <button className="icon-btn" onClick={onClose} aria-label="关闭安装清单">×</button>
          </div>

          <div className="drawer-body">
            <BatchPanelView
              batch={batch}
              onConfirm={onConfirmBatch}
              onCancel={onCancelBatch}
              onRetryFailed={onRetryFailed}
              onClose={onCloseBatch}
            />
          </div>

          <div className="drawer-foot basket-foot">
            <span className="basket-summary">
              {batch.status === "running"
                ? "取消会终止整棵进程树；已完成的项保留，未执行项不会被标记为失败。"
                : "批量执行复用单项安装的计划与预检，不另造一套规则。"}
            </span>
            <button className="btn" onClick={onCloseBatch} disabled={batch.status === "running"}>
              返回清单
            </button>
          </div>
        </aside>
      </div>
    );
  }

  const report = preflight.status === "ready" ? preflight.report : EMPTY_PREFLIGHT;
  const byKey = preflightIndex(report);
  const hasItems = state.status === "ready" && state.basket.items.length > 0;

  return (
    <div
      className="overlay side"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        ref={panelRef}
        tabIndex={-1}
        className="drawer basket-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="basketTitle"
        aria-describedby="basketSub"
      >
        <div className="drawer-head">
          <div>
            <div className="drawer-title" id="basketTitle">安装清单</div>
            <div className="drawer-sub" id="basketSub">
              {state.status === "ready" ? basketSummary(state.basket) : "所有选择都集中在这里，统一安装"}
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭安装清单">×</button>
        </div>

        <div className="drawer-body">
          {notice && <p className="error-text">{notice}</p>}

          {state.status === "idle" && <p className="muted">浏览器预览下不提供清单草稿。</p>}
          {state.status === "loading" && <p className="muted">正在读取清单草稿…</p>}

          {state.status === "blocked" && (
            <section className="card">
              <div className="card-head">
                <div>
                  <span className="card-kicker">草稿无法读取</span>
                  <h2>{state.kind === "corrupt" ? "清单草稿已损坏" : "读取清单草稿失败"}</h2>
                </div>
                <span className="pill red">已停用写入</span>
              </div>
              <p className="error-text">{state.message}</p>
              {state.path && (
                <p className="muted note-line">
                  文件位置：<span className="mono">{state.path}</span>
                </p>
              )}
              <p className="muted note-line">
                原文件未被修改。为避免覆盖你的选择，写入已停用；请先备份或修复该文件，再重新读取。
              </p>
              <button className="btn" onClick={onRetry}>重新读取</button>
            </section>
          )}

          {state.status === "ready" && state.basket.items.length === 0 && (
            <div className="basket-empty">
              <b>安装清单还是空的</b>
              <p>在工具页点「加入清单」；这里只保存选择，不会立刻安装。</p>
              <button className="btn" onClick={onBrowseTools}>去工具页挑选</button>
            </div>
          )}

          {hasItems && preflight.status === "ready" && (
            <p className="basket-preflight-summary" data-preflight-summary>
              {preflightSummary(report)}
            </p>
          )}
          {hasItems && preflight.status === "error" && (
            <p className="error-text">预检失败：{preflight.message}</p>
          )}
          {hasItems && preflight.status === "loading" && (
            <p className="muted note-line">正在计算预检…</p>
          )}
          {hasItems && preflight.status === "idle" && (
            <p className="muted note-line">工具列表不可用（mise 读取失败），暂时无法预检。</p>
          )}

          {hasItems && state.status === "ready" && (
            <div className="basket-list">
              {state.basket.items.map((item) => {
                const key = basketKey(item);
                const spec = itemSpec(item);
                const pre = byKey.get(key);
                return (
                  <div className="basket-item" key={key} data-basket-item={key} data-basket-spec={spec}>
                    <div className="basket-item-main">
                      <div className="basket-item-name mono">{spec}</div>
                      <div className="basket-item-meta">来源：{sourcesNote(item.sources)}</div>
                      <div className="seg basket-scope" role="group" aria-label={`${spec} 安装范围`}>
                        {SCOPES.map((scope) => (
                          <button
                            key={scope}
                            className={item.scope === scope ? "on" : ""}
                            data-basket-scope={scope}
                            aria-pressed={item.scope === scope}
                            onClick={() => onScope(key, scope)}
                          >
                            {SCOPE_LABEL[scope]}
                          </button>
                        ))}
                      </div>
                      <p className="basket-note">{scopeNote(item.scope, configDir)}</p>
                      {pre && (
                        <div className="basket-preflight" data-basket-preflight={pre.kind}>
                          <div className="basket-preflight-head">
                            <span className={`pill ${PREFLIGHT_TONE[pre.kind]}`}>{PREFLIGHT_LABEL[pre.kind]}</span>
                            <code className="basket-command">{pre.command}</code>
                          </div>
                          <p className="basket-preflight-note">{preflightNote(pre)}</p>
                        </div>
                      )}
                      {install && install.key === key ? (
                        <InstallPanelView
                          panel={install}
                          onConfirm={onConfirmInstall}
                          onCancel={onCancelInstall}
                        />
                      ) : (
                        <div className="basket-item-actions">
                          <button
                            className="btn sm primary"
                            data-basket-install={key}
                            disabled={!canInstall}
                            onClick={() => onPlanInstall(item)}
                          >
                            安装这一项
                          </button>
                          <span className="muted">先看计划，确认后才写入</span>
                        </div>
                      )}
                    </div>
                    <button
                      className="icon-btn basket-remove"
                      data-basket-remove={key}
                      aria-label={`从清单移除 ${spec}`}
                      onClick={() => onRemove(key)}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
              <p className="muted note-line">
                只计算，不执行
                <Hint label="预检依据什么">
                  分类依据应用启动或上次「重新检测」时的 mise ls 快照；外部装/卸后结论会过期，需要重新检测。安装要单独确认计划。
                </Hint>
              </p>
            </div>
          )}

          {state.status === "ready" && (
            <p className="muted note-line basket-path">
              草稿：<span className="mono">{state.path}</span>
            </p>
          )}
        </div>

        <div className="drawer-foot basket-foot">
          <span className="basket-summary">
            {saving
              ? "正在保存草稿…"
              : "统一安装会先出计划再执行；执行中可取消，取消不算失败。"}
          </span>
          <button
            className="btn primary"
            data-batch-start
            disabled={!hasItems || !canInstall}
            onClick={onStartBatch}
          >
            统一安装{hasItems && state.status === "ready" ? ` · ${state.basket.items.length} 项` : ""}
          </button>
        </div>
      </aside>
    </div>
  );
}


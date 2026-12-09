import { useEffect, useRef, useState } from "react";
import type {
  BasketItem,
  BatchPlan,
  Scope,
  SourceRow,
  ToolInstall,
  ToolVersion
} from "../../api";
import type { BasketState, PreflightState } from "../../appTypes";
import {
  EMPTY_PREFLIGHT,
  PREFLIGHT_LABEL,
  PREFLIGHT_TONE,
  basketKey,
  basketScopeConflicts,
  basketScopeNote,
  basketSummary,
  itemSpec,
  preflightIndex,
  preflightRiskNote,
  preflightShortNote,
  preflightSummary,
  scopeConflictNotes,
  type BatchDone,
  type BatchState
} from "../../viewModel";
import { BatchPanelView } from "../install/BatchPanelView";
import { ToolDetailDrawer } from "../tools/ToolDetailDrawer";
import { Hint } from "../../components/Hint";
import { useDialogFocus } from "../../focus";

/** 撤销窗口（M7-06）：不引入模态确认，用 8 秒可撤销代替（UX-044）。 */
const UNDO_WINDOW_MS = 8000;

/**
 * 安装清单（M7-15）。
 *
 * 清单只回答两件事：**要装什么、装完要不要设为默认**。所以每一项是
 * 「工具@版本 + 状态徽标 + 一句后果 + 一个开关」，配置目录、命令预览、来源都收进
 * 标题旁的 `?` 与计划弹层——它们属于确认阶段，不该盖过「装什么」。
 * 同一工具多个版本都设为默认时只提示「最后一项生效」，取舍交给用户（不做自动去重）。
 */
export function BasketDrawer({
  state,
  preflight,
  batch,
  canInstall,
  open,
  configDir,
  notice,
  saving,
  tools,
  onClose,
  onRetry,
  onRemove,
  onScope,
  onAdd,
  onReplace,
  onStartBatch,
  onConfirmBatch,
  onCancelBatch,
  onRetryFailed,
  onCloseBatch,
  onBrowseTools,
  sourceRows,
  onOpenSettings,
  onEnableMirror
}: {
  state: BasketState;
  preflight: PreflightState;
  batch: BatchState;
  canInstall: boolean;
  open: boolean;
  configDir: string | null;
  notice: string | null;
  saving: boolean;
  /** 本机已装工具：清单项「更改版本」时用它打开工具详情（未装工具则为空版本）。 */
  tools: ToolInstall[];
  onClose: () => void;
  onRetry: () => void;
  onRemove: (key: string) => void;
  onScope: (key: string, scope: Scope) => void;
  onAdd: (item: BasketItem) => void;
  onReplace: (oldKey: string, item: BasketItem) => void;
  onStartBatch: () => void;
  onConfirmBatch: (plan: BatchPlan) => void;
  onCancelBatch: () => void;
  onRetryFailed: (result: BatchDone) => void;
  onCloseBatch: () => void;
  onBrowseTools: () => void;
  /** 网络覆盖表：批量面板用它显示每一项的下载源。 */
  sourceRows: SourceRow[];
  onOpenSettings?: () => void;
  onEnableMirror?: () => Promise<void>;
}) {
  // 焦点陷阱与背景 inert：面板在「批次 / 清单」之间切换时重新把焦点放回面板。
  const panelRef = useRef<HTMLElement | null>(null);
  /** 移除后暂存，用于撤销；任何新的清单写操作或超时都会清掉。 */
  const [removed, setRemoved] = useState<{ item: BasketItem; key: string } | null>(null);
  /** 「更改版本」打开的工具详情；未安装的工具 versions 为空。 */
  const [editing, setEditing] = useState<{ key: string; name: string; versions: ToolVersion[] } | null>(
    null
  );
  const batchVisible = batch.status !== "idle";
  useDialogFocus(panelRef, {
    // 打开工具详情时把焦点管理让给它，否则 Escape 会同时关掉两层。
    active: open && editing === null,
    onEscape: onClose,
    resetKey: open ? (batchVisible ? `batch:${batch.status}` : "basket") : undefined
  });

  useEffect(() => {
    if (!removed) return;
    const timer = window.setTimeout(() => setRemoved(null), UNDO_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [removed]);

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
              rows={sourceRows}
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
  const riskNote = hasItems && preflight.status === "ready" ? preflightRiskNote(report) : null;
  const verifyCount = report.summary.verify;
  const conflicts = hasItems && state.status === "ready" ? basketScopeConflicts(state.basket) : [];
  const conflictLines = scopeConflictNotes(conflicts);
  const attention = Boolean(riskNote) || conflictLines.length > 0;

  /** 移除统一走这里：先暂存被删项，再写盘。 */
  const removeWithUndo = (item: BasketItem) => {
    const key = basketKey(item);
    setRemoved({ item, key });
    onRemove(key);
  };

  const undoRemove = () => {
    if (!removed) return;
    onAdd(removed.item);
    setRemoved(null);
  };

  const toggleScope = (item: BasketItem) => {
    setRemoved(null);
    onScope(basketKey(item), item.scope === "global" ? "installOnly" : "global");
  };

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
            <div className="drawer-title" id="basketTitle">
              安装清单
              <Hint label="范围与配置">
                {basketScopeNote(configDir)}
              </Hint>
            </div>
            <div className="drawer-sub" id="basketSub">
              {state.status === "ready"
                ? `${basketSummary(state.basket)}${verifyCount > 0 ? ` · ${verifyCount} 项需确认` : ""}`
                : "所有选择集中在此处，统一安装"}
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
              <p>在「安装」页选择工具并加入清单；此处只保存选择，不会立即安装。</p>
              <button className="btn" onClick={onBrowseTools}>前往安装</button>
            </div>
          )}

          {/* 需要人判断的事集中在顶部：需确认项、同工具多版本争默认。 */}
          {attention && (
            <div className="risk-group" data-basket-risk>
              {riskNote && <div className="risk-group-title">{riskNote}</div>}
              {conflictLines.map((line) => (
                <div className="risk-group-title" key={line}>{line}</div>
              ))}
              {preflight.status === "ready" && (
                <div className="risk-group-note">{preflightSummary(report)}</div>
              )}
            </div>
          )}

          {hasItems && !attention && preflight.status === "ready" && (
            <p className="basket-facts" data-preflight-summary>{preflightSummary(report)}</p>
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
                const isDefault = item.scope === "global";
                return (
                  <div
                    className={`basket-item${pre?.kind === "verify" ? " risk" : ""}`}
                    key={key}
                    data-basket-item={key}
                    data-basket-spec={spec}
                  >
                    <div className="basket-item-head">
                      <span className="basket-item-name mono" title={spec}>{spec}</span>
                      {pre && (
                        <span
                          className={`pill ${PREFLIGHT_TONE[pre.kind]}`}
                          data-basket-preflight={pre.kind}
                        >
                          {PREFLIGHT_LABEL[pre.kind]}
                        </span>
                      )}
                      <button
                        className="icon-btn basket-item-remove"
                        data-basket-remove={key}
                        aria-label={`移除 ${spec}`}
                        title={`移除 ${spec}`}
                        onClick={() => removeWithUndo(item)}
                      >
                        ×
                      </button>
                    </div>

                    <p className="basket-item-note">{pre ? preflightShortNote(pre) : "等待预检"}</p>

                    <div className="basket-item-controls">
                      <label className="switch-field">
                        <span className="switch-label">安装后设为默认</span>
                        <button
                          type="button"
                          role="switch"
                          className="switch"
                          aria-checked={isDefault}
                          data-basket-scope={item.scope}
                          onClick={() => toggleScope(item)}
                        />
                      </label>
                      <button
                        className="btn sm ghost"
                        data-basket-edit={key}
                        onClick={() =>
                          setEditing({
                            key,
                            name: item.tool,
                            versions: tools.find((tool) => tool.name === item.tool)?.versions ?? []
                          })
                        }
                      >
                        更改版本
                      </button>
                    </div>
                  </div>
                );
              })}

              {removed && (
                <div className="undo-bar" data-basket-undo>
                  <span>已移除 <span className="mono">{itemSpec(removed.item)}</span></span>
                  <button className="btn sm ghost" onClick={undoRemove}>撤销</button>
                </div>
              )}

              <p className="muted note-line">
                只计算，不执行
                <Hint label="预检依据" placement="below">
                  预检依据最近一次「重新检测」的 mise 快照；在应用外安装或卸载后需要重新检测。安装前会单独确认计划。
                </Hint>
              </p>
            </div>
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

        {editing && (
          <ToolDetailDrawer
            key={`${editing.key}-${editing.versions.length}`}
            name={editing.name}
            versions={editing.versions}
            basket={state.status === "ready" ? state.basket : { schemaVersion: 1, items: [] }}
            writable={state.status === "ready"}
            onAdd={(item) => {
              // 原子替换：旧键删掉再加新规格，避免同工具多版本叠加（ADR-0037）。
              onReplace(editing.key, item);
              setEditing(null);
              setRemoved(null);
            }}
            onOpenSettings={onOpenSettings}
            onEnableMirror={onEnableMirror}
            onClose={() => setEditing(null)}
          />
        )}
      </aside>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import {
  errorText,
  installItem,
  planInstall,
  type BasketItem,
  type InstallPlan,
  type SourceRow
} from "../../api";
import type { InstallPanel } from "../../appTypes";
import { basketKey, toolSourceNote } from "../../viewModel";
import { InstallPanelView } from "./InstallPanelView";
import { useDialogFocus } from "../../focus";

/**
 * 计划确认弹层（M7-12）。
 *
 * 「安装」与「设为默认」是同一件事：对某个 `工具@版本` 生成计划、确认后执行。
 * 区别只在文案与用户意图，所以共用这一个组件，避免两条执行路径。
 *
 * 计划先行是硬规则（ADR-0018）：打开即请求计划，确认前不写入任何东西。
 */
export function PlanDialog({
  item,
  kind,
  rows,
  onClose,
  onDone
}: {
  item: BasketItem;
  /** install = 安装某个版本；default = 把已安装的版本设为默认。 */
  kind: "install" | "default";
  /** 网络设置里的覆盖表：用于在计划里显示「下载源」。 */
  rows: SourceRow[];
  onClose: () => void;
  onDone: () => void;
}) {
  const key = basketKey(item);
  const [panel, setPanel] = useState<InstallPanel>({ status: "planning", key });
  const panelRef = useRef<HTMLElement | null>(null);
  useDialogFocus(panelRef, { onEscape: onClose });

  useEffect(() => {
    let cancelled = false;
    planInstall(item)
      .then((plan) => {
        if (!cancelled) setPanel({ status: "confirm", key, plan });
      })
      .catch((error) => {
        if (!cancelled) {
          setPanel({ status: "error", key, message: errorText(error), plan: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [item, key]);

  const confirm = async (plan: InstallPlan, panelKey: string) => {
    setPanel({ status: "running", key: panelKey, plan });
    try {
      const result = await installItem(
        {
          tool: plan.tool,
          version: plan.version,
          edition: plan.edition,
          scope: plan.scope,
          sources: []
        },
        true
      );
      setPanel({ status: "done", key: panelKey, plan: result.plan, result });
      onDone();
    } catch (error) {
      setPanel({ status: "error", key: panelKey, message: errorText(error), plan });
    }
  };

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
        aria-labelledby="planTitle"
        aria-describedby="planSub"
        data-plan-dialog={panel.status}
      >
        <div className="card-head">
          <div>
            <span className="card-kicker">请确认</span>
            <h2 id="planTitle">
              {kind === "default" ? `将 ${item.tool} 设为默认` : `安装 ${item.tool}`}
            </h2>
            <p className="muted note-line" id="planSub">
              {item.scope === "global" ? "确认后写入全局配置。" : "确认后仅安装，不写入配置。"}
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">×</button>
        </div>

        <InstallPanelView
          panel={panel}
          confirmLabel={kind === "default" ? "确认切换" : "确认安装"}
          sourceNote={toolSourceNote(rows, item.tool)}
          onConfirm={(plan, panelKey) => void confirm(plan, panelKey)}
          onCancel={() => {
            if (panel.status === "done") onDone();
            onClose();
          }}
        />
      </section>
    </div>
  );
}

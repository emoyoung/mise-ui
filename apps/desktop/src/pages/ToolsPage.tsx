import { useState } from "react";
import type { Basket, BasketItem } from "../api";
import type { ReadyState } from "../appTypes";
import { ToolDetailDrawer } from "../features/tools/ToolDetailDrawer";
import { RegistryPicker } from "../features/tools/RegistryPicker";
import { Hint } from "../components/Hint";

/**
 * 安装工具（M7-04 / M7-11）。
 *
 * 这一页只做「从 registry 找工具」：默认动作是最新版——「安装」走计划确认，
 * 「加入清单」只记录，之后统一安装。要指定版本或发行版时才用「选择版本」。
 * 已安装版本的管理在独立的「已安装」页，不在这里混排（用户反馈 2026-12-09）。
 */
export function ToolsPage({
  state,
  basket,
  basketWritable,
  onAdd,
  onInstallNow,
  onSetDefault,
  onOpenSettings,
  onEnableMirror,
  focusSearchKey = 0
}: {
  state: ReadyState;
  basket: Basket;
  basketWritable: boolean;
  onAdd: (item: BasketItem) => void;
  /** 「安装」：直接对最新版出计划并执行。 */
  onInstallNow: (item: BasketItem) => void;
  /** 详情里把已安装的版本设为全局默认。 */
  onSetDefault: (item: BasketItem) => void;
  onOpenSettings?: () => void;
  onEnableMirror?: () => Promise<void>;
  /** 从概览「安装新工具」跳过来时聚焦搜索框。 */
  focusSearchKey?: number;
}) {
  const [detail, setDetail] = useState<string | null>(null);

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <span className="card-kicker">mise registry</span>
          <h2>
            安装新工具
            <Hint label="版本与清单">
              默认安装最新版，具体版本由 mise 解析。需要固定版本或指定发行版时，选择版本。
              加入清单只记录选择，不执行安装。
            </Hint>
          </h2>
        </div>
      </div>

      <RegistryPicker
        basket={basket}
        writable={basketWritable}
        onAdd={onAdd}
        onInstallNow={onInstallNow}
        onOpenDetail={setDetail}
        focusKey={focusSearchKey}
      />

      {detail && (
        <ToolDetailDrawer
          key={detail}
          name={detail}
          versions={state.tools.find((tool) => tool.name === detail)?.versions ?? []}
          basket={basket}
          writable={basketWritable}
          onAdd={onAdd}
          onSetDefault={onSetDefault}
          onOpenSettings={onOpenSettings}
          onEnableMirror={onEnableMirror}
          onClose={() => setDetail(null)}
        />
      )}
    </section>
  );
}

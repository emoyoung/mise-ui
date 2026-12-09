import { useMemo, useState } from "react";
import type { Basket, BasketItem } from "../api";
import type { ReadyState } from "../appTypes";
import { ToolDetailDrawer } from "../features/tools/ToolDetailDrawer";
import { filterTools, findItem, flattenTools } from "../viewModel";
import { Hint } from "../components/Hint";

export function ToolsPage({
  state,
  basket,
  basketWritable,
  onAdd,
  onOpenBasket
}: {
  state: ReadyState;
  basket: Basket;
  basketWritable: boolean;
  onAdd: (item: BasketItem) => void;
  onOpenBasket: () => void;
}) {
  const [query, setQuery] = useState("");
  const [detailTool, setDetailTool] = useState<string | null>(null);
  const { tools, toolsError } = state;

  const rows = useMemo(() => flattenTools(tools), [tools]);
  const filtered = useMemo(() => filterTools(rows, query), [rows, query]);

  const missingPath = rows.filter((row) => !row.version.installPath).length;
  const detail = detailTool ? tools.find((tool) => tool.name === detailTool) ?? null : null;

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <span className="card-kicker">mise ls --json</span>
          <h2>
            {rows.length} 个版本 / {tools.length} 个工具
            <Hint label="清单怎么用">
              加入清单只记录「工具 + 版本 + 发行版 + 范围」，不执行安装。点工具名可查看可安装版本，并把指定版本加入清单。
            </Hint>
          </h2>
        </div>
        <input
          className="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="过滤工具、版本或来源路径"
          aria-label="过滤工具"
        />
      </div>

      {toolsError && <p className="warning">工具列表读取失败：{toolsError}</p>}
      {!toolsError && rows.length === 0 && <p className="muted">mise 没有返回任何工具。</p>}
      {rows.length > 0 && filtered.length === 0 && <p className="muted">没有匹配 “{query}” 的工具。</p>}
      {!basketWritable && (
        <p className="warning note-line">
          清单草稿当前不可写（读取失败或仍在加载），「加入清单」已停用；请先在安装清单里处理。
        </p>
      )}

      {filtered.length > 0 && (
        <div className="table-wrap">
          <table className="tools-table">
            <thead>
              <tr>
                <th>工具</th>
                <th>版本</th>
                <th>配置请求</th>
                <th>安装路径</th>
                <th>来源</th>
                <th>状态</th>
                <th>清单</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => {
                const inBasket = Boolean(
                  findItem(basket, {
                    tool: row.tool,
                    version: row.version.version,
                    edition: row.version.edition
                  })
                );
                return (
                  <tr key={`${row.tool}-${row.version.version}`}>
                    <td>
                      <button
                        className="btn sm ghost tool-open"
                        data-tool-open={row.tool}
                        title={`查看 ${row.tool} 的可安装版本`}
                        onClick={() => setDetailTool(row.tool)}
                      >
                        <span className="mono strong">{row.tool}</span>
                      </button>
                    </td>
                    <td className="mono">{row.version.version}</td>
                    <td className="mono muted">{row.version.requestedVersion ?? "—"}</td>
                    <td className="mono path">{row.version.installPath ?? "—"}</td>
                    <td className="mono muted path" title={row.version.source?.path}>
                      {row.version.source ? row.version.source.type : "—"}
                    </td>
                    <td>
                      <span className={`pill ${row.version.active ? "green" : row.version.installed ? "out" : "amber"}`}>
                        {row.version.active ? "激活" : row.version.installed ? "已安装" : "未安装"}
                      </span>
                    </td>
                    <td className="basket-cell">
                      {inBasket ? (
                        <button className="btn sm ghost" data-basket-open onClick={onOpenBasket}>已在清单</button>
                      ) : (
                        <button
                          className="btn sm"
                          data-basket-add={`${row.tool}@${row.version.version}`}
                          disabled={!basketWritable}
                          onClick={() =>
                            onAdd({
                              tool: row.tool,
                              version: row.version.version,
                              edition: row.version.edition,
                              scope: "global",
                              sources: ["tools"]
                            })
                          }
                        >
                          加入清单
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {missingPath > 0 && (
        <p className="warning note-line">
          有 {missingPath} 个版本没有安装路径：可能未安装，或 mise 未报告该字段。
        </p>
      )}

      {detail && (
        <ToolDetailDrawer
          key={detail.name}
          tool={detail}
          basket={basket}
          writable={basketWritable}
          onAdd={onAdd}
          onClose={() => setDetailTool(null)}
        />
      )}
    </section>
  );
}


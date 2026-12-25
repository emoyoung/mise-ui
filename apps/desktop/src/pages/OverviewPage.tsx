import type { IgnoredUpdate } from "../api";
import type { ReadyState, UpdateState, UpgradeFocus } from "../appTypes";
import {
  METHOD_LABEL,
  currentUpdateReport,
  fileName,
  ignoredEntryForCandidate,
  ignoredEntryForUpdate,
  isAdvisoryWarning,
  methodNote,
  shellSummary,
  toolBriefs,
  updateErrorVisible,
  updateLineNote,
  updateSummaryText,
  updateTodoNote,
  warningSummary
} from "../viewModel";
import { Hint } from "../components/Hint";
import { ToolIcon } from "../components/ToolIcon";
import { toolDescription, useToolDescriptions } from "../features/tools/useToolDescriptions";

/**
 * 概览（M6-04 / M7-08 / M7-20）：一屏按「我有什么 → 要处理什么 → 环境是什么」排序。
 *
 * 1. **已安装工具**是这一屏的主视觉：图标 + 名称 + 生效版本，比四个数字更快回答
 *    「这台机器上有什么」。数字退到工具上方的统计条，只描述这批工具本身。
 * 2. **需要处理**是唯一的主操作出口（ADR-0038）；doctor 的英文告警在这里被翻成
 *    「结论 + 后果」，原文留在诊断页。
 * 3. **环境**是参考信息：mise 版本、安装方式、shell 与配置。放右栏，不与工具抢注意力。
 *
 * `toolsError` 时不给建议、不渲染计数——数据不可信时给建议只会误导（ADR-0035）。
 */
const TOOL_LIMIT = 7;

export function OverviewPage({
  state,
  basketCount,
  pendingVerify,
  updates,
  ignoredCount,
  updateActionError,
  onIgnoreUpdates,
  onOpenUpgrade,
  onOpenBasket,
  onBrowseTools,
  onOpenInstalled,
  onOpenDiagnostics,
  onOpenSettings
}: {
  state: ReadyState;
  basketCount: number;
  pendingVerify: number;
  updates: UpdateState;
  /** 当前检查结果里被忽略的提示数（只用于说明，不计入需要处理）。 */
  ignoredCount: number;
  updateActionError?: string | null;
  onIgnoreUpdates: (entries: IgnoredUpdate[]) => void;
  onOpenUpgrade: (focus?: UpgradeFocus | null, showLines?: boolean) => void;
  onOpenBasket: () => void;
  onBrowseTools: () => void;
  onOpenInstalled: () => void;
  onOpenDiagnostics: () => void;
  onOpenSettings: () => void;
}) {
  const { info, tools, toolsError } = state;
  const descriptions = useToolDescriptions();

  const versions = tools.flatMap((tool) => tool.versions);
  const installedCount = versions.filter((version) => version.installed).length;
  const activeCount = versions.filter((version) => version.active).length;
  const managedCount = tools.filter((tool) => tool.versions.some((version) => version.source)).length;

  const briefs = toolBriefs(tools, TOOL_LIMIT);
  const hiddenCount = Math.max(0, tools.length - briefs.length);
  // PATH 顺序是提示不是故障（M7-23）：它描述当前进程，GUI 启动时常由启动器造成。
  const todos = [
    ...info.warnings.map(warningSummary).filter((todo) => !isAdvisoryWarning(todo.kind)),
    // shims 不在 PATH 是确定的问题：终端里找不到 mise 装好的命令（M7-29）。
    ...(info.shimsOnPath
      ? []
      : [
          {
            kind: "shims" as const,
            title: "shims 不在 PATH",
            note: "cmd 里找不到 mise 装好的命令；去诊断页把 shims 加入用户 PATH。"
          }
        ])
  ];
  const updateReport = currentUpdateReport(updates);
  const primaryUpdates = updateReport?.items ?? [];
  const lineCandidates = updateReport?.lineCandidates ?? [];
  const updateError = updateErrorVisible(updates);
  // 主次分离：跨版本线只是可选提示，不计入「需要处理」的项数。
  const todoCount =
    todos.length +
    (basketCount > 0 ? 1 : 0) +
    (primaryUpdates.length > 0 ? 1 : 0) +
    (toolsError ? 1 : 0);

  return (
    <>
      <section className="panel" data-overview-tools>
        <header className="panel-head">
          <div>
            <h2>已安装工具</h2>
          </div>
          <button className="btn sm ghost" onClick={onOpenInstalled}>
            管理全部
          </button>
        </header>

        {!toolsError && tools.length > 0 && (
          <dl className="stat-strip">
            <div>
              <dt>工具</dt>
              <dd>{tools.length}</dd>
            </div>
            <div>
              <dt>版本</dt>
              <dd>{installedCount}</dd>
            </div>
            <div>
              <dt>未生效</dt>
              <dd>{installedCount - activeCount}</dd>
            </div>
            <div>
              <dt>配置声明</dt>
              <dd>{managedCount}</dd>
            </div>
          </dl>
        )}

        {toolsError && <p className="warning">工具列表读取失败：{toolsError}</p>}

        {!toolsError && tools.length === 0 && (
          <div className="overview-empty">
            <p className="muted">这台机器上还没有 mise 管理的工具。</p>
            <button className="btn primary sm" onClick={onBrowseTools}>
              安装新工具
            </button>
          </div>
        )}

        {briefs.length > 0 && (
          <div className="tool-tiles">
            {briefs.map((brief) => {
              const desc = toolDescription(descriptions, brief.tool);
              return (
                <button
                  className="tool-tile"
                  key={brief.tool}
                  data-overview-tool={brief.tool}
                  title={desc ? `${brief.tool} — ${desc}` : brief.tool}
                  onClick={onOpenInstalled}
                >
                  <ToolIcon tool={brief.tool} size={30} />
                  <span className="tool-tile-text">
                    <span className="tool-tile-name">{brief.tool}</span>
                    <span className="tool-tile-version mono">{brief.version ?? "—"}</span>
                  </span>
                  <span
                    className={`dot${brief.active ? " green" : ""}`}
                    title={brief.active ? "当前生效" : "未生效"}
                  />
                </button>
              );
            })}
            {hiddenCount > 0 ? (
              <button className="tool-tile is-more" onClick={onOpenInstalled}>
                还有 {hiddenCount} 个 ›
              </button>
            ) : (
              <button className="tool-tile is-more" onClick={onBrowseTools}>
                ＋ 安装工具
              </button>
            )}
          </div>
        )}
      </section>

      <div className="overview-body">
        <section className="panel" data-overview-todo>
          <header className="panel-head">
            <div>
              <h2>需要处理</h2>
              <p>
                {todoCount > 0
                  ? `${todoCount} 项`
                  : updates.status === "checking"
                    ? "正在检查更新…"
                    : "没有待处理事项"}
              </p>
            </div>
          </header>

          {updateActionError && (
            <p className="warning note-line" data-update-action-error>
              {updateActionError}
            </p>
          )}

          {basketCount > 0 && (
            <div className="todo-action" data-todo="basket">
              <div className="todo-text">
                <span className="todo-title">安装清单 {basketCount} 项待处理</span>
                <span className="todo-note">
                  {pendingVerify > 0
                    ? `${pendingVerify} 项需确认，执行前会展示计划。`
                    : "执行前会展示计划，执行中可以取消。"}
                </span>
              </div>
              <button className="btn primary sm" onClick={onOpenBasket}>
                打开清单
              </button>
            </div>
          )}

          {updateReport && primaryUpdates.length > 0 && (
            <div className="todo-action" data-todo="updates">
              <div className="todo-text">
                <span className="todo-title">{updateSummaryText(updateReport)}</span>
                <span className="todo-note">{updateTodoNote(updateReport)}</span>
              </div>
              <div className="todo-actions">
                <button className="btn sm" data-open-upgrade onClick={() => onOpenUpgrade(null)}>
                  查看升级
                </button>
                <button
                  className="btn sm ghost"
                  data-ignore-updates
                  title="忽略当前升级提示；有新版本时会再提醒"
                  onClick={() => onIgnoreUpdates(primaryUpdates.map(ignoredEntryForUpdate))}
                >
                  忽略
                </button>
              </div>
            </div>
          )}

          {updateReport && lineCandidates.length > 0 && (
            <div className="update-line-hint" data-overview-update-lines>
              <span className="update-line-text">{updateLineNote(updateReport)}</span>
              <div className="todo-actions">
                <button
                  className="btn sm ghost"
                  data-open-upgrade-lines
                  onClick={() => onOpenUpgrade(null, true)}
                >
                  查看
                </button>
                <button
                  className="btn sm ghost"
                  data-ignore-update-lines
                  title="忽略当前新版本线提示；有更新时会再提醒"
                  onClick={() =>
                    onIgnoreUpdates(lineCandidates.map(ignoredEntryForCandidate))
                  }
                >
                  忽略
                </button>
              </div>
            </div>
          )}

          {ignoredCount > 0 &&
            !(todoCount === 0 && updates.status !== "checking" && lineCandidates.length === 0) && (
              <p className="muted note-line" data-overview-ignored>
                已忽略 {ignoredCount} 项升级提示；有新版本时会再提醒。
              </p>
            )}

          {updates.status === "checking" && (
            <p className="muted note-line" data-update-checking>
              正在检查工具更新…
            </p>
          )}

          {todos.length > 0 && (
            <div className="todo-list">
              {todos.map((todo) => (
                <button
                  className="todo-item is-link"
                  key={`${todo.kind}-${todo.title}`}
                  data-todo={todo.kind}
                  onClick={onOpenDiagnostics}
                >
                  <span className={`dot${todo.kind === "other" ? "" : " amber"}`} />
                  <span className="todo-text">
                    <span className="todo-title">{todo.title}</span>
                    <span className="todo-note">{todo.note}</span>
                  </span>
                  <span className="todo-go" aria-hidden="true">
                    ›
                  </span>
                </button>
              ))}
            </div>
          )}

          {toolsError && (
            <div className="todo-item">
              <span className="dot red" />
              <div className="todo-text">
                <span className="todo-title">工具列表读取失败</span>
                <span className="todo-note">{toolsError}</span>
              </div>
            </div>
          )}

          {todoCount === 0 && updates.status !== "checking" && lineCandidates.length === 0 && (
            <div className="todo-empty">
              <span className="dot green" />
              <div className="todo-text">
                <span className="todo-title">环境正常</span>
                <span className="todo-note">
                  {tools.length === 0
                    ? "还没有安装工具；装好第一个后，这里会列出需要确认的项。"
                    : updateError
                      ? "没有可用的工具更新结果；到诊断页手动检查或重试。"
                      : updates.status === "error"
                        ? "工具更新尚未检查；到诊断页可手动检查。"
                        : ignoredCount > 0
                          ? `已忽略 ${ignoredCount} 项升级提示；有新版本时会再提醒，可在设置页恢复。`
                          : "配置请求与本机版本一致，没有需要处理的项目。"}
                </span>
              </div>
            </div>
          )}

          {(todos.length > 0 || toolsError || updateError || ignoredCount > 0) && (
            <div className="panel-foot">
              <button className="btn sm ghost" onClick={onOpenDiagnostics}>
                查看完整诊断 ›
              </button>
              {ignoredCount > 0 && (
                <button className="btn sm ghost" onClick={onOpenSettings}>
                  管理已忽略的升级
                </button>
              )}
            </div>
          )}
        </section>

        <section className="panel" data-overview-env>
          <header className="panel-head">
            <div>
              <h2>mise 运行时</h2>
            </div>
          </header>

          <div className="env-ident">
            <b className="env-version mono" data-env-version>
              {info.version.split(/\s+/)[0] || info.version}
            </b>
            <span className="env-platform mono">{info.platform ?? "平台未知"}</span>
          </div>

          <div className="env-chips">
            <span className="env-chip">
              {METHOD_LABEL[info.installMethod]}
              <Hint label="升级策略">{methodNote(info.installMethod, info.selfUpdateAvailable)}</Hint>
            </span>
            <span className="env-chip">
              {info.selfUpdateAvailable ? "自更新可用" : "自更新不可用"}
            </span>
          </div>

          <ul className="env-checks">
            <li>
              <span className={`dot${info.activated ? " green" : " amber"}`} />
              {shellSummary(info.activated, info.shimsOnPath)}
            </li>
            <li>
              <span className={`dot${info.shimsOnPath ? " green" : " amber"}`} />
              {info.shimsOnPath ? "shims 在 PATH" : "shims 不在 PATH"}
            </li>
            <li>
              <span className={`dot${info.configFiles.length > 0 ? " green" : " amber"}`} />
              {info.configFiles.length > 0
                ? `${info.configFiles.length} 个配置文件生效`
                : "没有生效的配置文件"}
            </li>
          </ul>

          <dl className="env-facts">
            <div>
              <dt>配置文件</dt>
              <dd className="mono" title={info.configFiles[0] ?? undefined}>
                {info.configFiles.length === 0
                  ? "无"
                  : info.configFiles.length === 1
                    ? fileName(info.configFiles[0])
                    : `${info.configFiles.length} 个`}
              </dd>
            </div>
            <div>
              <dt>数据目录</dt>
              <dd className="mono" title={info.dataDir ?? undefined}>
                {info.dataDir ?? "未知"}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </>
  );
}

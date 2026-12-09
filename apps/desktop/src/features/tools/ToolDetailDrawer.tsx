import { useCallback, useMemo, useRef, useState } from "react";
import {
  errorText,
  listRemoteVersions,
  type Basket,
  type BasketItem,
  type RemoteVersion,
  type ToolVersion
} from "../../api";
import {
  editionGroups,
  editionOptions,
  compareInstalledVersions,
  filterRemoteVersions,
  findItem,
  installedStatus,
  ltsRule,
  needsEditionChoice,
  versionChannel,
  versionChannelCounts,
  type VersionFilter
} from "../../viewModel";
import { useDialogFocus } from "../../focus";
import { NetworkHelp } from "../../components/NetworkHelp";
import { SelectMenu } from "../../components/SelectMenu";

/** 一次渲染多少条可安装版本；「再加载」每次追加这么多（M7-05）。 */
const REMOTE_ROW_LIMIT = 40;
/** 下拉框里「默认发行版」选项的值：`<option value="">` 已被「请选择」占用。 */
const DEFAULT_EDITION_KEY = "__default__";

type RemoteState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; versions: RemoteVersion[] };

/**
 * 工具详情：已安装版本（可能为空）+ 按需加载的可安装版本。
 *
 * 入参放宽到 `{ name, versions }`（M7-05）：未安装的工具也能从这里选发行版与版本，
 * 否则首启加入的 `python@latest` 永远补不上发行版（P0-2）。
 *
 * 发行版不在 mise 的 JSON 里，由版本前缀派生（ADR-0016）。是否给下拉框由
 * 「实际存在几个发行版」决定：只有一个时按默认处理；多个时**必须让用户明确选择**，
 * 不允许静默替他挑一个实现——装成 PyPy 还是 CPython 是用户的决定，不是产品的默认。
 */
export function ToolDetailDrawer({
  name,
  versions,
  basket,
  writable,
  onAdd,
  onSetDefault,
  onOpenSettings,
  onEnableMirror,
  onClose
}: {
  name: string;
  versions: ToolVersion[];
  basket: Basket;
  writable: boolean;
  onAdd: (item: BasketItem) => void;
  /** 把已安装的版本设为全局默认；缺省时只显示状态。 */
  onSetDefault?: (item: BasketItem) => void;
  /** 下载失败时跳转到网络设置。 */
  onOpenSettings?: () => void;
  /** 切到国内镜像并重试（由外壳实现并落盘）。 */
  onEnableMirror?: () => Promise<void>;
  onClose: () => void;
}) {
  const [remote, setRemote] = useState<RemoteState>({ status: "idle" });
  // undefined = 还没选；null = 默认发行版（无前缀）。
  const [edition, setEdition] = useState<string | null | undefined>(undefined);
  /** 版本过滤只作用于**已加载**的条目，不发请求（M7-05）。 */
  const [filter, setFilter] = useState("");
  /** 版本通道筛选：全部 / 稳定版 / LTS（M7-19）。 */
  const [channel, setChannel] = useState<VersionFilter>("all");
  const [limit, setLimit] = useState(REMOTE_ROW_LIMIT);
  const panelRef = useRef<HTMLElement | null>(null);
  useDialogFocus(panelRef, { onEscape: onClose });

  const load = useCallback(async () => {
    setRemote({ status: "loading" });
    try {
      const list = await listRemoteVersions(name);
      setRemote({ status: "ready", versions: list });
    } catch (error) {
      setRemote({ status: "error", message: errorText(error) });
    }
  }, [name]);

  // 分组要在 4146 条版本上跑，不能每次按键都重算（过滤框每敲一个字都会触发渲染）。
  const groups = useMemo(
    () => (remote.status === "ready" ? editionGroups(remote.versions) : []),
    [remote]
  );
  const choiceNeeded = needsEditionChoice(groups);
  const activeEdition = choiceNeeded ? edition : (groups[0]?.edition ?? null);
  const activeGroup = groups.find((group) => group.edition === (activeEdition ?? null)) ?? null;
  const blocked = choiceNeeded && edition === undefined;

  const needle = filter.trim().toLowerCase();
  const rule = ltsRule(name);
  const counts = useMemo(
    () =>
      activeGroup
        ? versionChannelCounts(activeGroup.versions, name)
        : { all: 0, stable: 0, lts: 0 },
    [activeGroup, name]
  );

  const channelRows = useMemo(
    () => (activeGroup ? filterRemoteVersions(activeGroup.versions, name, channel) : []),
    [activeGroup, name, channel]
  );
  const matched = useMemo(() => {
    if (needle === "") return channelRows;
    return channelRows.filter((entry) => entry.version.toLowerCase().includes(needle));
  }, [channelRows, needle]);

  const rows = matched.slice(0, limit);
  const total = activeGroup ? activeGroup.versions.length : 0;
  const installed = versions.length > 0;

  /** 远端列表里标出「这个版本本机已经有」——否则用户分不清哪个要装、哪个只需激活。 */
  const installedMap = useMemo(() => {
    const map = new Map<string, ToolVersion>();
    for (const version of versions) {
      map.set(`${version.version}#${version.edition ?? ""}`, version);
    }
    return map;
  }, [versions]);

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
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="toolTitle"
        aria-describedby="toolSub"
      >
        <div className="drawer-head">
          <div>
            <div className="drawer-title" id="toolTitle">
              <span className="mono">{name}</span>
            </div>
            <div className="drawer-sub" id="toolSub">
              {installed
                ? `本机已安装 ${versions.length} 个版本。可安装版本按需加载。`
                : "本机尚未安装。可安装版本按需加载。"}
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭工具详情">×</button>
        </div>

        <div className="drawer-body">
          {installed && (
            <section className="detail-section">
              <div className="detail-head">
                <h3>已安装</h3>
                <span className="muted">来自 mise ls --json</span>
              </div>
              <ul className="version-list">
                {[...versions].sort(compareInstalledVersions).map((version) => {
                  const spec = { tool: name, version: version.version, edition: version.edition };
                  const status = installedStatus(version);
                  return (
                    <li className="version-row" key={`${version.version}-${version.edition ?? ""}`}>
                      <div className="version-body">
                        <div className="version-main">
                          <span className="mono strong">{version.version}</span>
                          {status === "missing" && <span className="pill amber">未安装</span>}
                        </div>
                        {version.installPath && (
                          <span className="version-path" title={version.installPath}>
                            {version.installPath}
                          </span>
                        )}
                      </div>
                      {/* 已安装的版本不进清单：清单只用于安装，切换默认版本走计划确认。 */}
                      {status === "default" ? (
                        <span className="installed-default">默认</span>
                      ) : status === "installed" && onSetDefault ? (
                        <button
                          className="btn sm ghost"
                          data-set-default={`${name}@${version.version}`}
                          onClick={() => onSetDefault({ ...spec, scope: "global", sources: ["tools"] })}
                        >
                          设为默认
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section className="detail-section">
            <div className="detail-head">
              <h3>可安装版本</h3>
              {remote.status === "ready" && <span className="muted">{remote.versions.length} 个版本</span>}
            </div>

            {remote.status === "idle" && (
              <>
                <p className="muted note-line">
                  加载会访问网络，仅在你点击时请求。
                </p>
                <button className="btn" data-load-remote onClick={() => void load()}>
                  加载可安装版本
                </button>
              </>
            )}

            {remote.status === "loading" && <p className="muted">正在读取可安装版本…</p>}

            {remote.status === "error" && (
              <>
                <p className="error-text">{remote.message}</p>
                <NetworkHelp
                  message={remote.message}
                  onOpenSettings={onOpenSettings}
                  onEnableMirror={
                    onEnableMirror
                      ? async () => {
                          await onEnableMirror();
                          await load();
                        }
                      : undefined
                  }
                />
                <button className="btn" onClick={() => void load()}>重试</button>
              </>
            )}

            {remote.status === "ready" && (
              <>
                {choiceNeeded && (
                  <div className="field" data-edition-select>
                    <div className="field-row">
                      <span className="field-label">发行版</span>
                      <span className="field-hint">{groups.length} 个可选</span>
                    </div>
                    <SelectMenu
                      ariaLabel="发行版"
                      value={edition === undefined ? null : (edition ?? DEFAULT_EDITION_KEY)}
                      placeholder="选择发行版"
                      options={editionOptions(groups).map((group) => ({
                        value: group.edition ?? DEFAULT_EDITION_KEY,
                        label: group.label,
                        hint: `${group.versions.length} 个版本`
                      }))}
                      onChange={(next) => {
                        setEdition(next === DEFAULT_EDITION_KEY ? null : next);
                        setFilter("");
                        setChannel("all");
                        setLimit(REMOTE_ROW_LIMIT);
                      }}
                    />
                  </div>
                )}

                {blocked ? (
                  <p className="version-empty">选择发行版后列出可安装版本。</p>
                ) : (
                  <>
                    <div className="version-filters">
                      <div className="seg" role="group" aria-label="按版本通道筛选">
                        <button
                          className={channel === "all" ? "on" : ""}
                          data-version-channel="all"
                          aria-pressed={channel === "all"}
                          onClick={() => {
                            setChannel("all");
                            setLimit(REMOTE_ROW_LIMIT);
                          }}
                        >
                          全部<span className="seg-count">{counts.all}</span>
                        </button>
                        <button
                          className={channel === "stable" ? "on" : ""}
                          data-version-channel="stable"
                          aria-pressed={channel === "stable"}
                          onClick={() => {
                            setChannel("stable");
                            setLimit(REMOTE_ROW_LIMIT);
                          }}
                        >
                          稳定版<span className="seg-count">{counts.stable}</span>
                        </button>
                        {rule && counts.lts > 0 && (
                          <button
                            className={channel === "lts" ? "on" : ""}
                            data-version-channel="lts"
                            aria-pressed={channel === "lts"}
                            onClick={() => {
                              setChannel("lts");
                              setLimit(REMOTE_ROW_LIMIT);
                            }}
                          >
                            LTS<span className="seg-count">{counts.lts}</span>
                          </button>
                        )}
                      </div>
                      <input
                        className="search picker-search"
                        data-remote-filter
                        value={filter}
                        onChange={(event) => setFilter(event.target.value)}
                        placeholder="过滤版本号"
                        aria-label="过滤版本号"
                      />
                    </div>

                    {channel === "lts" && rule && (
                      <p className="muted note-line" data-lts-note>
                        {rule.note}。LTS 属于稳定版；这里按主版本折叠为 {counts.lts} 条线，每条只列最新补丁。按版本号推断，不是 mise 返回的字段。
                      </p>
                    )}

                    <ul className="version-list" data-remote-list>
                      {rows.map((entry) => {
                        const spec = { tool: name, version: entry.version, edition: activeEdition ?? null };
                        const known = installedMap.get(`${entry.version}#${activeEdition ?? ""}`);
                        const inBasket = Boolean(findItem(basket, spec));
                        const entryChannel = versionChannel(name, entry.version);
                        return (
                          <li className="version-row" key={entry.version}>
                            <div className="version-main">
                              <span className="mono">{entry.version}</span>
                              {entryChannel === "lts" && <span className="pill">LTS</span>}
                              {entryChannel === "prerelease" && (
                                <span className="pill amber">预发布</span>
                              )}
                              {entry.createdAt && <span className="muted">{entry.createdAt.slice(0, 10)}</span>}
                              {known && (
                                <span className={`pill ${known.active ? "green" : "out"}`}>
                                  {known.active ? "默认" : "已安装"}
                                </span>
                              )}
                            </div>
                            {known ? (
                              known.active ? (
                                <span className="muted">当前默认</span>
                              ) : onSetDefault ? (
                                <button
                                  className="btn sm"
                                  data-set-default={`${name}@${entry.version}`}
                                  onClick={() => onSetDefault({ ...spec, scope: "global", sources: ["tools"] })}
                                >
                                  设为默认
                                </button>
                              ) : (
                                <span className="muted">已安装</span>
                              )
                            ) : inBasket ? (
                              <span className="muted">已在清单</span>
                            ) : (
                              <button
                                className="btn sm"
                                data-basket-add={`${name}@${entry.version}`}
                                disabled={!writable}
                                onClick={() => onAdd({ ...spec, scope: "global", sources: ["tools"] })}
                              >
                                加入清单
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>

                    {matched.length === 0 && (
                      <p className="muted note-line">
                        {needle !== ""
                          ? `没有匹配「${filter.trim()}」的版本。`
                          : "当前筛选下没有版本。"}
                      </p>
                    )}

                    {matched.length > 0 && (
                      <div className="actions">
                        <span className="muted note-line">
                          共 {total} 个版本；当前显示 {rows.length} 个
                          {channel !== "all" || needle !== "" ? `（筛选后 ${matched.length} 个）` : ""}。
                        </span>
                        {matched.length > rows.length && (
                          <button
                            className="btn sm"
                            data-remote-more
                            onClick={() => setLimit((current) => current + REMOTE_ROW_LIMIT)}
                          >
                            再加载 {REMOTE_ROW_LIMIT} 个
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </section>
        </div>

        <div className="drawer-foot">
          <span className="muted">加入清单只记录选择，安装前会展示计划。</span>
        </div>
      </aside>
    </div>
  );
}

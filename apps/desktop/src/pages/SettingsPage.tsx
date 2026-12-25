import { useEffect, useMemo, useState } from "react";

import {
  EMPTY_MISE_LOCATION,
  EMPTY_NETWORK_CONFIG,
  errorText,
  syncUserEnvironment,
  type MiseLocation,
  type NetworkConfig,
  type OverrideMode,
  type ProbeResult,
  type ProxyMode,
  type SourceMode,
  type SourceRow,
  type UpdateSettings,
  type UpdateSettingsView
} from "../api";
import type { MiseLocationState, NetworkState, UpdateSettingsState } from "../appTypes";
import { Hint } from "../components/Hint";
import { DirectoryButton } from "../components/DirectoryButton";
import { SelectMenu } from "../components/SelectMenu";
import { ErrorCard, LoadingCard } from "../components/StateCards";
import { ignoredUpdateLabel } from "../viewModel";

/**
 * 网络与下载源（M8-01）。
 *
 * 页面只做两件事：把「哪个工具用哪个源」讲清楚，把改动写进本机配置。
 * 所有判断（工具是否支持镜像、最终地址是什么）都在 Rust 侧算好，这里不复制规则——
 * 一旦两边各写一份，界面说「走镜像」而实际没走，是最难查的那类问题。
 */

const PROXY_MODES: { value: ProxyMode; label: string }[] = [
  { value: "system", label: "跟随环境" },
  { value: "none", label: "不使用" },
  { value: "custom", label: "自定义" }
];

const SOURCE_MODES: { value: SourceMode; label: string }[] = [
  { value: "direct", label: "直连" },
  { value: "mirror", label: "国内镜像" }
];

const OVERRIDE_OPTIONS: { value: OverrideMode; label: string }[] = [
  { value: "inherit", label: "跟随全局" },
  { value: "direct", label: "官方源" },
  { value: "mirror", label: "国内镜像" },
  { value: "custom", label: "自定义地址" }
];

const MIRROR_TOOLS = ["node", "go", "python", "rust", "github"];

function overrideOf(config: NetworkConfig, id: string): OverrideMode {
  return config.overrides[id]?.mode ?? "inherit";
}

function withOverride(config: NetworkConfig, id: string, mode: OverrideMode): NetworkConfig {
  const overrides = { ...config.overrides };
  if (mode === "inherit") {
    delete overrides[id];
  } else {
    overrides[id] = { mode, url: overrides[id]?.url ?? "" };
  }
  return { ...config, overrides };
}

function withOverrideUrl(config: NetworkConfig, id: string, url: string): NetworkConfig {
  return {
    ...config,
    overrides: {
      ...config.overrides,
      [id]: { mode: config.overrides[id]?.mode ?? "custom", url }
    }
  };
}

export function SettingsPage({
  state,
  location,
  updateSettings,
  miseDataDir,
  onReload,
  onReloadUpdateSettings,
  onPreview,
  onProbe,
  onSave,
  onSaveLocation,
  onSaveUpdateSettings,
  onRestoreIgnoredUpdates,
  onReveal
}: {
  state: NetworkState;
  /** 位置设置单独读取：网络配置坏了不该让位置也看不见。 */
  location: MiseLocationState;
  /** 工具更新设置的读取状态（启动检查开关）。 */
  updateSettings: UpdateSettingsState;
  /** mise 当前实际使用的数据目录（来自 `mise doctor`，可能为空）。 */
  miseDataDir?: string | null;
  onReload: () => void;
  onReloadUpdateSettings: () => void;
  onPreview: (config: NetworkConfig) => Promise<SourceRow[]>;
  onProbe: (config: NetworkConfig) => Promise<ProbeResult[]>;
  onSave: (config: NetworkConfig) => Promise<unknown>;
  onSaveLocation: (location: MiseLocation) => Promise<unknown>;
  onSaveUpdateSettings: (settings: UpdateSettings) => Promise<UpdateSettingsView>;
  onRestoreIgnoredUpdates: () => Promise<UpdateSettingsView>;
  onReveal: (path: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<NetworkConfig>(EMPTY_NETWORK_CONFIG);
  const [locationDraft, setLocationDraft] = useState<MiseLocation>(EMPTY_MISE_LOCATION);
  const [updateDraft, setUpdateDraft] = useState(true);
  const [updateSaving, setUpdateSaving] = useState(false);
  const [restoringIgnored, setRestoringIgnored] = useState(false);
  const [updateNotice, setUpdateNotice] = useState<string | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [rows, setRows] = useState<SourceRow[]>([]);
  const [probes, setProbes] = useState<ProbeResult[] | null>(null);
  const [busy, setBusy] = useState<"save" | "probe" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [envSync, setEnvSync] = useState<"idle" | "confirm" | "busy" | "done">("idle");
  const [envSyncNote, setEnvSyncNote] = useState<string | null>(null);

  useEffect(() => {
    if (state.status !== "ready") return;
    setDraft(state.view.config);
    setRows(state.view.rows);
  }, [state]);

  // 改选项时实时预览「每个工具会走哪个源」。只算不存；失败不打断输入。
  useEffect(() => {
    if (state.status !== "ready") return;
    const timer = window.setTimeout(() => {
      onPreview(draft)
        .then(setRows)
        .catch(() => undefined);
    }, 160);
    return () => window.clearTimeout(timer);
  }, [draft, state.status, onPreview]);

  useEffect(() => {
    if (location.status === "ready") setLocationDraft(location.view.location);
  }, [location]);

  useEffect(() => {
    if (updateSettings.status === "ready") {
      setUpdateDraft(updateSettings.view.settings.checkOnStartup);
    }
  }, [updateSettings]);

  const saved = state.status === "ready" ? state.view.config : EMPTY_NETWORK_CONFIG;
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(saved), [draft, saved]);

  const savedLocation =
    location.status === "ready" ? location.view.location : EMPTY_MISE_LOCATION;
  const miseConfigDir =
    location.status === "ready" ? location.view.defaultMiseConfigDir || null : null;
  const locationDirty = useMemo(
    () => JSON.stringify(locationDraft) !== JSON.stringify(savedLocation),
    [locationDraft, savedLocation]
  );

  if (state.status === "loading" || state.status === "idle") return <LoadingCard />;
  if (state.status === "error") {
    return <ErrorCard message={state.message} onRetry={onReload} />;
  }

  const save = async () => {
    setBusy("save");
    setError(null);
    setNotice(null);
    try {
      await onSave(draft);
      setNotice("已保存，下一次安装与下载立即生效。");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(null);
    }
  };

  const saveLocation = async () => {
    setBusy("save");
    setError(null);
    setNotice(null);
    try {
      await onSaveLocation(locationDraft);
      setNotice("位置已保存，下一次安装与下载立即生效。");
      // 位置变了，之前「已同步」的判断不再成立。
      setEnvSync("idle");
      setEnvSyncNote(null);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(null);
    }
  };

  /**
   * 把位置同步到用户环境变量（M7-30）：先确认，再写 HKCU。
   * 不同步时，终端里的 mise 与数据目录是两个世界：PowerShell 报 `(missing)`，
   * cmd 甚至找不到 mise。
   */
  const syncEnv = async () => {
    if (locationDirty) {
      setEnvSyncNote("请先保存位置，再同步。");
      return;
    }
    if (envSync === "idle") {
      setEnvSync("confirm");
      return;
    }
    setEnvSync("busy");
    try {
      const result = await syncUserEnvironment();
      setEnvSync("done");
      setEnvSyncNote(
        [
          `已把 ${result.binDir} 加入用户 PATH`,
          result.dataDir ? `MISE_DATA_DIR=${result.dataDir}` : null,
          result.configDir ? `MISE_CONFIG_DIR=${result.configDir}` : null,
          result.configCopied ? `已从 ${result.configCopied} 复制原配置` : null,
          "已打开的终端需要新开。原数据目录里已装的工具不会自动迁移，显示 (missing) 的在安装页重装即可。"
        ]
          .filter(Boolean)
          .join("；")
      );
    } catch (caught) {
      setEnvSync("idle");
      setEnvSyncNote(`同步失败：${errorText(caught)}`);
    }
  };

  const saveUpdateSetting = async () => {
    if (updateSettings.status !== "ready") return;
    setUpdateSaving(true);
    setUpdateError(null);
    setUpdateNotice(null);
    try {
      await onSaveUpdateSettings({
        ...updateSettings.view.settings,
        checkOnStartup: updateDraft
      });
      setUpdateNotice("已保存，下次启动生效；手动检查不受影响。");
    } catch (caught) {
      setUpdateError(errorText(caught));
    } finally {
      setUpdateSaving(false);
    }
  };

  const restoreIgnoredUpdates = async () => {
    setRestoringIgnored(true);
    setUpdateError(null);
    setUpdateNotice(null);
    try {
      await onRestoreIgnoredUpdates();
      setUpdateNotice("已恢复所有升级提示。");
    } catch (caught) {
      setUpdateError(`恢复失败：${errorText(caught)}`);
    } finally {
      setRestoringIgnored(false);
    }
  };

  const probe = async () => {
    setBusy("probe");
    setError(null);
    setNotice(null);
    try {
      setProbes(await onProbe(draft));
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="settings">
      {state.view.recovered && (
        <p className="warning note-line" data-network-recovered>
          配置文件无法解析，已按默认值打开；原文件没有被覆盖，保存后才会改写。
        </p>
      )}

      <section className="panel" data-settings-location>
        <header className="panel-head">
          <div>
            <h2>位置</h2>
            <p>升级不会改动这些目录；Windows 卸载时会询问是否删除它们。</p>
          </div>
          <Hint label="为什么分两处">
            应用数据放的是清单、网络配置与操作历史；mise 本体与工具是 mise 自己管理的，
            删掉本应用不会动它们。工具位置留空时，完全跟随你已有的 mise 配置。
          </Hint>
        </header>

        {location.status === "error" && (
          <p className="warning note-line">读取位置设置失败：{location.message}</p>
        )}

        {location.status === "ready" && (
          <>
            {location.view.recovered && (
              <p className="warning note-line" data-location-recovered>
                位置配置无法解析，已按默认值打开；原文件没有被覆盖，保存后才会改写。
              </p>
            )}
            {location.view.migrations.length > 0 && (
              <p className="note-line" data-location-migrated>
                已把旧版本留在根目录的 {location.view.migrations.length} 个文件搬进 config/ 与 state/，
                数据没有丢。
              </p>
            )}
            {location.view.migrationFailures.length > 0 && (
              <p className="warning note-line">
                有文件未能迁移：{location.view.migrationFailures.join("；")}
              </p>
            )}

            <div className="settings-row">
              <div className="settings-ident">
                <span className="settings-label">应用数据</span>
                <span className="settings-note mono">{location.view.dataRoot}</span>
                <span className="settings-note">
                  配置在 <code>config/</code>，历史与引导状态在 <code>state/</code>。升级不会清理这里。
                </span>
              </div>
              <button
                className="btn sm ghost"
                data-open-data-root
                onClick={() => void onReveal(location.view.dataRoot)}
              >
                打开目录
              </button>
            </div>

            <div className="settings-fields paths">
              <label className="field">
                <span className="field-label">mise 本体位置</span>
                <div className="input-row">
                  <input
                    className="input"
                    data-location-install-root
                    placeholder={location.view.defaultInstallRoot || "使用 PATH 中的 mise"}
                    value={locationDraft.installRoot}
                    onChange={(event) =>
                      setLocationDraft({ ...locationDraft, installRoot: event.target.value })
                    }
                  />
                  <DirectoryButton
                    label="mise 本体位置"
                    value={locationDraft.installRoot}
                    defaultPath={location.view.defaultInstallRoot}
                    onPick={(path) =>
                      setLocationDraft((current) => ({ ...current, installRoot: path }))
                    }
                  />
                </div>
                <span className="field-hint">
                  留空用 PATH 中的 mise；填写后优先用该目录下的 <code>mise/bin</code>，
                  一键安装也装到这里。
                </span>
              </label>
              <label className="field">
                <span className="field-label">工具安装位置</span>
                <div className="input-row">
                  <input
                    className="input"
                    data-location-data-dir
                    placeholder={miseDataDir ? `跟随 mise（${miseDataDir}）` : "跟随 mise 自身"}
                    value={locationDraft.dataDir}
                    onChange={(event) =>
                      setLocationDraft({ ...locationDraft, dataDir: event.target.value })
                    }
                  />
                  <DirectoryButton
                    label="工具安装位置"
                    value={locationDraft.dataDir}
                    defaultPath={miseDataDir ?? undefined}
                    onPick={(path) => setLocationDraft((current) => ({ ...current, dataDir: path }))}
                  />
                </div>
                <span className="field-hint">
                  留空跟随 mise{miseDataDir ? `（${miseDataDir}）` : ""}；填写后通过{" "}
                  <code>MISE_DATA_DIR</code> 传入。要让终端也用同一目录，保存后点「同步到用户环境」，
                  否则终端里的 mise 会报 <code>(missing)</code>。
                </span>
              </label>
              <label className="field">
                <span className="field-label">配置文件位置</span>
                <div className="input-row">
                  <input
                    className="input"
                    data-location-config-dir
                    placeholder={miseConfigDir ? `跟随 mise（${miseConfigDir}）` : "跟随 mise 自身"}
                    value={locationDraft.configDir}
                    onChange={(event) =>
                      setLocationDraft({ ...locationDraft, configDir: event.target.value })
                    }
                  />
                  <DirectoryButton
                    label="配置文件位置"
                    value={locationDraft.configDir}
                    defaultPath={miseConfigDir ?? undefined}
                    onPick={(path) =>
                      setLocationDraft((current) => ({ ...current, configDir: path }))
                    }
                  />
                </div>
                <span className="field-hint">
                  留空跟随 mise{miseConfigDir ? `（${miseConfigDir}）` : ""}；填写后通过{" "}
                  <code>MISE_CONFIG_DIR</code> 传入。目录里没有 <code>config.toml</code> 时，
                  同步会从原全局配置复制一份（不删原文件）。
                </span>
              </label>
            </div>

            <div className="settings-actions">
              <span className="settings-note">
                设置保存在 <code>{location.view.locationPath}</code>
              </span>
              <button
                className="btn"
                data-env-sync
                disabled={locationDirty || busy !== null || envSync === "busy" || envSync === "done"}
                title={locationDirty ? "先保存位置，再同步" : "写入用户 PATH、MISE_DATA_DIR 与 MISE_CONFIG_DIR"}
                onClick={() => void syncEnv()}
              >
                {envSync === "idle"
                  ? "同步到用户环境"
                  : envSync === "confirm"
                    ? "确认同步（新终端生效）"
                    : envSync === "busy"
                      ? "同步中…"
                      : "已同步"}
              </button>
              <button
                className="btn primary"
                data-location-save
                disabled={!locationDirty || busy !== null}
                onClick={() => void saveLocation()}
              >
                {busy === "save" ? "保存中…" : "保存位置"}
              </button>
            </div>
            {envSyncNote && (
              <p className="note-line" data-env-sync-note>
                {envSyncNote}
              </p>
            )}
          </>
        )}
      </section>

      <section className="panel" data-settings-updates>
        <header className="panel-head">
          <div>
            <h2>工具更新</h2>
            <p>启动后检查全局配置中的工具是否有新版本；不检查项目依赖。</p>
          </div>
          <Hint label="更新检查范围">
            启动检查会调用 mise 的 outdated 与 latest 命令，访问 mise registry 与各工具后端来判断可升级项；
            不引入遥测，不读取或上报你的工具使用。关闭后仍可在已安装页或诊断页手动检查。
          </Hint>
        </header>

        {updateSettings.status === "loading" || updateSettings.status === "idle" ? (
          <p className="muted note-line">正在读取更新设置…</p>
        ) : updateSettings.status === "error" ? (
          <>
            <p className="warning note-line">读取更新设置失败：{updateSettings.message}</p>
            <div className="actions">
              <button className="btn sm" onClick={onReloadUpdateSettings}>
                重试
              </button>
            </div>
          </>
        ) : (
          <>
            {updateSettings.view.recovered && (
              <p className="warning note-line" data-update-settings-recovered>
                更新设置文件无法解析，已按默认值打开；原文件没有被覆盖，保存后才会改写。
              </p>
            )}
            <div className="settings-row">
              <div className="settings-ident">
                <span className="settings-label">启动时检查工具更新</span>
                <span className="settings-note">
                  默认开启。只会检查全局配置里的已安装工具；发现更新后可在概览或已安装页查看目标版本并一键升级。
                </span>
              </div>
              <label className="switch-field">
                <span className="switch-label">
                  {updateDraft ? "已开启" : "已关闭"}
                </span>
                <button
                  type="button"
                  role="switch"
                  className="switch"
                  aria-checked={updateDraft}
                  data-update-startup-check
                  onClick={() => {
                    setUpdateDraft((current) => !current);
                    setUpdateNotice(null);
                    setUpdateError(null);
                  }}
                />
              </label>
            </div>
            {updateSettings.view.settings.ignoredUpdates.length > 0 && (
              <div className="settings-row" data-ignored-updates>
                <div className="settings-ident">
                  <span className="settings-label">
                    已忽略 {updateSettings.view.settings.ignoredUpdates.length} 项升级提示
                  </span>
                  <span className="settings-note">
                    {updateSettings.view.settings.ignoredUpdates
                      .map(ignoredUpdateLabel)
                      .join("；")}
                    。有新版本或新版本线时会再次提醒。
                  </span>
                </div>
                <button
                  className="btn sm"
                  data-restore-ignored-updates
                  disabled={restoringIgnored}
                  onClick={() => void restoreIgnoredUpdates()}
                >
                  {restoringIgnored ? "恢复中…" : "恢复提醒"}
                </button>
              </div>
            )}
            <div className="settings-actions">
              <span className="settings-note">
                设置保存在 <code>{updateSettings.view.path || "config/updates.json"}</code>
              </span>
              <button
                className="btn primary"
                data-update-settings-save
                disabled={
                  updateSaving ||
                  updateDraft === updateSettings.view.settings.checkOnStartup
                }
                onClick={() => void saveUpdateSetting()}
              >
                {updateSaving ? "保存中…" : "保存更新设置"}
              </button>
            </div>
            {updateError && <p className="warning note-line">{updateError}</p>}
            {updateNotice && <p className="settings-notice">{updateNotice}</p>}
          </>
        )}
      </section>

      <section className="panel" data-settings-proxy>
        <header className="panel-head">
          <div>
            <h2>代理</h2>
            <p>用于本应用的下载，以及它启动的 mise。不修改系统代理。</p>
          </div>
          <Hint label="代理范围">
            只影响 mise ui 与它启动的 mise 子进程。你自己终端里的 mise 不受影响；
            需要的话，在终端里设置 HTTPS_PROXY。
          </Hint>
        </header>

        <div className="settings-row">
          <div className="settings-ident">
            <span className="settings-label">模式</span>
            <span className="settings-note">
              「跟随环境」读取系统环境变量里的 HTTP(S)_PROXY；本地代理软件选「自定义」。
            </span>
          </div>
          <div className="seg" role="group" aria-label="代理模式">
            {PROXY_MODES.map((option) => (
              <button
                key={option.value}
                className={draft.proxy.mode === option.value ? "on" : ""}
                data-proxy-mode={option.value}
                aria-pressed={draft.proxy.mode === option.value}
                onClick={() =>
                  setDraft({ ...draft, proxy: { ...draft.proxy, mode: option.value } })
                }
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {draft.proxy.mode === "custom" && (
          <div className="settings-fields">
            <label className="field">
              <span className="field-label">地址</span>
              <input
                className="input"
                data-proxy-url
                placeholder="http://127.0.0.1:7890"
                value={draft.proxy.url}
                onChange={(event) =>
                  setDraft({ ...draft, proxy: { ...draft.proxy, url: event.target.value } })
                }
              />
              <span className="field-hint">支持 http:// 与 https://；不支持 socks。</span>
            </label>
            <label className="field">
              <span className="field-label">例外</span>
              <input
                className="input"
                data-proxy-no-proxy
                placeholder="localhost,127.0.0.1"
                value={draft.proxy.noProxy}
                onChange={(event) =>
                  setDraft({ ...draft, proxy: { ...draft.proxy, noProxy: event.target.value } })
                }
              />
              <span className="field-hint">这些主机不走代理，逗号分隔。</span>
            </label>
          </div>
        )}
      </section>

      <section className="panel" data-settings-source>
        <header className="panel-head">
          <div>
            <h2>下载源</h2>
            <p>国内镜像只改下载地址，不关闭校验：mise 仍校验 checksum。</p>
          </div>
        </header>

        <div className="settings-row">
          <div className="settings-ident">
            <span className="settings-label">策略</span>
            <span className="settings-note">直连失败时，可在错误提示里一键切换。</span>
          </div>
          <div className="seg" role="group" aria-label="下载源策略">
            {SOURCE_MODES.map((option) => (
              <button
                key={option.value}
                className={draft.source.mode === option.value ? "on" : ""}
                data-source-mode={option.value}
                aria-pressed={draft.source.mode === option.value}
                onClick={() =>
                  setDraft({ ...draft, source: { ...draft.source, mode: option.value } })
                }
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {draft.source.mode === "mirror" && (
          <div className="settings-fields">
            <label className="field">
              <span className="field-label">GitHub 加速前缀</span>
              <input
                className="input"
                data-github-prefix
                placeholder="https://gh-proxy.com/"
                value={draft.source.githubPrefix}
                onChange={(event) =>
                  setDraft({ ...draft, source: { ...draft.source, githubPrefix: event.target.value } })
                }
              />
              <span className="field-hint">
                可选。填写后 GitHub 资产（含 Python 构建产物）走该前缀；属第三方服务，内容不经验证。
              </span>
            </label>
          </div>
        )}

        <div className="source-list" data-source-rows>
          {rows.map((row) => {
            const override = overrideOf(draft, row.id);
            const supported = MIRROR_TOOLS.includes(row.id);
            return (
              <div className="source-row" key={row.id} data-source-row={row.id}>
                <div className="source-ident">
                  <span className="source-name">{row.label}</span>
                  <span className="source-mech">{row.mechanism}</span>
                </div>
                <div className="source-control">
                  {supported ? (
                    <SelectMenu
                      value={override}
                      options={
                        // GitHub 资产没有「预设镜像」，只能走加速前缀或自定义地址；
                        // 给它一个「国内镜像」会选得进去、保存时被校验拒掉。
                        row.id === "github"
                          ? OVERRIDE_OPTIONS.filter((option) => option.value !== "mirror")
                          : OVERRIDE_OPTIONS
                      }
                      placeholder="跟随全局"
                      ariaLabel={`${row.label} 的下载源`}
                      onChange={(value) =>
                        setDraft(withOverride(draft, row.id, value as OverrideMode))
                      }
                    />
                  ) : (
                    <span className="pill out">仅代理</span>
                  )}
                  {supported && <span className="source-effective">{row.effective}</span>}
                </div>
                {supported && override === "custom" && (
                  <input
                    className="input source-custom"
                    placeholder="https://mirror.example.com/"
                    value={draft.overrides[row.id]?.url ?? ""}
                    onChange={(event) => setDraft(withOverrideUrl(draft, row.id, event.target.value))}
                  />
                )}
                {!supported && <p className="source-note">{row.note}</p>}
              </div>
            );
          })}
        </div>

        <p className="settings-footnote">
          没有镜像机制的工具（如 Java）只能走代理；这不是遗漏，是上游没有可替换的地址。
        </p>
      </section>

      <section className="panel" data-settings-probe>
        <header className="panel-head">
          <div>
            <h2>连通性</h2>
            <p>按当前草稿检测，不会保存。每个地址只读 1 字节。</p>
          </div>
          <button className="btn" disabled={busy !== null} onClick={() => void probe()}>
            {busy === "probe" ? "检测中…" : "开始检测"}
          </button>
        </header>

        {probes === null && <p className="settings-note">还没有检测结果。</p>}
        {probes !== null && (
          <div className="probe-groups">
            {(["current", "mirror"] as const).map((group) => {
              const items = probes.filter((item) => item.group === group);
              if (items.length === 0) return null;
              return (
                <div className="probe-group" key={group}>
                  <div className="probe-title">{group === "current" ? "当前配置" : "国内镜像"}</div>
                  {items.map((item) => (
                    <div className="probe-row" key={`${group}-${item.url}`}>
                      <span className={`dot${item.ok ? " green" : " red"}`} />
                      <span className="probe-name">{item.label}</span>
                      <span className="probe-url">{item.url}</span>
                      <span className="probe-result">
                        {item.ok ? `${item.status} · ${item.ms} ms` : (item.error ?? "失败")}
                      </span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {error && <p className="warning note-line">{error}</p>}
      {notice && <p className="settings-notice">{notice}</p>}

      <footer className="settings-actions">
        <span className="settings-path">
          保存在 <code>{state.view.path}</code>
        </span>
        <button className="btn primary" disabled={!dirty || busy !== null} onClick={() => void save()}>
          {busy === "save" ? "保存中…" : "保存"}
        </button>
      </footer>
    </div>
  );
}

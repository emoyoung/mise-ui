import { useCallback, useState } from "react";
import type { ProjectDiff, ProjectScan } from "../api";
import { errorText } from "../api";
import type { ReadyState } from "../appTypes";
import { DirectoryButton } from "../components/DirectoryButton";
import {
  PROJECT_COPY_NOTE,
  PROJECT_SOURCE_LABEL,
  PROJECT_STATE_LABEL,
  PROJECT_STATE_TONE,
  projectActionable,
  projectDiffNote,
  projectRequestLabel,
  projectRootHint,
  projectSummaryText
} from "../viewModel";

type Phase = "idle" | "scanning" | "ready" | "notFound" | "error";

/**
 * 项目页（M5-01）：**只读**的项目扫描。
 *
 * 三条约束写在这里，改动前先读：
 * 1. 不写任何文件、不调用 `mise use` / `mise install`：只读 `mise.toml` 与 `.tool-versions`；
 * 2. 差异判定在 Rust（`crates/mise-core/src/project.rs`），这里只负责文案与展示；
 * 3. 「复制命令」只进剪贴板，区域必须标明「需在项目根目录执行」且不执行（ADR-0013）。
 *
 * 路径由用户输入，也可以点「浏览…」用系统目录选择（M7-24）；手输仍保留，
 * 因为路径常来自文档、聊天记录或另一台机器，粘贴比逐层点开更快。
 */
export function ProjectPage({
  state,
  onScan
}: {
  state: ReadyState;
  onScan: (path: string) => Promise<ProjectScan | null>;
}) {
  const [path, setPath] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [scan, setScan] = useState<ProjectScan | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<{ tool: string; ok: boolean } | null>(null);

  const runScan = useCallback(async () => {
    const target = path.trim();
    if (!target) {
      setScan(null);
      setError("请输入目录路径，例如项目根或其子目录。");
      setPhase("error");
      return;
    }
    setError("");
    setCopied(null);
    setPhase("scanning");
    try {
      const result = await onScan(target);
      if (!result) {
        setScan(null);
        setPhase("notFound");
        return;
      }
      setScan(result);
      setPhase("ready");
    } catch (cause) {
      setScan(null);
      setError(errorText(cause));
      setPhase("error");
    }
  }, [onScan, path]);

  const copyCommand = useCallback(async (diff: ProjectDiff) => {
    if (!diff.command) return;
    try {
      await navigator.clipboard.writeText(diff.command);
      setCopied({ tool: diff.tool, ok: true });
    } catch {
      setCopied({ tool: diff.tool, ok: false });
    }
  }, []);

  const actionable = scan ? projectActionable(scan.diffs) : [];
  const unparsed = scan ? scan.requests.filter((request) => request.state === "unknown") : [];

  return (
    <>
      <section className="card" data-project-page={phase}>
        <div className="card-head">
          <div>
            <span className="card-kicker">mise.toml / .tool-versions</span>
            <h2>扫描项目目录</h2>
          </div>
          <span className="pill">只读 · 不写文件</span>
        </div>

        <p>
          输入项目内任意目录（含子目录），会向上查找第一个含配置文件的目录作为项目根。只读取配置，
          不执行 <code>mise use</code> 与 <code>mise install</code>。
        </p>

        <div className="actions">
          <div className="input-row">
            <input
              className="input"
              value={path}
              placeholder="例如 E:\work\demo 或 E:\work\demo\src"
              aria-label="项目目录"
              data-project-path
              onChange={(event) => setPath(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void runScan();
              }}
            />
            <DirectoryButton label="项目目录" value={path} onPick={setPath} />
          </div>
          <button className="btn" data-project-scan disabled={phase === "scanning"} onClick={() => void runScan()}>
            {phase === "scanning" ? "读取中…" : "扫描目录"}
          </button>
        </div>

        <p className="note-line">
          差异对照使用最近一次检测的 <span className="mono">mise ls</span> 快照（当前 {state.tools.length} 个工具）。
          安装工具后，请先「重新检测」再扫描。
        </p>
        {state.toolsError && <p className="warning note-line">工具快照读取失败：{state.toolsError}</p>}
        {phase === "error" && <p className="error-text">{error}</p>}
      </section>

      {phase === "notFound" && (
        <section className="card" data-project-notfound>
          <div className="basket-empty">
            <b>没有找到项目配置</b>
            <p>
              从「{path.trim()}」向上未找到 <span className="mono">mise.toml</span> 或{" "}
              <span className="mono">.tool-versions</span>。不会向上猜测项目根，请确认路径，或先在项目中创建配置文件。
            </p>
          </div>
        </section>
      )}

      {scan && (
        <>
          <section className="card">
            <div className="card-head">
              <div>
                <span className="card-kicker">项目根</span>
                <h2 className="mono strong" data-project-root>
                  {scan.root}
                </h2>
              </div>
              <span className={`pill ${scan.summary.total === 0 ? "" : "accent"}`}>{scan.summary.total} 项请求</span>
            </div>

            <dl className="kv">
              <div>
                <dt>来源文件</dt>
                <dd title={scan.files.map((file) => file.path).join("\n")}>
                  {scan.files.map((file) => PROJECT_SOURCE_LABEL[file.kind]).join(" + ")}
                </dd>
              </div>
              <div>
                <dt>优先级</dt>
                <dd>mise.toml 优先于 .tool-versions（同一工具以 mise.toml 为准）</dd>
              </div>
            </dl>

            <p className="note-line" data-project-summary>
              {projectSummaryText(scan)}
            </p>
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <span className="card-kicker">项目请求 / 当前激活</span>
                <h2>逐项差异</h2>
              </div>
            </div>

            {scan.diffs.length === 0 ? (
              <p className="muted">配置里没有读到工具请求。</p>
            ) : (
              <div className="table-wrap">
                <table data-project-table>
                  <thead>
                    <tr>
                      <th>工具</th>
                      <th>项目请求</th>
                      <th>当前激活</th>
                      <th>状态</th>
                      <th>说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scan.diffs.map((diff) => (
                      <tr key={`${diff.tool}-${diff.requestRaw}`} data-project-diff={diff.state}>
                        <td>
                          <span className="mono strong">{diff.tool}</span>
                          <div>
                            <span className="pill out" title={PROJECT_SOURCE_LABEL[diff.source]}>
                              {PROJECT_SOURCE_LABEL[diff.source]}
                            </span>
                          </div>
                        </td>
                        <td className="mono">{diff.requestedVersion ?? "—"}</td>
                        <td className="mono">{diff.activeVersion ?? "—"}</td>
                        <td>
                          <span
                            className={`pill ${PROJECT_STATE_TONE[diff.state]}`}
                            data-project-state={diff.state}
                          >
                            {PROJECT_STATE_LABEL[diff.state]}
                          </span>
                        </td>
                        <td>{projectDiffNote(diff)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {unparsed.length > 0 && (
              <ul className="notes">
                {unparsed.map((request) => (
                  <li key={`${request.tool}-${request.raw}`}>
                    <span className="mono strong">{request.tool || "(未命名)"}</span>
                    <span className="muted">无法解析为版本字符串：{projectRequestLabel(request)}</span>
                    <div className="mono muted">{request.raw}</div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <span className="card-kicker">复制，不执行</span>
                <h2>建议命令</h2>
              </div>
              {actionable.length > 0 && <span className="pill amber">{actionable.length} 条待处理</span>}
            </div>

            <p className="muted">{projectRootHint(scan.root)}</p>
            <p className="note-line">{PROJECT_COPY_NOTE}</p>

            {actionable.length === 0 ? (
              <p className="muted note-line">没有需要处理的项：项目请求的版本都已激活。</p>
            ) : (
              actionable.map((diff) => (
                <div key={`${diff.tool}-${diff.command}`} data-project-command-row={diff.tool}>
                  <div className="command">
                    <code>{diff.command}</code>
                  </div>
                  <div className="actions">
                    <button className="btn sm" data-project-copy={diff.tool} onClick={() => void copyCommand(diff)}>
                      {copied?.tool === diff.tool && copied.ok ? "已复制" : "复制命令"}
                    </button>
                    {copied?.tool === diff.tool && !copied.ok && (
                      <span className="warning">剪贴板不可用，请手动复制</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </section>
        </>
      )}
    </>
  );
}

import { useCallback, useState } from "react";
import {
  cancelLifecycle,
  errorText,
  executeLifecycle,
  planMiseInstall,
  planMiseUpdate,
  type LifecycleAction,
  type LifecyclePlan,
  type LifecycleResult
} from "../../api";
import {
  lifecycleAvailabilityNote,
  lifecycleDebugNote,
  lifecycleHasCommand,
  lifecycleHeadline,
  lifecycleOutcomeNote,
  lifecycleScopeNote
} from "../../viewModel";

/**
 * mise 自身的安装（M4-02）与更新（M4-03）：计划 → 确认 → 执行 → 复检。
 *
 * 三条产品约束（改动前先读）：
 * 1. **计划先行**：命令、影响范围、权限、回滚、失败原因都先摆出来，确认后才执行（ADR-0018）；
 * 2. **不可用就不给按钮**：包管理器不在 PATH 或安装方式未识别时，只给手动说明与文档链接，
 *    不给一条跑不通的命令（ADR-0029）；
 * 3. **不假装成功**：执行后重跑检测，仍找不到 mise 就如实说明（PATH 变更需重启应用）。
 *
 * 计划与探测都是按需触发：组件挂载时只渲染一个按钮，不跑任何命令（只读页面不得变慢）。
 */
export function LifecycleGuide({
  action,
  platform,
  onRedetect
}: {
  action: LifecycleAction;
  platform: string;
  onRedetect: () => void;
}) {
  type State =
    | { status: "idle" }
    | { status: "planning" }
    | { status: "confirm"; plan: LifecyclePlan }
    | { status: "running"; plan: LifecyclePlan; cancelRequested: boolean }
    | { status: "done"; plan: LifecyclePlan; result: LifecycleResult }
    | { status: "error"; message: string };

  const [state, setState] = useState<State>({ status: "idle" });
  const [copied, setCopied] = useState<"idle" | "ok" | "fail">("idle");

  const planNow = useCallback(async () => {
    setState({ status: "planning" });
    setCopied("idle");
    try {
      const plan =
        action === "install" ? await planMiseInstall(platform) : await planMiseUpdate();
      setState({ status: "confirm", plan });
    } catch (error) {
      setState({ status: "error", message: errorText(error) });
    }
  }, [action, platform]);

  const run = useCallback(
    async (plan: LifecyclePlan) => {
      setState({ status: "running", plan, cancelRequested: false });
      try {
        const result = await executeLifecycle(action, platform, true);
        setState({ status: "done", plan: result.plan, result });
        // 执行后复检：安装成功但 PATH 未刷新时，重新检测仍会失败，这里不吞掉它。
        onRedetect();
      } catch (error) {
        setState({ status: "error", message: errorText(error) });
      }
    },
    [action, platform, onRedetect]
  );

  const cancelRunning = useCallback(async () => {
    setState((current) =>
      current.status === "running" ? { ...current, cancelRequested: true } : current
    );
    try {
      await cancelLifecycle();
    } catch {
      // 任务可能刚好自己结束；最终状态由返回结果决定。
    }
  }, []);

  const copyCommand = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
  }, []);

  const testId = action === "install" ? "install" : "update";

  return (
    <section className="card lifecycle-card" data-lifecycle={testId}>
      <div className="card-head">
        <div>
          <span className="card-kicker">
            {action === "install" ? "mise install guide" : "mise lifecycle"}
          </span>
          <h2>{action === "install" ? "装好 mise 再继续" : "更新 mise 本身"}</h2>
        </div>
        <span className="pill accent">计划先行</span>
      </div>

      <p className="muted">
        {action === "install"
          ? "本应用不代替你决定安装方式：先看计划（命令、PATH、权限、失败原因），确认后才执行。"
          : "只更新 mise 自身，不动你已安装的工具版本；先看计划，确认后才执行。"}
      </p>

      {state.status === "idle" && (
        <div className="actions">
          <button className="btn primary" data-lifecycle-plan={testId} onClick={() => void planNow()}>
            生成{action === "install" ? "安装" : "更新"}计划
          </button>
        </div>
      )}

      {state.status === "planning" && <p className="muted note-line">正在探测包管理器并生成计划…</p>}

      {state.status === "error" && (
        <>
          <p className="error-text">{state.message}</p>
          <div className="actions">
            <button className="btn" onClick={() => void planNow()}>
              重新生成计划
            </button>
          </div>
        </>
      )}

      {state.status === "confirm" && (
        <div data-lifecycle-panel="confirm">
          <PlanDetails plan={state.plan} copied={copied} onCopy={copyCommand} />
          <div className="actions">
            {state.plan.available ? (
              <button
                className="btn primary"
                data-lifecycle-confirm={testId}
                onClick={() => void run(state.plan)}
              >
                确认执行 · {state.plan.display}
              </button>
            ) : null}
            <button className="btn ghost" data-lifecycle-dismiss onClick={() => setState({ status: "idle" })}>
              取消
            </button>
          </div>
        </div>
      )}

      {state.status === "running" && (
        <div data-lifecycle-panel="running">
          <p className="strong">
            正在执行 <span className="mono">{state.plan.display}</span>
            {state.cancelRequested ? " · 正在取消…" : "…"}
          </p>
          <p className="muted note-line">
            执行期间会终止整棵进程树（含包管理器的子进程）；取消后环境可能留下未完成的下载目录。
          </p>
          <div className="actions">
            <button
              className="btn"
              data-lifecycle-cancel
              disabled={state.cancelRequested}
              onClick={() => void cancelRunning()}
            >
              {state.cancelRequested ? "正在取消…" : "取消执行"}
            </button>
          </div>
        </div>
      )}

      {state.status === "done" && (
        <div data-lifecycle-panel="done">
          <p className="strong" data-lifecycle-outcome={state.result.outcome.status}>
            {lifecycleOutcomeNote(action, state.result.outcome)}
          </p>
          <p className="muted note-line">
            命令：<span className="mono">{state.result.plan.display}</span>
          </p>
          {(state.result.outcome.stderr || state.result.outcome.stdout) && (
            <details className="warning-details">
              <summary>展开输出尾部</summary>
              <pre className="warning-box">
                {[state.result.outcome.stdout, state.result.outcome.stderr]
                  .filter(Boolean)
                  .join("\n")}
              </pre>
            </details>
          )}
          <div className="actions">
            <button className="btn" data-lifecycle-redetect onClick={onRedetect}>
              重新检测 mise
            </button>
            <button className="btn ghost" onClick={() => setState({ status: "idle" })}>
              关闭
            </button>
          </div>
        </div>
      )}

      {state.status !== "running" && state.status !== "done" && (
        <p className="muted note-line">
          复制命令不等于执行；本应用只在你确认后运行上面这条命令，不执行远程安装脚本。
        </p>
      )}
    </section>
  );
}

/** 计划详情：命令、可用性、权限与 PATH、影响、风险、回滚。手动策略下不给命令。 */
function PlanDetails({
  plan,
  copied,
  onCopy
}: {
  plan: LifecyclePlan;
  copied: "idle" | "ok" | "fail";
  onCopy: (text: string) => Promise<void>;
}) {
  const debugNote = lifecycleDebugNote(plan);
  return (
    <>
      <p className="strong" data-lifecycle-headline>
        {lifecycleHeadline(plan)}
      </p>
      <dl className="kv">
        <div>
          <dt>命令</dt>
          <dd className="mono" data-lifecycle-command>
            {lifecycleHasCommand(plan) ? plan.display : "不提供命令（手动处理）"}
          </dd>
        </div>
        <div>
          <dt>权限与 PATH</dt>
          <dd>{lifecycleScopeNote(plan)}</dd>
        </div>
        {plan.currentVersion && (
          <div>
            <dt>当前版本</dt>
            <dd className="mono">{plan.currentVersion}</dd>
          </div>
        )}
        <div>
          <dt>官方文档</dt>
          <dd className="mono path">{plan.docUrl}</dd>
        </div>
      </dl>

      {/* 可用性单独一行：路径可能很长，`.kv dd` 会截断，这里必须能换行。 */}
      <p
        className="muted note-line path"
        title={plan.programPath ?? ""}
        data-lifecycle-available={plan.available ? "true" : "false"}
      >
        {lifecycleAvailabilityNote(plan)}
      </p>

      <ul className="notes">
        {plan.effects.map((effect, index) => (
          <li key={`effect-${index}`}>
            <span className="mono strong">影响</span>
            <span className="muted">{effect}</span>
          </li>
        ))}
      </ul>

      {plan.manualNote && <p className="warning note-line">{plan.manualNote}</p>}
      {debugNote && <p className="warning note-line">{debugNote}</p>}

      <details className="warning-details">
        <summary>可能的失败原因（{plan.risks.length} 条）</summary>
        <ul className="notes">
          {plan.risks.map((risk, index) => (
            <li key={`risk-${index}`}>
              <span className="mono">风险</span>
              <span className="muted">{risk}</span>
            </li>
          ))}
        </ul>
      </details>

      <p className="muted note-line">{plan.rollback}</p>

      {lifecycleHasCommand(plan) && (
        <div className="actions">
          <button className="btn sm" data-lifecycle-copy onClick={() => void onCopy(plan.display)}>
            {copied === "ok" ? "已复制" : "复制命令"}
          </button>
          {copied === "fail" && <span className="muted">复制失败：请手动选中命令再复制。</span>}
        </div>
      )}
    </>
  );
}

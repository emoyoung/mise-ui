import { useCallback, useEffect, useMemo, useState } from "react";
import type { Basket, BasketItem, Preset } from "../../api";
import type { LoadState, OnboardingStep } from "../../appTypes";
import {
  METHOD_LABEL,
  findItem,
  installGuidance,
  onboardingBasketNote,
  onboardingPresetNote,
  platformFamily
} from "../../viewModel";
import { OnboardingPick } from "./OnboardingPick";

const ONBOARDING_STEPS: { key: OnboardingStep; label: string }[] = [
  { key: "detect", label: "检测" },
  { key: "pick", label: "挑选" },
  { key: "done", label: "完成" }
];

/**
 * 首次启动引导（M2-06）：检测 → 挑选 → 完成。
 *
 * 四条产品约束写在这里，改动前先读：
 * 1. **未装 mise 也能走完引导**：检测步骤给出当前平台的命令（只展示与复制，不执行）；
 * 2. **已装 mise 不重复安装**：检测到就直接进入挑选，绝不跑 `winget`/`brew`；
 * 3. **不强制预设**：挑选列表来自 `mise registry`，可以跳过，也可以只挑一个工具；
 * 4. **组合是次要并行入口**（M3-05 / ADR-0031）：挑选步可一键带入内置组合，只写清单、
 *    不安装、不跳确认；不用组合也能走完首启。
 */
export function OnboardingOverlay({
  step,
  recovered,
  state,
  basket,
  basketWritable,
  onStep,
  onRetryDetect,
  onAdd,
  onAddMany,
  onOpenTools,
  onOpenBasket,
  onClose
}: {
  step: OnboardingStep;
  recovered: boolean;
  state: LoadState;
  basket: Basket;
  basketWritable: boolean;
  onStep: (step: OnboardingStep) => void;
  onRetryDetect: () => void;
  onAdd: (item: BasketItem) => void;
  onAddMany: (items: BasketItem[]) => void;
  onOpenTools: () => void;
  onOpenBasket: () => void;
  onClose: () => void;
}) {
  const family = useMemo(() => platformFamily(navigator.userAgent), []);
  const guidance = useMemo(() => installGuidance(family), [family]);
  const [copied, setCopied] = useState<"idle" | "ok" | "fail">("idle");
  /** 本次引导从组合带入了什么：只在浮层存活期间保留，完成页用它说明带入了几项。 */
  const [broughtIn, setBroughtIn] = useState<{ name: string; added: number; skipped: number } | null>(
    null
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const copyCommand = useCallback(async () => {
    if (!guidance.command) return;
    try {
      await navigator.clipboard.writeText(guidance.command);
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
  }, [guidance.command]);

  /**
   * 从组合一次性带入清单（M3-05）：复用 M3-04 的批量路径，只归并一次、写盘一次。
   * 已在清单里的项跳过（判重仍由 `addItems` 兜底），然后把结果交给完成页说明；
   * **不安装、不打开确认面板**。
   */
  const bringInPreset = useCallback(
    (preset: Preset) => {
      const fresh = preset.items.filter((item) => !findItem(basket, item));
      if (fresh.length > 0) {
        onAddMany(
          fresh.map((item) => ({
            tool: item.tool,
            version: item.version,
            edition: item.edition,
            scope: "global" as const,
            sources: [`preset:${preset.id}`, "onboarding"]
          }))
        );
      }
      setBroughtIn({
        name: preset.name,
        added: fresh.length,
        skipped: preset.items.length - fresh.length
      });
      onStep("done");
    },
    [basket, onAddMany, onStep]
  );

  return (
    <div className="overlay onboarding" data-onboarding={step}>
      <div
        className="onb-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="onbTitle"
        data-onboarding-step={step}
      >
        <div className="onb-head">
          <span className="brand-mark">&gt;_</span>
          <span className="onb-brand">mise ui</span>
          <span className="pill">首次启动</span>
          <ol className="onb-steps">
            {ONBOARDING_STEPS.map((entry, index) => (
              <li
                key={entry.key}
                className={`onb-step${entry.key === step ? " on" : ""}`}
                data-onb-step={entry.key}
              >
                <i>{index + 1}</i>
                <span>{entry.label}</span>
              </li>
            ))}
          </ol>
          <button className="icon-btn" data-onb-close aria-label="关闭引导" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="onb-body">
          {step === "detect" && (
            <>
              <h2 id="onbTitle">先确认 mise 的状态</h2>
              <p className="onb-lead">
                这个应用不代理 mise：检测、安装工具都调用你本机的 mise CLI。所以第一步只看它有没有、是什么版本。
              </p>
              {recovered && (
                <p className="warning note-line">
                  首启记录读不出来（文件可能已损坏），已按首次启动处理；原文件未被修改。
                </p>
              )}

              {state.status === "loading" && <p className="muted">正在检测 mise…</p>}
              {state.status === "browser" && (
                <p className="muted">首启引导需要桌面壳才能检测本机 mise；浏览器预览里不提供假数据。</p>
              )}
              {state.status === "error" && (
                <>
                  <p className="error-text">{state.message}</p>
                  <div className="onb-actions">
                    <button className="btn" onClick={onRetryDetect}>重试检测</button>
                  </div>
                </>
              )}

              {state.status === "missing" && (
                <>
                  <p>本机没有找到 mise。装好之后回来点一次「重新检测」即可，不必重启应用。</p>
                  <dl className="kv">
                    <div><dt>推荐方式</dt><dd>{guidance.method}</dd></div>
                    <div>
                      <dt>命令</dt>
                      <dd className="mono">{guidance.command || "见官方安装文档"}</dd>
                    </div>
                  </dl>
                  <p className="muted note-line">{guidance.note}</p>
                  <div className="onb-actions">
                    <button
                      className="btn"
                      data-onb-copy
                      disabled={!guidance.command}
                      onClick={() => void copyCommand()}
                    >
                      {copied === "ok" ? "已复制" : "复制命令"}
                    </button>
                    <button className="btn primary" data-onb-redetect onClick={onRetryDetect}>
                      重新检测
                    </button>
                    <button className="btn ghost" data-onb-preset-entry onClick={() => onStep("pick")}>
                      先看看内置组合
                    </button>
                    <button className="btn ghost" data-onb-later onClick={onClose}>
                      稍后处理
                    </button>
                  </div>
                  {copied === "fail" && (
                    <p className="warning note-line">复制失败：请手动选中上面的命令再复制。</p>
                  )}
                  <p className="muted note-line">
                    复制不等于执行：本版本不会替你调用包管理器；一键安装与权限说明属于 M4-02。
                  </p>
                  <p className="muted note-line">
                    内置组合不依赖 mise：可以先看、先加入清单，真正安装仍需要本机有 mise。
                  </p>
                  <p className="muted note-line">
                    检测结果：<span className="mono">{state.message}</span>
                  </p>
                </>
              )}

              {state.status === "ready" && (
                <>
                  <dl className="kv">
                    <div><dt>版本</dt><dd className="mono">{state.info.version}</dd></div>
                    <div><dt>安装方式</dt><dd>{METHOD_LABEL[state.info.installMethod]}</dd></div>
                    <div><dt>可执行文件</dt><dd className="mono path" title={state.info.binaryPath}>{state.info.binaryPath}</dd></div>
                  </dl>
                  <p>已经装好 mise，不需要重复安装。下一步挑工具：选择只写进本机清单，安装前还会再确认一次计划。</p>
                  <div className="onb-actions">
                    <button className="btn primary" data-onb-next onClick={() => onStep("pick")}>
                      挑选工具
                    </button>
                    <button className="btn ghost" data-onb-skip onClick={onClose}>
                      跳过，直接进工作台
                    </button>
                  </div>
                </>
              )}
            </>
          )}

          {step === "pick" && (
            <OnboardingPick
              basket={basket}
              basketWritable={basketWritable}
              onAdd={onAdd}
              onBringInPreset={bringInPreset}
              onNext={() => onStep("done")}
              onClose={onClose}
            />
          )}

          {step === "done" && (
            <>
              <h2 id="onbTitle">引导完成</h2>
              <p className="onb-lead">{onboardingBasketNote(basket.items.length)}</p>
              {broughtIn && (
                <p className="warning note-line" data-onb-preset-added={broughtIn.added}>
                  {onboardingPresetNote(broughtIn.name, broughtIn.added, broughtIn.skipped)}
                </p>
              )}
              <ul className="notes">
                <li>
                  <span className="mono strong">预检</span>
                  <span className="muted">清单里每项都会标出复用 / 新装 / 升级 / 需确认，并说明原因。</span>
                </li>
                <li>
                  <span className="mono strong">执行</span>
                  <span className="muted">统一安装串行执行，日志来自真实 mise 输出，随时可以取消。</span>
                </li>
                <li>
                  <span className="mono strong">范围</span>
                  <span className="muted">默认「安装并设为全局默认」会写全局配置；只想下载就切到「仅安装」。</span>
                </li>
              </ul>
              <div className="onb-actions">
                {basket.items.length > 0 && (
                  <button className="btn primary" data-onb-open-basket onClick={onOpenBasket}>
                    查看安装清单 · {basket.items.length}
                  </button>
                )}
                <button className="btn" data-onb-browse onClick={onOpenTools}>
                  继续挑工具
                </button>
                <button className="btn ghost" data-onb-finish onClick={onClose}>
                  进入工作台
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}


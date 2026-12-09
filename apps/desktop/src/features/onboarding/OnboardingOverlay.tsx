import { useCallback, useMemo, useRef, useState } from "react";
import type { Basket, BasketItem, Preset } from "../../api";
import type { LoadState, OnboardingStep } from "../../appTypes";
import {
  METHOD_LABEL,
  MISE_MANUAL_COMMAND,
  MISE_MANUAL_HINT,
  ONBOARDING_MISSING_LEAD,
  findItem,
  onboardingBasketNote,
  onboardingPresetNote,
  onboardingReadyLead
} from "../../viewModel";
import { Hint } from "../../components/Hint";
import { useDialogFocus } from "../../focus";
import { MiseOneClick } from "../lifecycle/MiseOneClick";
import { OnboardingPick } from "./OnboardingPick";

const ONBOARDING_STEPS: { key: OnboardingStep; label: string }[] = [
  { key: "detect", label: "检测" },
  { key: "pick", label: "选择" },
  { key: "done", label: "完成" }
];

/**
 * 首次启动引导（M2-06，M6-02 重构）。
 *
 * 产品约束（改动前先读）：
 * 1. **未装 mise 也能走完**：只给三个选择——一键安装 / 复制命令自己装 / 稍后，
 *    不再解释「这个应用与 mise 的关系」，那类说明收进 `?` 提示（ADR-0035）。
 * 2. **已装 mise 不重复安装**：只显示一行状态 + 主按钮，检测细节进提示。
 * 3. **不强制预设**：挑选列表来自 `mise registry`，可以跳过，也可以只挑一个工具。
 * 4. **组合是次要并行入口**（M3-05 / ADR-0031）：只写清单、不安装、不跳确认。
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
  onOpenSettings,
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
  /** mise 本体下载失败时跳转网络设置（镜像对本体无效，只能配代理）。 */
  onOpenSettings: () => void;
  onClose: () => void;
}) {
  // 焦点陷阱 + 背景 inert；换步骤时把焦点放回面板顶部，读屏会重播新标题。
  const panelRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(panelRef, { onEscape: onClose, resetKey: step });
  /** 本次引导从组合带入了什么：只在浮层存活期间保留，完成页用它说明带入了几项。 */
  const [broughtIn, setBroughtIn] = useState<{ name: string; added: number; skipped: number } | null>(
    null
  );
  /** 「复制命令」展开后才显示命令块；默认收起，避免首屏出现一大段代码。 */
  const [showCommand, setShowCommand] = useState(false);
  const [copied, setCopied] = useState(false);

  const copyCommand = useCallback(() => {
    navigator.clipboard
      ?.writeText(MISE_MANUAL_COMMAND)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => setCopied(false));
  }, []);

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

  const stepTitle = useMemo(() => {
    if (state.status === "missing") return "先装 mise";
    if (state.status === "ready") return "mise 已就绪";
    return "正在检查 mise";
  }, [state.status]);

  return (
    <div className="overlay onboarding" data-onboarding={step}>
      <div
        ref={panelRef}
        tabIndex={-1}
        className="onb-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="onbTitle"
        aria-describedby="onbLead"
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
              <h2 id="onbTitle">{stepTitle}</h2>

              {recovered && (
                <p className="warning note-line">
                  首启记录读不出来，已按首次启动处理；原文件未被修改。
                </p>
              )}

              {state.status === "loading" && <p className="muted">正在检测…</p>}

              {state.status === "browser" && (
                <p className="muted">首启引导需要桌面壳才能检测本机 mise。</p>
              )}

              {state.status === "error" && (
                <>
                  <p className="error-text">{state.message}</p>
                  <div className="onb-actions">
                    <button className="btn" onClick={onRetryDetect}>
                      重试
                    </button>
                  </div>
                </>
              )}

              {state.status === "missing" && (
                <>
                  <p className="onb-lead" id="onbLead">
                    {ONBOARDING_MISSING_LEAD}
                  </p>

                  <MiseOneClick onInstalled={onRetryDetect} onOpenSettings={onOpenSettings} />

                  <div className="onb-actions">
                    <button
                      className="btn"
                      data-onb-manual
                      onClick={() => setShowCommand((prev) => !prev)}
                    >
                      复制安装命令
                    </button>
                    {/* Hint 自带 <button>，绝不能嵌在上面的按钮里（非法 HTML，读屏也不可靠）。 */}
                    <Hint label="安装命令" placement="below">{MISE_MANUAL_HINT}</Hint>
                    <button className="btn ghost" data-onb-later onClick={onClose}>
                      稍后
                    </button>
                  </div>

                  {showCommand && (
                    <>
                      <pre className="command" data-onb-command>
                        {MISE_MANUAL_COMMAND}
                      </pre>
                      <div className="onb-actions">
                        <button className="btn" data-onb-copy onClick={copyCommand}>
                          {copied ? "已复制" : "复制"}
                        </button>
                        <button className="btn ghost" onClick={onRetryDetect}>
                          已安装，重新检测
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}

              {state.status === "ready" && (
                <>
                  <p className="onb-lead" id="onbLead">
                    {onboardingReadyLead(state.info.version)}
                    <Hint label="检测详情">
                      {`安装方式：${METHOD_LABEL[state.info.installMethod]}；可执行文件：${state.info.binaryPath}`}
                    </Hint>
                  </p>
                  <div className="onb-actions">
                    <button className="btn primary" data-onb-next onClick={() => onStep("pick")}>
                      选择工具
                    </button>
                    <button className="btn ghost" data-onb-skip onClick={onClose}>
                      跳过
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
              <p className="onb-lead" id="onbLead">
                {onboardingBasketNote(basket.items.length)}
              </p>
              {broughtIn && (
                <p className="muted note-line" data-onb-preset-added={broughtIn.added}>
                  {onboardingPresetNote(broughtIn.name, broughtIn.added, broughtIn.skipped)}
                </p>
              )}
              <div className="onb-actions">
                {basket.items.length > 0 && (
                  <button className="btn primary" data-onb-open-basket onClick={onOpenBasket}>
                    查看安装清单 · {basket.items.length}
                  </button>
                )}
                <button className="btn" data-onb-browse onClick={onOpenTools}>
                  继续选择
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

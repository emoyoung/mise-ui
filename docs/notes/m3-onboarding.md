# 首启快速带入组合（M3-05，分支 feat/m3-onboarding）

> 历史笔记（2026-12-08）：对应分支已合并，仅作决策留痕。当前行为以 [STATUS](../STATUS.md) 与 [ARCHITECTURE](../ARCHITECTURE.md) 为准。

Last updated: 2026-12-08

交接片段。按 `docs/notes/PARALLEL-WORK.md`，本树**不直接改** STATUS / CHANGELOG / ROADMAP /
PRODUCT；合并时由集成树统一改写。本轮只在 `docs/DECISIONS.md` 追加了 ADR-0031。

## 做了什么

**M3-05 首启快速带入（Done）**

- 挑选步（`features/onboarding/OnboardingPick.tsx`）在 registry 列表**之后**加并行次要入口：
  最多 3 个内置组合，每个一个按钮，文案 `带入「前端 Web」（2 项）`。
- 点击后由浮层（`OnboardingOverlay.tsx`）一次性加入清单：`preset.items` 过滤掉已在清单的项，
  剩下的一次调用 `onAddMany`（`App.tsx` 的 `addItemsToBasket`，M3-04 的批量路径），来源记
  `preset:<id>` + `onboarding`；然后切到「完成」，完成页显示
  「已从「前端 Web」带入 2 项；组合只是起点，还要你在安装清单里确认安装。」
- 挑选仍可独立使用：组合区块不是必经步骤，不影响「下一步 / 稍后再说」。
- 未装 mise：检测步新增次要按钮「先看看内置组合」（`data-onb-preset-entry`）→ 进挑选；
  registry 如实报错，组合区块仍可用（内置数据，不依赖 mise）。
- `list_presets` 失败：组合区块整体隐藏，只留 muted 一句
  「推荐组合暂时读不出来；不影响挑单个工具。」（浏览器预览也隐藏，不给假数据）。
- 纯逻辑在 `viewModel.ts`：`ONBOARDING_PRESET_LIMIT`、`onboardingPresets`、
  `presetBringInLabel`、`ONBOARDING_PRESET_INTRO`、`ONBOARDING_PRESET_UNAVAILABLE`、
  `onboardingPresetNote`；测试在 `viewModel.test.ts`。
- **零新增 CSS**；没有任何安装/预检/确认调用，也没有写 `ui-state.json` 之外的状态。

### 文案原文（供集成树核对）

```text
或者从推荐组合开始：组合只是起点，加入清单后还要你自己确认安装。
组合不会执行安装：带入后你还可以删项、改版本，再去清单里看计划。
带入「前端 Web」（2 项）
已从「前端 Web」带入 2 项；组合只是起点，还要你在安装清单里确认安装。
推荐组合暂时读不出来；不影响挑单个工具。
内置组合不依赖 mise：可以先看、先加入清单，真正安装仍需要本机有 mise。
```

## 验证

```text
pnpm --filter @mise-ui/desktop build     → tsc + vite 通过
pnpm test:ui                             → 84 passed / 0 failed（基线 79，+5）
node tools/check-design.mjs              → ok（颜色字面量 0、字号下限 12px）
node tools/check-docs.mjs                → ok
cargo test -p mise-core                  → 110 单测 + 10 夹具全绿（核心无改动）
```

真机（WebView2 + CDP，identifier `dev.miseui.app.verify-m3onb`，vite 1438，CDP **9335**）：

- **为什么不是 9333**：9333 被另一个进程占用（`chrome.exe --headless --remote-debugging-port=9333
  --user-data-dir=…/opencode/chrome-debug-mise`），不是本应用的 WebView2；没有杀它，改用空闲的 9335。
- `node tools/check-desktop.mjs --port 9335 --out .mise-ui/shots` → `desktop check ok`，**10 张**截图
  （冷启动首启仍停在「检测」，`data-onboarding-step` / `data-onboarding-open` 钩子未变）。
- 一次性脚本 `.mise-ui/check-onboarding-preset.mjs`（不入库，工作树内）：
  - 已装 mise：组合按钮 3 个；点「带入「前端 Web」」→ 完成页 `data-onb-preset-added=2`，清单 `0 → 2`，
    `invoke` 记录为空（无 `install_item` / `plan_install` / `plan_batch` / `start_batch` / `preflight_basket`），
    无 `.drawer` / 批量确认 / 单项确认面板；
  - 未装 mise：以净 PATH（只留 `C:\WINDOWS\system32`）直接运行同一 `mise-ui.exe` → 检测步判 `missing`，
    出现「先看看内置组合」；进入挑选后报 `mise was not found on PATH`，组合区块仍可读，带入 2 项、
    同样零安装调用。
- 收尾：已终止 `mise-ui.exe` 与 vite，并删除 `%APPDATA%` / `%LOCALAPPDATA%` 下的
  `dev.miseui.app.verify-m3onb`。

## 未验证 / 存疑

- `list_presets` 失败后的「隐藏 + 一句 muted」只由文案单测覆盖，**没有真机制造失败**：
  数据是内嵌的，正常路径无法让它失败；要验证得临时改 Rust 或 mock 命令。
- 未装 mise 的真机路径是「净 PATH 直接跑已编译的 exe」，而不是真正卸载 mise；检测逻辑只看 PATH（`binary.rs`），
  因此等价，但没覆盖「PATH 上有一个损坏的 mise」这种 `error`（非 `missing`）分支；该分支下组合入口仍可从
  「先看看内置组合」进入（按钮只依赖 `missing` 分支渲染）。
- 明暗主题只看了深色；组合区块复用既有 `.onb-list` / `.onb-row` / `.btn.sm`，没有新增样式，浅色未逐张截图。

## 下一步

- 合入后由集成树在 STATUS / CHANGELOG 记录 M3-05；ROADMAP 的 M3-05 可置 Done。
- 若后续要让首启展示全部组合（>3），先评估是否需要分页/滚动，而不是直接放宽上限。

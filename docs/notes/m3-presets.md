# M3 推荐组合（分支 feat/m3-presets）

> 历史笔记（2026-12-08）：对应分支已合并，仅作决策留痕。当前行为以 [STATUS](../STATUS.md) 与 [ARCHITECTURE](../ARCHITECTURE.md) 为准。

Last updated: 2026-12-08

交接片段。按 `docs/notes/PARALLEL-WORK.md`，本树**不直接改** STATUS / CHANGELOG / ROADMAP，
合并时由集成树统一改写。

## 已完成

**M3-02 分类与组合列表（Done）**

- `pages/PresetsPage.tsx`：分段控件（`.seg`，复用已有组件类，零新增 CSS）按
  `全部/Web/Java/Python/Rust` 过滤；每个组合一张卡片，内部用 `.tools-table` 列出
  工具/版本/发行版与「加入清单」；空态有独立卡片；数据问题用 `.warning` + `.notes` 展示。
- 注册点改动（只追加）：`appTypes.ts` 的 `View` 与 `VIEW_META`、`App.tsx` 的 nav 数组与页面分支。
  侧栏原来的 `推荐组合 · M3` 占位按钮已变成可点导航。
- 推荐组合是内置数据，**不依赖 mise 检测结果**，因此页面不挂在 `state.status === "ready"`
  分支下（检测失败时仍可浏览组合）。
- 逐项「加入清单」复用 M2 的单品路径（`addToBasket`），来源记为 `preset:<id>`；
  整组加入与合并去重仍属 M3-04，页面没有任何「全部安装」入口。
- `preview/mock.ts` 补 `list_presets`，`pnpm preview:ui` 可以看到该页（示例数据）。
- `tools/check-desktop.mjs` 新增断言：导航可达、内置组合 ≥4、校验边界与
  「不等于安装」措辞、Java 过滤后只剩 `java-backend`、切回全部恢复计数。

**M3-01 组合数据模型与校验（Done）**

- `crates/mise-core/src/presets.json`：5 个组合（web-frontend / web-runtime / java-backend /
  python-data / rust-cli），编译期 `include_str!` 内嵌，不依赖安装目录。
- `crates/mise-core/src/presets.rs`：
  - 模型 `Preset` / `PresetItem` / `PresetCatalog` / `PresetCategory`；
  - `catalog()` / `parse_catalog()`（归一化：裁空白、空版本归 None、未知分类归 `other`）；
  - `validate(catalog, known_tools)`：重复 id、空组合、空工具名、版本含空白、
    发行版缺版本、组合内重复项；**工具存在性只在提供 registry 快照时校验**；
  - `to_basket_items()`：来源 `preset:<id>`，只转换不合并（合并属 M3-04）。
- 命令 `list_presets`（返回 `{ catalog, issues }`），已登记 `generate_handler!`。
- 前端：`api.ts` 增加 Preset 类型与 `listPresets()`；`viewModel.ts` 增加分类条常量、
  `filterPresets`、`presetCardNote`、`presetItemNote`、`presetIssueNote`、
  `presetIssuesHeadline`、`presetAddedNote`、`PRESETS_UNVERIFIED_NOTE`。
- ADR-0024 记录理由（为什么是数据、为什么校验分两层、为什么 edition 必须带 version）。

## 验证

```text
cargo fmt --all -- --check → 通过
cargo test -p mise-core → 73 单测（+12 组合用例）+ 10 夹具，全绿
cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml → 通过
pnpm --filter @mise-ui/desktop build → 通过
pnpm test:ui → 59 passed / 0 failed（+7）
```

## 未做（下一步）

- **M3-02 分类与组合列表**：`pages/PresetsPage.tsx` + `features/presets/`，
  `View` / `VIEW_META` / 侧栏 nav 注册（把 `推荐组合 · M3` 占位按钮改成可点），
  `check-desktop` 增加「分类过滤 + 空态」断言。
- **M3-03 组合详情选择**：默认全选但可逐项取消，复用工具详情的版本/发行版选择；
  注意组合内改版本只影响本次加入的清单项，不回写 `presets.json`。
- **M3-04 合并到统一清单**：去重（tool+version+edition）、`sources` 合并、来源可追溯；
  这是唯一允许实现清单合并逻辑的地方。
- **M3-05 首启快速带入**：依赖 M2-06 首启壳（已在 main），从组合带入但不自动安装。

## 注意

- 组合数据改动需要发版；`presets.json` 里的版本号是「起点」而非承诺，
  用户可在详情里改。不要把版本改成不存在值——虽然 M3-01 不联网校验，
  但会在加入清单后的预检里变成 `verify`，用户会看到「需确认」。
- `itemSpec` 是给人看的标签（`java@21.0.1（temurin）`），执行用的 spec 由
  `preflight::spec` 生成（`java@temurin-21.0.1`）。两者不要合并。

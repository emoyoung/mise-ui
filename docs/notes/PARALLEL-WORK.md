# 并行开发协议

Last updated: 2026-12-08
Status: 试行（等待 ADR 确认；确认前按本文执行）

多会话并行开发的操作约定。目的不是"用上工作树"，而是把冲突从**不可预测**降为**可预测**：
每棵树知道自己独占哪些文件、共享哪些注册点、验证时占哪个端口。

## 工作树与分支

| 树目录 | 分支 | 任务 | 独占文件 |
| --- | --- | --- | --- |
| `../mise-ui-refactor` | `refactor/frontend-split` | 外壳、组件层、错误边界、目录规范 | `App.tsx`、`appTypes.ts`、`components/`、`ui/components.css` |
| `../mise-ui-m3` | `feat/m3-presets` | M3-01 ~ M3-04 | `crates/mise-core/src/presets.rs`、`pages/PresetsPage.tsx`、`features/presets/` |
| `../mise-ui-m4` | `feat/m4-lifecycle` | M4-01、M4-03、M4-04 | `crates/mise-core/src/install_method.rs`、`pages/DiagnosticsPage.tsx` |
| `../mise-ui-m5` | `feat/m5-project-scan` | M5-01 | `crates/mise-core/src/project.rs`、`pages/ProjectPage.tsx`、`features/project/` |

所有特性树都从 `refactor/frontend-split` 开出。**不要**从更早的提交开新树：
那会拿到 2094 行的单文件 `App.tsx`，等于把冲突重新引进来。

## 共享注册点（只追加，不重排）

新增一个能力必然要在这些地方登记一行。四人同时改同一行才会冲突，所以规则是：
**只在自己的位置追加，不改顺序、不顺手格式化整段。**

1. `crates/mise-core/src/lib.rs` — `pub mod` 与 `pub use` 列表
2. `apps/desktop/src-tauri/src/lib.rs` — `invoke_handler` 的 `generate_handler![...]`
3. `apps/desktop/src/appTypes.ts` — `View` 联合与 `VIEW_META`
4. `apps/desktop/src/App.tsx` — 侧栏 `nav` 列表、页面分支、抽屉挂载

## 端口与标识符（真机验证必须隔离）

应用数据目录由 Tauri `identifier` 决定。两个树用同一个 identifier 就会抢
`basket.json` 与 `ui-state.json`，表现为"自己刚加进清单的项消失了"。

| 树 | vite | CDP | identifier |
| --- | --- | --- | --- |
| refactor | 1430 | 9323 | `dev.miseui.app.verify-refactor` |
| m3 | 1431 | 9324 | `dev.miseui.app.verify-m3` |
| m4 | 1432 | 9325 | `dev.miseui.app.verify-m4` |
| m5 | 1433 | 9326 | `dev.miseui.app.verify-m5` |

每棵树在本地建 `.mise-ui/tauri.cdp.conf.json`（已 gitignore，不提交）：

```json
{
  "identifier": "dev.miseui.app.verify-m3",
  "build": {
    "devUrl": "http://127.0.0.1:1431",
    "beforeDevCommand": "pnpm dev --port 1431 --strictPort"
  },
  "app": {
    "windows": [
      {
        "label": "main",
        "title": "mise-ui (verify m3)",
        "width": 1280,
        "height": 800,
        "minWidth": 1024,
        "minHeight": 680,
        "resizable": true,
        "fullscreen": false,
        "theme": "Dark",
        "additionalBrowserArgs": "--remote-debugging-port=9324"
      }
    ]
  }
}
```

`beforeDevCommand` 必须带 `--strictPort`：否则 1431 被占时 vite 会静默换端口，
而 Tauri 仍连旧端口，结果是**验证到了别人的代码**。

## 验证

每棵树提交前必须自验：

```bash
pnpm --filter @mise-ui/desktop build   # tsc + vite
pnpm test:ui
node tools/check-design.mjs
```

真机（UI 改动必做）：

```bash
# 终端 A
cd apps/desktop && pnpm exec tauri dev --config <树>/.mise-ui/tauri.cdp.conf.json
# 终端 B
node tools/check-desktop.mjs --port <该树 CDP 端口>
```

### 真机验证的排队规则

**`mise` 的全局配置只有一份**（本机为 `E:\workspace\Env\Mise\config\config.toml`），
`mise install` 共用一个数据目录。因此：

- 只读验证（`check-desktop` 默认路径、诊断页、项目页）可以在各自 identifier 下并行；
- **写入类验证（M2-04/M2-05 安装、M4-03 更新）必须串行**，由集成树在群里排队，
  同一时间只允许一棵树执行，并在 `docs/notes/<branch>.md` 记录 `config.toml` 的 sha256 前后值。

## 文档单写者

`docs/STATUS.md`、`CHANGELOG.md`、`ROADMAP.md`、`docs/design/styleguide.html` 每任务都要改，
多人同时改必然互相覆盖（本仓库已发生过一次）。

- 特性树**不直接改**上述文件；把事实写进 `docs/notes/<branch>.md`（一树一文件，永不冲突）；
- 合并时由集成树按 `docs/notes/<branch>.md` 统一改写 STATUS / CHANGELOG，并重建 styleguide；
- 例外：`DECISIONS.md` 的新 ADR 由该树自己追加到**文件末尾**，开工时先占编号。

## 合并顺序

`refactor` → `m3` → `m4` → `m5`。

- 特性树都基于 refactor，先合 refactor 才能让后续 PR 的 diff 只含自己的改动；
- m4 与 m5 之间无依赖，顺序可换，但 `docs/design/styleguide.html` 只由集成树重建一次，
  避免三棵树各自生成导致 `check-design` 互相判定失败。

## 禁区

- 不在共享注册点之外改别人的独占文件；
- 不把 `additionalBrowserArgs` 写进 `tauri.conf.json`，也不提交 `.mise-ui/`；
- 不在特性树里执行会改全局 `config.toml` 的验证而不排队；
- 不为了"减少冲突"顺手重构别人负责的模块——冲突该在合并时解决，不该在分支里被掩盖。

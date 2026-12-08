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

## 端口与数据隔离（含一条实测教训）

真机验证是**串行资源**，不是并行资源。它同时占用三样全局唯一的东西：

1. dev server 端口 `1420`（`build.devUrl` 固定指向它）；
2. 应用数据目录 `%APPDATA%\dev.miseui.app`（`basket.json` / `ui-state.json`）；
3. mise 的全局配置 `E:\workspace\Env\Mise\config\config.toml`。

因此：**同一时间只允许一棵树跑 `tauri dev`**。并行发生在写代码与 `tsc` / `pnpm test:ui` / `check-design` 阶段，不在真机阶段。

CDP 端口可以用 `--config` 覆盖配置区分（9223 默认，其他树用 9324/9325/9326）：

```json
{
  "app": {
    "windows": [
      {
        "label": "main",
        "title": "mise-ui",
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

数组在 `--config` 合并时是整体替换，所以窗口对象必须写全，只改 `additionalBrowserArgs`。

### 不要覆盖 `identifier` 和 `build.devUrl`

2026-12-08 实测：在这份覆盖配置里同时改 `identifier`（做数据隔离）与 `build.devUrl`/`beforeDevCommand`（换端口）后，应用窗口能起来、dev server 返回 200，但 **WebView2 停在未导航状态**：

- `curl /json/list` 只返回一个 `type: "page"`、`url: ""` 的目标；
- 对其 `Runtime.evaluate` 8s 超时；
- `check-desktop.mjs` 因找不到 `url` 含 `127.0.0.1` 的目标而报「没有可用的页面目标」。

只保留 `additionalBrowserArgs`、恢复默认 `devUrl`/`identifier` 后仍未恢复，故**该现象在本次环境里无法归因到单一配置项**，暂记为环境态问题（见 STATUS 的 Known gaps）。可疑因素：同一 identifier 的 WebView2 用户数据目录被多个实例/强杀进程反复争用。

### 需要独立应用数据时的做法

不要改 `identifier`，改**移走目录**，验证后恢复：

```powershell
$dir = Join-Path $env:APPDATA 'dev.miseui.app'
Move-Item $dir "$dir.bak"          # 让应用新建一份干净数据（首启态）
# ...跑 tauri dev 与 check-desktop...
Remove-Item $dir -Recurse -Force
Move-Item "$dir.bak" $dir          # 恢复
```

这样做会短暂影响同一时间使用真实应用的会话：**执行前先确认没有别的会话正在手动验证**。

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

### 写入类验证必须单独排队

`mise` 的全局配置只有一份（本机 `E:\workspace\Env\Mise\config\config.toml`），
`mise install` 共用一个数据目录。写入类验证（M2-04/M2-05 安装、M4-03 更新）除了要满足
上一节的"同一时间只有一棵树跑 dev"，还必须在 `docs/notes/<branch>.md` 记录
`config.toml` 的 sha256 前后值，证明没有留下副作用。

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

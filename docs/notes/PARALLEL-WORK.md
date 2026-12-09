# 并行开发协议

Last updated: 2026-12-09
Status: 生效（依据 ADR-0021）

多会话并行开发的操作约定。目的不是"用上工作树"，而是把冲突从**不可预测**降为**可预测**：
每棵树知道自己独占哪些文件、共享哪些注册点、验证时占哪个端口。

> **当前不存在并行工作树。** 2026-12-08 那一轮并行开发已合并收尾：8 个工作树、11 个本地分支与 10 个远程分支全部删除，分支头留存为 `archive/*` 标签。下面表格里的树名、分支名与端口是那轮的**样例与分配规则**，不是现状；新开并行前先按同样的规则重新分配，避免端口与 identifier 相撞。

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

每棵树各用一套，互不重叠：

| 树 | vite 端口 | CDP 端口 | identifier |
| --- | --- | --- | --- |
| refactor | 1420（默认） | 9223（默认） | `dev.miseui.app` |
| m3 | 1431 | 9325 | `dev.miseui.app.verify-m3` |
| m4 | 1432 | 9326 | `dev.miseui.app.verify-m4` |
| m5 | 1433 | 9327 | `dev.miseui.app.verify-m5` |

真机验证能不能并行，取决于四样东西是否每棵树各有一份：

| 资源 | 能否按树隔离 | 做法 |
| --- | --- | --- |
| dev server 端口（默认 1420） | 能 | 覆盖 `build.devUrl` 与 `beforeDevCommand`（后者必须带 `--strictPort`） |
| 应用数据目录 `%APPDATA%\<identifier>` | 能 | 每棵树一个 `identifier`，草稿与首启标记互不干扰 |
| CDP 调试端口 | 能 | `additionalBrowserArgs` 指定（9223 / 9324 / 9325 / 9326） |
| mise 全局配置与数据目录 | **不能** | 本机只有一份 `E:\workspace\Env\Mise`，写入类验证必须排队 |

所以：**只读验证可以几棵树同时跑；写入类验证（安装、更新）同一时间只允许一棵**。

覆盖配置模板（数组在 `--config` 合并时整体替换，窗口对象必须写全）：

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
        "additionalBrowserArgs": "--remote-debugging-port=9325 --no-sandbox --disable-gpu"
      }
    ]
  }
}
```

### `--no-sandbox --disable-gpu` 是必需的，不是可选项

2026-12-08 实测（本机，与 M1、M2-01 两次记录一致）：只写 `--remote-debugging-port` 时，
应用窗口能起来、dev server 返回 200，但 **WebView2 起不来 renderer 进程**，表现为：

- `curl /json/list` 只返回一个 `url: ""` 的 page 目标；
- 对它 `Runtime.evaluate` 8 秒超时；
- `check-desktop.mjs` 报「CDP 端口上没有可用的页面目标」。

补上 `--no-sandbox --disable-gpu` 后立刻恢复，`url` 变为 `http://127.0.0.1:1431/`，
`check-desktop` 通过。

**这条曾被误判为「覆盖 `identifier` / `devUrl` 导致导航失败」**。实测结论是两者都能覆盖，
缺的只是这两个 flag。排查时先看 flag，再看配置。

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
`mise install` 共用一个数据目录。写入类验证（M2-04/M2-05 安装、M4-03 更新）必须排队执行，
并在 `docs/notes/<branch>.md` 记录 `config.toml` 的 sha256 前后值，证明没有留下副作用。

## 推送与代理

本机 git 直连 GitHub 会被本地代理截断（`schannel: server closed abruptly` / `CONNECT 502`），
可用代理端口是 **7897**：

```bash
git -c http.proxy=http://127.0.0.1:7897 push -u origin <branch>
```

`gh` 走 Go 的 TLS 栈，用默认环境代理即可。**不要**用关闭 TLS 校验的方式绕过网络问题。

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

# 桌面壳硬化（CSP / 焦点与 aria / 窄窗口）

> 历史笔记（2026-12-08）：对应分支已合并，仅作决策留痕。当前行为以 [STATUS](../STATUS.md) 与 [ARCHITECTURE](../ARCHITECTURE.md) 为准。

分支：`feat/shell-hardening`（基线 `integration/m3-m4-m5`）
日期：2026-12-08
对应：`docs/STATUS.md` 的「跨切面缺口」，决策记录 ADR-0028。

本文件只写事实与可复现步骤；STATUS / CHANGELOG 由集成树统一改写。

---

## 1. CSP：最终策略与实测

写入 `apps/desktop/src-tauri/tauri.conf.json` → `app.security.csp`：

```text
default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src ipc: http://ipc.localhost; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'
```

`dangerousDisableAssetCspModification` 未改动（默认 `false`）。

### 1.1 为什么 `connect-src` 是 `ipc: http://ipc.localhost`

不是凭记忆：`tauri-2.13.0/scripts/core.js` 的 `convertFileSrc(path, protocol)` 在 `osName === 'windows'` 时返回
`${protocolScheme}://${protocol}.localhost/${path}`，`protocol = 'ipc'`；`scripts/ipc-protocol.js` 用
`fetch(window.__TAURI_INTERNALS__.convertFileSrc(cmd, 'ipc'), { method: 'POST', ... })` 发命令。
即 Windows 上真实请求目标是 `http://ipc.localhost/<cmd>`，其余平台是 `ipc://localhost` → 用 `ipc:` 覆盖。

**关键风险**：这条写错不会报错。`ipc-protocol.js` 的 catch 里只 `console.warn('IPC custom protocol failed, Tauri will now use the postMessage interface instead')`，然后静默回退 `window.ipc.postMessage`。功能看起来正常、控制台没有 error，只有一条 warn。所以验证必须同时确认「没有这条 warn」，见 1.4。

### 1.2 dev 模式不注入 CSP（验证必须走打包产物）

Tauri 只在自身 asset 协议（`http://tauri.localhost/`）响应上写 `Content-Security-Policy` 头；
`devUrl` 页面由 Vite 提供，没有这个头。因此 `tauri dev` 下任何「CSP 没报错」都不算证据。

### 1.3 实测步骤

```bash
pnpm --filter @mise-ui/desktop build
pnpm --dir apps/desktop exec tauri build --no-bundle \
  --config "E:/workspace/Code/github/mise-ui-hardening/.mise-ui/tauri.cdp.conf.json"
./target/release/mise-ui.exe     # 该 exe 内嵌了上面那份覆盖配置
node tools/check-desktop.mjs --port 9339 --out .mise-ui/shots
```

覆盖配置只做三件事：`identifier: dev.miseui.app.verify-hardening`、`additionalBrowserArgs: "--remote-debugging-port=9339 --no-sandbox --disable-gpu"`、窗口最小尺寸 900×640（与被测配置一致）。

**读回的真实响应头**（`Network.responseReceived`，Document，200）：

```text
object-src 'none'; connect-src ipc: http://ipc.localhost; form-action 'none'; frame-ancestors 'none';
style-src-attr 'unsafe-inline'; base-uri 'self'; style-src 'self'; img-src 'self' data:; default-src 'self';
script-src 'self' 'sha256-…' 'sha256-…';   /* 两个 hash 由构建期生成，每次 build 的 dist 不同就会变 */
font-src 'self'
```

- 页面 URL 是 `http://tauri.localhost/`（生产资源路径，不是 devUrl）。
- `script-src` 里那两个 `sha256-…` 是 Tauri 在**构建期**为 `dist/index.html` 的内联主题脚本追加的（`tauri-codegen` 的 `inject_script_hashes`），所以不需要 `'unsafe-inline'`。

### 1.4 拦截与放行的正控（同一页面内注入探针）

| 探针 | 结果 | 说明 |
| --- | --- | --- |
| 注入 `<script>` 内联脚本 | 未执行（`window.__cspInlineRan` 为 undefined），控制台 error：`script-src 'self' 'sha256-…' …` | `script-src` 真的在生效 |
| 注入 `<style>` 元素 | 未生效（`style.sheet === null`），控制台 error：`style-src 'self'` | `style-src` 真的在生效，没有 `'unsafe-inline'` |
| `el.setAttribute('style', 'width: 42px')` | 生效，计算宽度 `42px` | `style-src-attr 'unsafe-inline'` 按预期只放开样式属性（批量进度条依赖这条） |
| `el.style.width = '43px'`（CSSOM） | 生效 `43px` | React 内联样式实际走这条路径 |
| `fetch(location.href)` | 被拦，控制台 error：`connect-src ipc: http://ipc.localhost` | 反证 `connect-src` 只放行 IPC，没有顺带放开 `'self'`/`https:` |
| 页面重载后的 Log 条目 | 0 条 | 加载期没有任何 CSP 违规（内联主题脚本的 hash 是对的） |
| `IPC custom protocol failed` warn | 0 条 | IPC 走的是 `http://ipc.localhost` 自定义协议，**没有**回退到 postMessage |

### 1.5 唯一放宽项

`style-src-attr 'unsafe-inline'`：`BatchPanelView.tsx` 的批量进度条用 React 内联 `style` 写宽度百分比。
放在 `style-src-attr`（只放开元素样式属性）而不是 `style-src`（会同时放开注入的 `<style>` 块与远程样式表）。
样式注入不构成脚本执行面。若将来要彻底去掉，把宽度改成 CSS 变量或 `<progress>` 即可，属于可选优化。

---

## 2. 焦点管理与 aria

实现：`apps/desktop/src/focus.ts` 的 `useDialogFocus(panelRef, { active, onEscape, resetKey })`，零依赖。

- 打开：记录 `document.activeElement` → 面板 `focus()`（面板 `tabIndex={-1}`，读屏先播标题）→ 把「面板祖先链之外的兄弟节点」逐个置 `inert`；
- `Tab`/`Shift+Tab`（捕获阶段）：在最后一个可聚焦元素上继续 Tab 回卷到第一个，首个元素 Shift+Tab 回卷到最后一个，焦点不在面板内时拉回第一个；
- `Escape`：统一由 hook 分发到各组件的 `onClose`（工具详情此前没有 Escape，本次补齐；App 里原来为清单抽屉单挂的 window 监听已删除）；
- 关闭：移除 `inert`，焦点还原到触发按钮（触发元素已卸载时跳过）；
- 用 `inert` 而不是 `aria-hidden`：前者同时阻止指针、Tab 与可访问性树；且只对「祖先链之外」的兄弟节点生效，所以嵌在 `.card` 里的工具详情不会把自己的容器冻住。
- aria：三个面板都有 `aria-labelledby`（`basketTitle` / `batchTitle` / `toolTitle` / `onbTitle`）与 `aria-describedby`（新增 `basketSub` / `batchSub` / `toolSub` / `onbLead`）；关闭按钮均有 `aria-label`。首启换步骤用 `resetKey` 把焦点放回面板。
- 没有新增 CSS，也没有改 `data-*` 钩子与 `.btn` / `.drawer` / `.overlay` 类名。

### 键盘走查（生产产物，CDP `Input.dispatchKeyEvent` 真按键，19/19 通过）

```bash
node .mise-ui/a11y-check.mjs 9339     # 一次性脚本，未入库
```

| 断言 | 结果 |
| --- | --- |
| 清单抽屉：打开后 `document.activeElement` 是 `aside.drawer` | ok |
| 打开期间 `.sidebar` / `.main` 有 `inert`，关闭后移除 | ok |
| `role="dialog"` + `aria-modal="true"`，labelledby→「安装清单」，describedby→「还没有选择工具」，关闭按钮 label=「关闭安装清单」 | ok |
| Tab → 进入面板内第一个控件（关闭按钮）；Shift+Tab → 回卷到最后一个（「去工具页挑选」）；再 Tab → 回到第一个 | ok |
| Escape → 抽屉关闭，焦点回到顶栏「安装清单 · 0」按钮 | ok |
| 工具详情（嵌在 `.card` 内）：焦点移入；只冻 `.sidebar`，**不冻** `.main`/`.card`；Shift+Tab 留在面板内；Escape 后焦点回到「bun」工具名按钮 | ok |
| 首启引导：焦点移入 `.onb-card`；labelledby→「先确认 mise 的状态」，describedby→导语；Tab 进入浮层控件；Escape 后焦点回到「重新查看引导」 | ok |

---

## 3. 窄窗口

改动：

1. `ui/base.css`：删掉 `body { min-width: 960px }`；
2. `tauri.conf.json`：窗口 `minWidth` 1024 → **900**、`minHeight` 680 → **640**（不改数值的话用户根本拖不到 900）；
3. `styles.css`：
   - `.app` 增加 `grid-template-rows: minmax(0, 1fr)`、`.main` 增加 `min-height: 0`、`.sidebar` 增加 `min-height: 0; overflow-y: auto`。
     **这是顺带修掉的一个真 bug**：原来 grid 行是 `auto`，行高随内容长高，滚的是窗口而不是 `.content`，1280×800 下顶栏也会被滚出视野（截图实测）。修完后顶栏常驻、内容区独立滚动。
   - `≤1100px`（原有）：侧栏 200px、统计卡 2 列、键值表 1 列；
   - `≤900px`（新增）：侧栏 176px、侧栏内边距收小、顶栏 `height: auto` + 允许换行、页面头改纵向、内容区左右内边距收到 `--space-4`、`.card-head` 允许换行且其中的 `.search` / `.input` 占满一行。
4. 表格不挤压：`.table-wrap` 的 `overflow-x: auto` 保留，`.tools-table` 的 `min-width: 880px` 不变 → 窄窗口下横向滚动。

### 核对方式（生产产物 + `Emulation.setDeviceMetricsOverride`）

```bash
node .mise-ui/viewport-check.mjs 9339   # 一次性脚本，未入库；截图写到 .mise-ui/shots/
```

| 尺寸 | 视口 | 文档横向溢出 | 侧栏宽 | 顶栏高 | 表格 | 抽屉 |
| --- | --- | --- | --- | --- | --- | --- |
| 1280×800 | 1280×800 | 无 | 232 | 56 | 不需要滚动（924/924） | 460 宽，右边缘 1270，完整 |
| 900×700 | 900×700（文档宽 900） | 无 | 176 | 56（单行，未触发换行） | 容器 888 / 可见 648 → 横向滚动 | 460 宽，右边缘 900，完整 |

人工核对截图（`.mise-ui/shots/viewport-*.png`）：

- 900×700 概览：侧栏 5 个导航项完整可读；标题与导语纵向排列；统计卡 2×2 不挤；`.kv` 单列，长路径换行不溢出。
- 900×700 工具页：顶栏三个操作（阶段标记 / 安装清单 / 重新检测）仍在同一行且不裁切；表格在卡片内横向滚动，7 列不变形，路径列按 `overflow-wrap: anywhere` 换行。
- 900×700 清单抽屉：抽屉 460 宽贴合右边缘，左侧遮罩可见，标题/正文/底部「统一安装」按钮都在视口内。
- 1280×800：以上各项同样正常，且顶栏现在常驻（修复前会被窗口滚动带走）。

---

## 4. 验证命令与结果

```bash
pnpm --filter @mise-ui/desktop build      # tsc --noEmit + vite build，通过
pnpm test:ui                              # 75 项全绿（基线 75，未减）
node docs/design/build.mjs                # styleguide / prototype 重建（CSS 有改动）
node tools/check-design.mjs               # design check ok（颜色字面量 0；字号 ≥12px；!important 0）
node tools/check-docs.mjs                 # docs check ok
cargo fmt --all -- --check                # 通过（未改 Rust 代码）
node tools/check-desktop.mjs --port 9339 --out .mise-ui/shots   # ok，见下
```

`check-desktop.mjs` 的两处改动（都不是放宽断言）：

1. `findTarget` 接受 `tauri.localhost` / `tauri://` 的页面目标 —— 否则生产资源路径上的页面（URL 不是 127.0.0.1）根本找不到；
2. 「关闭引导后没有记录 onboardingDone」改成最多 20×250ms 轮询 —— 该写入是 fire-and-forget，单次读取会读到写盘前的状态（本次在打包产物上实测遇到一次）。断言语义不变：最终必须为 true。

## 5. 未验证 / 存疑

- **CSP 只在本机 WebView2（Windows）上验证过**。macOS / Linux 的 `ipc://localhost` 分支没有真机，`ipc:` 是按 Tauri 源码里的 scheme 写的，属于按文档实现而非实测。
- 批量执行态（`data-batch-panel="running"`）的进度条没有跑到（跑它要真装东西）：只用探针证明了 `style-src-attr 'unsafe-inline'` 下 `setAttribute('style', ...)` 与 CSSOM 赋值都生效，进度条使用的是后者。
- 窄窗口只核对到 900×700（窗口最小尺寸）。再窄没有断点，属于不支持范围。
- 首启引导的第 2 步（挑选）在窄窗口没有单独截图；它复用同一套 `.onb-card` 与 `.field`，且 900 宽下 `max-width: 100%` 已生效。
- 端口坑（踩了两次）：本轮 9329/9331 等端口被并行树的实例占用（`verify-m4hist` 用 9331、`verify-m3e` 用 9332），一度连到别人的应用上得到自相矛盾的断言。改用 9339 后复测通过。另有一个更隐蔽的坑：**杀掉 `mise-ui.exe` 后 WebView2 的浏览器进程仍存活**，新启动的实例会复用同一个 user-data-dir 的浏览器进程，于是继续用旧端口（新配置里的 `--remote-debugging-port` 不生效）。做并行验证前先：
  1. `netstat -ano | grep :<port>` 确认端口归属；
  2. `Get-CimInstance Win32_Process -Filter "name='msedgewebview2.exe'"` 看 `--user-data-dir` 与 `--remote-debugging-port`，把属于自己 identifier 的遗留浏览器进程一并结束；
  3. 起新实例后再确认端口绑到了自己。

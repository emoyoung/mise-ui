# mise-ui · 设计原型

Magpie 风格的 mise 桌面界面原型。深色默认，支持浅色；所有数据为示例，不调用真实 mise，不写任何配置。

状态：原型为 M0 交付物，**2026-12-08 已签收，页面结构冻结**（新增大块页面需先写 ADR）。正式实现已落地 M1 只读三页与 M2-01 清单草稿（见下文「正式实现」）。正式实现见 [路线图](../ROADMAP.md)。

## 查看

直接打开 [prototype.html](./prototype.html)。单文件、无开发服务器、无外部依赖。

### 关键状态链接

| 状态 | 链接 |
| --- | --- |
| 概览 | `prototype.html#overview` |
| 推荐组合列表 | `prototype.html#environments` |
| 工具列表 | `prototype.html#tools` |
| 安装清单 | `prototype.html#basket` |
| 只读项目页 | `prototype.html#projects` |
| 设置 | `prototype.html#settings` |
| 首次启动 · 检测 | `prototype.html#onboarding` |
| 首次启动 · 未检测到 mise | `prototype.html#onboarding-missing` |
| 托盘面板 | `prototype.html#tray` |
| 工具详情（Node） | `prototype.html#tool-node` |
| 推荐组合详情（Java） | `prototype.html#preset-java` |

首启的第 2/3 步没有独立 hash，按页面内“继续”进入。浅色主题：链接后加 `?theme=light`，例如 `prototype.html?theme=light#tools`。

## 核心流程（原型）

```text
首次启动
  → 检测 mise（示例：已安装 / 未安装）
  → 跳过或挑单个工具（可切分类、加版本）
  → 可选：从推荐组合快速带入（可改可删）
  → 安装清单：改版本/发行版/范围
  → 预检 + 模拟统一安装（日志、取消、完成清空）
```

推荐组合是**模板**，不是套餐：打开详情后默认全选只是方便，取消任意项或只选一项都能加入清单；加入后不会自动安装。

## 截图

| 图 | 内容 |
| --- | --- |
| [preview-overview.png](./preview-overview.png) | 深色概览 |
| [preview-overview-light.png](./preview-overview-light.png) | 浅色概览 |
| [preview-onboarding.png](./preview-onboarding.png) | 首启检测 mise |
| [preview-onboarding-missing.png](./preview-onboarding-missing.png) | 未检测到 mise / WinGet 安装 |
| [preview-onboarding-tools.png](./preview-onboarding-tools.png) | 首启挑工具 |
| [preview-onboarding-plan.png](./preview-onboarding-plan.png) | 安装清单/预检 |
| [preview-onboarding-done.png](./preview-onboarding-done.png) | 安装完成 |
| [preview-environments.png](./preview-environments.png) | 推荐组合列表 |
| [preview-preset.png](./preview-preset.png) | 组合详情（可编辑） |
| [preview-tools.png](./preview-tools.png) | 工具列表 |
| [preview-basket.png](./preview-basket.png) | 安装清单抽屉 |
| [preview-operation.png](./preview-operation.png) | 统一安装日志 |
| [preview-tray.png](./preview-tray.png) | 托盘面板 |
| [preview-settings.png](./preview-settings.png) | 设置 |
| [preview-project.png](./preview-project.png) | 只读项目页 |
| [preview-tool-node.png](./preview-tool-node.png) | 工具详情（Node） |

截图由 Playwright/CDP 在 1440×1000 下生成；如果界面变化，必须重生成并更新本表。

## 正式实现（M1 只读 + M2-01 清单草稿）

`apps/desktop` 是真实 Tauri 应用，不复用原型代码，只继承布局与设计令牌。数据全部来自本机 `mise` CLI，不使用示例数据：

| 页面 | 内容 | 真实数据来源 |
| --- | --- | --- |
| 概览 | 版本、安装方式、shell 集成、工具计数、doctor 告警摘要 | `mise --version`、`mise doctor --json`、`mise ls --json` |
| 工具 | 版本、配置请求、安装路径、来源、激活状态，可按关键字过滤；每行可「加入清单」 | `mise ls --json` |
| 诊断 | 安装方式、可执行文件、目录、shell、配置文件；告警默认折叠 | `mise doctor --json` |
| 更新检查 | 用户点击后调用，展示当前/最新/发布页 | `mise outdated --json`（访问网络） |
| 安装清单抽屉 | 顶栏打开；逐项规格、来源、范围切换与移除；显示草稿路径；损坏时报错并停用写入 | 本机草稿 `%APPDATA%\dev.miseui.app\basket.json` |

清单相关约束：

- 「加入清单」只保存选择，不执行安装；「统一安装」在 M2-04 接入前保持禁用并标注里程碑。
- 范围说明必须随切换立即更新：全局会写配置，仅安装不写配置。
- 草稿损坏时不得覆盖或重置；抽屉需给出文件位置与「重新读取」。

**截图不随仓库分发**：真实数据会带出本机安装路径与用户名，属于公开仓库的硬约束。本地验证时由脚本写入 `docs/design/app-*.png`（已加入 `.gitignore`），只在个人环境查看；M5-04 用干净环境重生成后再考虑公开。

约束：

- 对 mise 只读：没有安装、升级、写配置的入口；复制命令也不做。
- 长告警折叠，概览只显示标题行，避免 PATH 列表淹没信息。
- 来源列显示配置来源类型（如 `mise.toml`），完整路径在悬停提示中，避免重复长路径。
- 未激活的版本可能没有来源，这是 mise 的真实状态，不补零值。

重生成截图（需要先启动带调试端口的桌面壳）：

```bash
node tools/check-desktop.mjs                     # 完整流程，结束时清空草稿
node tools/check-desktop.mjs --keep-basket       # 保留一项草稿，用于重启验证
node tools/check-desktop.mjs --expect-item bun@1.4.5   # 重启后断言草稿已恢复
```

脚本会断言：概览/工具/诊断三页的真实文案、工具表 7 列、安装路径与来源非空、更新检查可完成、清单流程（加入 / 切范围 / 刷新后仍在 / 移除）、控制台 0 错误。

## 修改

源码在 `src/`，`build.mjs` 内联 CSS/JS/overlay：

```bash
node docs/design/build.mjs
```

文件职责：

```text
src/index.html          主界面骨架
src/overlays.html       首启、清单、预设、工具、操作面板
src/css/tokens.css      颜色/字体/尺寸
src/css/layout.css      主布局、表格、卡片、抽屉
src/css/overlays.css    覆盖层/首启/操作面板
src/js/data.js          示例工具、版本、推荐组合、项目
src/js/basket.js        清单模型、预检状态、范围、安装模拟
src/js/app.js           页面渲染、路由、主题、操作面板
src/js/overlays.js      首启步骤、预设详情、工具抽屉
build.mjs               构建单文件
```

修改后：

1. `node docs/design/build.mjs`
2. 打开原型走通受影响流程
3. 检查控制台错误
4. 更新本 README/截图
5. 提交 `prototype.html` 与源码

## 设计约束

- 窗口按 1280×800 设计；内容区独立滚动，侧栏/状态栏固定。
- 深色底 + 单一淡紫强调；状态色只用于状态，不装饰。
- 工具图标用低饱和字母块，不引入第三方品牌资源。
- 危险/耗时操作进入可取消操作面板，显示计划与日志。
- 首启先检测 mise；不强制预设；不要求装完整组。
- 清单是唯一安装入口；预设只加入清单。
- 项目页 v0.1 只读。
- 设置区分 mise 自更新与包管理器托管（本机 WinGet：自更新不可用）。
- 文案避免“套餐/完成度/必须安装”，改用“推荐/可选/已装”。

## 已知限制

- 数据为示例；版本、路径、检测结果非真实。
- 安装/取消/复制为 UI 模拟，不执行命令。
- 未完成键盘焦点陷阱、完整 aria、屏幕阅读器验证。
- 未做窄窗口/移动布局；目标是桌面 1280+。
- 托盘图标与品牌资产为示意。
- 安装完成清空清单；正式版需要保留操作记录与失败重试。

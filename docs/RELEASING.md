# 发布与更新流程

Last updated: 2026-12-25
Status: v0.2.0 已发布（Windows / macOS / Linux，均未签名）；三平台构建与 Release 由 `.github/workflows/release.yml` 在 tag 推送时完成

## 发布说明

每次发版前必须先写 `docs/RELEASE-NOTES-<version>.md`，其中 `<version>` 是 tag 去掉开头的 `v`（tag `v0.2.0` → `docs/RELEASE-NOTES-0.2.0.md`）。该文件正文就是 GitHub Release 说明：`.github/workflows/release.yml` 在构建前按 `GITHUB_REF_NAME` 读取它并作为 `releaseBody` 传入 `tauri-action`。

- 文件不存在时发布 job 立即失败，不会发出空说明；错误会指出缺少的文件路径。
- 正文里不要写内部清单或「草稿」状态说明；内部发布前清单留在 [notes/release-checklist-0.1.0.md](notes/release-checklist-0.1.0.md) 这类归档文件里。
- v0.2.0 的发布正文见 [RELEASE-NOTES-0.2.0.md](RELEASE-NOTES-0.2.0.md)；v0.1.0 见 [RELEASE-NOTES-0.1.0.md](RELEASE-NOTES-0.1.0.md)。

## 三平台发布（v0.1.0 起）

- 触发：推送 `v*` tag。`workflow_dispatch` 没有 tag（`github.ref_name` 是分支名），读取发布说明的步骤会直接报错，**不能用来发版**。
- 矩阵：`macos-latest`（aarch64 与 x86_64 两个 target）、`ubuntu-22.04`、`windows-latest`。
- 工具：`tauri-apps/tauri-action` 构建并创建 Release，`releaseDraft: false`、`prerelease: false`。
- 产物：Windows NSIS、macOS dmg（两个架构）、Linux AppImage / deb。
- **不签名**：三平台都不购买证书，产物会触发 SmartScreen / Gatekeeper / 执行权限提示；Release 说明里给出用户自行确认的方法，风险由用户判断。
- 若某个平台构建失败，先看该 job 的日志；macOS 交叉编译需确保 rustup target 已安装，Linux 需先装 webkit2gtk-4.1 依赖。

## 版本策略

- 首个公开版本从 `0.1.0` 开始；0.x 阶段允许破坏性变更，但必须在 CHANGELOG 说明。
- 稳定后遵循 SemVer：`MAJOR.MINOR.PATCH`。
- 预发布：`0.2.0-alpha.1`、`0.2.0-beta.1`；GitHub Release 标记 Pre-release。
- 版本号唯一来源：`apps/desktop/src-tauri/tauri.conf.json` 的 `version`（安装包名也取自它，见「版本号与文件名」）。
- 改版本号：`node tools/check-version.mjs --sync x.y.z` 先改源头，再把其余位置写齐；也可先手改 `apps/desktop/src-tauri/tauri.conf.json`，再跑 `node tools/check-version.mjs --sync`。同步的 8 个位置：根 `package.json`、`apps/desktop/package.json`、`apps/desktop/src-tauri/Cargo.toml`、`crates/mise-core/Cargo.toml`（`[package]` 段）、`apps/desktop/src/appTypes.ts`（`APP_VERSION`）、`crates/mise-core/src/mise_install.rs` 与 `crates/mise-core/src/network.rs`（`User-Agent` 里的 `mise-ui/<version>`）、`Cargo.lock` 的 `mise-core` 与 `mise-ui` 两个 `[[package]]` 块。
- `node tools/check-version.mjs` 校验 9 处版本一致（源头须为 `X.Y.Z` 或带 `-pre` 后缀的 SemVer）；已接入 `pnpm check` 与 CI 的 `docs / prototype` 作业。
- Tag：`v0.2.0`（历史 tag `v0.1.0`）；Release 标题与 tag 一致。
- 提交遵循 Conventional Commits；CHANGELOG 由维护者整理，不依赖自动生成作为唯一来源。

## 分支模型

- `main` 始终可构建；日常开发走短分支 + PR。
- 发布从 `main` 打 tag，不长期维护 `develop`。
- 需要修旧版时，从对应 tag 创建 `release/0.x` 分支，修复后打 patch tag，再 cherry-pick 回 `main`。
- 不使用 force push 到 `main`；不直接推送 tag 覆盖已发布版本。

## 发布前检查清单

### 代码与文档

- [ ] `STATUS.md` 反映本次发布内容与验证
- [ ] 将 `docs/changes/` 下的变更片段整理到 Unreleased，删除已收录的片段
- [ ] `CHANGELOG.md` 将 `Unreleased` 改为目标版本与日期
- [ ] 已创建 `docs/RELEASE-NOTES-<version>.md`（正文即 GitHub Release 说明，缺文件则 release job 失败）
- [ ] `node tools/check-version.mjs` 通过（版本号 9 处一致）
- [ ] 所有 M 级验收标准满足
- [ ] 无未解决的阻断 issue
- [ ] 文档链接、截图、README 状态更新
- [ ] 依赖审计/Dependabot 高危项已处理

### 构建

- [ ] 在待发布提交手动运行 CI，确认三平台全部通过
- [ ] 产物包含 updater 签名（启用自动更新后）
- [ ] Windows 安装包可安装/卸载/覆盖升级
- [ ] 安装包在干净 Windows VM 上通过 smoke test

### 安全

- [ ] 代码签名证书有效（如启用）
- [ ] 更新私钥未泄露；仅存在于 GitHub Secrets 与离线备份
- [ ] Release 工件哈希/签名已记录
- [ ] 无密钥、真实用户路径、调试日志进入仓库

### Smoke test（Windows 必做）

完整步骤、必须记录的判断点与偏差归因见 [notes/smoke-test-clean-windows.md](notes/smoke-test-clean-windows.md)。

1. 干净系统（未装 mise）启动 → 检测失败 → 三选一（一键安装 / 复制命令 / 稍后）；一键安装后 `mise --version` 可用。
2. 已装 mise（独立安装 / WinGet / Scoop）启动 → 识别版本与安装方式。
3. 只安装一个工具（例如 Node）→ `node -v` 成功。
4. 安装清单批量 → 日志、取消、失败重试。
5. 推荐组合只选一项 → 加入清单 → 安装。
6. mise 更新 → 调用正确渠道 → 复检版本。
7. 主题切换、窗口缩放、退出重启（托盘未实现，不测）。
8. 卸载后重装 → 不残留破坏性状态。

## 发布步骤

1. 从 `main` 创建 `release/x.y.z` 分支（版本、变更片段汇总、发布说明与验收记录）。
2. 用 `node tools/check-version.mjs --sync x.y.z` 更新版本号并跑 `node tools/check-version.mjs` 校验；更新 CHANGELOG；写 `docs/RELEASE-NOTES-<version>.md`；跑完整检查；提交 `chore: release x.y.z`。
3. 合并回 `main`（squash 或 merge commit，按仓库规则）。
4. 打 annotated tag `vX.Y.Z` 并推送；`.github/workflows/release.yml` 构建三平台产物并从 `docs/RELEASE-NOTES-<version>.md` 读取 Release 说明创建 Release。
5. 下载发布产物，在干净 VM 上再验一次；确认无误后发布（或在 Release 中改为正式发布）。
6. 若启用自动更新，确认 `latest.json` 指向新版本且签名匹配。
7. 公告（Release、README、必要的社会渠道）；观察 issue。

## 构建命令（v0.1 生效）

```bash
pnpm install
pnpm check:all                               # 本机全量检查
pnpm tauri build                             # 产出 NSIS 安装包
```

- 包格式：**NSIS（`.exe`）**，按用户安装（不需要管理员权限）。理由见 ADR-0026：不需要 WiX 工具链、体积更小；MSI 留到有企业分发诉求时再加。
- 产物路径：`target/release/bundle/nsis/`。
- **首次打包需要网络**：Tauri 会下载 `nsis-3.x.zip`。代理受限时会在这一步失败，报 `peer closed connection without sending TLS close_notify`，而 `release` 二进制其实已经编译成功——看到这个错误先查代理，不要怀疑 Rust 代码。用法：`HTTPS_PROXY=http://127.0.0.1:7897 pnpm --dir apps/desktop exec tauri build`。
- **不要用 `tauri build | tail` 判断成败**：管道的退出码来自 `tail`，打包失败也会显示 0。要么不带管道，要么用 `${PIPESTATUS[0]}`。
- 安装器带语言选择（English / 简体中文），显示名称为 `mise-ui (unofficial)`。
- 前端产物必须来自 `pnpm build`（`frontendDist` 指向 `../dist`）；CSP 只在打包资源上生效，dev 模式不注入，别在 dev 里验证 CSP。

## 签名（M5-03）

先把事实边界说清：**免费的受信任代码签名证书不存在**。自签名能让"签名 → 打包 → 验签 → 回滚"这条链路通起来，但 SmartScreen 仍会拦截首次运行。

按 **ADR-0033**，v0.1 **不申请 SignPath，也不购买证书**——拦截是明确接受的代价。因此发布说明必须给出可校验的信任依据：安装包 SHA256、签名证书指纹，以及 `Get-FileHash` / `Get-AuthenticodeSignature` 命令；文案不得暗示「警告已消除」。将来若要受信任分发，需重开决策，届时只替换签名证书，流程不变。

本机自签名（仅用于验证链路）：运行 `tools/sign-selfsigned.ps1` 生成或复用证书并打印指纹（pfx 落在 `.mise-ui/`，已 gitignore）；再用覆盖配置把指纹交给打包器：

```json
{ "bundle": { "windows": { "certificateThumbprint": "<脚本打印的指纹>" } } }
```

验收要区分两件不同的事：

1. **签名存在**：`SignerCertificate` 非空；
2. **签名可信**：只有受信任证书才会是 `Valid`。自签名下 `Get-AuthenticodeSignature` 返回 `UnknownError` / `NotTrusted` 属**预期**，不代表签名缺失。

2026-12-08 本机实测（`feat` 集成态，NSIS 目标）：

```text
未签名构建      → Status: NotSigned
自签名构建      → Status: UnknownError
                  SignerSubject: CN=mise-ui self-signed, O=mise-ui, C=CN
                  SignerThumbprint: <脚本生成，不入库>
                  TimeStamperCertificate: DigiCert TSA（已配 timestampUrl）
产物            → target/release/bundle/nsis/mise-ui_0.1.0_x64-setup.exe（4,148,296 B）
```

**版本号与文件名**：安装包名取自 `apps/desktop/src-tauri/tauri.conf.json` 的 `version`，发布前必须与 release tag 一致（曾因残留 `0.0.0` 产出过 `mise-ui_0.0.0_x64-setup.exe`）。

### 四步复现（M5-03 验收）

| 步骤 | 命令 / 判据 | 现状（2026-12-09） |
| --- | --- | --- |
| 1 签名 | `tauri build` 产物带 `SignerCertificate` | 已验（自签名 + 时间戳） |
| 2 发布 | 上传安装包与 `latest.json` 到 Release（先 draft，验收后发布） | v0.1.0 draft 已挂安装包与 `.sig`，指向 `main` |
| 3 更新验签 | 旧版本应用检查更新 → 下载 → 验签通过 → 安装；验签失败必须**拒绝安装**并给出原因 | 检查、下载、验签已验（含版本不匹配被拒）；**安装未验** |
| 4 回滚 | 重新发布上一版本并让客户端再次检查更新，确认能回到旧版本 | **未验**，需要一次 prerelease |

未完成前不要在任何文案里写「已消除 SmartScreen 警告」。

## 自动更新（Tauri 2）

### 原则

- 默认 **检查但不静默安装**；用户确认后下载/安装。
- 更新工件必须验签；HTTPS + 公钥双重校验。
- stable 与 beta 使用不同 endpoint 或不同 Release channel；beta 不推给 stable 用户。
- 更新前提示版本、说明、下载大小；允许跳过此版本。

### 配置要点

- `tauri.conf.json` 的 `plugins.updater.pubkey` 填公钥；
- `endpoints` 指向 `https://github.com/<owner>/<repo>/releases/latest/download/latest.json`（stable）；
- 构建时设置 `TAURI_SIGNING_PRIVATE_KEY` 与 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`；
- 私钥只放 GitHub Actions Secrets 与离线加密备份；丢失后无法给旧客户端签名新版本。

## 应用自身更新（M5-03，已实现）

代码在 `apps/desktop/src/features/updater/AppUpdateCard.tsx`，理由见 ADR-0032。

- **私钥**：`tauri signer generate -w .mise-ui/updater.key`（已生成，gitignored）。发布时传 `TAURI_SIGNING_PRIVATE_KEY`；CI 放 Secrets。丢失即无法再发更新。
- **公钥**：`tauri.conf.json` → `plugins.updater.pubkey`，随仓库分发。
- **工件**：`bundle.createUpdaterArtifacts: true` 让打包同时产出 `*.exe.sig`（NSIS 的更新载荷就是安装器本体）。
- **latest.json**：发布时上传，`platforms.windows-x86_64.signature` 填 `.sig` 内容，`url` 指向安装器资产。
- **端点**：`https://github.com/emoyoung/mise-ui/releases/latest/download/latest.json`；插件拒绝 `http://`，本地验证才用 `dangerousInsecureTransportProtocol`（仅测试覆盖配置）。
- **草稿发布不会生效**：`releases/latest` 只指向已发布版本。

### `latest.json` 示例

实际平台键与文件名以构建产物为准：

```json
{
  "version": "0.1.0",
  "notes": "首个公开测试版",
  "pub_date": "2026-12-07T00:00:00Z",
  "platforms": {
    "windows-x86_64": {
      "signature": "<minisign signature>",
      "url": "https://github.com/OWNER/mise-ui/releases/download/v0.1.0/mise-ui_0.1.0_x64-setup.nsis.zip"
    }
  }
}
```

### 更新检查 UX

```text
启动/手动检查
  → 请求 latest.json
  → 比较版本（SemVer）
  → 有更新：显示版本、说明、大小、发布时间
  → 用户确认 → 下载 → 验签 → 安装 → 重启
  → 失败：保留当前版本，显示错误与手动下载链接
```

不自动重启；不在用户未确认时下载大文件；不在后台静默安装。

## 回滚

自动更新不能可靠“降级”已安装版本，因此回滚以**撤回发布 + 手动安装旧版**为主：

1. 将问题版本标记为 Pre-release 或删除 Release 资产；
2. 恢复 `latest.json` 到上一个稳定版本（或让 endpoint 指向新 patch）；
3. 发布 `x.y.z+1` 修复版（优先），而不是依赖用户降级；
4. 在 Release/README 说明影响与手动步骤；
5. 若涉及安全，按 SECURITY.md 流程披露。

绝不覆盖已发布 tag；必要时发布新 patch。

## 密钥与签名

| Secret | 用途 |
| --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | Tauri updater 私钥 |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | 私钥密码 |
| Windows 证书/密码/时间戳 | Authenticode 签名 |
| Apple 证书/团队 ID/公证凭据 | macOS（后续） |

- GitHub Environment `release` 加保护规则，仅维护者触发；
- Actions 默认权限最小化；发布 job 才读取 secrets；
- 轮换后保留旧公钥验证窗口，再切换新公钥；
- 不在 PR 的 fork 构建中暴露 secrets。

## 首次发布建议

- 先发 `0.1.0-beta.1`，只给 3–5 个真实 Windows 用户；
- 收集安装方式、mise 版本、失败日志；
- 修完阻断问题再发 `0.1.0`；
- 不急于同时支持三端；Windows 稳定后再加 macOS/Linux。

## 当前缺口

- 发布工作流（`.github/workflows/release.yml`）从 `v0.2.0` 起按 tag 读取 `docs/RELEASE-NOTES-<version>.md` 作为 Release 正文；v0.1.0 的 Release 说明仍是旧的内联文本；
- 更新链路只验到「下载 + 验签」，`install()` 实际替换与回滚需要一次 prerelease 才能验；
- 尚无干净 Windows VM 测试环境（可用新本地账户替代，见 smoke test 笔记）；
- 托盘未实现，smoke test 不覆盖托盘菜单。

已关闭：代码签名证书（不申请，ADR-0033）；更新公私钥（已生成，公钥入库于 `tauri.conf.json`）；安装包格式（NSIS 按用户安装）。

# v0.2.0 发布前内部清单

内部记录，不进入 GitHub Release 正文（正文见 `docs/RELEASE-NOTES-0.2.0.md`）。

## 代码与文档

- [x] `STATUS.md` 反映本次发布内容与验证
- [x] 将 `docs/changes/` 下的变更片段整理进 Unreleased / 0.2.0 并删除已收录片段
- [x] `CHANGELOG.md` 将 `Unreleased` 改为 `0.2.0` 与日期（保留空 `[Unreleased]` 节）
- [x] 已创建 `docs/RELEASE-NOTES-0.2.0.md`
- [x] `node tools/check-version.mjs` 通过（版本号 9 处一致为 `0.2.0`）
- [x] 文档链接、截图、README 状态更新
- [x] 依赖审计复核：仓库未启用 Dependabot alerts（API 403）；本版未新增或变更第三方依赖（`Cargo.lock` 仅版本号变化）
- [ ] 所有 M 级验收标准满足（M11-06 等既有缺口见 STATUS，不在本版范围）

## 构建

- [x] 在待发布提交运行本地全量检查 `pnpm check:all`
- [x] 推送 tag 后三平台 Release 工作流全部通过（run `51771541600` attempt 2；首次 macOS Intel 排队被取消，`gh run rerun --failed` 后成功）
- [x] 下载 Windows 安装包并核对 SHA256（见下表）；其余资产取 GitHub Release digest
- [ ] 在干净 Windows VM 完成 smoke test

## 安全

- [x] 代码签名路线已按 ADR-0033 确认：三平台未签名，SmartScreen / Gatekeeper 提示作为已知问题
- [x] 无密钥、真实用户路径、调试日志进入仓库
- [x] Release 工件哈希 / 签名已记录：`v0.2.0` 三平台均未签名（Windows 安装包本地 `Get-AuthenticodeSignature` = `NotSigned`）

## 发布结果

- Release：https://github.com/emoyoung/mise-ui/releases/tag/v0.2.0（2026-12-25T10:40:44Z，已发布非草稿）
- 发布正文与 `docs/RELEASE-NOTES-0.2.0.md` 一致（本地 diff 为空）
- 资产：

| 文件 | 大小（字节） | SHA256 |
| --- | --- | --- |
| `mise-ui_0.2.0_x64-setup.exe` | 4,898,785 | `b844a12e6446b76a4c597a54766c70ed691f019f82ad664094f753493f58dce4` |
| `mise-ui_0.2.0_aarch64.dmg` | 6,208,739 | `d5c208886682a672470bd04a8dfb7c13ca0700498b52061d588568d961eaf770` |
| `mise-ui_0.2.0_x64.dmg` | 6,391,055 | `4cb7196897101357c2f42a4e9b522bba14c25a1ec9effd52bb48b1c5ad167b53` |
| `mise-ui_0.2.0_amd64.AppImage` | 84,785,656 | `3ba5c8d639da44a3d9c5c5dd107db83283baf0f2c9ec540a67495b08ac03ee5f` |
| `mise-ui_0.2.0_amd64.deb` | 6,795,710 | `cf672add6eb0222faf17f2f7c3d86ff38d2ca8f8501b0373b5ec1f8b6c6d4c27` |

## 风险与已知缺口

- M11-06 真实升级写入未在隔离环境执行。
- macOS / Linux 未做真机运行时验证。
- 发布工作流当前不产出 updater `latest.json`，真实端点更新未验证。
- 干净 Windows VM 的安装 smoke test 尚未执行。

# v0.2.0 发布前内部清单

内部记录，不进入 GitHub Release 正文（正文见 `docs/RELEASE-NOTES-0.2.0.md`）。

## 代码与文档

- [x] `STATUS.md` 反映本次发布内容与验证
- [x] 将 `docs/changes/` 下的变更片段整理进 Unreleased / 0.2.0 并删除已收录片段
- [x] `CHANGELOG.md` 将 `Unreleased` 改为 `0.2.0` 与日期（保留空 `[Unreleased]` 节）
- [x] 已创建 `docs/RELEASE-NOTES-0.2.0.md`
- [x] `node tools/check-version.mjs` 通过（版本号 9 处一致为 `0.2.0`）
- [x] 文档链接、截图、README 状态更新
- [ ] 依赖审计 / Dependabot 高危项复核
- [ ] 所有 M 级验收标准满足（M11-06 等既有缺口见 STATUS，不在本版范围）

## 构建

- [x] 在待发布提交运行本地全量检查 `pnpm check:all`
- [ ] 推送 tag 后三平台 Release 工作流全部通过
- [ ] 下载发布产物并记录 SHA256；在干净 Windows VM 完成 smoke test

## 安全

- [x] 代码签名路线已按 ADR-0033 确认：三平台未签名，SmartScreen / Gatekeeper 提示作为已知问题
- [x] 无密钥、真实用户路径、调试日志进入仓库
- [ ] Release 工件哈希 / 签名已记录

## 风险与已知缺口

- M11-06 真实升级写入未在隔离环境执行。
- macOS / Linux 未做真机运行时验证。
- 发布工作流当前不产出 updater `latest.json`，真实端点更新未验证。
- 干净 Windows VM 的安装 smoke test 尚未执行。

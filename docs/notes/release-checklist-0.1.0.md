# v0.1.0 发布前内部清单（历史记录）

v0.1.0 发布前，这份清单附在 `docs/RELEASE-NOTES-0.1.0.md` 文末；现在该文件正文即 GitHub Release 说明，内部清单移到这里留档。

## 发布前必须完成

- [x] 补 `timestampUrl` 并确认 `TimeStamperCertificate` 非空
- [x] 签名路线已定（2026-12-09）：**自签名发布，不申请 SignPath，也不购买证书**（ADR-0033）。SmartScreen 拦截作为已知问题保留，信任依据改为 SHA256 + 证书指纹，发布流程不含任何需要外部审批的环节
- [x] 装 updater 插件、生成 `latest.json`（本地端到端已验证检查 / 下载 / 验签与防篡改拒绝）
- [ ] 正式发布后用真实端点验证「验签 → 安装 → 回滚」
- [ ] 干净 Windows（只装 mise）上做 smoke test：首启 → 只挑 node → 安装 → `node -v`（步骤与判断点见 [smoke-test-clean-windows.md](smoke-test-clean-windows.md)）
- [ ] 更新 README 状态表与截图，然后把 draft 转为正式发布

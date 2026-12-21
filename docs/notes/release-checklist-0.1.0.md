# v0.1.0 发布前内部清单（历史记录）

v0.1.0 发布前，这份清单附在 `docs/RELEASE-NOTES-0.1.0.md` 文末；现在该文件正文即 GitHub Release 说明，内部清单移到这里留档。

## 发布前必须完成

- [x] 补 `timestampUrl` 并确认 `TimeStamperCertificate` 非空
- [x] 签名路线已定（2026-12-09）：**自签名发布，不申请 SignPath，也不购买证书**（ADR-0033）。SmartScreen 拦截作为已知问题保留，信任依据改为 SHA256 + 证书指纹，发布流程不含任何需要外部审批的环节
- [x] 装 updater 插件、生成 `latest.json`（本地端到端已验证检查 / 下载 / 验签与防篡改拒绝）
- [ ] 正式发布后用真实端点验证「验签 → 安装 → 回滚」
- [ ] 干净 Windows（只装 mise）上做 smoke test：首启 → 只挑 node → 安装 → `node -v`（步骤与判断点见 [smoke-test-clean-windows.md](smoke-test-clean-windows.md)）
- [ ] 更新 README 状态表与截图，然后把 draft 转为正式发布

## 发布结果（2026-12-10 发布，2026-12-21 核对）

- Release：`v0.1.0`，release.yml 创建，正式发布（非 draft、非 prerelease）。
- 资产（字节 / SHA256，取自 GitHub Release）：
  - `mise-ui_0.1.0_x64-setup.exe` — 4,852,283 — `11DCF7C4632ECA17AB9B67F670C11EC4368C4FE2A52BA519EC990531418B7414`
  - `mise-ui_0.1.0_aarch64.dmg` — 6,076,494 — `B2263962FCA3A468F93DBB122C54C1B47BFBAC2D9697999D71A08D823A9C2A5D`
  - `mise-ui_0.1.0_x64.dmg` — 6,265,389 — `4D87C8BFBC44B71F1723E5B78B638FE5FD4685752722E741E2263522D1B76925`
  - `mise-ui_0.1.0_amd64.AppImage` — 84,654,584 — `75558CF54E61139B607C4B310C1E7DCEE2140B9A05842ECA07364D0DD802CCB0`
  - `mise-ui_0.1.0_amd64.deb` — 6,674,492 — `2279C57EC429F1AC96934E9D8F79915B97B5D1CB07CEFC67825F536543D21E5D`
- 签名：发布 exe 的 `Get-AuthenticodeSignature` 实测 `Status=NotSigned`，无签名者；三平台均未签名，`release.yml` 里没有签名步骤。
- 版本号：`node tools/check-version.mjs` 校验 9 处一致（旧稿写的 3 处已过时）。
- 更正记录（2026-12-21）：发布说明旧稿里的字节数与 SHA256 来自本机测试构建（不是发布资产），签名状态写反了，平台范围只写了 Windows，能力表停在早期阶段。已按发布资产实测与 CHANGELOG 0.1.0 重写 `docs/RELEASE-NOTES-0.1.0.md`；上面「发布前必须完成」里与签名有关的两条是当时的计划，以本节的实测为准。

# 生成一张本机自签名代码签名证书（仅用于验证签名与更新验签链路）
#
# 事实边界：自签名证书**不被 Windows 信任**，SmartScreen 仍会拦截首次运行。
# 它只证明「签名 → 打包 → 验签 → 回滚」这条链路是通的（ADR-0026）。
# 受信任的公开分发需要 SignPath（开源项目免费）或购买证书。
#
# 用法：
#   pwsh tools/sign-selfsigned.ps1                    # 生成/复用证书并打印指纹
#   pwsh tools/sign-selfsigned.ps1 -Remove            # 删除本脚本创建的证书
#
# 生成的 .pfx 落在 .mise-ui/（已 gitignore），不要提交，也不要写进文档。

param(
  [string]$Subject = "CN=mise-ui self-signed, O=mise-ui, C=CN",
  [string]$FriendlyName = "mise-ui local signing",
  [string]$PfxPath,
  [string]$Password = "mise-ui-local-only",
  [switch]$Remove
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
if (-not $PfxPath) { $PfxPath = Join-Path $repoRoot ".mise-ui\codesign.pfx" }

function Get-Existing {
  Get-ChildItem Cert:\CurrentUser\My |
    Where-Object { $_.FriendlyName -eq $FriendlyName -and $_.HasPrivateKey } |
    Select-Object -First 1
}

if ($Remove) {
  $existing = Get-Existing
  if ($existing) {
    Remove-Item "Cert:\CurrentUser\My\$($existing.Thumbprint)" -Force
    Write-Output "removed certificate $($existing.Thumbprint)"
  } else {
    Write-Output "no certificate named '$FriendlyName' found"
  }
  if (Test-Path $PfxPath) { Remove-Item $PfxPath -Force; Write-Output "removed $PfxPath" }
  exit 0
}

$cert = Get-Existing
if ($cert) {
  Write-Output "reusing certificate $($cert.Thumbprint)"
} else {
  $cert = New-SelfSignedCertificate `
    -Type CodeSigningCert `
    -Subject $Subject `
    -FriendlyName $FriendlyName `
    -KeyUsage DigitalSignature `
    -KeyExportPolicy Exportable `
    -CertStoreLocation "Cert:\CurrentUser\My" `
    -NotAfter (Get-Date).AddYears(1)
  Write-Output "created certificate $($cert.Thumbprint)"
}

# 导出 pfx，便于在另一台机器上复现同一签名身份。
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $PfxPath) | Out-Null
$secure = ConvertTo-SecureString -String $Password -Force -AsPlainText
Export-PfxCertificate -Cert $cert -FilePath $PfxPath -Password $secure | Out-Null
Write-Output "exported pfx -> $PfxPath"

Write-Output ""
Write-Output "下一步（签名打包，二选一）："
Write-Output "  1) 配置覆盖：在 .mise-ui/ 建一份 tauri 配置，写入"
Write-Output '     { "bundle": { "windows": { "certificateThumbprint": "'$($cert.Thumbprint)'" } } }'
Write-Output "     pnpm --dir apps/desktop exec tauri build --config <该文件>"
Write-Output "  2) 或在 CI 中通过 secrets 导入 pfx 后使用同一字段"
Write-Output ""
Write-Output "验证安装包签名："
Write-Output "  Get-AuthenticodeSignature <安装包路径> | Format-List Status,SignerCertificate"
Write-Output "  自签名时 Status 为 UnknownError / NotTrusted 属预期，不代表签名缺失。"

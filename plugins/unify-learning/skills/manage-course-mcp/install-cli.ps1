# 把参数转交给 ensure-cli.mjs。没有 Node 时，用 PowerShell 下载并安装 CLI 包内的 node，再执行 ensure。
# baseUrl / sha256 缺失时直接失败，不打开文件选择框。
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$skillDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ensure = Join-Path $skillDir 'scripts\ensure-cli.mjs'

function Find-BundledNode {
  $candidate = Join-Path $env:LOCALAPPDATA 'unify-auth\bin\node.exe'
  if (Test-Path -LiteralPath $candidate) { return $candidate }
  return $null
}

function Find-Release {
  $dir = $skillDir
  for ($i = 0; $i -lt 5; $i++) {
    $file = Join-Path $dir 'release.json'
    if (Test-Path -LiteralPath $file) { return $file }
    $parent = Split-Path -Parent $dir
    if (-not $parent -or $parent -eq $dir) { break }
    $dir = $parent
  }
  throw '找不到 release.json'
}

$node = Find-BundledNode
if (-not $node) {
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd) { $node = $cmd.Source }
}

if ($node) {
  & $node $ensure @args
  exit $LASTEXITCODE
}

$releasePath = Find-Release
$release = Get-Content -LiteralPath $releasePath -Raw -Encoding UTF8 | ConvertFrom-Json
$base = [string]$release.baseUrl
if ([string]::IsNullOrWhiteSpace($base)) {
  Write-Error 'release.json 的 baseUrl 未配置，无法自动下载。不会打开文件选择框。'
  exit 2
}
$file = $release.files.'win-x64'
$name = [string]$file.name
$hash = ([string]$file.sha256).ToLower()
if ($hash -notmatch '^[a-f0-9]{64}$') {
  Write-Error '发行清单缺少 win-x64 的 SHA-256，已停止。'
  exit 2
}
$zip = Join-Path $env:TEMP $name
try {
  Invoke-WebRequest -Uri ($base.TrimEnd('/') + '/' + $name) -OutFile $zip -UseBasicParsing
  $actual = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLower()
  if ($actual -ne $hash) {
    throw '安装包 SHA-256 不一致，已拒绝安装。'
  }
  $temp = Join-Path $env:TEMP ("unify-auth-setup-" + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $temp | Out-Null
  try {
    Expand-Archive -LiteralPath $zip -DestinationPath $temp -Force
    $installer = Get-ChildItem -LiteralPath $temp -Recurse -Filter install.ps1 | Select-Object -First 1
    if (-not $installer) { throw '安装包中没有 install.ps1' }
    $env:UNIFY_AUTH_SKIP_LOGIN = '1'
    $env:UNIFY_AUTH_SKIP_SKILL = '1'
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer.FullName
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  } finally {
    Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
  }
} catch {
  Write-Error $_.Exception.Message
  exit 1
} finally {
  Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue
}

$node = Find-BundledNode
if (-not $node) {
  Write-Error '安装包未包含 bin\node.exe，不能调用课程脚本。'
  exit 2
}
& $node $ensure @args
exit $LASTEXITCODE

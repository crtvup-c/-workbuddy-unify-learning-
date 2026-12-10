# 双击安装 / 登录 unify-auth。已安装则只打开浏览器登录。
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Find-Launcher {
  $cmd = Get-Command unify-auth.cmd -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $fallback = Join-Path $env:LOCALAPPDATA 'unify-auth\bin\unify-auth.cmd'
  if (Test-Path -LiteralPath $fallback) { return $fallback }
  return $null
}

function Invoke-Login([string]$Launcher) {
  Write-Host 'Opening browser to sign in...'
  & $Launcher login
  $code = $LASTEXITCODE
  $status = & $Launcher status 2>&1 | Out-String
  Write-Host $status
  if ($status -match '已登录') { return }
  if ($code -ne 0) { throw "Login failed (exit $code)" }
}

$launcher = Find-Launcher
if ($launcher) {
  Invoke-Login $launcher
  exit 0
}

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$releaseFile = Join-Path $here 'release.json'
if (-not (Test-Path -LiteralPath $releaseFile)) {
  $releaseFile = Join-Path (Split-Path -Parent (Split-Path -Parent $here)) 'release.json'
}
$zip = $args | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1

if (-not $zip -and (Test-Path -LiteralPath $releaseFile)) {
  $release = Get-Content -LiteralPath $releaseFile -Raw -Encoding UTF8 | ConvertFrom-Json
  $base = [string]$release.baseUrl
  if ($base) {
    $base = $base.TrimEnd('/')
    $name = [string]$release.files.'win-x64'
    $zip = Join-Path $env:TEMP $name
    Write-Host "Downloading $base/$name"
    Invoke-WebRequest -Uri "$base/$name" -OutFile $zip -UseBasicParsing
  }
}

if (-not $zip) {
  Add-Type -AssemblyName System.Windows.Forms
  $dialog = New-Object System.Windows.Forms.OpenFileDialog
  $dialog.Title = 'Select unify-auth Windows zip'
  $dialog.Filter = 'Zip (*.zip)|*.zip'
  if ($dialog.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) {
    throw 'No installer selected'
  }
  $zip = $dialog.FileName
}

$temp = Join-Path $env:TEMP ("unify-auth-setup-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $temp | Out-Null
try {
  Expand-Archive -LiteralPath $zip -DestinationPath $temp -Force
  $installer = Get-ChildItem -LiteralPath $temp -Recurse -Filter install.ps1 | Select-Object -First 1
  if (-not $installer) { throw 'Zip has no install.ps1. Use the Windows package unify-auth-*-win-x64.zip' }
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer.FullName
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
finally {
  Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
}

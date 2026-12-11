<#
.SYNOPSIS
  Bounded native Windows reproduction of the immutable 0.3.0 split-UPI register
  lookup, pending-to-reconciled transition, restart identity and SQLCipher state.
  GitHub-hosted Windows runner only; never run on a shop PC.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string] $InstallerPath,
  [Parameter(Mandatory = $true)][string] $AuditBridgePath,
  [Parameter(Mandatory = $true)][string] $OutputDir
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
  throw 'The Phase 23 targeted diagnostic requires an ephemeral GitHub-hosted Windows runner.'
}
$installer = (Resolve-Path -LiteralPath $InstallerPath).Path
$bridge = (Resolve-Path -LiteralPath $AuditBridgePath).Path
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
$installDir = Join-Path $env:LOCALAPPDATA 'SornioPhase23RetailDiagnostic'
$dataDir = Join-Path $env:LOCALAPPDATA 'com.sornio.localreview'
$installedExe = Join-Path $installDir 'sornio-desktop.exe'
$prefix = 'Sornio-phase23-retail-diagnostic-' + [guid]::NewGuid().ToString('N')
$runtimes = @(Get-ChildItem "${env:ProgramFiles(x86)}\Microsoft\EdgeWebView\Application\*\msedgewebview2.exe" -ErrorAction SilentlyContinue)
if ($runtimes.Count -eq 0) { throw 'Could not locate the installed WebView2 runtime for offline blocking.' }
$evidence = [ordered]@{
  sourceCommit = $env:SORNIO_ACCEPTANCE_SOURCE_SHA
  baselineCommit = '0a9ec374b3a8d877c6332f33d5ba1d23e5f8c0f9'
  baselineVersion = (Get-Item -LiteralPath $installer).VersionInfo.ProductVersion
  result = 'FAIL'
  installerFile = (Get-Item -LiteralPath $installer).Name
  installerBytes = (Get-Item -LiteralPath $installer).Length
  startedAtUtc = (Get-Date).ToUniversalTime().ToString('o')
}
try {
  if ($evidence.baselineVersion -notlike '0.3.0*') {
    throw "Expected immutable 0.3.0 installer, found $($evidence.baselineVersion)."
  }
  if (Test-Path -LiteralPath $installDir) { Remove-Item -LiteralPath $installDir -Recurse -Force }
  if (Test-Path -LiteralPath $dataDir) { Remove-Item -LiteralPath $dataDir -Recurse -Force }
  $process = Start-Process -FilePath $installer -ArgumentList "/S /D=$installDir" -Wait -PassThru
  if ($process.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $installedExe -PathType Leaf)) {
    throw "Baseline 0.3.0 silent install failed (exit=$($process.ExitCode))."
  }
  $programs = @($installedExe) + @($runtimes | ForEach-Object { $_.FullName })
  for ($i = 0; $i -lt $programs.Count; $i++) {
    New-NetFirewallRule -Name "$prefix-$i" -DisplayName "$prefix-$i" -Direction Outbound -Program $programs[$i] -Action Block | Out-Null
  }
  $env:SORNIO_REVIEW_EXE = $installedExe
  $env:SORNIO_REVIEW_BRIDGE = $bridge
  $env:SORNIO_REVIEW_DEVICE_DIR = $dataDir
  . (Join-Path $PSScriptRoot 'lib/invoke-native-check.ps1')
  Invoke-NativeCheck 'targeted immutable 0.3.0 payment-register reproduction' @('--baseline', '--phase23-retail-only')
  $evidence.result = 'PASS'
} catch {
  $safeMessage = $_.Exception.Message -replace '%','%25' -replace "`r",'%0D' -replace "`n",'%0A'
  Write-Output "::error::PHASE23_TARGETED_RETAIL_FAILED: $safeMessage"
  throw
} finally {
  $evidence.finishedAtUtc = (Get-Date).ToUniversalTime().ToString('o')
  $evidence | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $OutputDir 'phase23-targeted-retail-run.json') -Encoding utf8
  $overlayRecord = Join-Path (Get-Location) 'baseline-src/phase23-readonly-audit-overlay.json'
  if (Test-Path -LiteralPath $overlayRecord -PathType Leaf) {
    Copy-Item -LiteralPath $overlayRecord -Destination $OutputDir -Force
  }
  $nativeDir = Join-Path (Get-Location) 'dist/native-review'
  if (Test-Path -LiteralPath $nativeDir) {
    Get-ChildItem -LiteralPath $nativeDir -File | Where-Object {
      $_.Name -like 'phase23-*' -or $_.Name -like 'windows-phase23-*' -or
      $_.Name -in @('native-diagnostic.json', 'windows-local-failure.png', 'windows-local-failure-labels.txt')
    } | Copy-Item -Destination $OutputDir -Force
  }
  Get-NetFirewallRule -Name "$prefix-*" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  Remove-Item Env:SORNIO_REVIEW_EXE -ErrorAction SilentlyContinue
  Remove-Item Env:SORNIO_REVIEW_BRIDGE -ErrorAction SilentlyContinue
  Remove-Item Env:SORNIO_REVIEW_DEVICE_DIR -ErrorAction SilentlyContinue
  Remove-Item Env:SORNIO_REVIEW_OWNER_PASSWORD -ErrorAction SilentlyContinue
}

# Regression test for the installer lifecycle's preflight diagnostics.
#
# Run 46148740752 failed in "Verify installed offline app, recovery and lifecycle
# preservation" without emitting any annotation, any lifecycle stage marker or any
# evidence file, because every guard runs before the lifecycle's first ::notice::
# and they all threw bare strings. From the check record alone the run was
# unclassifiable: no `::error::installer lifecycle failed:`, no
# `::error::check-native failed at`, no `::notice::installer lifecycle stage:
# install`, and a 519-byte evidence artifact against 1.69 MB on passing runs.
#
# These tests pin the property that made the difference: a preflight failure must
# name the guard that failed and record what it inspected, so the next failure is
# diagnosable from the artifact without raw logs.
#
#   pwsh -File apps/desktop/test-installer-preflight.ps1
#
# Exits nonzero on any failure. Needs no product install and no Windows.

$ErrorActionPreference = 'Stop'
$script:failures = 0
function Assert-True([bool] $condition, [string] $label) {
  if ($condition) {
    Write-Output "ok   $label"
  } else {
    Write-Output "FAIL $label"
    Write-Output "::error::installer-preflight FAILED: $label"
    $script:failures += 1
  }
}

$scriptPath = Join-Path $PSScriptRoot 'check-installer.ps1'
$source = Get-Content -LiteralPath $scriptPath -Raw

# 1. Structural: every throw that can fire during preflight is preceded by a
#    diagnostics call. The slice below covers the guard block, i.e. everything
#    before the lifecycle's first Write-Stage.
$guardBlock = $source.Substring(0, $source.IndexOf("Write-Stage 'install'", [StringComparison]::Ordinal))
$guardThrows = [regex]::Matches($guardBlock, '(?m)^\s*throw\s+')
Assert-True ($guardThrows.Count -ge 3) "guard block still contains its fail-closed throws (found $($guardThrows.Count))"
Assert-True ($guardBlock -match 'function Write-PreflightDiagnostics') 'preflight diagnostics helper is defined before the guards'
Assert-True (([regex]::Matches($guardBlock, 'Write-PreflightDiagnostics\s+[''"]')).Count -eq $guardThrows.Count) "every preflight throw is preceded by a diagnostics call (throws=$($guardThrows.Count), calls=$(([regex]::Matches($guardBlock, 'Write-PreflightDiagnostics\s+[''"]')).Count))"

# 2. The evidence directory must exist before the first guard can fail, otherwise
#    the always()-uploaded artifact has nothing to collect.
$mkdirIndex = $guardBlock.IndexOf('New-Item -ItemType Directory -Path $evidence', [StringComparison]::Ordinal)
$firstGuardIndex = $guardBlock.IndexOf('if ($env:GITHUB_ACTIONS', [StringComparison]::Ordinal)
Assert-True ($mkdirIndex -ge 0 -and $firstGuardIndex -ge 0 -and $mkdirIndex -lt $firstGuardIndex) 'evidence directory is created before the first guard runs'

# 3. The diagnostics record must carry the facts that would have classified the
#    failure, as data rather than prose.
foreach ($field in @('failedGuard', 'runnerEnvironment', 'runnerOs', 'installDirExists', 'dataDirExists', 'bundleDirExists', 'installerCount', 'bundleContents')) {
  Assert-True ($guardBlock -match [regex]::Escape("$field =")) "diagnostics record includes '$field'"
}

# 4. Behavioural: run the collected helper for real against a synthetic bundle
#    directory and check the JSON it writes. This exercises the actual code, not
#    a copy of it.
$work = Join-Path ([System.IO.Path]::GetTempPath()) ("sornio-preflight-test-" + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $work -Force
try {
  $bundle = Join-Path $work 'nsis'
  $null = New-Item -ItemType Directory -Path $bundle -Force
  # Two setup files: the failure mode "exactly one built installer" guards against.
  Set-Content -LiteralPath (Join-Path $bundle 'app-1.0.0_x64-setup.exe') -Value 'x' -NoNewline
  Set-Content -LiteralPath (Join-Path $bundle 'app-1.0.1_x64-setup.exe') -Value 'y' -NoNewline
  $evidenceDir = Join-Path $work 'evidence'
  $null = New-Item -ItemType Directory -Path $evidenceDir -Force

  # Extract just the helper so it can be called in isolation; the rest of the
  # script installs software and must not run here.
  $helper = [regex]::Match($source, '(?s)function Write-PreflightDiagnostics.*?\n\}').Value
  Assert-True ($helper.Length -gt 0) 'preflight diagnostics helper can be extracted'
  $driver = Join-Path $work 'driver.ps1'
  @"
`$ErrorActionPreference = 'Stop'
`$evidence = '$($evidenceDir -replace "\\", "\\")'
`$installDir = Join-Path '$($work -replace "\\", "\\")' 'absent-install'
`$dataDir = Join-Path '$($work -replace "\\", "\\")' 'absent-data'
`$bundleDir = '$($bundle -replace "\\", "\\")'
$helper
Write-PreflightDiagnostics 'exactly one built installer'
"@ | Set-Content -LiteralPath $driver

  $out = & pwsh -NoProfile -File $driver 2>&1 | Out-String
  $recordPath = Join-Path $evidenceDir 'installer-preflight.json'
  Assert-True (Test-Path $recordPath) 'a preflight failure writes installer-preflight.json'
  Assert-True ($out -match '::error::installer preflight failed: exactly one built installer') 'the failure annotation names the guard'
  if (Test-Path $recordPath) {
    $record = Get-Content -LiteralPath $recordPath -Raw | ConvertFrom-Json
    Assert-True ($record.failedGuard -eq 'exactly one built installer') "failedGuard is recorded (got '$($record.failedGuard)')"
    Assert-True ($record.installerCount -eq 2) "installerCount reflects reality (got '$($record.installerCount)')"
    Assert-True (@($record.bundleContents).Count -eq 2) "bundleContents lists what was inspected (got $(@($record.bundleContents).Count))"
    Assert-True ($record.bundleDirExists -eq $true) 'bundleDirExists is recorded'
    Assert-True ($record.installDirExists -eq $false) 'installDirExists is recorded'
    Assert-True ($null -ne $record.runnerOs) 'runnerOs is recorded even when absent'
  }
} finally {
  Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}

if ($script:failures -gt 0) {
  Write-Output "$script:failures installer preflight check(s) FAILED"
  exit 1
}
Write-Output 'all installer preflight diagnostics checks passed'
exit 0

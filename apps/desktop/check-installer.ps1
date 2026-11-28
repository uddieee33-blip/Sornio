# Ephemeral hosted-runner acceptance only. Never run against a shop profile.
$ErrorActionPreference = 'Stop'

# Every check below runs before the lifecycle's first ::notice:: marker, so a
# failure here used to surface only as "Process completed with exit code 1" with
# no annotation, no stage, and no evidence file -- which is what made run
# 46148740752 unclassifiable from the check record alone. The assertions are
# unchanged; each one now also reports which guard failed and dumps the state it
# inspected, so the next run diagnoses itself instead of needing raw logs.
$evidence = Join-Path (Get-Location) 'dist/native-review'
$installDir = Join-Path $env:LOCALAPPDATA 'SornioPilotAcceptance'
$dataDir = Join-Path $env:LOCALAPPDATA 'com.sornio.localreview'
$bundleDir = 'apps/desktop/src-tauri/target/release/bundle/nsis'

function Write-PreflightDiagnostics([string] $guard) {
  # Written as JSON rather than log lines so it survives in the always()-uploaded
  # artifact even when raw logs expire, which is the usual case by the time
  # anyone investigates.
  $listing = @()
  if (Test-Path $bundleDir) {
    $listing = @(Get-ChildItem -LiteralPath $bundleDir -ErrorAction SilentlyContinue |
      ForEach-Object { @{ name = $_.Name; bytes = $_.Length } })
  }
  @{
    failedGuard = $guard
    generatedAtUtc = (Get-Date).ToUniversalTime().ToString('o')
    commitSha = $env:GITHUB_SHA
    workflowRunId = $env:GITHUB_RUN_ID
    runnerEnvironment = $env:RUNNER_ENVIRONMENT
    runnerOs = $env:RUNNER_OS
    githubActions = $env:GITHUB_ACTIONS
    installDir = $installDir
    installDirExists = (Test-Path $installDir)
    dataDir = $dataDir
    dataDirExists = (Test-Path $dataDir)
    bundleDir = $bundleDir
    bundleDirExists = (Test-Path $bundleDir)
    installerCount = @($listing).Count
    bundleContents = $listing
  } | ConvertTo-Json -Depth 5 | Set-Content (Join-Path $evidence 'installer-preflight.json')
  Write-Output ("::error::installer preflight failed: $guard")
}

# The evidence directory is created first so a preflight failure still leaves
# the artifact upload something to collect.
New-Item -ItemType Directory -Path $evidence -Force | Out-Null

if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
  Write-PreflightDiagnostics 'ephemeral Windows runner required'
  throw 'Installer lifecycle acceptance requires an ephemeral GitHub-hosted Windows runner.'
}
if ((Test-Path $installDir) -or (Test-Path $dataDir)) {
  Write-PreflightDiagnostics 'fresh-runner precondition'
  throw 'Fresh-runner precondition failed. Existing installation/data will not be removed.'
}
$installers = @(Get-ChildItem "$bundleDir/*-setup.exe" -ErrorAction SilentlyContinue)
if ($installers.Count -ne 1) {
  Write-PreflightDiagnostics 'exactly one built installer'
  throw 'Expected exactly one built installer.'
}
$installer = $installers[0].FullName
$signature = Get-AuthenticodeSignature -LiteralPath $installer
@{
  artifactSha256 = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash
  signatureStatus = $signature.Status.ToString()
  lifecycle = 'same-version-reinstall-not-upgrade'
  execution = 'started-not-passed'
} | ConvertTo-Json | Set-Content (Join-Path $evidence 'installer-artifact.json')

function Install-Review {
  # NSIS /D must be last. It consumes the remaining directory text.
  $process = Start-Process -FilePath $installer -ArgumentList "/S /D=$installDir" -Wait -PassThru
  if ($process.ExitCode -ne 0) { throw 'Silent installer returned failure.' }
  $main = Join-Path $installDir 'sornio-desktop.exe'
  if (-not (Test-Path $main)) { throw 'Installed executable was not found at the expected path.' }
  return $main
}
function Uninstall-Review {
  $uninstallers = @(Get-ChildItem -LiteralPath $installDir -Filter '*uninstall*.exe' -File)
  if ($uninstallers.Count -ne 1) { throw 'Expected exactly one installed uninstaller.' }
  $process = Start-Process -FilePath $uninstallers[0].FullName -ArgumentList '/S' -Wait -PassThru
  if ($process.ExitCode -ne 0) { throw 'Silent uninstaller returned failure.' }
  if (Test-Path (Join-Path $installDir 'sornio-desktop.exe')) { throw 'Uninstaller retained the application executable.' }
}
# Machine-readable provenance for the three distinct byte streams: the NSIS
# installer executable, the installed application executable, and (reported by
# GitHub, not recomputed here) the Actions artifact archive. Uploading this
# manifest with the installer artifact closes the "hash the actual bytes"
# gap on the runner that built and installed them.
function Write-InstallerManifest {
  param([string]$InstalledExe)
  $installerItem = Get-Item -LiteralPath $installer
  $exeItem = Get-Item -LiteralPath $InstalledExe
  @{
    generatedAtUtc = (Get-Date).ToUniversalTime().ToString('o')
    commitSha = $env:GITHUB_SHA
    workflowName = $env:GITHUB_WORKFLOW
    workflowRunId = $env:GITHUB_RUN_ID
    runnerOs = $env:RUNNER_OS
    installerFile = $installerItem.Name
    installerBytes = $installerItem.Length
    installerSha256 = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant()
    installedExePath = $InstalledExe
    installedExeBytes = $exeItem.Length
    installedExeSha256 = (Get-FileHash -LiteralPath $InstalledExe -Algorithm SHA256).Hash.ToLowerInvariant()
    note = 'installerSha256 and installedExeSha256 hash different files; the GitHub artifact archive digest is reported by the Actions API and is not interchangeable with either.'
  } | ConvertTo-Json | Set-Content (Join-Path $evidence 'installer-manifest.json')
}
function Check-Exit([string] $stage) {
  if ($LASTEXITCODE -ne 0) { throw "Native acceptance failed: $stage" }
}
# Dot-source the stage runner (Write-Stage + Invoke-NativeCheck) so the
# argument-forwarding regression test
# (test-invoke-native-check.ps1) exercises the exact production function.
. (Join-Path $PSScriptRoot 'lib/invoke-native-check.ps1')

Write-Stage 'install'
$app = Install-Review
$env:SORNIO_REVIEW_EXE = $app
$prefix = 'Sornio-installer-review-' + [guid]::NewGuid().ToString()
$runtimes = @(Get-ChildItem "${env:ProgramFiles(x86)}\Microsoft\EdgeWebView\Application\*\msedgewebview2.exe" -ErrorAction SilentlyContinue)
if ($runtimes.Count -eq 0) { throw 'Could not locate WebView2 to enforce offline operation.' }
$programs = @($app) + @($runtimes | ForEach-Object { $_.FullName })
try {
  for ($index = 0; $index -lt $programs.Count; $index++) {
    New-NetFirewallRule -Name "$prefix-$index" -DisplayName "$prefix-$index" -Direction Outbound -Program $programs[$index] -Action Block | Out-Null
  }
  Invoke-NativeCheck 'installed offline fixture' @()
  $manifest = Join-Path $evidence 'installer-data-sha256.json'
  Write-Stage 'snapshot stopped application data'
  python apps/desktop/check-install-data.py snapshot $dataDir $manifest
  Check-Exit 'snapshot stopped application data'
  Write-Stage 'uninstall and data preservation'
  Uninstall-Review
  python apps/desktop/check-install-data.py verify $dataDir $manifest
  Check-Exit 'uninstallation data preservation'
  Write-Stage 'same-version reinstall'
  $reinstalled = Install-Review
  Write-InstallerManifest $reinstalled
  python apps/desktop/check-install-data.py verify $dataDir $manifest
  Check-Exit 'same-version reinstall data preservation'
  Invoke-NativeCheck 'reinstalled offline reopen with original credentials' @('--verify-preserved')
  # Reopening legitimately changes SQLite files; preserve the new stopped state.
  python apps/desktop/check-install-data.py snapshot $dataDir $manifest
  Check-Exit 'post-reopen snapshot'
  Write-Stage 'final uninstall'
  Uninstall-Review
  python apps/desktop/check-install-data.py verify $dataDir $manifest
  Check-Exit 'final uninstallation data preservation'
  @{
    installedOfflineFixture = 'passed'
    stoppedDataPreservedAcrossUninstall = 'passed'
    sameVersionReinstallAndVaultReopen = 'passed'
    finalUninstallPreservesData = 'passed'
    actualVersionUpgrade = 'untested'
    runtimeAbsentOfflineInstall = 'untested'
    physicalPrinterScannerPowerLoss = 'untested'
  } | ConvertTo-Json | Set-Content (Join-Path $evidence 'installer-lifecycle-result.json')
  # Mark this review completed only after all native, uninstall and reinstall checks finish.
  # Any earlier exception leaves installer-artifact.json at started-not-passed.
  $artifactPath = Join-Path $evidence 'installer-artifact.json'
  $artifactRecord = Get-Content -LiteralPath $artifactPath -Raw | ConvertFrom-Json
  $artifactRecord.execution = 'passed'
  $artifactRecord | ConvertTo-Json | Set-Content -LiteralPath $artifactPath
} catch {
  $msg = $_.Exception.Message -replace '%','%25' -replace "`r",'%0D' -replace "`n",'%0A'
  Write-Output ("::error::installer lifecycle failed: $msg")
  throw
} finally {
  Get-NetFirewallRule -Name "$prefix-*" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  Remove-Item Env:SORNIO_REVIEW_EXE -ErrorAction SilentlyContinue
}

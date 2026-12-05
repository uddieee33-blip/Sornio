param([Parameter(Mandatory)][string] $Artifact, [Parameter(Mandatory)][string] $Bridge)

$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
  throw 'Installed GST acceptance requires a fresh GitHub-hosted Windows runner.'
}

# Initialize the evidence directory BEFORE any installer verification begins, so a
# failure at any later stage still leaves a structured record to upload. A
# successful diagnostic upload never converts a failed acceptance into a pass.
$evidence = Join-Path (Get-Location) 'dist/native-review'
New-Item -ItemType Directory -Force -Path $evidence | Out-Null
$identityPath = Join-Path $evidence 'gst-install-identity.json'

$record = [ordered]@{
  schema                 = 'sornio-gst-install-verification/v2'
  result                 = 'FAIL'
  failureStage           = 'precondition'
  sourceSha              = $env:SORNIO_ACCEPTANCE_SOURCE_SHA
  mergeCommitSha         = $env:GITHUB_SHA
  installerFile          = $null
  installerSha256        = $null
  downloadedInstallerSha256 = $null
  packagedExeSha256      = $null
  installedExeSha256     = $null
  looseBuildExeSha256    = $null
  packagedMatchesLoose   = $null
  installedMatchesPackaged = $false
  installerVersion       = $null
  signingState           = $null
  stages                 = @()
  startedAtUtc           = (Get-Date).ToUniversalTime().ToString('o')
  finishedAtUtc          = $null
}
function Save-IdentityRecord {
  $record.finishedAtUtc = (Get-Date).ToUniversalTime().ToString('o')
  $record | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $identityPath -Encoding utf8
}
function Add-Stage {
  param([string] $Name, [string] $Status, [int] $ExitCode = 0)
  $record.stages += , ([ordered]@{ name = $Name; status = $Status; exitCode = $ExitCode })
}

$installDir = Join-Path $env:LOCALAPPDATA 'SornioGstAcceptance'
$dataDir = Join-Path $env:LOCALAPPDATA 'com.sornio.localreview'
$app = $null
try {
  if ((Test-Path $installDir) -or (Test-Path $dataDir)) {
    throw 'Fresh-runner precondition failed. Existing installation and data will be preserved.'
  }
  Add-Stage 'precondition' 'passed'
  $record.failureStage = 'locate-artifacts'

  $installers = @(Get-ChildItem -Path $Artifact -Filter '*-setup.exe' -File -Recurse)
  $manifests = @(Get-ChildItem -Path $Artifact -Filter 'gst-installer-manifest.json' -File -Recurse)
  if ($installers.Count -ne 1 -or $manifests.Count -ne 1) {
    throw 'Expected one installer and its originating install manifest.'
  }
  $installer = $installers[0].FullName
  $manifestPath = $manifests[0].FullName
  $manifest = Get-Content -Raw $manifestPath | ConvertFrom-Json
  $record.installerFile = $installers[0].Name
  $record.installerSha256 = $manifest.installerSha256
  $record.packagedExeSha256 = $manifest.packagedExeSha256
  $record.looseBuildExeSha256 = $manifest.looseBuildExeSha256
  $record.packagedMatchesLoose = $manifest.packagedMatchesLoose
  $versionInfo = (Get-Item -LiteralPath $installer).VersionInfo
  $record.installerVersion = $versionInfo.ProductVersion
  $record.signingState = (Get-AuthenticodeSignature -LiteralPath $installer).Status.ToString()
  Add-Stage 'locate-artifacts' 'passed'
  $record.failureStage = 'installer-identity'

  # The downloaded installer must match the manifest's source SHA and checksum.
  $record.downloadedInstallerSha256 = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($manifest.commitSha -cne $env:SORNIO_ACCEPTANCE_SOURCE_SHA -or
      $manifest.installerSha256 -ine $record.downloadedInstallerSha256) {
    throw 'Downloaded installer does not match the requested source and checksum.'
  }
  if (-not $manifest.packagedExeSha256) {
    throw 'Installer manifest is missing the packaged executable identity (packagedExeSha256).'
  }
  Add-Stage 'installer-identity' 'passed'
  $record.failureStage = 'install'

  $process = Start-Process -FilePath $installer -ArgumentList "/S /D=$installDir" -Wait -PassThru
  if ($process.ExitCode -ne 0) { throw "NSIS returned $($process.ExitCode)." }
  Add-Stage 'install' 'passed' $process.ExitCode
  $record.failureStage = 'installed-identity'

  $app = Join-Path $installDir 'sornio-desktop.exe'
  if (-not (Test-Path -LiteralPath $app -PathType Leaf)) { throw 'Installed executable was not found.' }
  $record.installedExeSha256 = (Get-FileHash -LiteralPath $app -Algorithm SHA256).Hash.ToLowerInvariant()
  # The installed executable must equal the GENUINE packaged payload identity that
  # the build runner extracted from this exact installer — never the loose build
  # hash, and never a hash recomputed from this same installed file. SHA-256 only;
  # a version-string match is not accepted. The guard fails closed on any mismatch.
  $record.installedMatchesPackaged = ($record.installedExeSha256 -ieq $record.packagedExeSha256)
  if (-not $record.installedMatchesPackaged) {
    throw 'Installed executable checksum differs from the packaged installer payload.'
  }
  Add-Stage 'installed-identity' 'passed'
  $record.failureStage = 'gst-scenario'

  $env:SORNIO_REVIEW_EXE = $app
  . (Join-Path $PSScriptRoot 'lib/invoke-native-check.ps1')
  try {
    Invoke-NativeCheck 'installed nonzero GST fixture' @('--gst')
    Add-Stage 'gst-scenario' 'passed'
    $record.failureStage = 'gst-audit'
    python apps/desktop/check-gst-store.py --bridge $Bridge --device-dir $dataDir --installer $installer --manifest $manifestPath --evidence dist/native-review
    if ($LASTEXITCODE -ne 0) { throw 'Persisted GST audit failed.' }
    Add-Stage 'gst-audit' 'passed'
  } finally {
    Remove-Item Env:SORNIO_REVIEW_EXE -ErrorAction SilentlyContinue
  }
  $record.failureStage = $null
  $record.result = 'PASS'
} catch {
  $record.result = 'FAIL'
  $record.stages += , ([ordered]@{ name = $record.failureStage; status = 'failed'; exitCode = 1 })
  $record.failureMessage = "$($_.Exception.Message)"
  Save-IdentityRecord
  throw
} finally {
  Save-IdentityRecord
}

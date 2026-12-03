param([Parameter(Mandatory)][string] $Artifact, [Parameter(Mandatory)][string] $Bridge)

$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
  throw 'Installed GST acceptance requires a fresh GitHub-hosted Windows runner.'
}
$installDir = Join-Path $env:LOCALAPPDATA 'SornioGstAcceptance'
$dataDir = Join-Path $env:LOCALAPPDATA 'com.sornio.localreview'
if ((Test-Path $installDir) -or (Test-Path $dataDir)) {
  throw 'Fresh-runner precondition failed. Existing installation and data will be preserved.'
}
$installers = @(Get-ChildItem -Path $Artifact -Filter '*-setup.exe' -File -Recurse)
$manifests = @(Get-ChildItem -Path $Artifact -Filter 'gst-installer-manifest.json' -File -Recurse)
if ($installers.Count -ne 1 -or $manifests.Count -ne 1) {
  throw 'Expected one installer and its originating install manifest.'
}
$installer = $installers[0].FullName
$manifestPath = $manifests[0].FullName
$manifest = Get-Content -Raw $manifestPath | ConvertFrom-Json
if ($manifest.commitSha -cne $env:SORNIO_ACCEPTANCE_SOURCE_SHA -or
    $manifest.installerSha256 -ine (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash) {
  throw 'Downloaded installer does not match the requested source and checksum.'
}
$process = Start-Process -FilePath $installer -ArgumentList "/S /D=$installDir" -Wait -PassThru
if ($process.ExitCode -ne 0) { throw "NSIS returned $($process.ExitCode)." }
$app = Join-Path $installDir 'sornio-desktop.exe'
if ($manifest.installedExeSha256 -ine (Get-FileHash -LiteralPath $app -Algorithm SHA256).Hash) {
  throw 'Installed executable checksum differs from the bundled build.'
}
$env:SORNIO_REVIEW_EXE = $app
. (Join-Path $PSScriptRoot 'lib/invoke-native-check.ps1')
try {
  Invoke-NativeCheck 'installed nonzero GST fixture' @('--gst')
  python apps/desktop/check-gst-store.py --bridge $Bridge --device-dir $dataDir --installer $installer --manifest $manifestPath --evidence dist/native-review
  if ($LASTEXITCODE -ne 0) { throw 'Persisted GST audit failed.' }
} finally {
  Remove-Item Env:SORNIO_REVIEW_EXE -ErrorAction SilentlyContinue
}

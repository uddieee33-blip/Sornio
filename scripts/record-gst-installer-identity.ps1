<#
.SYNOPSIS
  Record a trustworthy executable identity chain for the isolated installed-GST
  job, derived from the GENUINE NSIS installer payload at packaging time.

.DESCRIPTION
  The previous manifest hashed the loose build output
  (apps/desktop/src-tauri/target/release/sornio-desktop.exe) and the isolated GST
  job compared the installed executable against that loose hash. Job 144286892802
  proved those can differ ("Installed executable checksum differs from the bundled
  build"), so the actual installed GST scenario never ran.

  This script establishes the expected installed identity from the genuine
  installer payload itself: it extracts the main executable from the generated
  NSIS installer with 7-Zip on the trusted build runner and hashes those bytes.
  That packaged hash — not the loose build hash, and never the untrusted installed
  file — is what the GST job must match. The loose build hash is retained only as a
  diagnostic, together with whether the two agree, so the packaging transformation
  (if any) is observable in the evidence.

  Fail-closed: if the payload cannot be extracted to exactly one valid PE main
  executable, this script throws. It never falls back to the loose hash silently,
  never replaces SHA-256 with a version string, and never reads the installed file.

  No credential, workspace data or private content is read or written.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string] $InstallerPath,
  [Parameter(Mandatory = $true)][string] $LooseExePath,
  [Parameter(Mandatory = $true)][string] $OutputManifestPath,
  [Parameter(Mandatory = $true)][string] $SourceSha,
  [string] $MergeSha = '',
  [string] $MainExeName = 'sornio-desktop.exe'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Resolve-SevenZip {
  $candidates = @(
    (Join-Path $env:ProgramFiles '7-Zip\7z.exe'),
    (${env:ProgramFiles(x86)} + '\7-Zip\7z.exe'),
    '7z.exe'
  )
  foreach ($candidate in $candidates) {
    if ($candidate -and (Get-Command $candidate -ErrorAction SilentlyContinue)) {
      return (Get-Command $candidate).Source
    }
    if ($candidate -and (Test-Path -LiteralPath $candidate -PathType Leaf)) {
      return $candidate
    }
  }
  throw '7-Zip is required to read the genuine NSIS payload but was not found.'
}

function Test-PortableExecutable {
  param([string] $Path)
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $false }
  $stream = [System.IO.File]::OpenRead($Path)
  try {
    if ($stream.Length -lt 64) { return $false }
    $mz = New-Object byte[] 2
    [void]$stream.Read($mz, 0, 2)
    return ($mz[0] -eq 0x4D -and $mz[1] -eq 0x5A)  # "MZ"
  } finally { $stream.Dispose() }
}

$installer = (Resolve-Path -LiteralPath $InstallerPath).Path
$loose = (Resolve-Path -LiteralPath $LooseExePath).Path
$sevenZip = Resolve-SevenZip

# Extract the genuine installer payload into a throwaway staging directory. This
# reads the installer bytes only; it does not install, launch or touch any
# workspace, registry run key or device profile.
$stage = Join-Path ([System.IO.Path]::GetTempPath()) ('sornio-gst-payload-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $stage | Out-Null
try {
  & $sevenZip x -y ("-o" + $stage) $installer | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "7-Zip could not extract the NSIS payload (exit $LASTEXITCODE)." }

  $packaged = @(Get-ChildItem -LiteralPath $stage -Filter $MainExeName -File -Recurse)
  if ($packaged.Count -ne 1) {
    throw "Expected exactly one packaged $MainExeName in the NSIS payload, found $($packaged.Count)."
  }
  if (-not (Test-PortableExecutable -Path $packaged[0].FullName)) {
    throw "The packaged $MainExeName extracted from the NSIS payload is not a valid PE executable."
  }

  $packagedHash = (Get-FileHash -LiteralPath $packaged[0].FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  $packagedBytes = $packaged[0].Length
  $looseHash = (Get-FileHash -LiteralPath $loose -Algorithm SHA256).Hash.ToLowerInvariant()
  $installerHash = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant()
  $installerItem = Get-Item -LiteralPath $installer

  # The expected installed identity is the genuine packaged payload hash. The
  # loose build hash is diagnostic only; whether they agree reveals the packaging
  # transformation that the previous loose-hash guard could not see.
  $manifest = [ordered]@{
    schema                  = 'sornio-gst-installer-identity/v2'
    commitSha               = $SourceSha
    mergeCommitSha          = $MergeSha
    installerFile           = $installerItem.Name
    installerBytes          = $installerItem.Length
    installerSha256         = $installerHash
    mainExeName             = $MainExeName
    packagedExeBytes        = $packagedBytes
    packagedExeSha256       = $packagedHash
    looseBuildExeSha256     = $looseHash
    packagedMatchesLoose    = ($packagedHash -eq $looseHash)
    expectedIdentitySource  = 'nsis-payload-extracted-at-packaging-time'
    identityMethod          = 'sha256'
  }
  $parent = Split-Path -Parent $OutputManifestPath
  if ($parent) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
  $manifest | ConvertTo-Json | Set-Content -LiteralPath $OutputManifestPath -Encoding utf8
  Write-Output ("Packaged {0} SHA-256 {1} ({2} bytes); loose build SHA-256 {3}; packagedMatchesLoose={4}" -f `
    $MainExeName, $packagedHash, $packagedBytes, $looseHash, $manifest.packagedMatchesLoose)
} finally {
  Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
}

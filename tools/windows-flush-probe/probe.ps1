# TEMPORARY Stage 1B diagnostic probe (H2.2 compatibility verification).
# NOT linked into the product, NOT a permanent test. Removed after evidence
# capture (cleanup commit recorded in the compatibility report).
# Prints one ::warning:: annotation line per probe case; no absolute paths,
# no secrets, no environment dump.
$ErrorActionPreference = 'Stop'

$pinvoke = @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class FlushProbe {
    public const uint FILE_LIST_DIRECTORY   = 0x00000001;
    public const uint FILE_GENERIC_WRITE    = 0x00120116;
    public const uint FILE_WRITE_ATTRIBUTES = 0x00000100;
    public const uint GENERIC_WRITE         = 0x40000000;
    public const uint FILE_SHARE_READ       = 0x00000001;
    public const uint FILE_SHARE_WRITE      = 0x00000002;
    public const uint FILE_SHARE_DELETE     = 0x00000004;
    public const uint OPEN_EXISTING         = 3;
    public const uint FILE_FLAG_BACKUP_SEMANTICS = 0x02000000;
    public static readonly IntPtr INVALID_HANDLE_VALUE = new IntPtr(-1);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode, ExactSpelling = true)]
    public static extern IntPtr CreateFileW(string lpFileName, uint dwDesiredAccess, uint dwShareMode,
        IntPtr lpSecurityAttributes, uint dwCreationDisposition, uint dwFlagsAndAttributes, IntPtr hTemplateFile);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool FlushFileBuffers(IntPtr hFile);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool CloseHandle(IntPtr hObject);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode, ExactSpelling = true)]
    public static extern bool GetVolumeInformationW(string lpRootPathName, StringBuilder lpVolumeNameBuffer,
        uint nVolumeNameSize, out uint lpVolumeSerialNumber, out uint lpMaximumComponentLength,
        out uint lpFileSystemFlags, StringBuilder lpFileSystemNameBuffer, uint nFileSystemNameSize);
}
'@
Add-Type -TypeDefinition $pinvoke

function Emit([string]$msg) {
    [Console]::Error.WriteLine("::warning::sornio-flush-probe $msg")
}

$tempRoot = [IO.Path]::GetTempPath()
$existingDir = $tempRoot.TrimEnd('\')
$newDir = Join-Path $tempRoot ("sornio-probe-" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
$null = New-Item -ItemType Directory -Path $newDir

# --- Environment identity (no paths) ---
$fsName = $null
try {
    $volName = New-Object System.Text.StringBuilder 64
    $fsBuf = New-Object System.Text.StringBuilder 64
    $serial = 0; $maxComp = 0; $fsFlags = 0
    $ok = [FlushProbe]::GetVolumeInformationW([IO.Path]::GetPathRoot($tempRoot), $volName, 64, [ref]$serial, [ref]$maxComp, [ref]$fsFlags, $fsBuf, 64)
    if ($ok) { $fsName = $fsBuf.ToString() } else { $fsName = "unavailable(err=$([Runtime.InteropServices.Marshal]::GetLastWin32Error()))" }
} catch { $fsName = "query-failed" }
$osVer = [Environment]::OSVersion.VersionString
$arch = $env:PROCESSOR_ARCHITECTURE
$imageOs = $env:ImageOS
$runnerOs = $env:RUNNER_OS
$runnerArch = $env:RUNNER_ARCH
Emit("env runner_os=$runnerOs runner_arch=$runnerArch image_os=$imageOs arch=$arch os=$osVer filesystem=$fsName")

function Probe-Case([string]$label, [string]$path, [string]$maskName, [uint32]$mask) {
    $h = [FlushProbe]::CreateFileW($path, $mask,
        [FlushProbe]::FILE_SHARE_READ -bor [FlushProbe]::FILE_SHARE_WRITE -bor [FlushProbe]::FILE_SHARE_DELETE,
        [IntPtr]::Zero, [FlushProbe]::OPEN_EXISTING, [FlushProbe]::FILE_FLAG_BACKUP_SEMANTICS, [IntPtr]::Zero)
    if ($h -eq [FlushProbe]::INVALID_HANDLE_VALUE) {
        $e = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
        Emit("case=$label mask=$maskName open=invalid err=$e flush=not-attempted close=not-attempted")
        return
    }
    $flushOk = [FlushProbe]::FlushFileBuffers($h)
    $flushErr = 0
    if (-not $flushOk) { $flushErr = [Runtime.InteropServices.Marshal]::GetLastWin32Error() }
    $closeOk = [FlushProbe]::CloseHandle($h)
    $closeErr = 0
    if (-not $closeOk) { $closeErr = [Runtime.InteropServices.Marshal]::GetLastWin32Error() }
    if ($flushOk) { $flush = "ok" } else { $flush = "fail" }
    if ($closeOk) { $close = "ok" } else { $close = "fail" }
    Emit("case=$label mask=$maskName open=ok flush=$flush flush_err=$flushErr close=$close close_err=$closeErr")
}

$masks = @(
    @{ name = 'FILE_LIST_DIRECTORY';   value = [FlushProbe]::FILE_LIST_DIRECTORY },
    @{ name = 'GENERIC_WRITE';         value = [FlushProbe]::GENERIC_WRITE },
    @{ name = 'FILE_GENERIC_WRITE';    value = [FlushProbe]::FILE_GENERIC_WRITE },
    @{ name = 'FILE_WRITE_ATTRIBUTES'; value = [FlushProbe]::FILE_WRITE_ATTRIBUTES }
)
foreach ($m in $masks) { Probe-Case 'existing' $existingDir $m.name $m.value }
foreach ($m in $masks) { Probe-Case 'new'      $newDir      $m.name $m.value }

try { Remove-Item -Recurse -Force $newDir } catch { }

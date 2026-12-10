param([Parameter(Mandatory)][string]$Executable)

$ErrorActionPreference = 'Stop'
$exe = Get-Item -LiteralPath $Executable
if ($exe.Extension -ne '.exe' -or $exe.VersionInfo.ProductName -ne 'dsh desktop') {
    throw 'Expected the dsh desktop executable.'
}
$windows = Join-Path $PSScriptRoot '../src-tauri/windows'
[xml]$manifest = Get-Content -LiteralPath (Join-Path $windows 'AppxManifest.xml') -Raw
$manifest.Package.Applications.Application.Executable = $exe.Name
# Keep registered metadata in a permanent location. Each executable gets its
# own directory so a failed relocation leaves the old registration intact.
$sha = [Security.Cryptography.SHA256]::Create()
try {
    $digest = $sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($exe.FullName.ToUpperInvariant()))
} finally { $sha.Dispose() }
$key = [BitConverter]::ToString($digest).Replace('-', '')
$dir = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA "dsh-desktop-identity/$key"))
[void][IO.Directory]::CreateDirectory($dir)
$path = Join-Path $dir 'AppxManifest.xml'
$manifest.Save($path)
$logo = Join-Path $PSScriptRoot '../src-tauri/icons/128x128.png'
# Windows resolves the task manager tile relative to the external install
# directory, while package registration validates the copy beside the manifest.
$externalLogo = Join-Path $exe.DirectoryName 'logo.png'
if ([IO.File]::Exists($externalLogo)) {
    if ((Get-FileHash -LiteralPath $externalLogo).Hash -ne (Get-FileHash -LiteralPath $logo).Hash) {
        throw "An unrelated file occupies the package logo path: $externalLogo"
    }
} else {
    [IO.File]::Copy((Resolve-Path -LiteralPath $logo).Path, $externalLogo, $false)
}
Copy-Item -LiteralPath $logo -Destination (Join-Path $dir 'logo.png') -Force
Add-AppxPackage -Register $path -ExternalLocation $exe.DirectoryName -ErrorAction Stop
$package = Get-AppxPackage -Name $manifest.Package.Identity.Name
if (!$package -or $package.InstallLocation -ne $dir -or $package.Status -ne 'Ok') {
    throw 'Windows did not confirm the expected application identity.'
}
Write-Output "Registered $($exe.FullName) as $($package.PackageFamilyName)!Desktop"

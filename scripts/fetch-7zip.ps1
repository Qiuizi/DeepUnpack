<#
.SYNOPSIS
  Download the official 7-Zip (Windows x64) and extract 7z.exe / 7z.dll / License.txt
  into src-tauri/resources/7zip/ so DeepUnpack ships with a built-in engine.

.DESCRIPTION
  Source: https://www.7-zip.org/ (official site only).
  1. Reads download.html to find the latest "7zXXYY-x64.exe" (or uses -Version).
  2. Downloads the official standalone 7zr.exe and the x64 installer
     (www.7-zip.org/a/, falling back to the official GitHub release github.com/ip7z/7zip).
  3. Uses 7zr.exe to unpack the installer (it is a 7z SFX) - no admin, nothing installed.

.EXAMPLE
  ./scripts/fetch-7zip.ps1               # latest stable
  ./scripts/fetch-7zip.ps1 -Version 2606 # pin 26.06
  ./scripts/fetch-7zip.ps1 -Force        # re-download even if present
#>
[CmdletBinding()]
param(
  [string]$Version = "",
  [string]$Dest = "",
  [switch]$Force
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$root = Split-Path -Parent $PSScriptRoot
if (-not $Dest) { $Dest = Join-Path $root "src-tauri\resources\7zip" }
$base = "https://www.7-zip.org"

if (-not $Version) {
  Write-Host "Resolving latest 7-Zip version from $base/download.html ..."
  $html = (Invoke-WebRequest "$base/download.html" -UseBasicParsing).Content
  # Newer releases are linked to the official GitHub mirror (github.com/ip7z/7zip), older ones to /a/
  $found = [regex]::Matches($html, '7z(\d{4})-x64\.exe') | ForEach-Object { [int]$_.Groups[1].Value } | Sort-Object -Unique -Descending
  if (-not $found) { throw "Could not find a 7z*-x64.exe link on $base/download.html" }
  $Version = "{0:D4}" -f $found[0]
}
$pretty = "{0}.{1}" -f $Version.Substring(0, 2), $Version.Substring(2)

$verFile = Join-Path $Dest "VERSION"
if (-not $Force -and (Test-Path (Join-Path $Dest "7z.exe")) -and (Test-Path (Join-Path $Dest "7z.dll")) -and (Test-Path $verFile) -and ((Get-Content $verFile -Raw -Encoding ascii).Trim() -eq $Version)) {
  Write-Host "7-Zip $pretty already present in $Dest (use -Force to refresh)."
  exit 0
}

$tmp = Join-Path ([IO.Path]::GetTempPath()) ("deepunpack-7zip-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
try {
  $sfx = Join-Path $tmp "7z$Version-x64.exe"
  $zr = Join-Path $tmp "7zr.exe"
  Write-Host "Downloading $base/a/7zr.exe"
  Invoke-WebRequest "$base/a/7zr.exe" -OutFile $zr -UseBasicParsing
  $urls = @("$base/a/7z$Version-x64.exe", "https://github.com/ip7z/7zip/releases/download/$pretty/7z$Version-x64.exe")
  $ok = $false
  foreach ($u in $urls) {
    try {
      Write-Host "Downloading $u"
      Invoke-WebRequest $u -OutFile $sfx -UseBasicParsing
      $ok = $true; break
    } catch { Write-Warning "  failed: $($_.Exception.Message)" }
  }
  if (-not $ok) { throw "Could not download 7-Zip $pretty x64 from the official sources" }

  # Official 7-Zip binaries are not Authenticode-signed; we rely on HTTPS + official hosts and
  # print SHA-256 so the build log records exactly what was bundled.
  foreach ($f in @($zr, $sfx)) {
    Write-Host ("  sha256 {0}  {1}" -f (Get-FileHash $f -Algorithm SHA256).Hash.ToLower(), (Split-Path $f -Leaf))
  }

  $out = Join-Path $tmp "x"
  & $zr x $sfx "-o$out" -y "7z.exe" "7z.dll" "License.txt" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "7zr.exe failed to unpack the installer (exit $LASTEXITCODE)" }
  foreach ($n in @("7z.exe", "7z.dll", "License.txt")) {
    if (-not (Test-Path (Join-Path $out $n))) { throw "$n not found inside 7z$Version-x64.exe" }
  }

  New-Item -ItemType Directory -Force -Path $Dest | Out-Null
  foreach ($n in @("7z.exe", "7z.dll", "License.txt")) { Copy-Item (Join-Path $out $n) (Join-Path $Dest $n) -Force }
  Set-Content -Path $verFile -Value $Version -NoNewline -Encoding ascii

  $banner = (& (Join-Path $Dest "7z.exe") i | Select-Object -First 3 | Where-Object { $_.Trim() }) -join " "
  Write-Host "OK: $banner"
  Write-Host "Installed 7-Zip $pretty -> $Dest"
}
finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}

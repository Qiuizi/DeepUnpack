<#
.SYNOPSIS
  Write latest.json for tauri-plugin-updater (static JSON on GitHub Releases).
  Needs the installer signature produced by `pnpm tauri build` with
  createUpdaterArtifacts enabled and TAURI_SIGNING_PRIVATE_KEY set.
  If no .sig exists (unsigned local build) it does nothing - the app then
  falls back to the GitHub Releases API for update checks.
#>
[CmdletBinding()]
param([string]$OutDir = "", [string]$Notes = "")

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
if (-not $OutDir) { $OutDir = Join-Path $root "release-assets" }
$ver = (Get-Content (Join-Path $root "src-tauri\tauri.conf.json") -Raw -Encoding UTF8 | ConvertFrom-Json).version
$name = "DeepUnpack_${ver}_x64-setup.exe"
$sig = Join-Path $root "src-tauri\target\release\bundle\nsis\$name.sig"
if (-not (Test-Path $sig)) {
  Write-Warning "No updater signature ($sig); skipping latest.json"
  return
}
if (-not $Notes) { $Notes = "DeepUnpack v$ver - https://github.com/Qiuizi/DeepUnpack/releases/tag/v$ver" }
$manifest = [ordered]@{
  version   = $ver
  notes     = $Notes
  pub_date  = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  platforms = [ordered]@{
    "windows-x86_64" = [ordered]@{
      signature = (Get-Content $sig -Raw).Trim()
      url       = "https://github.com/Qiuizi/DeepUnpack/releases/download/v$ver/$name"
    }
  }
}
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$out = Join-Path $OutDir "latest.json"
[IO.File]::WriteAllText($out, ($manifest | ConvertTo-Json -Depth 5))
Write-Host "latest.json -> $out"

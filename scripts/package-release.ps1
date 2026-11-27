<#
.SYNOPSIS
  Collect release assets after `pnpm tauri build`:
    DeepUnpack_<ver>_x64-setup.exe   (NSIS installer with built-in 7-Zip)
    DeepUnpack_<ver>_x64_portable.zip (deep-unpack.exe + resources/7zip + README.txt)
    SHA256SUMS.txt
  Staging happens in %TEMP%, nothing is left in the repository.
#>
[CmdletBinding()]
param([string]$OutDir = "")

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
if (-not $OutDir) { $OutDir = Join-Path $root "release-assets" }
$ver = (Get-Content (Join-Path $root "src-tauri\tauri.conf.json") -Raw -Encoding UTF8 | ConvertFrom-Json).version
$rel = Join-Path $root "src-tauri\target\release"
$exe = Join-Path $rel "deep-unpack.exe"
$setup = Join-Path $rel "bundle\nsis\DeepUnpack_${ver}_x64-setup.exe"
$sz = Join-Path $root "src-tauri\resources\7zip"

foreach ($p in @($exe, $setup, (Join-Path $sz "7z.exe"), (Join-Path $sz "7z.dll"))) {
  if (-not (Test-Path $p)) { throw "Missing $p - run scripts/fetch-7zip.ps1 and pnpm tauri build first" }
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
Get-ChildItem $OutDir -File | Remove-Item -Force

$stage = Join-Path ([IO.Path]::GetTempPath()) ("deepunpack-portable-" + [guid]::NewGuid().ToString("N"))
$app = Join-Path $stage "DeepUnpack"
try {
  New-Item -ItemType Directory -Force -Path (Join-Path $app "resources\7zip") | Out-Null
  Copy-Item $exe $app
  foreach ($n in @("7z.exe", "7z.dll", "License.txt")) { Copy-Item (Join-Path $sz $n) (Join-Path $app "resources\7zip\$n") }
  $readme = @"
DeepUnpack $ver - portable (Windows 10/11 x64)
=============================================

1. Unzip anywhere and double-click deep-unpack.exe. No installation needed.
2. The built-in 7-Zip engine lives in resources\7zip\ - keep it next to the exe.
3. Optional: Settings -> "Windows Explorer context menu" adds a right-click entry
   (current user only, no admin). If you move this folder, launch it once and the
   entry is re-pointed automatically.
4. Requires Microsoft Edge WebView2 Runtime (preinstalled on Windows 10/11).

Data: %APPDATA%\com.qiuizi.deepunpack\ (password book is encrypted with Windows DPAPI).

DeepUnpack 便携版：解压到任意位置，双击 deep-unpack.exe 即可使用；
内置 7-Zip 引擎位于 resources\7zip\，请与 exe 放在一起。
右键菜单可在「设置 → Windows 资源管理器右键菜单」中一键开启（仅当前用户，无需管理员）。

https://github.com/Qiuizi/DeepUnpack  ·  https://deepunpack.vercel.app
7-Zip (c) Igor Pavlov, GNU LGPL - see resources\7zip\License.txt
"@
  Set-Content -Path (Join-Path $app "README.txt") -Value $readme -Encoding utf8

  $zip = Join-Path $OutDir "DeepUnpack_${ver}_x64_portable.zip"
  Compress-Archive -Path (Join-Path $app "*") -DestinationPath $zip -CompressionLevel Optimal
  Copy-Item $setup (Join-Path $OutDir "DeepUnpack_${ver}_x64-setup.exe")
}
finally {
  Remove-Item -Recurse -Force $stage -ErrorAction SilentlyContinue
}

$lines = Get-ChildItem $OutDir -File | Where-Object Name -ne "SHA256SUMS.txt" | Sort-Object Name | ForEach-Object {
  "{0}  {1}" -f (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower(), $_.Name
}
[IO.File]::WriteAllText((Join-Path $OutDir "SHA256SUMS.txt"), (($lines -join "`n") + "`n"))
Get-Content (Join-Path $OutDir "SHA256SUMS.txt")
Write-Host "Release assets -> $OutDir"

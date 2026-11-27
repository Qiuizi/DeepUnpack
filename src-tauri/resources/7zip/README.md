# Bundled 7-Zip engine

`scripts/fetch-7zip.ps1` downloads the latest stable **7-Zip for Windows x64** from the
official site (<https://www.7-zip.org/>) and extracts `7z.exe`, `7z.dll` and `License.txt`
into this folder. They are shipped inside the installer / portable zip so DeepUnpack works
out of the box without a separately installed 7-Zip.

The binaries are git-ignored on purpose; CI and local release builds fetch them automatically.

7-Zip is © Igor Pavlov, licensed under GNU LGPL (+ unRAR restriction / BSD-3 for some parts).
See `License.txt` in this folder.

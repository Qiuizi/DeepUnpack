# Packaging manifests

| Manager | Path | Status |
| :-- | :-- | :-- |
| Scoop | [`scoop/deepunpack.json`](scoop/deepunpack.json) | Install directly: `scoop install https://raw.githubusercontent.com/Qiuizi/DeepUnpack/main/packaging/scoop/deepunpack.json`. Has `checkver` / `autoupdate` so it can move into a bucket as-is. |
| WinGet | [`winget/manifests/q/Qiuizi/DeepUnpack/<ver>/`](winget/manifests/q/Qiuizi/DeepUnpack/) | Manifest schema 1.9, same layout as `microsoft/winget-pkgs`. **Not submitted yet.** Test locally: `winget settings --enable LocalManifestFiles` (admin), then `winget install --manifest .\packaging\winget\manifests\q\Qiuizi\DeepUnpack\0.3.0`. Validate with `winget validate --manifest <dir>`. |

URLs point at the GitHub release assets; SHA-256 values match `SHA256SUMS.txt` of the same release. Update both after every release.

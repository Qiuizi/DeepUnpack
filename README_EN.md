<div align="center">

[简体中文](README.md) | **English**

<img src="docs/images/logo.svg" width="80" alt="DeepUnpack" />

# DeepUnpack

Drop in nested archives. Unpack all the way down — then filter, preview and batch-rename.

[![Release](https://img.shields.io/github/v/release/Qiuizi/DeepUnpack?style=flat-square&color=0a84ff)](https://github.com/Qiuizi/DeepUnpack/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-1d1d1f?style=flat-square)](#download)
[![CI](https://img.shields.io/github/actions/workflow/status/Qiuizi/DeepUnpack/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/Qiuizi/DeepUnpack/actions/workflows/ci.yml)
[![License MIT](https://img.shields.io/badge/license-MIT-34c759?style=flat-square)](LICENSE)

[**Website · deepunpack.vercel.app**](https://deepunpack.vercel.app) · [Download latest](https://github.com/Qiuizi/DeepUnpack/releases/latest) · [What's new in v0.3.1](#whats-new-in-v031) · [What's new in v0.3](#whats-new-in-v03) · [vs 7-Zip / NanaZip / PeaZip](#how-it-compares-to-7-zip--nanazip--peazip) · [FAQ](#faq)

<br />

<img src="docs/images/en/demo.gif" width="920" alt="DeepUnpack demo: drop a nested, encrypted, disguised archive → unpacked all the way down → peek inside and extract only selected files → batch rename with mojibake repair" />

<sub>15-second tour: drop → clipboard password matched, every layer unpacked → peek inside, extract only what you picked → browse → batch rename + fix garbled names</sub>

</div>

<br />

Files from the internet are often *archives inside archives*: a 7z wrapping a zip renamed to `.jpg`, wrapping an encrypted rar — each layer with a different password.
**DeepUnpack turns that into drag, drop, done** — or just right-click → *Deep unpack with DeepUnpack* in Explorer. A built-in 7-Zip engine means nothing else to install, everything runs locally and offline, and every step works in batches.

## What's new in v0.3.1

| | |
| :-- | :-- |
| **Password hint / mask-guess panel** | Self-recovery for an archive whose password you forgot: enter the hints you remember (words / names / birthday fragments, length range, hashcat-style mask `?l?u?d?s`, prefix / suffix) plus variant toggles (capitalize / ALL CAPS, append digits 0–99 and years, leet, separators). The backend builds a **bounded** candidate set and tries each one through the existing password-probing pipeline, with live progress and cancel; a hit is saved to the DPAPI-encrypted password book. Candidates are derived only from your hints and always capped — **not blind brute force**. |

## What's new in v0.3

| | |
| :-- | :-- |
| **Whole folders, unpacked all the way down** | Drop a folder, click *Choose folder*, right-click a folder **or the empty space inside one**, or pass a folder on the command line: DeepUnpack scans it in the background (subfolders optional), finds every archive by magic bytes + extension (disguised ones too), groups split volumes into one item and never queues the same archive twice. Large folders show progress and can be cancelled; symlink loops and folders without permission are skipped. You get "Found N archives in folder X" — and if there are none, one click opens the folder in Browse. |
| **Rename whole folders** | Batch rename accepts folders: add every file inside (optionally including subfolders) and optionally rename the folder itself (dots in folder names are not treated as extensions). Undo restores everything in one step. |
| **Multi-select right-click without losing items** | Right-clicking many files / folders while DeepUnpack is closed now queues all of them in one window. Context menus enabled in an older version gain the new folder-background entry automatically. |
| **Taskbar progress · done notification** | The taskbar icon shows batch progress and flashes when a batch finishes in the background; optional *Open output folder when done*; *Copy failure list* (path + reason) in one click. |
| **Resume after cancel** | Stopping no longer leaves half-extracted folders behind; *Retry* on a partially extracted job continues from the remaining inner archives instead of starting over into a `(2)` copy. |

## What's new in v0.2

| | |
| :-- | :-- |
| **Peek inside · extract only what you pick** | Open any archive before extracting: search, multi-select / select all, see the count and size, then **extract selected only** and jump to Browse or the folder. Encrypted archives are unlocked with your candidate passwords first. |
| **Clipboard passwords** | Copied "password: xxxx" / "code: xxxx" from a share page? DeepUnpack picks up the candidate from your clipboard while extracting (key-value or bare passwords, read only at extraction time, never stored). Can be turned off in Settings. |
| **ZIP filename encoding · mojibake repair** | Pick GBK / Shift-JIS / Big5 / UTF-8 / CP866 for legacy ZIPs in the advanced options (ZIP only). Already extracted garbled names? The **Fix garbled names** rule in Batch rename shows a red/green diff and can be undone. |
| **In-app updates** | Quietly checks for a new version after launch (can be turned off); signed updates install and relaunch in one click, otherwise it falls back to the GitHub Releases page — and stays silent offline. |
| **Fully translated English UI** | Extraction logs, errors and status messages coming from the Rust backend are now translated in the English UI too. |

## How it compares to 7-Zip / NanaZip / PeaZip

DeepUnpack is **not** a general-purpose archiver replacement — it focuses on *cleanly unpacking and organizing the messy archives you download*, and its engine is the official 7-Zip. Keep using these great tools for creating archives.

| | **DeepUnpack** | 7-Zip | NanaZip | PeaZip |
| :-- | :-: | :-: | :-: | :-: |
| Scan whole folders (disguised archives, split volumes, de-dup) | ✅ drop / right-click a folder | ⚠️ multi-select archives by hand | ⚠️ multi-select archives by hand | ⚠️ batch by extension, no disguise detection |
| Recursively unpack nested archives in one go | ✅ automatic | ❌ layer by layer | ❌ layer by layer | ⚠️ batch-extracts archives already in a folder, not newly extracted ones |
| Detect disguised extensions (`.jpg` / `.pdf` shells) | ✅ magic bytes, auto-queued | ⚠️ manual "Open archive" | ⚠️ same as 7-Zip | ⚠️ manual open |
| Try multiple candidate passwords automatically | ✅ candidates / clipboard / file name / `password.txt` / book | ❌ type it in | ❌ type it in | ⚠️ encrypted password manager, pick manually |
| Browse inside, extract selected entries | ✅ | ✅ | ✅ | ✅ |
| Legacy ZIP filename encoding | ✅ auto + code page in the UI + repair after extraction | ⚠️ CLI `-mcp` only | ⚠️ CLI `-mcp` only | ✅ code page setting |
| Browse / preview results, batch rename with diff + undo | ✅ | ❌ | ❌ | ⚠️ thumbnails, no batch-rename diff |
| Create archives | ❌ extraction only | ✅ | ✅ | ✅ |
| Formats | whatever 7-Zip can extract | baseline | 7-Zip + extras | 200+ |
| Windows 11 modern context menu | ❌ under "Show more options" | ❌ classic menu | ✅ native | ⚠️ via bundled `.reg` scripts |
| In-app updates | ✅ | ❌ | ✅ (Microsoft Store) | ✅ |
| Platforms | Windows 10 / 11 | Windows (CLI is cross-platform) | Windows 10 / 11 | Windows / Linux / macOS |
| License | MIT | GNU LGPL | MIT | GNU LGPL |

<sub>Based on each project's public docs and issues as of November 2026. Spotted something off? Tell us in [Discussions](https://github.com/Qiuizi/DeepUnpack/discussions).</sub>

## Features

| | | |
| :-- | :-- | :-- |
| **Unpack all the way**<br /><sub>Layer after layer until only regular files remain</sub> | **Sees through disguises**<br /><sub>Magic-byte detection beats fake `.jpg` / `.pdf` extensions; split volumes grouped</sub> | **Tries passwords for you**<br /><sub>Candidates · clipboard · file-name hints · `password.txt` inside · password book</sub> |
| **Quick Look preview**<br /><sub>Images, video, audio, text — just press Space</sub> | **Batch organize**<br /><sub>Move, sort by type, Recycle Bin — all undoable</sub> | **Visual batch rename**<br /><sub>Stackable rules, char-level diff, presets, one-click undo</sub> |
| **Built-in 7-Zip, zero deps**<br /><sub>Installer & portable ship official 7-Zip 26.06</sub> | **Right-click integration**<br /><sub>Files, folders & folder background; multi-select is queued together</sub> | **Safe by design**<br /><sub>DPAPI-encrypted passwords · free-space check · 中文 / English</sub> |

### Deep unpack

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/en/hero-dark.png" />
  <img src="docs/images/en/hero-light.png" width="920" alt="DeepUnpack main window" />
</picture>

- Drop archives or whole folders: folders are scanned in the background (progress, cancel, subfolders optional), every archive inside is found (disguised ones too), split volumes are grouped, duplicates skipped, and each queue item shows its source folder. Missing a password? Add it inline and retry — the queue keeps going.
- Detects disguised extensions, split volumes (`.7z.001` / `.part1.rar` / `.z01`…) and nested encryption; the password that opened one layer is tried first on the next.
- Cleans intermediate archives, flattens single-folder wrappers, removes `__MACOSX` junk. Depth and size caps (default **200 GB**) stop zip bombs, and **your original archives are never touched**.
- Checks free disk space before every layer and stops early with "needs X, Y free" instead of filling your drive halfway.
- Explorer context menu *Deep unpack with DeepUnpack* on files, folders and folder backgrounds: current-user registry only, no admin, one toggle in Settings. If DeepUnpack is already open, the window is focused and the paths are queued — multi-select included, nothing gets lost.

### Browse, preview & organize

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/en/browse-dark.png" />
  <img src="docs/images/en/browse-light.png" width="920" alt="Gallery with floating batch bar" />
</picture>

- Filter by images / videos / audio / docs / archives in a gallery or a Finder-style list; FFmpeg video thumbnails.
- `Space` opens a Quick Look-style lightbox: `←` `→` to switch, scroll to zoom, `F2` to rename inline.
- Select files and a floating bar appears: Send to Rename · Move · Organize by type · Copy path · Move to Recycle Bin.

### Batch rename & undo

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/en/rename-dark.png" />
  <img src="docs/images/en/rename-light.png" width="920" alt="Batch rename inspector with character diff" />
</picture>

- Find & replace (regex with `$1`), prefix / suffix, numbering, case and extension rules — each with its own switch, freely stacked.
- Live side-by-side preview with **character-level** highlights; duplicates, illegal characters and reserved Windows names are flagged and blocked.
- **Rule presets**: save a rule combination under a name, switch with one click, delete any time.
- Two-phase moves make cycles like `1→2, 2→3` safe; every operation can be undone.

## Download

Get it from [GitHub Releases](https://github.com/Qiuizi/DeepUnpack/releases/latest) or the [website](https://deepunpack.vercel.app):

| File | What it is |
| :-- | :-- |
| `DeepUnpack_0.3.1_x64-setup.exe` | Installer (recommended), built-in 7-Zip engine, in-app updates |
| `DeepUnpack_0.3.1_x64_portable.zip` | Portable: `deep-unpack.exe` + `resources/7zip/`, unzip and run |
| `SHA256SUMS.txt` | Checksums — `Get-FileHash .\file -Algorithm SHA256` |

- Windows 10 / 11 x64 (WebView2 is preinstalled). **No separate 7-Zip needed**; point Settings to your own 7-Zip / NanaZip if you prefer.
- Optional: [FFmpeg](https://ffmpeg.org/) for video thumbnails.
- Settings: **简体中文 / English**, light / dark / system theme, and the **Windows Explorer context menu** toggle.

**Package managers**

```powershell
# Scoop (manifest lives in packaging/scoop, not in an official bucket yet)
scoop install https://raw.githubusercontent.com/Qiuizi/DeepUnpack/main/packaging/scoop/deepunpack.json

# WinGet (manifests in packaging/winget, not submitted to winget-pkgs yet; run `winget settings --enable LocalManifestFiles` first)
winget install --manifest .\packaging\winget\manifests\q\Qiuizi\DeepUnpack\0.3.1
```

> Privacy: everything runs locally and offline. The password book is encrypted with **Windows DPAPI** in `%APPDATA%\com.qiuizi.deepunpack\` (old plaintext books are migrated automatically). Deletions go to the Recycle Bin by default. See [SECURITY.md](SECURITY.md).

## FAQ

<details open>
<summary><b>"Windows protected your PC" (SmartScreen) when installing?</b></summary>

DeepUnpack is an independent open-source project without a paid code-signing certificate, so new releases trigger SmartScreen until they build up reputation. Click **More info → Run anyway**.
To be sure, verify the download against `SHA256SUMS.txt` from the release:

```powershell
Get-FileHash .\DeepUnpack_0.3.1_x64-setup.exe -Algorithm SHA256
```

Every installer is built from this source by the public [GitHub Actions workflow](.github/workflows/release.yml) or the scripts in this repo, so you can reproduce it.
</details>

<details open>
<summary><b>Can't find "Deep unpack with DeepUnpack" in the Windows 11 right-click menu?</b></summary>

The compact Windows 11 menu only accepts apps with package identity (MSIX). DeepUnpack uses the classic registry menu (current user, no admin), so it lives under **right-click → Show more options** (or select and press `Shift + F10`).
To show the classic menu by default (current user only; delete the key to undo):

```powershell
reg add "HKCU\Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\InprocServer32" /f /ve
Stop-Process -Name explorer -Force   # restart Explorer to apply
```
</details>

<details>
<summary><b>Extracted file names are garbled?</b></summary>

Usually a legacy ZIP created on a Chinese / Japanese Windows without the UTF-8 flag. Before extracting, choose GBK / Shift-JIS / Big5 under *Advanced → ZIP file-name encoding*. For files already extracted, turn on **Fix garbled names** in Batch rename, check the preview, then apply — it can be undone.
</details>

## Development

<details>
<summary><b>Build from source</b></summary>

```bash
# Requirements: Node.js 20+, pnpm, Rust stable (MSVC toolchain)
pnpm install
./scripts/fetch-7zip.ps1        # downloads official 7z.exe / 7z.dll into src-tauri/resources/7zip/ (git-ignored)

pnpm tauri dev                  # dev mode
pnpm build                      # type check + frontend bundle
pnpm tauri build                # deep-unpack.exe + NSIS installer

cd src-tauri && cargo test      # unit + end-to-end tests with a real 7z (incl. the bundled engine)
./scripts/package-release.ps1   # installer + portable zip + SHA256SUMS.txt -> release-assets/
```

CI runs `pnpm build` + `cargo test` on `windows-latest` for every push to `main`. Pushing a `v*` tag fetches the official 7-Zip, builds, packages the portable zip, writes `SHA256SUMS.txt` and publishes the release (`.github/workflows/`).

Screenshots come from the browser demo mode: `pnpm build && pnpm preview`, then open `http://localhost:4173/?demo=unpack&theme=dark&lang=en` (`demo`: `unpack | browse | rename`, `theme`: `light | dark`, `lang`: `zh | en`).

</details>

<details>
<summary><b>Architecture</b></summary>

```
DeepUnpack/
├─ src/                        # React 19 + TypeScript + Tailwind CSS 4
│  ├─ App.tsx                  # glass title bar, segmented tabs, global drag & drop, startup / context-menu paths
│  ├─ pages/                   # UnpackPage · BrowsePage · RenamePage
│  ├─ components/              # UI kit, Quick Look lightbox, thumbnails, password book, GuessDialog.tsx, settings
│  └─ lib/                     # api, i18n (zh / en), useJobs, theme, diff, demo
└─ src-tauri/                  # Rust (Tauri 2)
   ├─ src/
   │  ├─ sevenzip.rs           # 7z discovery (custom → bundled → system), t / l / x, progress
   │  ├─ shell_ext.rs          # Explorer context menu (HKCU registry)
   │  ├─ detect.rs             # magic bytes, split volumes, cancellable folder scan
   │  ├─ inputs.rs             # expands dropped / right-clicked / CLI files and folders, de-dup, source folder
   │  ├─ extractor.rs          # recursive engine, safety caps, free-space check, cleanup, retry
   │  ├─ browse.rs             # peek inside (7z l -slt) and extract selected entries
   │  ├─ clipboard.rs          # clipboard password candidates (Win32, read only while extracting)
   │  ├─ mojibake.rs           # garbled-name repair (CP437 / Windows-1252 → GBK / Shift-JIS / Big5 / UTF-8)
   │  ├─ passwords.rs          # DPAPI password book (+ plaintext migration), sidecar files, name hints
   │  ├─ files.rs · renamer.rs · batch.rs · journal.rs
   ├─ resources/7zip/          # bundled 7-Zip (fetched at build time)
   └─ tests/                   # e2e.rs (real nested encrypted archives) · folders.rs (folder scan & rename) · i18n.rs
```

- No wheel reinvented: the official **7-Zip** CLI does the extraction; Rust handles orchestration, detection and safety. Password probes always pass `-p`, so 7z never blocks on a prompt.
- `tauri-plugin-single-instance` keeps one window when launched from the context menu or command line.

</details>

## Contributing

Issues, PRs and [Discussions](https://github.com/Qiuizi/DeepUnpack/discussions) are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Release history: [CHANGELOG.md](CHANGELOG.md).

## Credits

[7-Zip](https://www.7-zip.org/) · [NanaZip](https://github.com/M2Team/NanaZip) · [Tauri](https://github.com/tauri-apps/tauri) · [infer](https://github.com/bojand/infer) · [trash-rs](https://github.com/Byron/trash-rs) · [winreg](https://github.com/gentoo90/winreg-rs) · [encoding_rs](https://github.com/hsivonen/encoding_rs) · [PeaZip](https://github.com/peazip/PeaZip) · [lucide](https://github.com/lucide-icons/lucide) · [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss) · UX inspired by [PowerToys PowerRename](https://github.com/microsoft/PowerToys), [Keka](https://github.com/aonez/Keka), [Files](https://github.com/files-community/Files)

## License

[MIT](LICENSE). The bundled 7-Zip is © Igor Pavlov under GNU LGPL — see `src-tauri/resources/7zip/License.txt`.

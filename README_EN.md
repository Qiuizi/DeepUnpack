<div align="center">

[简体中文](README.md) | **English**

<img src="docs/images/logo.svg" width="80" alt="DeepUnpack" />

# DeepUnpack

Drop in nested archives. Unpack all the way down — then filter, preview and batch-rename.

[![Release](https://img.shields.io/github/v/release/Qiuizi/DeepUnpack?style=flat-square&color=0a84ff)](https://github.com/Qiuizi/DeepUnpack/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-1d1d1f?style=flat-square)](#download)
[![CI](https://img.shields.io/github/actions/workflow/status/Qiuizi/DeepUnpack/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/Qiuizi/DeepUnpack/actions/workflows/ci.yml)
[![License MIT](https://img.shields.io/badge/license-MIT-34c759?style=flat-square)](LICENSE)

[**Website · deepunpack.vercel.app**](https://deepunpack.vercel.app) · [Download latest](https://github.com/Qiuizi/DeepUnpack/releases/latest) · [Features](#features) · [Build from source](#development)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/en/hero-dark.png" />
  <img src="docs/images/en/hero-light.png" width="920" alt="DeepUnpack main window" />
</picture>

</div>

<br />

Files from the internet are often *archives inside archives*: a 7z wrapping a zip renamed to `.jpg`, wrapping an encrypted rar — each layer with a different password.
**DeepUnpack turns that into drag, drop, done** — or just right-click → *Deep unpack with DeepUnpack* in Explorer. A built-in 7-Zip engine means nothing else to install, everything runs locally and offline, and every step works in batches.

## Features

| | | |
| :-- | :-- | :-- |
| **Unpack all the way**<br /><sub>Layer after layer until only regular files remain</sub> | **Sees through disguises**<br /><sub>Magic-byte detection beats fake `.jpg` / `.pdf` extensions; split volumes grouped</sub> | **Tries passwords for you**<br /><sub>Candidates · file-name hints · `password.txt` inside · password book</sub> |
| **Quick Look preview**<br /><sub>Images, video, audio, text — just press Space</sub> | **Batch organize**<br /><sub>Move, sort by type, Recycle Bin — all undoable</sub> | **Visual batch rename**<br /><sub>Stackable rules, char-level diff, presets, one-click undo</sub> |
| **Built-in 7-Zip, zero deps**<br /><sub>Installer & portable ship official 7-Zip 26.06</sub> | **Right-click integration**<br /><sub>Files & folders, multi-select is queued together</sub> | **Safe by design**<br /><sub>DPAPI-encrypted passwords · free-space check · 中文 / English</sub> |

### Deep unpack

- Drop archives or whole folders (every archive inside is found). Missing a password? Add it inline and retry — the queue keeps going.
- Detects disguised extensions, split volumes (`.7z.001` / `.part1.rar` / `.z01`…) and nested encryption; the password that opened one layer is tried first on the next.
- Cleans intermediate archives, flattens single-folder wrappers, removes `__MACOSX` junk. Depth and size caps (default **200 GB**) stop zip bombs, and **your original archives are never touched**.
- Checks free disk space before every layer and stops early with "needs X, Y free" instead of filling your drive halfway.
- Explorer context menu *Deep unpack with DeepUnpack*: current-user registry only, no admin, one toggle in Settings. If DeepUnpack is already open, the window is focused and the paths are queued.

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
| `DeepUnpack_0.1.0_x64-setup.exe` | Installer (recommended), built-in 7-Zip engine |
| `DeepUnpack_0.1.0_x64_portable.zip` | Portable: `deep-unpack.exe` + `resources/7zip/`, unzip and run |
| `SHA256SUMS.txt` | Checksums — `Get-FileHash .\file -Algorithm SHA256` |

- Windows 10 / 11 x64 (WebView2 is preinstalled). **No separate 7-Zip needed**; point Settings to your own 7-Zip / NanaZip if you prefer.
- Optional: [FFmpeg](https://ffmpeg.org/) for video thumbnails.
- Settings: **简体中文 / English**, light / dark / system theme, and the **Windows Explorer context menu** toggle.

> Privacy: everything runs locally and offline. The password book is encrypted with **Windows DPAPI** in `%APPDATA%\com.qiuizi.deepunpack\` (old plaintext books are migrated automatically). Deletions go to the Recycle Bin by default. See [SECURITY.md](SECURITY.md).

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
│  ├─ components/              # UI kit, Quick Look lightbox, thumbnails, password book, settings
│  └─ lib/                     # api, i18n (zh / en), useJobs, theme, diff, demo
└─ src-tauri/                  # Rust (Tauri 2)
   ├─ src/
   │  ├─ sevenzip.rs           # 7z discovery (custom → bundled → system), t / l / x, progress
   │  ├─ shell_ext.rs          # Explorer context menu (HKCU registry)
   │  ├─ detect.rs             # magic bytes, split volumes
   │  ├─ extractor.rs          # recursive engine, safety caps, free-space check, cleanup, retry
   │  ├─ passwords.rs          # DPAPI password book (+ plaintext migration), sidecar files, name hints
   │  ├─ files.rs · renamer.rs · batch.rs · journal.rs
   ├─ resources/7zip/          # bundled 7-Zip (fetched at build time)
   └─ tests/e2e.rs             # end-to-end tests building real nested encrypted archives
```

- No wheel reinvented: the official **7-Zip** CLI does the extraction; Rust handles orchestration, detection and safety. Password probes always pass `-p`, so 7z never blocks on a prompt.
- `tauri-plugin-single-instance` keeps one window when launched from the context menu or command line.

</details>

## Credits

[7-Zip](https://www.7-zip.org/) · [NanaZip](https://github.com/M2Team/NanaZip) · [Tauri](https://github.com/tauri-apps/tauri) · [infer](https://github.com/bojand/infer) · [trash-rs](https://github.com/Byron/trash-rs) · [winreg](https://github.com/gentoo90/winreg-rs) · [lucide](https://github.com/lucide-icons/lucide) · [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss) · UX inspired by [PowerToys PowerRename](https://github.com/microsoft/PowerToys), [Keka](https://github.com/aonez/Keka), [Files](https://github.com/files-community/Files)

## License

[MIT](LICENSE). The bundled 7-Zip is © Igor Pavlov under GNU LGPL — see `src-tauri/resources/7zip/License.txt`.

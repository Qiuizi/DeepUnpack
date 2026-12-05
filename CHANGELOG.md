# Changelog

All notable changes to DeepUnpack are documented here. 格式参考 [Keep a Changelog](https://keepachangelog.com/)，版本遵循 [SemVer](https://semver.org/)。

## [Unreleased]

## [0.3.1] - 2026-12-05

### Added / 新增
- **密码提示 / 掩码猜测面板**：针对「自己忘记密码」的压缩包做自救——输入你还记得的线索（词 / 名字 / 生日片段、长度范围、hashcat 风格掩码 `?l?u?d?s`、前后缀），配合变体开关（首字母大写 / 全大写、追加数字 0–99 与年份、leet 替换、分隔符），由后端生成**有上限**的候选，经既有密码探测流水线逐个尝试；带实时进度与取消，命中后按与解压一致的规则写入 DPAPI 加密密码本。候选空间完全由线索展开且始终受上限约束，**不是盲目暴力破解**。
  **Password hint / mask-guess panel**: self-recovery for an archive whose password you forgot — enter the hints you remember (words / names / birthday fragments, length range, hashcat-style mask `?l?u?d?s`, prefix / suffix) plus variant toggles (capitalize / ALL CAPS, append digits & years, leet, separators). The backend builds a **bounded** candidate set and tries each one through the existing password-probing pipeline, with live progress and cancel; a hit is saved to the DPAPI-encrypted password book. Candidates are derived only from your hints and always capped — **not blind brute force**.

## [0.3.0] - 2026-12-02

### Added / 新增
- **文件夹支持**：拖入文件夹、「选择文件夹」、资源管理器右键文件夹 / **文件夹空白处**（新增 `Directory\Background\shell`，`%V`）、命令行传入文件夹，均在后台递归扫描（可在高级选项关闭「扫描子文件夹」），魔数 + 后缀识别其中全部压缩包（含伪装后缀），分卷归组成一项，跨输入去重；大目录显示进度、可取消，不跟随符号链接 / 目录联接，跳过无权限目录与回收站等系统目录。扫描完提示「在文件夹 X 中找到 N 个压缩包」，0 个时可一键在「筛选预览」中打开；队列项显示来源文件夹。
  **Folder support**: drop / choose / right-click (incl. folder background) / command-line folders are scanned in the background for every archive (disguised ones too), split volumes grouped, duplicates removed, with progress, cancel and a per-folder summary.
- **批量重命名加入文件夹**：拖入或选择任意文件夹，加入其中全部文件（可含子文件夹），可选把文件夹本身一起改名；文件夹名不拆扩展名；文件夹与其中文件一起改名时先内后外执行，撤销按相反顺序完整恢复。
  **Rename folders**: add every file in a folder (subfolders optional) and optionally the folder itself; renaming and undo handle folders and their contents together.
- **任务栏进度 + 完成提醒**：解压时任务栏显示整批进度，窗口不在前台时完成后闪烁提醒。
  **Taskbar progress** and attention flash when a batch finishes in the background.
- **完成后打开输出文件夹**（高级选项，默认关闭）。 **Open output folder when done** (optional).
- **复制失败清单**：一键复制所有待处理项的路径、状态与原因。 **Copy failure list** with paths and reasons.

### Fixed / 修复
- 冷启动时在资源管理器里多选多个文件 / 文件夹右键，除第一个外的路径可能在窗口加载完成前送达而丢失；现在先进入待处理队列、窗口就绪后统一入队，连续推送合并为一次。
  Multi-select right-click while the app was closed could drop items.
- 已开启右键菜单的老用户升级后自动补齐新增的「文件夹空白处」入口（仍指向原程序，不与另一份安装版 / 便携版抢占）；设置页能识别缺项并一键修复。
- 连续快速入队（多次拖入、右键多选）时同一个压缩包可能重复入队。 The same archive could be queued twice when paths arrived in quick succession.
- 取消或失败时，解了一半的输出目录会残留，重试又生成「name (2)」；现在会移除本次新建的半截目录。对已解出部分内容后被取消的任务，「重试」会从输出目录里剩下的中间层继续，不再从头解一遍。
  Cancelled / failed runs no longer leave half-extracted folders; retrying a cancelled job resumes instead of starting over.
- 批量重命名把文件夹名中的点当作扩展名（`My.Album` 会被「扩展名大写」改成 `My.ALBUM`）。
- 「发现新版本」提示点「查看」后，设置页需要再手动点一次检查才显示更新内容；现在会自动检查。
- 切换界面语言时，不再把指向另一份安装版 / 便携版的右键菜单改成指向当前程序。

### Changed / 变更
- 「批量重命名」列表计数改为「N 项」（可包含文件夹）。

## [0.2.0] - 2026-11-27

### Added / 新增
- **免解压预览 · 只提取选中项**：解压前「预览包内」，支持搜索、多选 / 全选、选中数量与体积统计，「仅提取选中项」后可直接进入筛选预览或打开文件夹；加密包会先自动试密码再列出内容，头部加密的 7z 也能预览。
  **Peek inside & selective extraction**: browse an archive without extracting it, search, multi-select, and extract only the chosen entries (encrypted and header-encrypted archives included).
- **剪贴板密码**：解压时自动识别剪贴板里的「解压密码 / 提取码 / password: xxx」或纯密码作为候选（只在解压时读取、不落盘），设置中可关闭（默认开启）。
  **Clipboard passwords**: candidates are picked up from the clipboard while extracting (on by default, can be turned off).
- **ZIP 文件名编码**：高级选项可选 自动 / UTF-8 / GBK / Shift-JIS / Big5 / CP866，仅作用于 ZIP（`-mcp`）。
  **ZIP code pages** for legacy archives (ZIP only).
- **修复文件名乱码**：批量重命名新增规则，把 CP437 / Windows-1252 误解码的文件名还原为 GBK / Shift-JIS / Big5 / UTF-8，红绿 Diff 预览，可撤销。
  **Fix garbled names** rule in Batch rename, with diff preview and undo.
- **应用内更新**：基于 tauri-plugin-updater（minisign 签名校验），启动后自动检查（可关闭），「立即更新并重启」；没有签名清单或网络受限时回退到 GitHub Releases API / 下载页，离线不报错。
  **In-app updates** with signature verification and a GitHub Releases fallback.
- 文档：README 顶部 15 秒演示 GIF、与 7-Zip / NanaZip / PeaZip 的对比表、SmartScreen 与 Windows 11 右键菜单说明、`CONTRIBUTING.md`、GitHub 社交预览图。
- 分发：Scoop 清单 `packaging/scoop/deepunpack.json` 与 WinGet 清单 `packaging/winget/`（尚未提交到官方仓库）。

### Changed / 变更
- 英文界面下，来自 Rust 后端的解压日志、错误与状态提示全部翻译为英文（共享规则表 `src/lib/backend-i18n.json`，并有测试防止漏翻）。
  Backend log, error and status messages are translated in the English UI.
- 密码尝试顺序：无密码 → 本次候选（含上一层命中）→ 剪贴板 → 文件名提示 → 旁路密码文件 → 密码本。
- 发版工作流在配置 `TAURI_SIGNING_PRIVATE_KEY` Secret 时生成签名的更新产物与 `latest.json`；本地无私钥也能正常 `pnpm tauri build`。

## [0.1.0] - 2026-11-27

首个正式版本 · First public release.

### Added / 新增
- **一键解到底**：多层嵌套、带密码、伪装后缀（魔数识别）的压缩包递归解到只剩正常文件；分卷自动归组；批量拖入压缩包或文件夹。
  **Deep unpack**: recursively extracts nested, encrypted and disguised archives (magic-byte detection) until only regular files remain; split volumes grouped automatically.
- **内置 7-Zip 26.06 引擎**：安装包与便携版自带官方 `7z.exe` / `7z.dll`，无需另装 7-Zip（仍支持自定义路径与系统 7-Zip / NanaZip）。
  **Built-in 7-Zip engine** — works out of the box.
- **Windows 资源管理器右键菜单**「用 DeepUnpack 解到底」：仅写当前用户注册表（HKCU），无需管理员；单实例，多选文件自动合并入队；支持命令行参数入队。
  **Explorer context menu** (HKCU, no admin), single instance, command-line paths are queued.
- **密码本 Windows DPAPI 加密**：旧版明文 `passwords.json` 首次启动自动无损迁移。
  **Password book encrypted with Windows DPAPI**, with lossless migration from the old plaintext file.
- **磁盘剩余空间预检**：解压前检查目标磁盘可用空间，不足时提前拦截并提示所需 / 剩余空间。
  **Free-space pre-check** before every layer.
- **多来源自动试密码**：候选密码 → 文件名提示 → 旁路 / 包内 `密码.txt` → 密码本，命中自动提升优先级；失败项行内补密码、批量重试。
- **筛选预览**：分类画廊 / 列表、Quick Look 风格灯箱、FFmpeg 视频缩略图、悬浮批量栏（送去重命名、移动、按类型归类、复制路径、移至回收站）。
- **批量重命名**：查找替换（正则）、前后缀、编号、大小写、扩展名规则叠加，字符级 Diff、冲突拦截、一键撤销；**规则预设**保存 / 切换 / 删除。
- **中英双语界面**（简体中文 / English），亮 / 暗 / 跟随系统主题。
- 安全门限：最大深度、累计体积上限（默认 **200 GB**，0 = 不限）、路径穿越拦截、符号链接移除、中间层不重复计体积。
- 工程化：GitHub Actions CI（`pnpm build` + `cargo test`）与打 tag 自动发版、Issue 模板、`SECURITY.md`。

[Unreleased]: https://github.com/Qiuizi/DeepUnpack/compare/v0.3.1...HEAD
[0.3.1]: https://github.com/Qiuizi/DeepUnpack/releases/tag/v0.3.1
[0.3.0]: https://github.com/Qiuizi/DeepUnpack/releases/tag/v0.3.0
[0.2.0]: https://github.com/Qiuizi/DeepUnpack/releases/tag/v0.2.0
[0.1.0]: https://github.com/Qiuizi/DeepUnpack/releases/tag/v0.1.0

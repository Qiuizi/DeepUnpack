# Changelog

All notable changes to DeepUnpack are documented here. 格式参考 [Keep a Changelog](https://keepachangelog.com/)，版本遵循 [SemVer](https://semver.org/)。

## [Unreleased]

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

[Unreleased]: https://github.com/Qiuizi/DeepUnpack/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/Qiuizi/DeepUnpack/releases/tag/v0.2.0
[0.1.0]: https://github.com/Qiuizi/DeepUnpack/releases/tag/v0.1.0

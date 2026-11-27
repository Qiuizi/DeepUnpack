# Changelog

All notable changes to DeepUnpack are documented here. 格式参考 [Keep a Changelog](https://keepachangelog.com/)，版本遵循 [SemVer](https://semver.org/)。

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

[0.1.0]: https://github.com/Qiuizi/DeepUnpack/releases/tag/v0.1.0

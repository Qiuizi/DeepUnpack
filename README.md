<div align="center">

**简体中文** | [English](README_EN.md)

<img src="docs/images/logo.svg" width="80" alt="DeepUnpack" />

# DeepUnpack · 解到底

拖入嵌套压缩包，一次解到底 —— 再筛选预览、批量重命名。

[![Release](https://img.shields.io/github/v/release/Qiuizi/DeepUnpack?style=flat-square&color=0a84ff)](https://github.com/Qiuizi/DeepUnpack/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-1d1d1f?style=flat-square)](#下载使用)
[![CI](https://img.shields.io/github/actions/workflow/status/Qiuizi/DeepUnpack/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/Qiuizi/DeepUnpack/actions/workflows/ci.yml)
[![License MIT](https://img.shields.io/badge/license-MIT-34c759?style=flat-square)](LICENSE)

[**官网 deepunpack.vercel.app**](https://deepunpack.vercel.app) · [下载最新版](https://github.com/Qiuizi/DeepUnpack/releases/latest) · [v0.3.1 新功能](#v031-新功能) · [v0.3 新功能](#v03-新功能) · [与 7-Zip / NanaZip / PeaZip 对比](#与-7-zip--nanazip--peazip-对比) · [常见问题](#常见问题)

<br />

<img src="docs/images/demo.gif" width="920" alt="DeepUnpack 演示：拖入嵌套加密伪装包 → 一键解到底 → 免解压预览只提取选中项 → 批量重命名修复乱码" />

<sub>15 秒演示：拖入 → 剪贴板密码自动命中、逐层解到底 → 免解压预览、只提取选中项 → 筛选预览 → 批量重命名 + 修复文件名乱码</sub>

</div>

<br />

网上下载的资源常常是「压缩包套压缩包」：外层 7z 套着改成 `.jpg` 的 zip，里面再套一个加密 rar，每层密码还不一样。
**DeepUnpack 把它变成拖进去、点一下** —— 或者干脆在资源管理器里右键「用 DeepUnpack 解到底」。内置 7-Zip 引擎，下载即用；全部本地离线处理，每一步都能批量。

## v0.3.1 新功能

| | |
| :-- | :-- |
| **密码提示 / 掩码猜测面板** | 针对自己忘记密码的压缩包做自救：输入还记得的线索（词 / 名字 / 生日片段、长度范围、hashcat 风格掩码 `?l?u?d?s`、前后缀）和变体开关（首字母大写 / 全大写、追加数字 0–99 与年份、leet 替换、分隔符）。后端生成**有上限**的候选，经既有密码探测流水线逐个尝试，带实时进度与取消，命中后写入 DPAPI 加密密码本。候选完全由线索展开且始终受上限约束，**不是盲目暴力破解**。 |

## v0.3 新功能

| | |
| :-- | :-- |
| **整个文件夹一次解到底** | 拖入文件夹、点「选择文件夹」、在文件夹上或**文件夹空白处**右键、命令行传文件夹路径都可以：后台递归扫描（可关闭子文件夹），用魔数 + 后缀找出其中全部压缩包（含伪装后缀），分卷自动归组成一项，同一个包不会重复入队。大目录有进度、可取消，跳过符号链接循环与无权限目录；扫描完提示「在文件夹 X 中找到 N 个压缩包」，一个都没有时可一键在筛选预览里打开。 |
| **重命名整个文件夹** | 「批量重命名」可直接拖入 / 选择文件夹：加入其中全部文件（可含子文件夹），也可以把文件夹本身一起改名（文件夹名里的点不当扩展名），撤销同样一步到位。 |
| **右键多选不丢项** | 冷启动时多选很多文件 / 文件夹右键，所有路径都会合并进同一个窗口一次入队；老版本开启过的右键菜单升级后自动补齐「文件夹空白处」入口。 |
| **任务栏进度 · 完成提醒** | 解压时任务栏图标显示整批进度，窗口不在前台时完成后闪烁提醒；可选「完成后打开输出文件夹」；一键「复制失败清单」（路径 + 原因）。 |
| **取消后接着解** | 中途停止不再留下解了一半的目录；对已解出部分的任务点「重试」会从剩下的中间层继续，不会从头再解一遍、生成 `(2)` 副本。 |

## v0.2 新功能

| | |
| :-- | :-- |
| **免解压预览 · 只提取选中项** | 解压前先「预览包内」：搜索、多选 / 全选、显示选中数量与体积，**仅提取选中项**，完成后直接去筛选预览或打开文件夹。加密包同样会自动试密码后列出内容。 |
| **剪贴板密码自动读取** | 复制了网盘分享里的「提取码：xxxx / 解压密码：xxxx」？解压时自动从剪贴板识别候选密码（键值、纯密码均可，只在解压时读取、不落盘），设置里可关闭。 |
| **ZIP 文件名编码 · 乱码修复** | 高级选项可为老 ZIP 指定 GBK / Shift-JIS / Big5 / UTF-8 / CP866 代码页（仅作用于 ZIP）；已经解出来的乱码文件名，在批量重命名里用「修复文件名乱码」规则，红绿 Diff 预览、一键撤销。 |
| **应用内更新** | 启动后静默检查新版本（可关闭）；签名校验通过即可「立即更新并重启」，无法自动更新时回退到 GitHub Releases 下载页，离线不报错。 |
| **英文界面全面翻译** | 英文模式下，解压日志、错误与状态提示（原来来自 Rust 后端的中文）全部翻译为英文。 |

## 与 7-Zip / NanaZip / PeaZip 对比

DeepUnpack **不是**通用压缩软件的替代品 —— 它专注「把下载来的复杂压缩包解干净并整理好」，引擎就是官方 7-Zip。日常打包压缩请继续用下面这些优秀的工具。

| 能力 | **DeepUnpack** | 7-Zip | NanaZip | PeaZip |
| :-- | :-: | :-: | :-: | :-: |
| 整个文件夹批量扫描（伪装后缀、分卷归组、去重） | ✅ 拖入 / 右键文件夹即可 | ⚠️ 需手动多选压缩包 | ⚠️ 需手动多选压缩包 | ⚠️ 按扩展名批量解，不识别伪装 |
| 嵌套压缩包递归一次解到底 | ✅ 自动逐层 | ❌ 需逐层手动 | ❌ 需逐层手动 | ⚠️ 可批量解文件夹内现有包，不继续解新解出的包 |
| 伪装后缀（`.jpg` / `.pdf` 外壳）识别 | ✅ 魔数自动识别入队 | ⚠️ 需手动「打开压缩包」 | ⚠️ 同 7-Zip | ⚠️ 需手动打开 |
| 多候选密码自动尝试 | ✅ 候选 / 剪贴板 / 文件名 / `密码.txt` / 密码本 | ❌ 手动输入 | ❌ 手动输入 | ⚠️ 加密密码管理器，需手动选择 |
| 包内浏览、只提取选中项 | ✅ | ✅ | ✅ | ✅ |
| 老 ZIP 文件名编码 | ✅ 自动 + 界面选代码页 + 解后乱码修复 | ⚠️ 仅命令行 `-mcp` | ⚠️ 仅命令行 `-mcp` | ✅ 设置中选代码页 |
| 解后筛选预览 / 批量重命名（Diff + 撤销） | ✅ | ❌ | ❌ | ⚠️ 有缩略图浏览，无批量重命名 Diff |
| 创建压缩包 | ❌ 专注解压 | ✅ | ✅ | ✅ |
| 支持格式 | 7-Zip 能解的格式 | 基准 | 7-Zip + 额外格式 | 200+ 种 |
| Windows 11 新版右键菜单 | ❌ 位于「显示更多选项」 | ❌ 经典菜单 | ✅ 原生 | ⚠️ 可用自带 `.reg` 脚本添加 |
| 应用内更新 | ✅ | ❌ | ✅（Microsoft Store） | ✅ |
| 平台 | Windows 10 / 11 | Windows（命令行跨平台） | Windows 10 / 11 | Windows / Linux / macOS |
| 许可 | MIT | GNU LGPL | MIT | GNU LGPL |

<sub>对比依据各项目 2026 年 11 月的公开文档与 issue，如有出入欢迎在 [Discussions](https://github.com/Qiuizi/DeepUnpack/discussions) 指正。</sub>

## 核心功能

| | | |
| :-- | :-- | :-- |
| **一次解到底**<br /><sub>逐层递归，直到只剩正常文件</sub> | **识破伪装**<br /><sub>魔数识别 `.jpg` / `.pdf` 外壳，分卷自动归组</sub> | **自动试密码**<br /><sub>候选 · 剪贴板 · 文件名提示 · 包内 `密码.txt` · 密码本</sub> |
| **Quick Look 预览**<br /><sub>图片、视频、音频、文本，空格即看</sub> | **批量整理**<br /><sub>移动、按类型归类、移至回收站，均可撤销</sub> | **可视化重命名**<br /><sub>规则叠加、字符级 Diff、规则预设、一键撤销</sub> |
| **内置 7-Zip，零依赖**<br /><sub>安装包 / 便携版自带官方 7-Zip 26.06</sub> | **右键菜单直达**<br /><sub>文件 / 文件夹 / 文件夹空白处右键解到底，多选自动合并入队</sub> | **安全可靠**<br /><sub>密码本 DPAPI 加密 · 磁盘空间预检 · 中英双语</sub> |

### 一键解到底

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png" />
  <img src="docs/images/hero-light.png" width="920" alt="DeepUnpack 一键解到底主界面" />
</picture>

- 批量拖入压缩包或文件夹：文件夹在后台递归扫描（有进度、可取消、可关闭子文件夹），找出其中全部压缩包（含伪装后缀）、分卷归组、自动去重，队列里标注来源文件夹；缺密码的行内直接补密码重试，不打断队列。
- 自动识别伪装后缀、分卷（`.7z.001` / `.part1.rar` / `.z01`…）与多层加密，上一层命中的密码优先用于下一层。
- 清理中间包、展平单层目录、清理 `__MACOSX` 等垃圾文件；深度与体积门限防压缩炸弹，**绝不删除你的原始压缩包**。
- 每一层解压前预检目标磁盘剩余空间，不够时直接拦下并提示「预计需要 / 当前剩余」，不会解到一半把磁盘写满。
- 资源管理器右键「用 DeepUnpack 解到底」：文件、文件夹、文件夹空白处都有；只写当前用户注册表、无需管理员，在设置里一键开关；程序已在运行时自动聚焦窗口并入队，多选不丢项。

### 筛选预览与批量整理

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/browse-dark.png" />
  <img src="docs/images/browse-light.png" width="920" alt="筛选预览画廊与悬浮批量操作栏" />
</picture>

- 按图片 / 视频 / 音频 / 文档 / 压缩包分类，网格画廊或 Finder 式列表，FFmpeg 生成视频缩略图。
- `Space` 呼出 Quick Look 风格灯箱，`←` `→` 切换、滚轮缩放、`F2` 内联改名。
- 勾选后底部浮现批量栏：送去重命名 · 移动 · 按类型归类 · 复制路径 · 移至回收站。

### 批量重命名与撤销

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/rename-dark.png" />
  <img src="docs/images/rename-light.png" width="920" alt="批量重命名检视器与字符级 Diff" />
</picture>

- 查找替换（支持正则与 `$1`）、前后缀、编号、大小写、扩展名，每组一个开关，自由叠加。
- 右侧实时对照，**字符级高亮**删除与新增；重名、非法字符、Windows 保留名自动标红并禁止执行。
- **规则预设**：把常用的规则组合保存为命名预设，一键切换套用，随时删除。
- 两阶段落盘，`1→2、2→3` 循环改名也安全；每次操作都能一键撤销。

## 下载使用

到 [GitHub Releases](https://github.com/Qiuizi/DeepUnpack/releases/latest) 或 [官网](https://deepunpack.vercel.app) 下载：

| 文件 | 说明 |
| :-- | :-- |
| `DeepUnpack_0.3.1_x64-setup.exe` | 安装版（推荐），内置 7-Zip 引擎，开箱即用，支持应用内更新 |
| `DeepUnpack_0.3.1_x64_portable.zip` | 便携版，解压即用：`deep-unpack.exe` + `resources/7zip/` |
| `SHA256SUMS.txt` | 校验：`Get-FileHash .\文件名 -Algorithm SHA256` |

- 系统：Windows 10 / 11 x64（自带 WebView2）。**无需另装 7-Zip**；如需改用自己的 7-Zip / NanaZip，可在设置里指定路径。
- 可选安装 [FFmpeg](https://ffmpeg.org/) 以生成视频缩略图。
- 设置里可切换 **简体中文 / English**、浅色 / 深色 / 跟随系统，并一键开启 **Windows 资源管理器右键菜单**。

**包管理器**

```powershell
# Scoop（清单在本仓库 packaging/scoop，尚未进入官方 bucket）
scoop install https://raw.githubusercontent.com/Qiuizi/DeepUnpack/main/packaging/scoop/deepunpack.json

# WinGet（清单在 packaging/winget，尚未提交到 winget-pkgs；本地安装需先 winget settings --enable LocalManifestFiles）
winget install --manifest .\packaging\winget\manifests\q\Qiuizi\DeepUnpack\0.3.1
```

> 隐私：所有处理都在本机离线完成；密码本使用 **Windows DPAPI** 加密保存在 `%APPDATA%\com.qiuizi.deepunpack\`（旧版明文自动迁移）；删除默认进系统回收站。详见 [SECURITY.md](SECURITY.md)。

## 常见问题

<details open>
<summary><b>安装时提示「Windows 已保护你的电脑」（SmartScreen）？</b></summary>

DeepUnpack 是个人开源项目，暂未购买代码签名证书，新版本发布初期下载量少，SmartScreen 会弹出提示。点 **更多信息 → 仍要运行** 即可。
如不放心，可先用 Release 附带的 `SHA256SUMS.txt` 校验：

```powershell
Get-FileHash .\DeepUnpack_0.3.1_x64-setup.exe -Algorithm SHA256
```

所有安装包均由公开的 [GitHub Actions 工作流](.github/workflows/release.yml) 或本仓库脚本从源码构建，可自行复现。
</details>

<details open>
<summary><b>Windows 11 右键找不到「用 DeepUnpack 解到底」？</b></summary>

Windows 11 的新版精简右键菜单只允许带包标识（MSIX）的应用加入。DeepUnpack 使用经典注册表菜单（仅当前用户、无需管理员），位于 **右键 → 显示更多选项**（或选中后按 `Shift + F10`）。
想让经典菜单直接显示，可执行（仅影响当前用户，删除该键即可恢复）：

```powershell
reg add "HKCU\Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\InprocServer32" /f /ve
Stop-Process -Name explorer -Force   # 重启资源管理器生效
```
</details>

<details>
<summary><b>解出来的文件名是乱码？</b></summary>

多为 Windows 中文 / 日文系统打包、未标记 UTF-8 的老 ZIP。解压前在「高级 → ZIP 文件名编码」选 GBK / Shift-JIS / Big5；已经解出来的，到「批量重命名」打开「修复文件名乱码」规则，预览无误再执行，可一键撤销。
</details>

## 本地开发

<details>
<summary><b>从源码构建</b></summary>

```bash
# 依赖：Node.js 20+、pnpm、Rust stable（MSVC 工具链）
pnpm install
./scripts/fetch-7zip.ps1   # 从 7-zip.org 官方下载 7z.exe / 7z.dll 到 src-tauri/resources/7zip/（不入库）

pnpm tauri dev        # 开发模式
pnpm build            # 前端类型检查 + 打包
pnpm tauri build      # 生成 deep-unpack.exe 与 NSIS 安装包

cd src-tauri && cargo test   # 单元测试 + 端到端测试（真实 7z，含内置引擎用例）
./scripts/package-release.ps1  # 汇总安装包 + 便携版 zip + SHA256SUMS.txt 到 release-assets/
```

产物：`src-tauri/target/release/deep-unpack.exe`、`src-tauri/target/release/bundle/nsis/DeepUnpack_0.3.1_x64-setup.exe`。

CI：每次推送到 `main` 在 `windows-latest` 上跑 `pnpm build` + `cargo test`；推送 `v*` tag 自动拉取官方 7-Zip、构建、打包便携版、生成 `SHA256SUMS.txt` 并发布 Release（见 `.github/workflows/`）。

README 截图由浏览器演示模式生成：`pnpm build && pnpm preview` 后打开 `http://localhost:4173/?demo=unpack&theme=dark&lang=zh`（`demo` 可选 `unpack | browse | rename`，`theme` 可选 `light | dark`，`lang` 可选 `zh | en`）。演示数据仅在非 Tauri 浏览器且显式带 `?demo=` 时加载，桌面端不会触发。

</details>

<details>
<summary><b>架构</b></summary>

```
DeepUnpack/
├─ src/                        # React 19 + TypeScript + Tailwind CSS 4
│  ├─ App.tsx                  # 一体化毛玻璃顶栏（分段切换 / 主题 / 窗口控制）、全局拖放分发
│  ├─ index.css                # OKLCH 亮暗语义令牌、毛玻璃与动效工具类
│  ├─ pages/                   # UnpackPage · BrowsePage · RenamePage
│  ├─ components/              # ui 基础组件、Quick Look 灯箱、缩略图、密码本、GuessDialog.tsx、设置
│  └─ lib/                     # api（invoke 封装）、i18n（中 / 英）、useJobs、theme、diff、demo（仅截图演示）
└─ src-tauri/                  # Rust（Tauri 2）
   ├─ src/
   │  ├─ sevenzip.rs           # 7z 探测（自定义 → 内置 → 系统）、t / l / x 调用、进度解析
   │  ├─ shell_ext.rs          # Windows 右键菜单（HKCU 注册表）
   │  ├─ detect.rs             # 魔数识别、分卷归组、可取消的文件夹扫描
   │  ├─ inputs.rs             # 拖入 / 右键 / 命令行的文件与文件夹展开、去重、来源文件夹
   │  ├─ extractor.rs          # 递归解到底引擎、安全门限、磁盘空间预检、清理与展平、失败重试
   │  ├─ browse.rs             # 免解压预览（7z l -slt）与只提取选中项
   │  ├─ clipboard.rs          # 剪贴板候选密码识别（Win32，仅解压时读取）
   │  ├─ mojibake.rs           # 文件名乱码修复（CP437 / Windows-1252 反解 → GBK / Shift-JIS / Big5 / UTF-8）
   │  ├─ passwords.rs          # DPAPI 加密密码本（含明文迁移）、旁路密码文件、文件名密码提示
   │  ├─ files.rs              # 目录扫描与分类、文本预览、FFmpeg 缩略图
   │  ├─ renamer.rs            # 重命名规则、校验、执行
   │  ├─ batch.rs              # 批量移动、按类型归类、批量删除（回收站）
   │  └─ journal.rs            # 撤销日志与两阶段移动
   ├─ resources/7zip/          # 内置 7-Zip（构建时由 scripts/fetch-7zip.ps1 下载）
   └─ tests/                   # e2e.rs（真实 7z 构造嵌套加密伪装包）· folders.rs（文件夹扫描与重命名）· i18n.rs
```

- 解压不重复造轮子：调用随应用内置的官方 **7-Zip** 命令行（也支持系统 7-Zip / NanaZip），Rust 负责调度、识别与安全控制；密码探测永远带 `-p`，不会卡在交互输入。
- 前后端通过 Tauri command + event（`extract://event`）通信，媒体预览走 `asset` 协议；`tauri-plugin-single-instance` 保证右键多选 / 命令行启动时只保留一个窗口。

</details>

<details>
<summary><b>密码尝试顺序与安全门限</b></summary>

- 尝试顺序：**无密码 → 本次候选（含上一层命中）→ 剪贴板 → 文件名提示（如 `资料【密码：abc】.zip`）→ 旁路密码文件（`<包名>.pwd.txt`、`密码.txt`、`解压密码.txt`…，含包内附带）→ 密码本**；命中后自动记住并提升优先级。
- 门限：最大递归深度（默认 10）、累计解压体积上限（默认 **200 GB**，0 = 不限，解压前用 `7z l` 预估，中间层不重复计入）、目标磁盘剩余空间预检、路径穿越拦截、移除符号链接、内容指纹防自引用死循环。
- 失败隔离：密码全不对的包进入「需要密码」，可单独补密码，也可「重试失败项」批量重跑，只续解失败的那一层。

</details>

<details>
<summary><b>测试覆盖</b></summary>

`cargo test` 包含调用本机 7z 现场构造数据的端到端测试：

- 3 层嵌套 + 每层不同密码 + 中间层伪装成 `.jpg` + 包内 `密码.txt`，断言内容正确、中间层已清理、原始包逐字节不变。
- 缺密码隔离与续解、真实分卷归组与解压、伪装 `.pdf` / 无后缀识别且 `docx` 不误判。
- 批量重命名循环改名、子集执行、冲突 / 非法字符 / 保留名拦截、撤销完整恢复；批量移动、归类、删除。
- v0.2：加密包免解压预览、只提取选中项（含路径穿越 / 错误密码 / 不存在条目拦截）、头部加密 7z 预览、手工构造的 GBK 老 ZIP 按代码页解压、剪贴板密码解析、乱码修复、后端消息英文翻译覆盖。
- v0.3：文件夹递归 / 非递归扫描、伪装后缀、分卷归组（`.7z.001` / `.part1.rar` / `.r00`）、空目录、符号链接 / 目录联接循环、无权限目录、跨输入去重、扫描取消与进度；文件夹连同其中文件一起改名并撤销；取消不留半截目录、取消后续解；右键菜单三处注册与老版本升级补齐；单实例待入队路径合并。
- 内置 7-Zip 探测优先级与真实解压、DPAPI 加解密与明文密码本无损迁移、磁盘剩余空间预检、右键菜单注册表读写（隔离测试键）、启动参数解析。

</details>

## 参与贡献

欢迎 Issue、PR 与 [Discussions](https://github.com/Qiuizi/DeepUnpack/discussions)，开始前请看 [CONTRIBUTING.md](CONTRIBUTING.md)；更新记录见 [CHANGELOG.md](CHANGELOG.md)。

## 致谢

[7-Zip](https://www.7-zip.org/) · [NanaZip](https://github.com/M2Team/NanaZip) · [Tauri](https://github.com/tauri-apps/tauri) · [infer](https://github.com/bojand/infer) · [trash-rs](https://github.com/Byron/trash-rs) · [encoding_rs](https://github.com/hsivonen/encoding_rs) · [PeaZip](https://github.com/peazip/PeaZip) · [lucide](https://github.com/lucide-icons/lucide) · [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss) · 交互参考 [PowerToys PowerRename](https://github.com/microsoft/PowerToys)、[Keka](https://github.com/aonez/Keka)、[Files](https://github.com/files-community/Files)

## License

[MIT](LICENSE)。内置的 7-Zip 版权归 Igor Pavlov，遵循 GNU LGPL，见 `src-tauri/resources/7zip/License.txt`。

<div align="center">

**简体中文** | [English](README_EN.md)

<img src="docs/images/logo.svg" width="80" alt="DeepUnpack" />

# DeepUnpack · 解到底

拖入嵌套压缩包，一次解到底 —— 再筛选预览、批量重命名。

[![Release](https://img.shields.io/github/v/release/Qiuizi/DeepUnpack?style=flat-square&color=0a84ff)](https://github.com/Qiuizi/DeepUnpack/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-1d1d1f?style=flat-square)](#下载使用)
[![CI](https://img.shields.io/github/actions/workflow/status/Qiuizi/DeepUnpack/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/Qiuizi/DeepUnpack/actions/workflows/ci.yml)
[![License MIT](https://img.shields.io/badge/license-MIT-34c759?style=flat-square)](LICENSE)

[**官网 deepunpack.vercel.app**](https://deepunpack.vercel.app) · [下载最新版](https://github.com/Qiuizi/DeepUnpack/releases/latest) · [核心功能](#核心功能) · [本地开发](#本地开发)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png" />
  <img src="docs/images/hero-light.png" width="920" alt="DeepUnpack 一键解到底主界面" />
</picture>

</div>

<br />

网上下载的资源常常是「压缩包套压缩包」：外层 7z 套着改成 `.jpg` 的 zip，里面再套一个加密 rar，每层密码还不一样。
**DeepUnpack 把它变成拖进去、点一下** —— 或者干脆在资源管理器里右键「用 DeepUnpack 解到底」。内置 7-Zip 引擎，下载即用；全部本地离线处理，每一步都能批量。

## 核心功能

| | | |
| :-- | :-- | :-- |
| **一次解到底**<br /><sub>逐层递归，直到只剩正常文件</sub> | **识破伪装**<br /><sub>魔数识别 `.jpg` / `.pdf` 外壳，分卷自动归组</sub> | **自动试密码**<br /><sub>候选 · 文件名提示 · 包内 `密码.txt` · 密码本</sub> |
| **Quick Look 预览**<br /><sub>图片、视频、音频、文本，空格即看</sub> | **批量整理**<br /><sub>移动、按类型归类、移至回收站，均可撤销</sub> | **可视化重命名**<br /><sub>规则叠加、字符级 Diff、规则预设、一键撤销</sub> |
| **内置 7-Zip，零依赖**<br /><sub>安装包 / 便携版自带官方 7-Zip 26.06</sub> | **右键菜单直达**<br /><sub>文件 / 文件夹右键解到底，多选自动合并入队</sub> | **安全可靠**<br /><sub>密码本 DPAPI 加密 · 磁盘空间预检 · 中英双语</sub> |

### 一键解到底

- 批量拖入压缩包或文件夹，文件夹会扫描出其中全部压缩包；缺密码的行内直接补密码重试，不打断队列。
- 自动识别伪装后缀、分卷（`.7z.001` / `.part1.rar` / `.z01`…）与多层加密，上一层命中的密码优先用于下一层。
- 清理中间包、展平单层目录、清理 `__MACOSX` 等垃圾文件；深度与体积门限防压缩炸弹，**绝不删除你的原始压缩包**。
- 每一层解压前预检目标磁盘剩余空间，不够时直接拦下并提示「预计需要 / 当前剩余」，不会解到一半把磁盘写满。
- 资源管理器右键「用 DeepUnpack 解到底」：只写当前用户注册表、无需管理员，在设置里一键开关；程序已在运行时自动聚焦窗口并入队。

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
| `DeepUnpack_0.1.0_x64-setup.exe` | 安装版（推荐），内置 7-Zip 引擎，开箱即用 |
| `DeepUnpack_0.1.0_x64_portable.zip` | 便携版，解压即用：`deep-unpack.exe` + `resources/7zip/` |
| `SHA256SUMS.txt` | 校验：`Get-FileHash .\文件名 -Algorithm SHA256` |

- 系统：Windows 10 / 11 x64（自带 WebView2）。**无需另装 7-Zip**；如需改用自己的 7-Zip / NanaZip，可在设置里指定路径。
- 可选安装 [FFmpeg](https://ffmpeg.org/) 以生成视频缩略图。
- 设置里可切换 **简体中文 / English**、浅色 / 深色 / 跟随系统，并一键开启 **Windows 资源管理器右键菜单**。

> 隐私：所有处理都在本机离线完成；密码本使用 **Windows DPAPI** 加密保存在 `%APPDATA%\com.qiuizi.deepunpack\`（旧版明文自动迁移）；删除默认进系统回收站。详见 [SECURITY.md](SECURITY.md)。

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

产物：`src-tauri/target/release/deep-unpack.exe`、`src-tauri/target/release/bundle/nsis/DeepUnpack_0.1.0_x64-setup.exe`。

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
│  ├─ components/              # ui 基础组件、Quick Look 灯箱、缩略图、密码本、设置
│  └─ lib/                     # api（invoke 封装）、i18n（中 / 英）、useJobs、theme、diff、demo（仅截图演示）
└─ src-tauri/                  # Rust（Tauri 2）
   ├─ src/
   │  ├─ sevenzip.rs           # 7z 探测（自定义 → 内置 → 系统）、t / l / x 调用、进度解析
   │  ├─ shell_ext.rs          # Windows 右键菜单（HKCU 注册表）
   │  ├─ detect.rs             # 魔数识别、分卷归组
   │  ├─ extractor.rs          # 递归解到底引擎、安全门限、磁盘空间预检、清理与展平、失败重试
   │  ├─ passwords.rs          # DPAPI 加密密码本（含明文迁移）、旁路密码文件、文件名密码提示
   │  ├─ files.rs              # 目录扫描与分类、文本预览、FFmpeg 缩略图
   │  ├─ renamer.rs            # 重命名规则、校验、执行
   │  ├─ batch.rs              # 批量移动、按类型归类、批量删除（回收站）
   │  └─ journal.rs            # 撤销日志与两阶段移动
   ├─ resources/7zip/          # 内置 7-Zip（构建时由 scripts/fetch-7zip.ps1 下载）
   └─ tests/e2e.rs             # 端到端测试（真实 7z 构造嵌套加密伪装包）
```

- 解压不重复造轮子：调用随应用内置的官方 **7-Zip** 命令行（也支持系统 7-Zip / NanaZip），Rust 负责调度、识别与安全控制；密码探测永远带 `-p`，不会卡在交互输入。
- 前后端通过 Tauri command + event（`extract://event`）通信，媒体预览走 `asset` 协议；`tauri-plugin-single-instance` 保证右键多选 / 命令行启动时只保留一个窗口。

</details>

<details>
<summary><b>密码尝试顺序与安全门限</b></summary>

- 尝试顺序：**无密码 → 本次候选 → 文件名提示（如 `资料【密码：abc】.zip`）→ 旁路密码文件（`<包名>.pwd.txt`、`密码.txt`、`解压密码.txt`…，含包内附带）→ 密码本**；命中后自动记住并提升优先级。
- 门限：最大递归深度（默认 10）、累计解压体积上限（默认 **200 GB**，0 = 不限，解压前用 `7z l` 预估，中间层不重复计入）、目标磁盘剩余空间预检、路径穿越拦截、移除符号链接、内容指纹防自引用死循环。
- 失败隔离：密码全不对的包进入「需要密码」，可单独补密码，也可「重试失败项」批量重跑，只续解失败的那一层。

</details>

<details>
<summary><b>测试覆盖</b></summary>

`cargo test` 包含调用本机 7z 现场构造数据的端到端测试：

- 3 层嵌套 + 每层不同密码 + 中间层伪装成 `.jpg` + 包内 `密码.txt`，断言内容正确、中间层已清理、原始包逐字节不变。
- 缺密码隔离与续解、真实分卷归组与解压、伪装 `.pdf` / 无后缀识别且 `docx` 不误判。
- 批量重命名循环改名、子集执行、冲突 / 非法字符 / 保留名拦截、撤销完整恢复；批量移动、归类、删除。
- 内置 7-Zip 探测优先级与真实解压、DPAPI 加解密与明文密码本无损迁移、磁盘剩余空间预检、右键菜单注册表读写（隔离测试键）、启动参数解析。

</details>

## 致谢

[7-Zip](https://www.7-zip.org/) · [NanaZip](https://github.com/M2Team/NanaZip) · [Tauri](https://github.com/tauri-apps/tauri) · [infer](https://github.com/bojand/infer) · [trash-rs](https://github.com/Byron/trash-rs) · [encoding_rs](https://github.com/hsivonen/encoding_rs) · [lucide](https://github.com/lucide-icons/lucide) · [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss) · 交互参考 [PowerToys PowerRename](https://github.com/microsoft/PowerToys)、[Keka](https://github.com/aonez/Keka)、[Files](https://github.com/files-community/Files)

## License

[MIT](LICENSE)。内置的 7-Zip 版权归 Igor Pavlov，遵循 GNU LGPL，见 `src-tauri/resources/7zip/License.txt`。

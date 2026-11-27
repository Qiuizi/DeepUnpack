<div align="center">

<img src="docs/images/logo.svg" width="80" alt="DeepUnpack" />

# DeepUnpack · 解到底

拖入嵌套压缩包，一次解到底 —— 再筛选预览、批量重命名。

[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0a84ff?style=flat-square)](#下载使用)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24c8db?style=flat-square&logo=tauri&logoColor=white)](https://tauri.app)
[![License MIT](https://img.shields.io/badge/license-MIT-34c759?style=flat-square)](LICENSE)
[![GitHub Repo](https://img.shields.io/badge/GitHub-Qiuizi%2FDeepUnpack-1d1d1f?style=flat-square&logo=github)](https://github.com/Qiuizi/DeepUnpack)

[下载使用](#下载使用) · [核心功能](#核心功能) · [本地开发](#本地开发)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png" />
  <img src="docs/images/hero-light.png" width="920" alt="DeepUnpack 一键解到底主界面" />
</picture>

</div>

<br />

网上下载的资源常常是「压缩包套压缩包」：外层 7z 套着改成 `.jpg` 的 zip，里面再套一个加密 rar，每层密码还不一样。
**DeepUnpack 把它变成拖进去、点一下。** 全部本地离线处理，每一步都能批量。

## 核心功能

| | | |
| :-- | :-- | :-- |
| **一次解到底**<br /><sub>逐层递归，直到只剩正常文件</sub> | **识破伪装**<br /><sub>魔数识别 `.jpg` / `.pdf` 外壳，分卷自动归组</sub> | **自动试密码**<br /><sub>候选 · 文件名提示 · 包内 `密码.txt` · 密码本</sub> |
| **Quick Look 预览**<br /><sub>图片、视频、音频、文本，空格即看</sub> | **批量整理**<br /><sub>移动、按类型归类、移至回收站，均可撤销</sub> | **可视化重命名**<br /><sub>规则叠加、字符级 Diff、冲突拦截、一键撤销</sub> |

### 一键解到底

- 批量拖入压缩包或文件夹，文件夹会扫描出其中全部压缩包；缺密码的行内直接补密码重试，不打断队列。
- 自动识别伪装后缀、分卷（`.7z.001` / `.part1.rar` / `.z01`…）与多层加密，上一层命中的密码优先用于下一层。
- 清理中间包、展平单层目录、清理 `__MACOSX` 等垃圾文件；深度与体积门限防压缩炸弹，**绝不删除你的原始压缩包**。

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
- 两阶段落盘，`1→2、2→3` 循环改名也安全；每次操作都能一键撤销。

## 下载使用

1. 系统：Windows 10 / 11（自带 WebView2）。
2. 安装解压引擎 [7-Zip](https://www.7-zip.org/) 或 [NanaZip](https://github.com/M2Team/NanaZip)（会自动探测，也可在设置里指定）。
3. 可选安装 [FFmpeg](https://ffmpeg.org/) 以生成视频缩略图。
4. 到 [GitHub Releases](https://github.com/Qiuizi/DeepUnpack/releases) 下载 `DeepUnpack_x64-setup.exe` 安装；暂无发行版时可按下方步骤从源码构建。

> 隐私：所有处理都在本机离线完成；密码本只存在 `%APPDATA%\com.qiuizi.deepunpack\`；删除默认进系统回收站。

## 本地开发

<details>
<summary><b>从源码构建</b></summary>

```bash
# 依赖：Node.js 20+、pnpm、Rust stable（MSVC 工具链）
pnpm install

pnpm tauri dev        # 开发模式
pnpm build            # 前端类型检查 + 打包
pnpm tauri build      # 生成 deep-unpack.exe 与 NSIS 安装包

cd src-tauri && cargo test   # 单元测试 + 端到端测试（需要本机有 7z）
```

产物：`src-tauri/target/release/deep-unpack.exe`、`src-tauri/target/release/bundle/nsis/DeepUnpack_0.1.0_x64-setup.exe`。

README 截图由浏览器演示模式生成：`pnpm build && pnpm preview` 后打开 `http://localhost:4173/?demo=unpack&theme=dark`（`demo` 可选 `unpack | browse | rename`，`theme` 可选 `light | dark`）。演示数据仅在非 Tauri 浏览器且显式带 `?demo=` 时加载，桌面端不会触发。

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
│  └─ lib/                     # api（invoke 封装）、useJobs、theme、diff、demo（仅截图演示）
└─ src-tauri/                  # Rust（Tauri 2）
   ├─ src/
   │  ├─ sevenzip.rs           # 7z / NanaZip 探测、t / l / x 调用、进度解析
   │  ├─ detect.rs             # 魔数识别、分卷归组
   │  ├─ extractor.rs          # 递归解到底引擎、安全门限、清理与展平、失败重试
   │  ├─ passwords.rs          # 密码本、旁路密码文件、文件名密码提示
   │  ├─ files.rs              # 目录扫描与分类、文本预览、FFmpeg 缩略图
   │  ├─ renamer.rs            # 重命名规则、校验、执行
   │  ├─ batch.rs              # 批量移动、按类型归类、批量删除（回收站）
   │  └─ journal.rs            # 撤销日志与两阶段移动
   └─ tests/e2e.rs             # 端到端测试（真实 7z 构造嵌套加密伪装包）
```

- 解压不重复造轮子：调用 **7-Zip / NanaZip** 命令行，Rust 负责调度、识别与安全控制；密码探测永远带 `-p`，不会卡在交互输入。
- 前后端通过 Tauri command + event（`extract://event`）通信，媒体预览走 `asset` 协议。

</details>

<details>
<summary><b>密码尝试顺序与安全门限</b></summary>

- 尝试顺序：**无密码 → 本次候选 → 文件名提示（如 `资料【密码：abc】.zip`）→ 旁路密码文件（`<包名>.pwd.txt`、`密码.txt`、`解压密码.txt`…，含包内附带）→ 密码本**；命中后自动记住并提升优先级。
- 门限：最大递归深度（默认 10）、累计解压体积上限（默认 20 GB，解压前用 `7z l` 预估）、路径穿越拦截、移除符号链接、内容指纹防自引用死循环。
- 失败隔离：密码全不对的包进入「需要密码」，可单独补密码，也可「重试失败项」批量重跑，只续解失败的那一层。

</details>

<details>
<summary><b>测试覆盖</b></summary>

`cargo test` 包含调用本机 7z 现场构造数据的端到端测试：

- 3 层嵌套 + 每层不同密码 + 中间层伪装成 `.jpg` + 包内 `密码.txt`，断言内容正确、中间层已清理、原始包逐字节不变。
- 缺密码隔离与续解、真实分卷归组与解压、伪装 `.pdf` / 无后缀识别且 `docx` 不误判。
- 批量重命名循环改名、子集执行、冲突 / 非法字符 / 保留名拦截、撤销完整恢复；批量移动、归类、删除。

</details>

## 致谢

[7-Zip](https://www.7-zip.org/) · [NanaZip](https://github.com/M2Team/NanaZip) · [Tauri](https://github.com/tauri-apps/tauri) · [infer](https://github.com/bojand/infer) · [trash-rs](https://github.com/Byron/trash-rs) · [encoding_rs](https://github.com/hsivonen/encoding_rs) · [lucide](https://github.com/lucide-icons/lucide) · [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss) · 交互参考 [PowerToys PowerRename](https://github.com/microsoft/PowerToys)、[Keka](https://github.com/aonez/Keka)、[Files](https://github.com/files-community/Files)

## License

[MIT](LICENSE)

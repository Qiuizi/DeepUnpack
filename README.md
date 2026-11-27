<div align="center">

<img src="src-tauri/icons/128x128.png" width="96" alt="DeepUnpack" />

# DeepUnpack · 解到底

**多层嵌套、带密码、伪装后缀的压缩包，一键解到底。** 解完直接分类筛选、预览，再批量重命名、整理。

Tauri 2 · React · TypeScript · Rust · 7-Zip / NanaZip

</div>

---

## 它解决什么问题

网上下载的资源经常是「压缩包套压缩包」：外层 7z 套着改成 `.jpg` 的 zip，里面再套一个加密 rar，每层密码还不一样，还有分卷。
DeepUnpack 把这件事变成**拖进去、点一下**：

1. **一键解到底**：自动识别真实格式、自动试密码、逐层递归，直到只剩下正常文件。
2. **筛选与预览**：按图片 / 视频 / 音频 / 文档分类，网格画廊或列表，内置看图、播视频、听音频、看文本。
3. **批量重命名与整理**：规则叠加、实时对照、冲突标红、一键执行、一键撤销；批量移动、按类型归类、批量删除（进回收站）。

**全流程都能批量操作**：批量入队、批量解压、批量重试，批量勾选（全选 / 反选 / Shift 连选），批量整理，批量重命名。

## 功能特性

### 1. 一键解到底

| 能力 | 说明 |
| --- | --- |
| 批量入队 | 拖入或选择多个压缩包 / 文件夹；文件夹会**递归扫描**出所有压缩包 |
| 分卷归组 | `.7z.001`、`.zip.001`、`.part1.rar`、`.part01.rar`、`.r00`、`.z01` 自动归组，只把首卷入队；拖入后续卷会自动找回首卷 |
| 魔数识别 | 用 [`infer`](https://github.com/bojand/infer) 读文件头判断真实格式，识破伪装成 `.jpg` / `.pdf` / 无后缀的 zip / 7z / rar / gz / bz2 / xz / tar / zst；`docx` / `xlsx` / `epub` / `jar` 等 zip 容器文档不会被误拆 |
| 递归到底 | 逐层扫描输出目录里新出现的压缩包继续解，直到没有压缩包为止 |
| 智能试密码 | 依次尝试：**无密码 → 本次候选密码 → 文件名提示（如 `资料【密码：abc】.zip`）→ 旁路密码文件 → 密码本**；用 `7z t` 先探测，命中再解压；上一层命中的密码会优先用于下一层 |
| 旁路密码文件 | 自动读取同目录的 `<包名>.pwd.txt`、`passwords.txt`、`password.txt`、`密码.txt`、`解压密码.txt` 等（支持 `解压密码：xxx` 这种写法，UTF-8 / GBK 均可）——包括压缩包**内部**附带的密码文件 |
| 失败隔离 | 密码全不对的包进入「需要密码」，**不中断队列**；可单独补密码重试，也可「重试失败项」批量重跑，只重试失败的那一层，不会重复解已完成的层 |
| 密码本 | 本地持久化（app data 目录），按命中次数排序，命中后自动记住 |
| 安全门限 | 最大递归深度（默认 10）、累计解压体积上限（默认 20 GB，解压前用 `7z l` 预估）、路径穿越拦截（`..` / 绝对路径 / 盘符）、移除符号链接、内容指纹防自引用死循环（如 droste.zip） |
| 整理选项 | 清理中间层压缩包（默认开，**绝不删除你的原始压缩包**）· 展平单层嵌套目录（`a/a/files` → `a/files`）· 清理 `__MACOSX` / `.DS_Store` / `Thumbs.db` / `desktop.ini` |
| 实时进度 | 逐层进度条、当前层数、彩色日志；完成后「查看结果」或「全部结果去预览」一键跳到筛选页 |
| 可中止 | 一键停止当前任务（结束 7z 进程）|

### 2. 筛选与预览

- 加载刚解压的结果目录（支持**一次加载多个结果目录**），或随时选择 / 拖入任意目录；可选是否包含子文件夹。
- 分类筛选：**全部 / 图片 / 视频 / 音频 / 文档 / 压缩包 / 其他**，带数量徽章；关键词搜索；按名称（自然排序）/ 大小 / 时间排序。
- **网格画廊 / 列表**两种视图。
- 预览：
  - 图片：缩略图 + 灯箱（滚轮 / `+` `-` 缩放、双击放大、拖动平移、`←` `→` 切换）
  - 视频：FFmpeg 生成缩略图（缓存在临时目录，没装 FFmpeg 时降级为图标）+ 内置播放器
  - 音频：内置播放器
  - 文本 / 代码 / JSON / Markdown / 字幕：内置预览，自动识别 UTF-8 / UTF-16 / GBK，只读前 200 KB 防卡顿
- 快捷操作：在资源管理器中定位（`explorer /select`）、复制路径、用默认程序打开、**F2 / ✏️ 内联改名**。
- **批量操作栏**（勾选后浮现）：送去批量重命名 · 移动到… · 一键按类型归类（图片 / 视频 / 音频 / 文档 / 压缩包 / 其他）· 复制路径 · 删除（默认进回收站，需确认；可选永久删除）。
- 选择：单选、全选当前筛选结果（`Ctrl+A`）、反选、`Shift` 连选、`Esc` 取消、`Delete` 删除。
- 移动 / 归类同样写入撤销日志，可一键撤销。

### 3. 批量重命名

- 规则可叠加：**查找替换**（纯文本 / 正则，支持 `$1` 分组，可区分大小写）· **前缀 / 后缀** · **自动编号**（起始、步长、补零、放前面 / 后面 / 替换主名、分隔符）· **大小写**（保持 / 小写 / 大写 / 首字母大写）· **扩展名**（保持 / 小写 / 大写 / 自定义）。
- 左边调规则，右边**实时对照** `原文件名 → 新文件名`；可对**全部或勾选的子集**执行。
- 自动标红并**禁止执行**：本批次重名、目标已存在、Windows 非法字符 `<>:"/\|?*`、保留名 `CON / PRN / AUX / NUL / COM1-9 / LPT1-9`、空格或点结尾。
- **两阶段落盘**：先全部改成临时名再改成目标名，`1→2、2→3` 这类循环改名也安全；中途失败自动回滚。
- **一键撤销**：每次操作写入本地撤销日志（保留最近 30 次）。

## 架构

```
DeepUnpack/
├─ src/                        # 前端 React + TypeScript + Tailwind CSS 4
│  ├─ App.tsx                  # 顶栏、三步 Tab、全局拖放分发、密码本 / 设置入口
│  ├─ pages/
│  │  ├─ UnpackPage.tsx        # ① 一键解到底：拖拽区、整理开关、候选密码、批量队列
│  │  ├─ BrowsePage.tsx        # ② 筛选与预览：分类 / 搜索 / 排序 / 网格 & 列表 / 批量操作栏
│  │  └─ RenamePage.tsx        # ③ 批量重命名：规则面板 + 实时对照表 + 撤销
│  ├─ components/              # ui 基础组件、预览灯箱、缩略图、密码本、设置
│  └─ lib/                     # api（invoke 封装）、类型、useJobs（队列与事件）
└─ src-tauri/                  # 后端 Rust（Tauri 2）
   ├─ src/
   │  ├─ lib.rs                # Tauri 命令注册、设置 / 密码本 / 撤销日志路径
   │  ├─ sevenzip.rs           # 7z / NanaZip 探测、t / l / x 调用、进度解析
   │  ├─ detect.rs             # 魔数识别、分卷归组、输出目录命名
   │  ├─ extractor.rs          # 递归解到底引擎、安全门限、清理与展平、失败重试
   │  ├─ passwords.rs          # 密码本、旁路密码文件、文件名密码提示
   │  ├─ files.rs              # 目录扫描与分类、文本预览、FFmpeg 缩略图、资源管理器定位
   │  ├─ renamer.rs            # 重命名规则、校验、执行
   │  ├─ batch.rs              # 批量移动、按类型归类、批量删除（回收站）
   │  └─ journal.rs            # 撤销日志与两阶段移动
   └─ tests/e2e.rs             # 端到端测试（真实 7z 构造嵌套加密伪装包）
```

- 解压引擎不重复造轮子：直接调用 **7-Zip / NanaZip** 命令行（格式最全、最稳），Rust 负责调度、识别和安全控制。
- 密码探测永远带 `-p`（无密码时传占位密码），7z 不会卡在交互式输入。
- 前后端通过 Tauri command + event（`extract://event`）通信；媒体预览走 Tauri `asset` 协议。
- 数据只存在本机：`%APPDATA%\com.qiuizi.deepunpack\`（`settings.json`、`passwords.json`、`undo-journal.json`）。

## 环境要求

- Windows 10 / 11（WebView2）
- [7-Zip](https://www.7-zip.org/) 或 [NanaZip](https://github.com/M2Team/NanaZip)（自动探测 `C:\Program Files\7-Zip\7z.exe`、WindowsApps 下的 `NanaZipC.exe` / `7z.exe` 以及 PATH；也可在设置里指定）
- 可选：[FFmpeg](https://ffmpeg.org/)（视频缩略图）

## 本地开发与构建

```bash
# 依赖：Node.js 20+、pnpm、Rust stable（MSVC 工具链）
pnpm install

pnpm tauri dev        # 开发模式
pnpm build            # 前端类型检查 + 打包
pnpm tauri build      # 发布构建（生成 deep-unpack.exe 与 NSIS 安装包）

cd src-tauri
cargo test            # 单元测试 + 端到端测试（需要本机有 7z）
```

构建产物：

- 可执行文件：`src-tauri/target/release/deep-unpack.exe`
- 安装包：`src-tauri/target/release/bundle/nsis/DeepUnpack_0.1.0_x64-setup.exe`

## 测试覆盖

`cargo test` 包含真实端到端测试（调用本机 7z 现场构造测试数据）：

- **3 层嵌套 + 每层不同密码 + 中间层伪装成 `.jpg`**：`outer.7z`（密码在本次候选里）→ `photo.jpg`（实为 zip，密码只在密码本里）→ `layer3.7z`（头加密，密码在第 2 层内附带的 `密码.txt` 里）→ `secret.txt`。断言内容正确、中间层已清理、无残留压缩包、原始外层包逐字节不变。
- 关闭清理时保留中间层；缺密码被隔离，补密码后重试只续解失败层；顶层密码错误不留空目录。
- 真实 `-v20k` 分卷包的归组、找全分卷与解压；分卷命名规则；伪装成 `.pdf` / 无后缀的 zip 识别，`docx` 不误判。
- 批量重命名：循环改名 `1.txt→2.txt、2.txt→3.txt`、子集执行、重名 / 已存在 / 非法字符 / 保留名拦截、单文件改名、一键撤销完整恢复。
- 批量整理：移动（同名自动加 `(1)`）、按类型归类、撤销、批量删除与失败项报告。

## 参考与致谢

- [7-Zip](https://www.7-zip.org/) / [NanaZip](https://github.com/M2Team/NanaZip)：解压引擎
- [Tauri](https://github.com/tauri-apps/tauri)：桌面应用框架
- [infer](https://github.com/bojand/infer)：魔数识别 · [trash-rs](https://github.com/Byron/trash-rs)：回收站 · [encoding_rs](https://github.com/hsivonen/encoding_rs)：GBK 解码
- [lucide](https://github.com/lucide-icons/lucide)：图标 · [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss)：样式
- 批量重命名的交互参考了 [PowerToys PowerRename](https://github.com/microsoft/PowerToys)

## License

[MIT](LICENSE)

/**
 * 轻量 i18n：简体中文（默认，文案即 key）/ English。
 *
 * - 组件里直接调用 `t("中文文案", ...参数)`，`{0}`、`{1}` 为占位符；
 * - 语言持久化到 localStorage（`deepunpack-lang`），切换后由 `I18nProvider` 触发整棵界面重新渲染；
 * - 未收录的文案原样返回中文，保证不会出现空白。
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { isDemo } from "./env";

export type Lang = "zh" | "en";
const KEY = "deepunpack-lang";

const EN: Record<string, string> = {
  "外观：跟随系统": "Appearance: System",
  "外观：浅色": "Appearance: Light",
  "外观：深色": "Appearance: Dark",
  "最小化": "Minimize",
  "还原": "Restore",
  "最大化": "Maximize",
  "关闭": "Close",
  "解到底": "Deep Unpack",
  "筛选预览": "Browse",
  "批量重命名": "Batch Rename",
  "{0}（点击切换）": "{0} (click to switch)",
  "密码本": "Password Book",
  "设置": "Settings",
  "已添加 {0} 个密码": "Added {0} password(s)",
  "这些密码已经在密码本里了": "These passwords are already in the book",
  "解压时依次尝试": "When extracting, DeepUnpack tries",
  "无密码 → 本次候选 → 旁路密码文件 → 密码本": "no password → session candidates → sidecar password files → password book",
  "搜索 {0} 个密码": "Search {0} passwords",
  "没有匹配的密码": "No matching passwords",
  "还没有密码。常用的解压密码放这里，以后全自动。": "No passwords yet. Add the ones you use often and unpacking becomes fully automatic.",
  "命中 {0} 次": "{0} hit(s)",
  "未命中": "Never used",
  "隐藏": "Hide",
  "查看": "Show",
  "复制": "Copy",
  "已复制密码": "Password copied",
  "删除": "Delete",
  "新增密码，回车添加；可一次粘贴多行": "New password, press Enter; paste multiple lines at once",
  "添加": "Add",
  "已改名为 {0}": "Renamed to {0}",
  "撤销": "Undo",
  "撤销失败：{0}": "Undo failed: {0}",
  "· 仅显示前 200 KB": "· showing first 200 KB only",
  "此类型暂不支持内置预览": "No built-in preview for this file type",
  "用默认程序打开": "Open with default app",
  "点击改名（F2）": "Click to rename (F2)",
  "缩小": "Zoom out",
  "放大": "Zoom in",
  "已复制路径": "Path copied",
  "复制路径": "Copy path",
  "在资源管理器中显示": "Show in Explorer",
  "定位": "Reveal",
  "关闭（Esc / Space）": "Close (Esc / Space)",
  "上一个": "Previous",
  "下一个": "Next",
  "内置 7-Zip 引擎（开箱即用）": "Built-in 7-Zip engine (works out of the box)",
  "自定义路径": "Custom path",
  "环境变量 DEEPUNPACK_7Z": "DEEPUNPACK_7Z environment variable",
  "系统已安装的 7-Zip / NanaZip": "System 7-Zip / NanaZip",
  "快速预览": "Quick Look",
  "全选": "Select all",
  "搜索文件名": "Search file names",
  "改名": "Rename",
  "预览中切换": "Switch in preview",
  "移至回收站": "Move to Recycle Bin",
  "用 DeepUnpack 解到底": "Deep unpack with DeepUnpack",
  "已添加到资源管理器右键菜单": "Added to the Explorer context menu",
  "已从右键菜单移除": "Removed from the context menu",
  "正在读取注册状态…": "Reading registration status…",
  "仅 Windows 可用": "Windows only",
  "已注册：在文件或文件夹上右键 →「用 DeepUnpack 解到底」": "Registered: right-click a file or folder → “Deep unpack with DeepUnpack”",
  "已注册，但指向其他位置的程序：{0}": "Registered, but points to another copy: {0}",
  "未注册。开启后可在文件 / 文件夹上右键直接解到底（仅当前用户，无需管理员）": "Not registered. Turn on to deep-unpack straight from the right-click menu (current user only, no admin needed)",
  "可执行文件": "Executable",
  "设置已保存": "Settings saved",
  "浏览…": "Browse…",
  "取消": "Cancel",
  "保存": "Save",
  "外观": "Appearance",
  "语言": "Language",
  "简体中文": "简体中文",
  "主题": "Theme",
  "跟随系统": "System",
  "浅色": "Light",
  "深色": "Dark",
  "引擎": "Engines",
  "路径留空时自动选择：自定义路径 → 内置 7-Zip → 系统安装的 7-Zip / NanaZip。FFmpeg 只用于生成视频缩略图，没有也能正常播放。": "Leave empty to auto-select: custom path → built-in 7-Zip → system 7-Zip / NanaZip. FFmpeg is only used for video thumbnails; videos play fine without it.",
  "解压引擎（7-Zip）": "Extraction engine (7-Zip)",
  "未检测到 7-Zip 引擎，请重新安装 DeepUnpack 或指定 7z.exe": "No 7-Zip engine found. Reinstall DeepUnpack or point to a 7z.exe",
  "留空使用内置引擎，例如 C:\\Program Files\\7-Zip\\7z.exe": "Leave empty to use the built-in engine, e.g. C:\\Program Files\\7-Zip\\7z.exe",
  "视频缩略图（FFmpeg，可选）": "Video thumbnails (FFmpeg, optional)",
  "未检测到：视频仍可播放，只是没有缩略图": "Not found: videos still play, just without thumbnails",
  "自动从 PATH 探测 ffmpeg.exe": "Auto-detect ffmpeg.exe from PATH",
  "系统集成": "System integration",
  "右键菜单写入当前用户注册表 HKCU\\Software\\Classes，随时可关闭；多选文件时会一起加入队列。": "The menu is written to HKCU\\Software\\Classes for the current user only and can be removed any time; multi-selected files are queued together.",
  "Windows 资源管理器右键菜单": "Windows Explorer context menu",
  "指向当前程序": "Point to this copy",
  "修复": "Fix",
  "快捷键": "Shortcuts",
  "关于": "About",
  "官网": "Website",
  "内置 · 开箱即用": "Built-in · ready",
  "DeepUnpack · 解到底": "DeepUnpack",
  "版本 {0} · MIT 开源 · 全部本地离线处理": "Version {0} · MIT licensed · 100% local & offline",
  "{0} 分 {1} 秒": "{0}m {1}s",
  "已加入 {0} 个压缩包": "Queued {0} archive(s)",
  "（{0} 个已在队列中）": " ({0} already queued)",
  "没有发现压缩包": "No archives found",
  "{0} 个文件不是压缩包，已跳过": "Skipped {0} file(s) that are not archives",
  "批量完成：成功 {0} 个": "Batch done: {0} succeeded",
  "，待处理 {0} 个": ", {0} pending",
  "全部": "All",
  "图片": "Images",
  "视频": "Videos",
  "音频": "Audio",
  "文档": "Docs",
  "压缩包": "Archives",
  "其他": "Other",
  "已撤销：{0}": "Undone: {0}",
  "把 {0} 个文件移动到…": "Move {0} file(s) to…",
  "{0} 个移动失败：{1}": "{0} failed to move: {1}",
  "已移动 {0} 个文件": "Moved {0} file(s)",
  "归类到哪个目录？将在其中创建 图片/视频/音频/文档… 子文件夹": "Organize into which folder? Sub-folders like Images/Videos/Audio/Docs… will be created",
  "{0} 个归类失败：{1}": "{0} failed to organize: {1}",
  "已按类型归类 {0} 个文件": "Organized {0} file(s) by type",
  "{0} 个删除失败：{1}": "{0} failed to delete: {1}",
  "已将 {0} 个文件移入回收站": "Moved {0} file(s) to the Recycle Bin",
  "已永久删除 {0} 个文件": "Permanently deleted {0} file(s)",
  "选择要浏览的目录": "Choose folders to browse",
  "选择一个文件夹，开始筛选与预览": "Pick a folder to filter and preview",
  "也可以把文件夹拖进来，或在「解到底」完成后点「查看结果」直接跳过来。": "You can also drop a folder here, or click “View results” after an unpack finishes.",
  "打开文件夹": "Open folder",
  "移除": "Remove",
  "包含子文件夹": "Include sub-folders",
  "刷新": "Refresh",
  "排序方式": "Sort by",
  "按名称": "Name",
  "按大小": "Size",
  "按时间": "Date",
  "升序": "Ascending",
  "降序": "Descending",
  "网格": "Grid",
  "列表": "List",
  "{0} 个文件 · {1}": "{0} files · {1}",
  "· 文件过多，仅显示前 50000 个": "· too many files, showing the first 50,000",
  "反选": "Invert",
  "预览": "Preview",
  "连选": "Range select",
  "没有匹配的文件": "No matching files",
  "改名（F2）": "Rename (F2)",
  "名称": "Name",
  "位置": "Location",
  "大小": "Size",
  "类型": "Type",
  "修改时间": "Modified",
  "再显示 {0} 个（共 {1}）": "Show {0} more ({1} total)",
  "已选 {0} 项": "{0} selected",
  "送去重命名": "Send to Rename",
  "移动": "Move",
  "按类型归类": "Organize by type",
  "已复制 {0} 个路径": "Copied {0} path(s)",
  "取消选择（Esc）": "Clear selection (Esc)",
  "取消选择": "Clear selection",
  "删除 {0} 个文件？": "Delete {0} file(s)?",
  "永久删除": "Delete permanently",
  "默认移入系统回收站，可以随时从回收站恢复。": "Files go to the Recycle Bin by default and can be restored any time.",
  "… 还有 {0} 个": "… and {0} more",
  "永久删除（不进回收站，无法恢复）": "Delete permanently (skip Recycle Bin, cannot be undone)",
  "已更新预设「{0}」": "Updated preset “{0}”",
  "已保存预设「{0}」": "Saved preset “{0}”",
  "已删除预设「{0}」": "Deleted preset “{0}”",
  "规则预设": "Presets",
  "把当前规则组合保存为预设": "Save the current rule combination as a preset",
  "保存当前": "Save current",
  "预设名称，回车保存": "Preset name, press Enter to save",
  "套用预设「{0}」": "Apply preset “{0}”",
  "删除预设": "Delete preset",
  "把常用的规则组合存起来，下次一键套用": "Save rule combinations you use often and apply them in one click",
  "选择要重命名的文件": "Choose files to rename",
  "选择文件夹（添加其中的文件，不含子文件夹）": "Choose a folder (adds its files, not sub-folders)",
  "已撤销「{0}」：恢复 {1} 个": "Undid “{0}”: restored {1}",
  "，{0} 个失败": ", {0} failed",
  "已重命名 {0} 个文件": "Renamed {0} file(s)",
  "重命名规则": "Rename rules",
  "重置": "Reset",
  "已套用预设「{0}」": "Applied preset “{0}”",
  "查找与替换": "Find & replace",
  "支持正则与 $1 分组引用": "Regex and $1 group references supported",
  "正则，例如 IMG_(\\d+)": "Regex, e.g. IMG_(\\d+)",
  "查找": "Find",
  "正则表达式": "Regular expression",
  "区分大小写": "Match case",
  "替换为，可用 $1 引用分组": "Replace with, $1 refers to groups",
  "替换为（留空即删除）": "Replace with (empty = delete)",
  "前缀与后缀": "Prefix & suffix",
  "在文件名前后追加文字": "Add text before or after the name",
  "前缀": "Prefix",
  "后缀（扩展名前）": "Suffix (before extension)",
  "自动编号": "Numbering",
  "{0}{1}文件名，可调起始、步长与补零": "{0}{1}name — start, step and zero padding",
  "起始": "Start",
  "步长": "Step",
  "补零位数": "Padding",
  "放前面": "Before",
  "放后面": "After",
  "替换主名": "Replace name",
  "分隔": "Sep",
  "大小写": "Case",
  "小写 / 大写 / 首字母大写": "lower / UPPER / Title Case",
  "保持": "Keep",
  "小写": "lower",
  "大写": "UPPER",
  "首字母大写": "Title Case",
  "扩展名": "Extension",
  "统一大小写或改成指定后缀": "Normalize case or change to a given extension",
  "自定义": "Custom",
  "存在冲突，请先修正标红项": "There are conflicts — fix the items in red first",
  "应用重命名（{0} 项）": "Rename {0} item(s)",
  "撤销：{0}": "Undo: {0}",
  "没有可撤销的操作": "Nothing to undo",
  "撤销上次": "Undo last",
  "上次：{0}": "Last: {0}",
  "所有改名都可一键撤销": "Every rename can be undone in one click",
  "{0} 个文件": "{0} files",
  "· 选中 {0}": "· {0} checked",
  "· 将改名 {0}": "· {0} will change",
  "· 冲突 {0}": "· {0} conflicts",
  "添加文件": "Add files",
  "添加文件夹": "Add folder",
  "按文件名自然排序（影响编号顺序）": "Natural sort by name (affects numbering order)",
  "排序": "Sort",
  "清空": "Clear",
  "{0} 个冲突，已禁止执行：{1} → {2}（{3}）": "{0} conflict(s), renaming blocked: {1} → {2} ({3})",
  "添加要重命名的文件": "Add files to rename",
  "在「筛选预览」里勾选后点「送去重命名」，或直接拖入文件。左边调规则，右边实时看效果。": "Select files in Browse and click “Send to Rename”, or drop files here. Tweak rules on the left, see results live on the right.",
  "原文件名": "Original name",
  "新文件名": "New name",
  "状态": "Status",
  "已排除": "Excluded",
  "重名冲突": "Name conflict",
  "将改名": "Will rename",
  "不变": "Unchanged",
  "从列表移除": "Remove from list",
  "等待中": "Queued",
  "解压中 {0}%": "Extracting {0}%",
  "解压中": "Extracting",
  "已完成 · {0} 个文件": "Done · {0} files",
  "已完成": "Done",
  "部分完成": "Partially done",
  "需要密码": "Password needed",
  "失败": "Failed",
  "已取消": "Cancelled",
  "添加…": "Add…",
  "{0} 个分卷": "{0} volumes",
  "第 {0} 层": "Layer {0}",
  "{0} 层": "{0} layers",
  "解压": "Extract",
  "重试": "Retry",
  "打开输出目录": "Open output folder",
  "查看结果": "View results",
  "详情": "Details",
  "从队列移除（不会删除文件）": "Remove from queue (files are kept)",
  "补充密码": "Add password",
  "输入密码后回车，可多个": "Type a password and press Enter; add several",
  "用这里补充的密码 + 上方候选密码 + 密码本重试": "Retry with these passwords + session candidates + password book",
  "缺密码": "Needs password",
  "输出目录": "Output",
  " · 命中密码 {0} 个": " · {0} password(s) matched",
  "暂无日志": "No logs yet",
  "选择压缩包（可多选）": "Choose archives (multi-select)",
  "选择文件夹（将扫描其中所有压缩包）": "Choose folders (all archives inside will be scanned)",
  "选择输出根目录": "Choose output root folder",
  "没有找到 7-Zip 解压引擎（内置引擎缺失且系统未安装），暂时无法解压。": "No 7-Zip engine found (built-in engine missing and none installed), so extraction is unavailable.",
  "去设置": "Open Settings",
  "松手，加入队列": "Release to queue",
  "继续拖入压缩包或文件夹": "Drop more archives or folders",
  "拖入压缩包或文件夹，一次解到底": "Drop archives or folders — unpack all the way down",
  "自动识别伪装后缀、分卷与多层加密": "Detects disguised extensions, split volumes and nested encryption",
  "，文件夹会扫描出其中全部压缩包": "; folders are scanned for every archive inside",
  "选择文件": "Choose files",
  "选择文件夹": "Choose folder",
  "清理中间包": "Clean intermediates",
  "只删除解压过程中产生的中间层压缩包，绝不删除你的原始压缩包": "Only deletes intermediate archives produced while unpacking — never your original archives",
  "展平目录": "Flatten folders",
  "清理垃圾": "Remove junk",
  "记住密码": "Remember passwords",
  "命中的密码自动存入密码本": "Passwords that work are saved to the password book",
  "候选密码，回车添加": "Candidate passwords, press Enter",
  "高级选项": "Advanced",
  "最大递归深度": "Max depth",
  "累计体积上限（GB，0 = 不限）": "Total size cap (GB, 0 = unlimited)",
  "防压缩炸弹：解出的内容累计超过这个体积就停止。填 0 表示不限制": "Zip-bomb guard: stop once extracted content exceeds this size. 0 = no limit",
  "输出位置": "Output location",
  "压缩包同目录（默认）": "Next to the archive (default)",
  "恢复默认": "Reset to default",
  "队列": "Queue",
  "{0} 项": "{0} items",
  "· 待解压 {0}": "· {0} queued",
  "· 完成 {0}": "· {0} done",
  "· 待处理 {0}": "· {0} pending",
  "停止": "Stop",
  "全部解压（{0}）": "Extract all ({0})",
  "全部解压": "Extract all",
  "用当前候选密码和各自补充的密码，批量重跑所有失败 / 缺密码项": "Re-run every failed / password-needed item with the current candidates and per-item passwords",
  "重试失败项": "Retry failed",
  "把所有解压结果一起加载到「筛选预览」": "Load all results into Browse",
  "全部结果去预览": "Browse results",
  "清空已完成": "Clear done",
  "清空队列（不会删除任何文件）": "Clear queue (no files are deleted)",
  "收起详细日志": "Hide detailed log",
  "展开详细日志（{0} 条）": "Show detailed log ({0})",
  "，命中后自动提升优先级。密码只保存在本机，并用 Windows DPAPI 加密。": "; hits are promoted automatically. Passwords stay on this PC, encrypted with Windows DPAPI.",
};

function readLang(): Lang {
  if (isDemo) {
    const q = new URLSearchParams(window.location.search).get("lang");
    if (q === "en" || q === "zh") return q;
  }
  try {
    const v = localStorage.getItem(KEY);
    if (v === "en" || v === "zh") return v;
  } catch {
    /* ignore */
  }
  return "zh";
}

let current: Lang = typeof window !== "undefined" ? readLang() : "zh";

function format(s: string, args: unknown[]): string {
  return args.length ? s.replace(/\{(\d+)\}/g, (m, i) => (Number(i) < args.length ? String(args[Number(i)]) : m)) : s;
}

/** 按指定语言翻译。 */
export function tIn(lang: Lang, key: string, ...args: unknown[]): string {
  return format(lang === "en" ? (EN[key] ?? key) : key, args);
}

/** 按当前界面语言翻译。 */
export function t(key: string, ...args: unknown[]): string {
  return tIn(current, key, ...args);
}

export function getLang(): Lang {
  return current;
}

/** 仅供测试 / 校验脚本使用：列出全部英文词条的 key。 */
export const I18N_KEYS = Object.keys(EN);

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: current, setLang: () => {} });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(current);
  const setLang = useCallback((l: Lang) => {
    current = l;
    setLangState(l);
    try {
      localStorage.setItem(KEY, l);
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
  }, [lang]);
  const value = useMemo(() => ({ lang, setLang }), [lang, setLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const { lang, setLang } = useContext(Ctx);
  // 返回的 t 绑定当前语言，组件订阅了 Context，语言变化时会重新渲染
  const tt = useCallback((key: string, ...args: unknown[]) => tIn(lang, key, ...args), [lang]);
  return { lang, setLang, t: tt };
}

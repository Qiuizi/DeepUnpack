/**
 * 浏览器演示数据（仅用于 README 截图）。
 * 只有在「非 Tauri 浏览器 + URL 显式带 ?demo=」时才会被调用（见 env.ts / api.ts），
 * 桌面端运行时完全不触发。所有路径均为虚构示例，不含任何个人信息。
 */
import type { ArchiveEntry, ExtractEvent, ExtractReport, FileEntry, FileKind, InputItem, InspectResult, Job, PreviewItem, RenameRules } from "./types";
import { demoTour } from "./env";
import { fixMojibake } from "./mojibake";

export const DEMO_ROOT = "D:\\Downloads\\冰岛旅行_2026";

// ---------------- 程序化生成的「照片」（SVG 风景） ----------------

type Palette = { sky: [string, string]; sun: string; layers: [string, string, string]; aurora?: boolean; sea?: boolean };
const PALETTES: Palette[] = [
  { sky: ["#ff9f7a", "#ffe3c4"], sun: "#fff4dc", layers: ["#8c7fa6", "#5a4f7a", "#2c2747"] },
  { sky: ["#8ccfff", "#eaf7ff"], sun: "#ffffff", layers: ["#a9cbe6", "#6f9cc4", "#34618c"] },
  { sky: ["#07142b", "#1b3a63"], sun: "#e9f3ff", layers: ["#1a2d4a", "#11203a", "#081324"], aurora: true },
  { sky: ["#5b5bd6", "#ff9e8f"], sun: "#ffd9b8", layers: ["#7a5aa8", "#4b3b7c", "#231d45"] },
  { sky: ["#bfe9ff", "#f2fff4"], sun: "#fffbe6", layers: ["#86c99a", "#4f9d64", "#23623a"] },
  { sky: ["#7cc4e4", "#e6fbff"], sun: "#ffffff", layers: ["#9aa9b8", "#5f7487", "#2a3a4a"], sea: true },
  { sky: ["#ffc46b", "#fff0cf"], sun: "#fffaf0", layers: ["#c98a5a", "#8f5a3b", "#4a2d1e"] },
  { sky: ["#1d2b53", "#7e5ea8"], sun: "#ffe7f2", layers: ["#3b3166", "#272149", "#120f26"], aurora: true },
  { sky: ["#a7d8f0", "#fdfdfd"], sun: "#ffffff", layers: ["#d7e6ef", "#9db8cb", "#5b7e98"] },
  { sky: ["#ff8a8a", "#ffd2a6"], sun: "#fff1e0", layers: ["#a35f6f", "#6d3c52", "#331d2c"], sea: true },
  { sky: ["#6fd3c7", "#e3fff8"], sun: "#ffffff", layers: ["#5fae9e", "#337f72", "#174d45"] },
  { sky: ["#3a4b8a", "#9fb7ff"], sun: "#f6f8ff", layers: ["#5a6aa8", "#36457c", "#1b2450"] },
];

function ridge(seed: number, base: number, amp: number) {
  let d = `M0 600 L0 ${base}`;
  for (let x = 0; x <= 800; x += 50) {
    const y = base - amp * (0.5 + 0.5 * Math.sin(seed * 1.7 + x / (60 + seed * 7))) * (0.6 + 0.4 * Math.cos(seed + x / 130));
    d += ` L${x} ${y.toFixed(1)}`;
  }
  return d + " L800 600 Z";
}

function sceneSvg(i: number): string {
  const p = PALETTES[i % PALETTES.length];
  const s = i + 1;
  const sunX = 160 + ((s * 137) % 480);
  const sunY = 150 + ((s * 53) % 120);
  const aurora = p.aurora
    ? `<path d="M-50 210 C 150 80, 330 260, 520 120 S 820 140, 860 60" stroke="#5dffb6" stroke-opacity=".55" stroke-width="70" fill="none" filter="url(#b)"/>
       <path d="M-50 260 C 200 160, 380 300, 600 170 S 820 200, 860 130" stroke="#7bc8ff" stroke-opacity=".35" stroke-width="40" fill="none" filter="url(#b)"/>`
    : "";
  const stars = p.aurora
    ? Array.from({ length: 40 }, (_, k) => `<circle cx="${(k * 97 + s * 31) % 800}" cy="${(k * 53 + s * 17) % 300}" r="${k % 3 ? 1 : 1.6}" fill="#fff" opacity=".7"/>`).join("")
    : "";
  const sea = p.sea ? `<rect x="0" y="430" width="800" height="170" fill="${p.layers[1]}" opacity=".85"/><rect x="0" y="430" width="800" height="3" fill="#fff" opacity=".35"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.sky[0]}"/><stop offset="1" stop-color="${p.sky[1]}"/></linearGradient>
    <radialGradient id="s"><stop offset="0" stop-color="${p.sun}"/><stop offset=".35" stop-color="${p.sun}" stop-opacity=".9"/><stop offset="1" stop-color="${p.sun}" stop-opacity="0"/></radialGradient>
    <filter id="b"><feGaussianBlur stdDeviation="18"/></filter>
  </defs>
  <rect width="800" height="600" fill="url(#g)"/>
  ${stars}${aurora}
  <circle cx="${sunX}" cy="${sunY}" r="${p.aurora ? 60 : 120}" fill="url(#s)" opacity="${p.aurora ? 0.5 : 1}"/>
  <path d="${ridge(s, 330, 120)}" fill="${p.layers[0]}"/>
  <path d="${ridge(s + 3, 410, 110)}" fill="${p.layers[1]}"/>
  ${sea}
  <path d="${ridge(s + 7, 500, 90)}" fill="${p.layers[2]}"/>
</svg>`;
}

const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

// ---------------- 文件列表 ----------------

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 6, 12, 1, 30);
const IMAGES = [
  "黑沙滩日出.jpg",
  "冰河湖_浮冰.jpg",
  "极光_雷克雅未克.jpg",
  "斯奈山半岛黄昏.jpg",
  "苔原公路.jpg",
  "海鹦悬崖.jpg",
  "火山口湖.jpg",
  "教堂山极光.jpg",
  "钻石沙滩.jpg",
  "西峡湾日落.jpg",
  "蓝湖温泉.jpg",
  "斯科加瀑布.jpg",
];

interface DemoFile extends FileEntry {
  art?: number;
}

function mk(name: string, kind: FileKind, size: number, relDir: string, k: number, art?: number): DemoFile {
  const ext = name.split(".").pop()!.toLowerCase();
  return {
    path: `${DEMO_ROOT}\\${relDir ? relDir + "\\" : ""}${name}`,
    name,
    ext,
    size,
    modified: T0 + k * DAY * 0.37,
    kind,
    relDir,
    isText: ext === "txt" || ext === "md",
    art,
  };
}

const FILES: DemoFile[] = [
  ...IMAGES.map((n, i) => mk(n, "image", 2_400_000 + ((i * 787_123) % 6_800_000), "", i, i)),
  mk("航拍_冰川.mp4", "video", 486_000_000, "视频", 12, 1),
  mk("极光延时.mov", "video", 1_240_000_000, "视频", 13, 7),
  mk("旅途配乐.flac", "audio", 38_400_000, "音乐", 14),
  mk("行程单.pdf", "document", 1_820_000, "资料", 15),
  mk("住宿与租车.xlsx", "document", 96_000, "资料", 16),
  mk("说明.txt", "document", 2_100, "资料", 17),
  mk("RAW_原片备份.7z", "archive", 3_620_000_000, "资料", 18),
];

const BY_PATH = new Map(FILES.map((f) => [f.path, f]));

export function demoFileSrc(path: string): string {
  const key = path.startsWith("demo-thumb:") ? path.slice("demo-thumb:".length) : path;
  const f = BY_PATH.get(key);
  return svgUrl(sceneSvg(f?.art ?? 0));
}

/** 浏览页默认选中项（展示底部悬浮批量栏）。 */
export const demoBrowseSelected = [0, 2, 3, 7].map((i) => FILES[i].path);

// ---------------- 解压队列 ----------------

const report = (r: Partial<ExtractReport> & Pick<ExtractReport, "status" | "message">): ExtractReport => ({
  source: "",
  outputDir: null,
  layers: 0,
  archivesExtracted: 0,
  filesCount: 0,
  totalBytes: 0,
  usedPasswords: [],
  failed: [],
  elapsedMs: 0,
  ...r,
});

export function demoJobs(): Job[] {
  if (demoTour) return [];
  const base = "D:\\Downloads\\";
  const logs = (xs: [number, "info" | "warn" | "success" | "error", string][]) => xs.map(([depth, level, message], i) => ({ t: T0 + i * 1000, depth, level, message }));
  return [
    {
      id: "d1",
      source: base + "冰岛旅行_2026.7z.001",
      name: "冰岛旅行_2026.7z.001",
      size: 7_812_000_000,
      volumes: 4,
      status: "success",
      percent: 100,
      depth: 3,
      current: null,
      extraPasswords: [],
      logs: logs([
        [1, "info", "识别为 7z 分卷（4 卷），开始解压"],
        [1, "success", "第 1 层完成，命中候选密码"],
        [2, "info", "发现嵌套压缩包 照片.part1.rar（伪装为 .jpg）"],
        [2, "success", "第 2 层完成，使用包内 密码.txt"],
        [3, "success", "第 3 层完成：已解到底，清理 3 个中间包"],
      ]),
      report: report({ status: "success", outputDir: DEMO_ROOT, layers: 3, archivesExtracted: 5, filesCount: 128, totalBytes: 7_420_000_000, usedPasswords: ["••••"], message: "3 层嵌套 · 已清理中间包", elapsedMs: 18_400 }),
    },
    {
      id: "d2",
      source: base + "课程资料合集.pdf",
      name: "课程资料合集.pdf",
      size: 1_240_000_000,
      volumes: 1,
      status: "running",
      percent: 64,
      depth: 2,
      current: "第 2 周.zip",
      extraPasswords: [],
      logs: logs([
        [1, "warn", "扩展名为 .pdf，魔数识别为 ZIP，按压缩包处理"],
        [2, "info", "正在解压 第 2 周.zip"],
      ]),
    },
    {
      id: "d3",
      source: base + "设计素材_加密.rar",
      name: "设计素材_加密.rar",
      size: 864_000_000,
      volumes: 1,
      status: "needPassword",
      percent: 0,
      depth: 2,
      current: null,
      extraPasswords: [],
      logs: logs([
        [1, "success", "第 1 层完成"],
        [2, "error", "素材包.7z 需要密码：已尝试 14 个候选密码"],
      ]),
      report: report({
        status: "needPassword",
        outputDir: base + "设计素材_加密",
        layers: 1,
        archivesExtracted: 1,
        filesCount: 6,
        message: "第 2 层需要密码",
        failed: [{ path: base + "设计素材_加密\\素材包.7z", reason: "密码错误或缺少密码", needPassword: true, depth: 2 }],
        elapsedMs: 3_200,
      }),
    },
    {
      id: "d4",
      source: base + "项目源码_v2.tar.gz",
      name: "项目源码_v2.tar.gz",
      size: 212_000_000,
      volumes: 1,
      status: "success",
      percent: 100,
      depth: 2,
      current: null,
      extraPasswords: [],
      logs: logs([[2, "success", "tar.gz 两层，已解到底"]]),
      report: report({ status: "success", outputDir: base + "项目源码_v2", layers: 2, archivesExtracted: 2, filesCount: 342, totalBytes: 498_000_000, message: "2 层嵌套 · 已展平目录", elapsedMs: 4_100 }),
    },
    {
      id: "d5",
      source: base + "壁纸合集.zip",
      name: "壁纸合集.zip",
      size: 1_960_000_000,
      volumes: 1,
      status: "queued",
      percent: 0,
      depth: 0,
      current: null,
      extraPasswords: [],
      logs: [],
    },
  ];
}

export const demoSessionPasswords = ["www.example.com", "2026"];

// ---------------- 批量重命名 ----------------

/** 实操动图里额外展示的两个「乱码文件名」（GBK 被按 CP437 解出） */
const TOUR_GARBLED = ["▒∙╡║╫╘╝▌╡╪═╝.pdf", "╓╨╬─╫╓─╗.srt"];

export const demoRenamePaths = [
  "IMG_20260712_0934.JPG",
  "IMG_20260712_1108.JPG",
  "IMG_20260712_1846.JPG",
  "IMG_20260713_0612.JPG",
  "IMG_20260713_0758.JPG",
  "IMG_20260713_2231.JPG",
  "IMG_20260714_1015.JPG",
  "IMG_20260714_1302.JPG",
  "IMG_20260715_0541.JPG",
  "IMG_20260715_2347.JPG",
  "IMG_20260716_0920.JPG",
  "行程单.pdf",
  "IMG_20260716_1533.JPG",
  "IMG_20260717_0811.JPG",
  ...(demoTour ? TOUR_GARBLED : []),
].map((n) => `${DEMO_ROOT}\\${n}`);

export const demoRenameRules: Partial<RenameRules> = {
  find: "IMG_202607(\\d\\d)_",
  replace: "冰岛_7月$1日_",
  useRegex: true,
  extMode: "lower",
};

function emulateRename(paths: string[], r: RenameRules): PreviewItem[] {
  const out = paths.map((path, i) => {
    const oldName = path.split("\\").pop()!;
    const name0 = r.fixEncoding ? (fixMojibake(oldName, r.fixEncoding) ?? oldName) : oldName;
    const dot = name0.lastIndexOf(".");
    let stem = dot > 0 ? name0.slice(0, dot) : name0;
    let ext = dot > 0 ? name0.slice(dot + 1) : "";
    if (r.find) {
      try {
        const re = r.useRegex ? new RegExp(r.find, r.caseSensitive ? "g" : "gi") : new RegExp(r.find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), r.caseSensitive ? "g" : "gi");
        stem = stem.replace(re, r.useRegex ? r.replace : r.replace.replace(/\$/g, "$$$$"));
      } catch {
        /* ignore */
      }
    }
    if (r.caseMode === "lower") stem = stem.toLowerCase();
    if (r.caseMode === "upper") stem = stem.toUpperCase();
    if (r.caseMode === "title") stem = stem.replace(/\b\w/g, (c) => c.toUpperCase());
    stem = r.prefix + stem + r.suffix;
    if (r.numbering.enabled) {
      const n = String(r.numbering.start + i * r.numbering.step).padStart(r.numbering.pad, "0");
      stem = r.numbering.position === "prefix" ? n + r.numbering.separator + stem : r.numbering.position === "suffix" ? stem + r.numbering.separator + n : n;
    }
    if (r.extMode === "lower") ext = ext.toLowerCase();
    if (r.extMode === "upper") ext = ext.toUpperCase();
    if (r.extMode === "custom" && r.customExt) ext = r.customExt.replace(/^\./, "");
    const newName = ext ? `${stem}.${ext}` : stem;
    return { path, oldName, newName, changed: newName !== oldName, error: null as string | null };
  });
  const seen = new Map<string, number>();
  for (const it of out) seen.set(it.newName.toLowerCase(), (seen.get(it.newName.toLowerCase()) ?? 0) + 1);
  for (const it of out) if ((seen.get(it.newName.toLowerCase()) ?? 0) > 1) it.error = "重名冲突";
  return out;
}

// ---------------- 实操动图：模拟解压事件 / 包内浏览 ----------------

type Listener = (e: ExtractEvent) => void;
const listeners = new Set<Listener>();
/** 演示模式下的「extract://event」事件总线 */
export function onDemoEvent(f: Listener): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}
const emit = (e: Omit<ExtractEvent, "jobId"> & { jobId: string }) => listeners.forEach((f) => f(e));

async function tourExtract(jobId: string, source: string): Promise<ExtractReport> {
  const log = async (depth: number, level: ExtractEvent["level"], message: string, wait = 260) => {
    emit({ jobId, kind: "log", level, message, depth, current: null, percent: null });
    await sleep(wait);
  };
  const progress = async (depth: number, current: string, ms: number) => {
    for (let p = 0; p <= 100; p += 10) {
      emit({ jobId, kind: "progress", level: "info", message: "", depth, current, percent: p });
      await sleep(ms / 11);
    }
  };
  await log(1, "info", `第 1 层：解压 ${source}`, 150);
  await log(1, "warn", "扩展名为 .pdf，魔数识别为 7z，按压缩包处理", 180);
  await log(1, "info", "检测到加密，尝试 6 个候选密码…", 240);
  await log(1, "success", "密码命中（剪贴板，第 1 个候选）", 120);
  await progress(1, "冰岛旅行_2026.pdf", 520);
  await log(2, "info", "第 2 层：解压 照片.part1.rar", 120);
  await log(2, "success", "密码命中（第 3 个候选）", 120);
  await progress(2, "照片.part1.rar", 420);
  await log(3, "info", "第 3 层：解压 视频\\航拍.zip", 120);
  await progress(3, "航拍.zip", 300);
  await log(3, "info", "已清理中间层：照片.part1.rar", 150);
  return report({
    status: "success",
    source,
    outputDir: DEMO_ROOT,
    layers: 3,
    archivesExtracted: 4,
    filesCount: FILES.length,
    totalBytes: 7_420_000_000,
    usedPasswords: ["••••"],
    message: `完成：解开 3 层 / 4 个压缩包，得到 ${FILES.length} 个文件`,
    elapsedMs: 3_900,
  });
}

function tourEntries(): ArchiveEntry[] {
  const m = (path: string, size: number, isDir = false): ArchiveEntry => ({ path, size, isDir, modified: isDir ? null : "2026-07-16 21:40:12", encrypted: !isDir });
  return [
    m("照片", 0, true),
    ...IMAGES.map((n, i) => m(`照片\\${n}`, 2_400_000 + ((i * 787_123) % 6_800_000))),
    m("视频", 0, true),
    m("视频\\航拍_冰川.mp4", 486_000_000),
    m("视频\\极光延时.mov", 1_240_000_000),
    m("资料", 0, true),
    m("资料\\行程单.pdf", 1_820_000),
    m("资料\\住宿与租车.xlsx", 96_000),
    m("资料\\说明.txt", 2_100),
    m("资料\\RAW_原片备份.7z", 3_620_000_000),
  ];
}

function tourInspect(source: string): InspectResult {
  const entries = tourEntries();
  const files = entries.filter((e) => !e.isDir);
  return {
    source,
    kind: "7z",
    entries,
    fileCount: files.length,
    dirCount: entries.length - files.length,
    totalSize: files.reduce((s, f) => s + f.size, 0),
    encrypted: true,
    headersEncrypted: false,
    passwordStatus: "found",
    password: "demo",
    fromClipboard: true,
    codePageArg: null,
  };
}

// ---------------- 模拟 invoke ----------------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function demoInvoke(cmd: string, args: Record<string, unknown>): Promise<unknown> {
  switch (cmd) {
    case "get_settings":
      return { sevenZipPath: "", ffmpegPath: "", options: null, contextMenuLabel: "" };
    case "detect_tools":
      return {
        sevenZip: "C:\\Program Files\\DeepUnpack\\resources\\7zip\\7z.exe",
        sevenZipVersion: "7-Zip 26.06 (x64)",
        sevenZipSource: "bundled",
        sevenZipBundled: true,
        ffmpeg: "C:\\Tools\\ffmpeg\\bin\\ffmpeg.exe",
      };
    case "context_menu_status":
    case "set_context_menu":
      return { supported: true, enabled: args.enabled !== false, command: null, upToDate: true, exePath: "C:\\Program Files\\DeepUnpack\\deep-unpack.exe" };
    case "take_startup_paths":
      return [];
    case "expand_inputs": {
      const paths = (args.paths as string[]) ?? [];
      // 演示：没有扩展名的路径当作文件夹，模拟扫描出其中的压缩包
      const isDir = (p: string) => !/\.[^\\.]+$/.test(p);
      const items = paths.flatMap((p): InputItem[] =>
        isDir(p)
          ? ["相册备份.7z.001", "资料/课件合集.rar", "伪装/holiday.jpg"].map((rel) => ({
              path: `${p}\\${rel.replace(/\//g, "\\")}`,
              name: rel.split("/").pop()!,
              size: 1_200_000_000,
              kind: "7z",
              volumes: rel.endsWith(".001") ? 3 : 1,
              origin: p,
            }))
          : [{ path: p, name: p.split("\\").pop() ?? p, size: 7_812_000_000, kind: "7z", volumes: 1, origin: null }],
      );
      if (paths.some(isDir)) await sleep(900);
      return {
        items,
        skipped: [],
        folders: paths.filter(isDir).map((p) => ({ path: p, name: p.split("\\").pop() ?? p, found: 3, files: 1284, dirs: 37, denied: 0, links: 0 })),
        duplicates: 0,
        cancelled: false,
      };
    }
    case "cancel_expand":
      return null;
    case "expand_rename_inputs":
      return { paths: args.paths as string[], folders: [], truncated: false };
    case "inspect_archive":
      await sleep(450);
      return tourInspect(String(args.source));
    case "extract_archive_entries":
      await sleep(700);
      return { outputDir: DEMO_ROOT, filesCount: (args.entries as string[]).length, totalBytes: 96_000_000, files: [] };
    case "extract_job":
    case "retry_job":
      if (demoTour) return tourExtract(String(args.jobId), String(args.source));
      await sleep(1200);
      return report({ status: "success", source: String(args.source), outputDir: DEMO_ROOT, layers: 1, archivesExtracted: 1, filesCount: 24, totalBytes: 1_200_000_000, message: "已解到底", elapsedMs: 1200 });
    case "list_passwords":
      return [
        { password: "www.example.com", note: "", uses: 23, lastUsed: T0 },
        { password: "2026", note: "", uses: 9, lastUsed: T0 - DAY },
        { password: "demo-pass", note: "", uses: 0, lastUsed: 0 },
      ];
    case "add_passwords":
      return 1;
    case "scan_dir":
      return { root: DEMO_ROOT, files: FILES.map(({ art: _a, ...f }) => f), truncated: false };
    case "read_text_preview":
      return { content: "冰岛环岛自驾 · 说明\n\n1. 原片在 RAW_原片备份.7z\n2. 视频已转码为 H.265\n", truncated: false, encoding: "UTF-8", size: 2100 };
    case "video_thumbnail":
      return `demo-thumb:${String(args.path)}`;
    case "preview_rename":
      return emulateRename(args.paths as string[], args.rules as RenameRules);
    case "execute_rename":
      return { renamed: (args.paths as string[]).length, ops: [] };
    case "last_undo":
      return { id: 1, kind: "rename", label: "批量重命名 14 个文件", ops: [] };
    case "undo_last":
      return { restored: 0, failed: [], label: "演示" };
    case "move_files":
    case "organize_by_type":
      return { ok: [], failed: [] };
    case "delete_files":
      return { deleted: [], failed: [], toTrash: true };
    default:
      return null;
  }
}

export type JobStatus = "queued" | "running" | "success" | "partial" | "needPassword" | "failed" | "cancelled";

export interface ExtractOptions {
  maxDepth: number;
  maxTotalBytes: number;
  cleanupIntermediate: boolean;
  flattenSingleDir: boolean;
  removeJunk: boolean;
  rememberPasswords: boolean;
  outputRoot: string | null;
  /** 解压时自动尝试剪贴板里的解压码 */
  useClipboard: boolean;
  /** ZIP 文件名代码页 */
  codePage: CodePage;
  /** 拖入 / 选择文件夹时扫描子文件夹 */
  scanSubfolders: boolean;
  /** 全部完成后自动打开输出文件夹 */
  openOutputWhenDone: boolean;
}

/** ZIP 文件名代码页：auto 交给 7-Zip 判断（UTF-8 标志 / 系统 OEM 代码页） */
export type CodePage = "auto" | "utf8" | "gbk" | "shift_jis" | "big5" | "cp866";
export const CODE_PAGES: { value: CodePage; label: string; hint: string }[] = [
  { value: "auto", label: "自动", hint: "UTF-8 / OEM" },
  { value: "utf8", label: "UTF-8", hint: "65001" },
  { value: "gbk", label: "GBK", hint: "936 · 简体中文" },
  { value: "shift_jis", label: "Shift-JIS", hint: "932 · 日本語" },
  { value: "big5", label: "Big5", hint: "950 · 繁體中文" },
  { value: "cp866", label: "CP866", hint: "866 · Кириллица" },
];

export const DEFAULT_OPTIONS: ExtractOptions = {
  maxDepth: 10,
  /** 累计解压体积上限，0 = 不限制 */
  maxTotalBytes: 200 * 1024 ** 3,
  cleanupIntermediate: true,
  flattenSingleDir: true,
  removeJunk: true,
  rememberPasswords: true,
  outputRoot: null,
  useClipboard: true,
  codePage: "auto",
  scanSubfolders: true,
  openOutputWhenDone: false,
};

export interface FailedItem {
  path: string;
  reason: string;
  needPassword: boolean;
  depth: number;
}

export interface ExtractReport {
  source: string;
  outputDir: string | null;
  status: Exclude<JobStatus, "queued" | "running">;
  layers: number;
  archivesExtracted: number;
  filesCount: number;
  totalBytes: number;
  usedPasswords: string[];
  failed: FailedItem[];
  message: string;
  elapsedMs: number;
}

export interface ExtractEvent {
  jobId: string;
  kind: "log" | "progress";
  level: "info" | "warn" | "error" | "success";
  message: string;
  depth: number;
  current: string | null;
  percent: number | null;
}

export interface LogLine {
  t: number;
  level: ExtractEvent["level"];
  depth: number;
  message: string;
}

export interface Job {
  id: string;
  source: string;
  name: string;
  size: number;
  volumes: number;
  status: JobStatus;
  percent: number;
  depth: number;
  current: string | null;
  logs: LogLine[];
  report?: ExtractReport;
  extraPasswords: string[];
  /** 来自哪个文件夹（拖入 / 选择 / 右键文件夹时） */
  origin?: string | null;
}

export interface InputItem {
  path: string;
  name: string;
  size: number;
  kind: string;
  volumes: number;
  origin: string | null;
}

export interface FolderSummary {
  path: string;
  name: string;
  found: number;
  files: number;
  dirs: number;
  denied: number;
  links: number;
}

export interface ExpandResult {
  items: InputItem[];
  skipped: string[];
  folders: FolderSummary[];
  duplicates: number;
  cancelled: boolean;
}

export interface ScanProgress {
  folder: string;
  files: number;
  found: number;
  current: string;
}

export type FileKind = "image" | "video" | "audio" | "document" | "archive" | "other";

export interface FileEntry {
  path: string;
  name: string;
  ext: string;
  size: number;
  modified: number;
  kind: FileKind;
  relDir: string;
  isText: boolean;
}

export interface ScanResult {
  root: string;
  files: FileEntry[];
  truncated: boolean;
}

export interface TextPreview {
  content: string;
  truncated: boolean;
  encoding: string;
  size: number;
}

export interface PasswordEntry {
  password: string;
  note: string;
  uses: number;
  lastUsed: number;
}

export interface Numbering {
  enabled: boolean;
  start: number;
  step: number;
  pad: number;
  position: "prefix" | "suffix" | "replace";
  separator: string;
}

export interface RenameRules {
  find: string;
  replace: string;
  useRegex: boolean;
  caseSensitive: boolean;
  prefix: string;
  suffix: string;
  numbering: Numbering;
  caseMode: "keep" | "lower" | "upper" | "title";
  extMode: "keep" | "lower" | "upper" | "custom";
  customExt: string;
  /** 修复文件名乱码：原始编码（"" = 关闭），先于其他规则执行 */
  fixEncoding: "" | "gbk" | "shift_jis" | "big5" | "utf8";
}

export const DEFAULT_RULES: RenameRules = {
  find: "",
  replace: "",
  useRegex: false,
  caseSensitive: false,
  prefix: "",
  suffix: "",
  numbering: { enabled: false, start: 1, step: 1, pad: 3, position: "prefix", separator: "_" },
  caseMode: "keep",
  extMode: "keep",
  customExt: "",
  fixEncoding: "",
};

export interface PreviewItem {
  path: string;
  oldName: string;
  newName: string;
  changed: boolean;
  error: string | null;
}

export interface MoveOp {
  from: string;
  to: string;
}

export interface RenameResult {
  renamed: number;
  ops: MoveOp[];
}

export interface JournalEntry {
  id: number;
  kind: string;
  label: string;
  ops: MoveOp[];
}

export interface UndoResult {
  restored: number;
  failed: string[];
  label: string;
}

export interface BatchResult {
  ok: MoveOp[];
  failed: { path: string; reason: string }[];
}

export interface DeleteResult {
  deleted: string[];
  failed: { path: string; reason: string }[];
  toTrash: boolean;
}

export type EngineSource = "custom" | "env" | "bundled" | "system";

export interface Tools {
  sevenZip: string | null;
  sevenZipVersion: string | null;
  /** 7z 引擎来源 */
  sevenZipSource: EngineSource | null;
  /** 是否正在使用随应用内置的 7-Zip */
  sevenZipBundled: boolean;
  ffmpeg: string | null;
}

export interface Settings {
  sevenZipPath: string;
  ffmpegPath: string;
  options: ExtractOptions | null;
  contextMenuLabel?: string;
}

export interface ContextMenuStatus {
  supported: boolean;
  enabled: boolean;
  /** 文件 / 文件夹 / 文件夹空白处三处菜单都已注册 */
  complete: boolean;
  command: string | null;
  upToDate: boolean;
  exePath: string;
}

// ---------------- 免解压浏览 ----------------

export interface ArchiveEntry {
  path: string;
  size: number;
  isDir: boolean;
  modified: string | null;
  encrypted: boolean;
}

export type PasswordStatus = "none" | "found" | "missing";

export interface InspectResult {
  source: string;
  kind: string;
  entries: ArchiveEntry[];
  fileCount: number;
  dirCount: number;
  totalSize: number;
  encrypted: boolean;
  headersEncrypted: boolean;
  passwordStatus: PasswordStatus;
  password: string | null;
  fromClipboard: boolean;
  codePageArg: string | null;
}

export interface ExtractEntriesResult {
  outputDir: string;
  filesCount: number;
  totalBytes: number;
  files: string[];
}

// ---------------- 密码提示 / 掩码猜测 ----------------

export interface GuessHints {
  tokens: string[];
  minLen: number | null;
  maxLen: number | null;
  mask: string;
  prefix: string;
  suffix: string;
  capitalize: boolean;
  appendDigits: boolean;
  appendYears: boolean;
  leet: boolean;
  separators: boolean;
  maxCandidates: number;
}

export interface GuessReport {
  found: string | null;
  noPassword: boolean;
  tried: number;
  total: number;
  truncated: boolean;
  elapsedMs: number;
  cancelled: boolean;
}

export interface GuessProgress {
  jobId: string;
  tried: number;
  total: number;
  percent: number;
}

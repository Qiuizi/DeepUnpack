import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { isDemo } from "./env";
import { demoFileSrc, demoInvoke } from "./demo";
import { translateBackend } from "./backendText";
import type {
  BatchResult,
  ContextMenuStatus,
  DeleteResult,
  ExtractEntriesResult,
  ExpandResult,
  ExtractOptions,
  ExtractReport,
  FailedItem,
  GuessHints,
  GuessReport,
  InspectResult,
  JournalEntry,
  PasswordEntry,
  PreviewItem,
  RenameResult,
  RenameRules,
  ScanResult,
  Settings,
  TextPreview,
  Tools,
  UndoResult,
} from "./types";

/** 桌面端走 Tauri invoke；仅浏览器演示模式（?demo=）走本地模拟数据。 */
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (isDemo) return demoInvoke(cmd, args ?? {}) as Promise<T>;
  return invoke<T>(cmd, args);
}

export const api = {
  getSettings: () => call<Settings>("get_settings"),
  saveSettings: (settings: Settings) => call<void>("save_settings", { settings }),
  detectTools: () => call<Tools>("detect_tools"),
  expandInputs: (paths: string[], recursive = true) => call<ExpandResult>("expand_inputs", { paths, recursive }),
  cancelExpand: () => call<void>("cancel_expand"),
  expandRenameInputs: (paths: string[], recursive: boolean, includeFolders: boolean) =>
    call<{ paths: string[]; folders: string[]; truncated: boolean }>("expand_rename_inputs", { paths, recursive, includeFolders }),
  extractJob: (jobId: string, source: string, options: ExtractOptions, passwords: string[]) =>
    call<ExtractReport>("extract_job", { jobId, source, options, passwords }),
  retryJob: (jobId: string, source: string, outputDir: string, items: FailedItem[], options: ExtractOptions, passwords: string[]) =>
    call<ExtractReport>("retry_job", { jobId, source, outputDir, items, options, passwords }),
  cancelExtract: () => call<void>("cancel_extract"),
  inspectArchive: (source: string, passwords: string[], options: ExtractOptions) => call<InspectResult>("inspect_archive", { source, passwords, options }),
  extractArchiveEntries: (source: string, entries: string[], outputDir: string | null, password: string | null, options: ExtractOptions) =>
    call<ExtractEntriesResult>("extract_archive_entries", { source, entries, outputDir, password, options }),
  guessPassword: (jobId: string, source: string, hints: GuessHints, options: ExtractOptions) =>
    call<GuessReport>("guess_password", { jobId, source, hints, options }),
  cancelGuess: () => call<void>("cancel_guess"),
  listPasswords: () => call<PasswordEntry[]>("list_passwords"),
  addPasswords: (text: string) => call<number>("add_passwords", { text }),
  removePassword: (password: string) => call<void>("remove_password", { password }),
  scanDir: (path: string, recursive: boolean) => call<ScanResult>("scan_dir", { path, recursive }),
  readText: (path: string) => call<TextPreview>("read_text_preview", { path }),
  videoThumb: (path: string) => call<string | null>("video_thumbnail", { path }),
  reveal: (path: string) => call<void>("reveal_path", { path }),
  open: (path: string) => call<void>("open_path", { path }),
  previewRename: (paths: string[], rules: RenameRules) => call<PreviewItem[]>("preview_rename", { paths, rules }),
  executeRename: (paths: string[], rules: RenameRules) => call<RenameResult>("execute_rename", { paths, rules }),
  renameOne: (path: string, newName: string) => call<RenameResult>("rename_one", { path, newName }),
  lastUndo: () => call<JournalEntry | null>("last_undo"),
  undoLast: () => call<UndoResult>("undo_last"),
  moveFiles: (paths: string[], dest: string) => call<BatchResult>("move_files", { paths, dest }),
  organizeByType: (paths: string[], base: string) => call<BatchResult>("organize_by_type", { paths, base }),
  deleteFiles: (paths: string[], permanent: boolean) => call<DeleteResult>("delete_files", { paths, permanent }),
  takeStartupPaths: () => call<string[]>("take_startup_paths"),
  contextMenuStatus: () => call<ContextMenuStatus>("context_menu_status"),
  setContextMenu: (enabled: boolean, label: string) => call<ContextMenuStatus>("set_context_menu", { enabled, label }),
};

/** 文件夹扫描进度事件 */
export const EXPAND_PROGRESS_EVENT = "expand://progress";

/** 密码猜测进度事件 */
export const GUESS_EVENT = "guess://event";

/** 右键菜单 / 第二次启动时后端发出的“有新的待入队路径”通知（路径用 takeStartupPaths 取走） */
export const OPEN_PATHS_EVENT = "deep-unpack://open-paths";

/** 本地文件 → 可在 WebView 中加载的 URL。 */
export function fileSrc(path: string): string {
  if (isDemo) return demoFileSrc(path);
  return convertFileSrc(path);
}

export const REPO_URL = "https://github.com/Qiuizi/DeepUnpack";
export const WEBSITE_URL = "https://deepunpack.vercel.app";

export const RELEASES_URL = `${REPO_URL}/releases`;
export const LATEST_RELEASE_URL = `${REPO_URL}/releases/latest`;

/** 错误对象 → 文案（后端的中文错误会按当前界面语言翻译） */
export function errText(e: unknown): string {
  if (typeof e === "string") return translateBackend(e);
  if (e instanceof Error) return translateBackend(e.message);
  return JSON.stringify(e);
}

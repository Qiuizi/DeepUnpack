import { invoke } from "@tauri-apps/api/core";
import type {
  BatchResult,
  DeleteResult,
  ExtractOptions,
  ExtractReport,
  FailedItem,
  InputItem,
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

export const api = {
  getSettings: () => invoke<Settings>("get_settings"),
  saveSettings: (settings: Settings) => invoke<void>("save_settings", { settings }),
  detectTools: () => invoke<Tools>("detect_tools"),
  expandInputs: (paths: string[]) => invoke<{ items: InputItem[]; skipped: string[] }>("expand_inputs", { paths }),
  extractJob: (jobId: string, source: string, options: ExtractOptions, passwords: string[]) =>
    invoke<ExtractReport>("extract_job", { jobId, source, options, passwords }),
  retryJob: (jobId: string, source: string, outputDir: string, items: FailedItem[], options: ExtractOptions, passwords: string[]) =>
    invoke<ExtractReport>("retry_job", { jobId, source, outputDir, items, options, passwords }),
  cancelExtract: () => invoke<void>("cancel_extract"),
  listPasswords: () => invoke<PasswordEntry[]>("list_passwords"),
  addPasswords: (text: string) => invoke<number>("add_passwords", { text }),
  removePassword: (password: string) => invoke<void>("remove_password", { password }),
  scanDir: (path: string, recursive: boolean) => invoke<ScanResult>("scan_dir", { path, recursive }),
  readText: (path: string) => invoke<TextPreview>("read_text_preview", { path }),
  videoThumb: (path: string) => invoke<string | null>("video_thumbnail", { path }),
  reveal: (path: string) => invoke<void>("reveal_path", { path }),
  open: (path: string) => invoke<void>("open_path", { path }),
  previewRename: (paths: string[], rules: RenameRules) => invoke<PreviewItem[]>("preview_rename", { paths, rules }),
  executeRename: (paths: string[], rules: RenameRules) => invoke<RenameResult>("execute_rename", { paths, rules }),
  renameOne: (path: string, newName: string) => invoke<RenameResult>("rename_one", { path, newName }),
  lastUndo: () => invoke<JournalEntry | null>("last_undo"),
  undoLast: () => invoke<UndoResult>("undo_last"),
  moveFiles: (paths: string[], dest: string) => invoke<BatchResult>("move_files", { paths, dest }),
  organizeByType: (paths: string[], base: string) => invoke<BatchResult>("organize_by_type", { paths, base }),
  deleteFiles: (paths: string[], permanent: boolean) => invoke<DeleteResult>("delete_files", { paths, permanent }),
};

export function errText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return JSON.stringify(e);
}

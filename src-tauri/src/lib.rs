//! DeepUnpack · 解到底 —— Tauri 后端入口与命令。

pub mod batch;
pub mod browse;
pub mod clipboard;
pub mod detect;
pub mod extractor;
pub mod files;
pub mod inputs;
pub mod journal;
pub mod mojibake;
pub mod passwords;
pub mod renamer;
pub mod sevenzip;
pub mod shell_ext;

use extractor::{ExtractCtx, ExtractEvent, ExtractOptions, ExtractReport, FailedItem};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

static CANCEL: AtomicBool = AtomicBool::new(false);
/// 文件夹扫描的取消标志（与解压互不干扰）
static SCAN_CANCEL: AtomicBool = AtomicBool::new(false);
/// 密码猜测的取消标志（与解压互不干扰）
static GUESS_CANCEL: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub seven_zip_path: String,
    pub ffmpeg_path: String,
    pub options: Option<ExtractOptions>,
    /// 右键菜单文案（跟随界面语言）
    pub context_menu_label: String,
}

fn data_dir(app: &AppHandle) -> PathBuf {
    app.path().app_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("DeepUnpack"))
}
fn settings_path(app: &AppHandle) -> PathBuf {
    data_dir(app).join("settings.json")
}
fn book_path(app: &AppHandle) -> PathBuf {
    data_dir(app).join("passwords.json")
}
fn journal_path(app: &AppHandle) -> PathBuf {
    data_dir(app).join("undo-journal.json")
}

fn load_settings(app: &AppHandle) -> Settings {
    std::fs::read_to_string(settings_path(app))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn get_settings(app: AppHandle) -> Settings {
    load_settings(&app)
}

#[tauri::command]
fn save_settings(app: AppHandle, settings: Settings) -> Result<(), String> {
    let p = settings_path(&app);
    if let Some(d) = p.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    std::fs::write(p, serde_json::to_string_pretty(&settings).unwrap()).map_err(|e| e.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Tools {
    seven_zip: Option<String>,
    seven_zip_version: Option<String>,
    /// custom | env | bundled | system
    seven_zip_source: Option<sevenzip::EngineSource>,
    /// 是否正在使用随应用内置的 7-Zip（开箱即用）
    seven_zip_bundled: bool,
    ffmpeg: Option<String>,
}

#[tauri::command]
async fn detect_tools(app: AppHandle) -> Result<Tools, String> {
    let s = load_settings(&app);
    blocking(move || {
        let sz = sevenzip::detect_with_source(Some(&s.seven_zip_path));
        Tools {
            seven_zip_version: sz.as_ref().and_then(|(p, _)| sevenzip::version(p)),
            seven_zip_source: sz.as_ref().map(|(_, src)| *src),
            seven_zip_bundled: matches!(sz, Some((_, sevenzip::EngineSource::Bundled))),
            seven_zip: sz.map(|(p, _)| p.display().to_string()),
            ffmpeg: sevenzip::detect_ffmpeg(Some(&s.ffmpeg_path)).map(|p| p.display().to_string()),
        }
    })
    .await
}

/// 把拖入 / 选择 / 右键 / 命令行传入的文件与文件夹展开成压缩包队列。
/// 文件夹在后台线程扫描（默认递归子文件夹），通过 `expand://progress` 上报进度，可用 `cancel_expand` 取消。
#[tauri::command]
async fn expand_inputs(app: AppHandle, paths: Vec<String>, recursive: Option<bool>) -> Result<inputs::ExpandResult, String> {
    SCAN_CANCEL.store(false, Ordering::SeqCst);
    let recursive = recursive.unwrap_or(true);
    blocking(move || {
        let mut last = std::time::Instant::now();
        inputs::expand(&paths, recursive, Some(&SCAN_CANCEL), &mut |p| {
            if last.elapsed().as_millis() >= 120 {
                last = std::time::Instant::now();
                let _ = app.emit("expand://progress", p);
            }
        })
    })
    .await
}

#[tauri::command]
fn cancel_expand() {
    SCAN_CANCEL.store(true, Ordering::SeqCst);
}

/// 「批量重命名」加入文件夹：展开为其中的文件（可含子文件夹），可选把文件夹本身也加入。
#[tauri::command]
async fn expand_rename_inputs(paths: Vec<String>, recursive: bool, include_folders: bool) -> Result<inputs::RenameInputs, String> {
    blocking(move || inputs::expand_for_rename(&paths, recursive, include_folders, 50_000)).await
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct JobEvent {
    job_id: String,
    #[serde(flatten)]
    event: ExtractEvent,
}

const ENGINE_MISSING: &str = "未找到 7-Zip 引擎：内置引擎缺失且系统未安装 7-Zip / NanaZip，请重新安装 DeepUnpack 或在设置里指定 7z.exe 路径";

struct CtxParts {
    exe: PathBuf,
    session: Vec<String>,
    clipboard: Vec<String>,
    book: Vec<String>,
}

fn make_ctx_parts(app: &AppHandle, passwords: Vec<String>, use_clipboard: bool) -> Result<CtxParts, String> {
    let s = load_settings(app);
    let exe = sevenzip::detect(Some(&s.seven_zip_path)).ok_or_else(|| ENGINE_MISSING.to_string())?;
    let book = passwords::PasswordBook::load(&book_path(app)).ordered();
    let session: Vec<String> = passwords.into_iter().flat_map(|p| passwords::split_candidates(&p)).collect();
    // 任务开始时读一次剪贴板（网页上刚复制的解压码 / 提取码）
    let clipboard = if use_clipboard { clipboard::candidates() } else { vec![] };
    Ok(CtxParts { exe, session, clipboard, book })
}

fn remember(app: &AppHandle, report: &ExtractReport, opts: &ExtractOptions) {
    if report.used_passwords.is_empty() {
        return;
    }
    let path = book_path(app);
    let mut book = passwords::PasswordBook::load(&path);
    if opts.remember_passwords {
        book.add(report.used_passwords.clone());
    }
    for p in &report.used_passwords {
        book.bump(p);
    }
    let _ = book.save(&path);
}

#[tauri::command]
async fn extract_job(
    app: AppHandle,
    job_id: String,
    source: String,
    options: ExtractOptions,
    passwords: Vec<String>,
) -> Result<ExtractReport, String> {
    let parts = make_ctx_parts(&app, passwords, options.use_clipboard)?;
    CANCEL.store(false, Ordering::SeqCst);
    let app2 = app.clone();
    let opts = options.clone();
    let report = blocking(move || {
        let ctx = ExtractCtx {
            seven_zip: parts.exe,
            session_passwords: parts.session,
            clipboard_passwords: parts.clipboard,
            book_passwords: parts.book,
            cancel: &CANCEL,
        };
        let mut emit = |e: ExtractEvent| {
            let _ = app2.emit("extract://event", JobEvent { job_id: job_id.clone(), event: e });
        };
        extractor::extract_deep(Path::new(&source), &opts, &ctx, &mut emit)
    })
    .await?;
    remember(&app, &report, &options);
    Ok(report)
}

#[tauri::command]
async fn retry_job(
    app: AppHandle,
    job_id: String,
    source: String,
    output_dir: String,
    items: Vec<FailedItem>,
    options: ExtractOptions,
    passwords: Vec<String>,
) -> Result<ExtractReport, String> {
    let parts = make_ctx_parts(&app, passwords, options.use_clipboard)?;
    CANCEL.store(false, Ordering::SeqCst);
    let app2 = app.clone();
    let opts = options.clone();
    let report = blocking(move || {
        let ctx = ExtractCtx {
            seven_zip: parts.exe,
            session_passwords: parts.session,
            clipboard_passwords: parts.clipboard,
            book_passwords: parts.book,
            cancel: &CANCEL,
        };
        let mut emit = |e: ExtractEvent| {
            let _ = app2.emit("extract://event", JobEvent { job_id: job_id.clone(), event: e });
        };
        extractor::retry_items(Path::new(&source), Path::new(&output_dir), &items, &opts, &ctx, &mut emit)
    })
    .await?;
    remember(&app, &report, &options);
    Ok(report)
}

// ---------- 免解压浏览 / 精准提取 ----------

#[tauri::command]
async fn inspect_archive(app: AppHandle, source: String, passwords: Vec<String>, options: ExtractOptions) -> Result<browse::InspectResult, String> {
    let parts = make_ctx_parts(&app, passwords, options.use_clipboard)?;
    CANCEL.store(false, Ordering::SeqCst);
    let res = blocking(move || {
        let src = PathBuf::from(&source);
        let hints = passwords::filename_hints(&src);
        let side = passwords::sidecar_passwords(&src);
        let cands = passwords::merge_unique(&[&parts.session, &parts.clipboard, &hints, &side, &parts.book]);
        browse::inspect(&parts.exe, &src, &cands, &parts.clipboard, &options.code_page, Some(&CANCEL))
    })
    .await??;
    // 命中的密码同样计入密码本（与解压时一致）
    if let Some(pw) = &res.password {
        let path = book_path(&app);
        let mut book = passwords::PasswordBook::load(&path);
        if options.remember_passwords {
            book.add([pw.clone()]);
        }
        book.bump(pw);
        let _ = book.save(&path);
    }
    Ok(res)
}

#[tauri::command]
async fn extract_archive_entries(
    app: AppHandle,
    source: String,
    entries: Vec<String>,
    output_dir: Option<String>,
    password: Option<String>,
    options: ExtractOptions,
) -> Result<browse::ExtractEntriesResult, String> {
    let s = load_settings(&app);
    let exe = sevenzip::detect(Some(&s.seven_zip_path)).ok_or_else(|| ENGINE_MISSING.to_string())?;
    CANCEL.store(false, Ordering::SeqCst);
    blocking(move || {
        let out = output_dir.filter(|d| !d.trim().is_empty()).map(PathBuf::from);
        let root = options.output_root.as_ref().filter(|r| !r.trim().is_empty()).map(PathBuf::from);
        browse::extract_selected(
            &exe,
            Path::new(&source),
            &entries,
            out.as_deref(),
            root.as_deref(),
            password.as_deref().filter(|p| !p.is_empty()),
            &options.code_page,
            Some(&CANCEL),
        )
    })
    .await?
}

#[tauri::command]
fn cancel_extract() {
    CANCEL.store(true, Ordering::SeqCst);
}

// ---------- 密码猜测（由用户线索生成有界候选） ----------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GuessReport {
    found: Option<String>,
    no_password: bool,
    tried: u64,
    total: u64,
    truncated: bool,
    elapsed_ms: u64,
    cancelled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GuessProgress {
    job_id: String,
    tried: u64,
    total: u64,
    percent: u8,
}

#[tauri::command]
async fn guess_password(
    app: AppHandle,
    job_id: String,
    source: String,
    hints: passwords::GuessHints,
    options: ExtractOptions,
) -> Result<GuessReport, String> {
    let s = load_settings(&app);
    let exe = sevenzip::detect(Some(&s.seven_zip_path)).ok_or_else(|| ENGINE_MISSING.to_string())?;
    GUESS_CANCEL.store(false, Ordering::SeqCst);
    let app2 = app.clone();
    let job = job_id.clone();
    let report = blocking(move || -> Result<GuessReport, String> {
        let start = std::time::Instant::now();
        let src = PathBuf::from(&source);

        // 先看这个包到底需不需要密码：能列出目录且没有任何加密条目 → 不需要。
        let plain_listing = sevenzip::list(&exe, &src, None);
        if plain_listing.as_ref().map_or(false, |l| !l.any_encrypted) {
            return Ok(GuessReport {
                found: None,
                no_password: true,
                tried: 0,
                total: 0,
                truncated: false,
                elapsed_ms: start.elapsed().as_millis() as u64,
                cancelled: false,
            });
        }
        let probe = plain_listing.as_ref().and_then(|l| l.probe_entry());
        if sevenzip::test_with(&exe, &src, None, probe.as_deref(), Some(&GUESS_CANCEL)) == sevenzip::Probe::Ok {
            return Ok(GuessReport {
                found: None,
                no_password: true,
                tried: 0,
                total: 0,
                truncated: false,
                elapsed_ms: start.elapsed().as_millis() as u64,
                cancelled: false,
            });
        }

        let gen = passwords::generate_guess_candidates(&hints);
        let total = gen.candidates.len() as u64;
        let mut tried = 0u64;
        let mut found: Option<String> = None;
        let mut cancelled = false;
        for (i, pw) in gen.candidates.iter().enumerate() {
            if GUESS_CANCEL.load(Ordering::SeqCst) {
                cancelled = true;
                break;
            }
            tried += 1;
            match sevenzip::test_with(&exe, &src, Some(pw), probe.as_deref(), Some(&GUESS_CANCEL)) {
                sevenzip::Probe::Ok => {
                    found = Some(pw.clone());
                    break;
                }
                sevenzip::Probe::Cancelled => {
                    cancelled = true;
                    break;
                }
                sevenzip::Probe::NotArchive => return Err("不是可识别的压缩包".into()),
                sevenzip::Probe::Error(msg) => {
                    // 单个条目 CRC 失败不代表密码不对，继续试下一个。
                    let low = msg.to_lowercase();
                    if !(low.contains("data error") || low.contains("crc")) {
                        return Err(msg);
                    }
                }
                sevenzip::Probe::WrongPassword => {}
            }
            if (i + 1) % 64 == 0 || i + 1 == gen.candidates.len() {
                let percent = if total == 0 { 0 } else { (tried.saturating_mul(100) / total).min(100) as u8 };
                let _ = app2.emit("guess://event", GuessProgress { job_id: job.clone(), tried, total, percent });
            }
        }
        Ok(GuessReport {
            found,
            no_password: false,
            tried,
            total,
            truncated: gen.truncated,
            elapsed_ms: start.elapsed().as_millis() as u64,
            cancelled,
        })
    })
    .await??;

    // 命中的密码按与解压一致的规则记入密码本。
    if let Some(pw) = report.found.as_ref().filter(|_| options.remember_passwords) {
        let path = book_path(&app);
        let mut book = passwords::PasswordBook::load(&path);
        book.add([pw.clone()]);
        book.bump(pw);
        let _ = book.save(&path);
    }
    Ok(report)
}

#[tauri::command]
fn cancel_guess() {
    GUESS_CANCEL.store(true, Ordering::SeqCst);
}

// ---------- 密码本 ----------

#[tauri::command]
fn list_passwords(app: AppHandle) -> Vec<passwords::PasswordEntry> {
    let mut b = passwords::PasswordBook::load(&book_path(&app));
    b.entries.sort_by(|a, b| b.uses.cmp(&a.uses).then(b.last_used.cmp(&a.last_used)));
    b.entries
}

#[tauri::command]
fn add_passwords(app: AppHandle, text: String) -> Result<usize, String> {
    let path = book_path(&app);
    let mut b = passwords::PasswordBook::load(&path);
    let n = b.add(passwords::split_candidates(&text));
    b.save(&path)?;
    Ok(n)
}

#[tauri::command]
fn remove_password(app: AppHandle, password: String) -> Result<(), String> {
    let path = book_path(&app);
    let mut b = passwords::PasswordBook::load(&path);
    b.remove(&password);
    b.save(&path)
}

// ---------- 文件浏览与预览 ----------

#[tauri::command]
async fn scan_dir(path: String, recursive: bool) -> Result<files::ScanResult, String> {
    blocking(move || files::scan_dir(Path::new(&path), recursive, 50_000)).await?
}

#[tauri::command]
async fn read_text_preview(path: String) -> Result<files::TextPreview, String> {
    blocking(move || files::read_text(Path::new(&path), 200 * 1024)).await?
}

#[tauri::command]
async fn video_thumbnail(app: AppHandle, path: String) -> Result<Option<String>, String> {
    let s = load_settings(&app);
    blocking(move || {
        let ff = sevenzip::detect_ffmpeg(Some(&s.ffmpeg_path))?;
        files::video_thumbnail(&ff, Path::new(&path)).map(|p| p.display().to_string())
    })
    .await
}

#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    files::reveal(Path::new(&path))
}

#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    files::open_default(Path::new(&path))
}

// ---------- 重命名 ----------

#[tauri::command]
async fn preview_rename(paths: Vec<String>, rules: renamer::RenameRules) -> Result<Vec<renamer::PreviewItem>, String> {
    blocking(move || renamer::preview(&paths, &rules)).await
}

#[tauri::command]
async fn execute_rename(app: AppHandle, paths: Vec<String>, rules: renamer::RenameRules) -> Result<renamer::RenameResult, String> {
    let j = journal_path(&app);
    blocking(move || renamer::execute(&paths, &rules, &j)).await?
}

#[tauri::command]
fn rename_one(app: AppHandle, path: String, new_name: String) -> Result<renamer::RenameResult, String> {
    renamer::rename_one(&path, &new_name, &journal_path(&app))
}

#[tauri::command]
fn last_undo(app: AppHandle) -> Option<journal::JournalEntry> {
    journal::last(&journal_path(&app))
}

#[tauri::command]
async fn undo_last(app: AppHandle) -> Result<journal::UndoResult, String> {
    let j = journal_path(&app);
    blocking(move || journal::undo_last(&j)).await?
}

// ---------- 批量整理 ----------

#[tauri::command]
async fn move_files(app: AppHandle, paths: Vec<String>, dest: String) -> Result<batch::BatchResult, String> {
    let j = journal_path(&app);
    blocking(move || batch::move_files(&paths, Path::new(&dest), &j)).await
}

#[tauri::command]
async fn organize_by_type(app: AppHandle, paths: Vec<String>, base: String) -> Result<batch::BatchResult, String> {
    let j = journal_path(&app);
    blocking(move || batch::organize_by_type(&paths, Path::new(&base), &j)).await
}

#[tauri::command]
async fn delete_files(paths: Vec<String>, permanent: bool) -> Result<batch::DeleteResult, String> {
    blocking(move || batch::delete_files(&paths, permanent)).await
}

// ---------- Windows 系统集成 ----------

/// 启动参数里带进来的文件 / 文件夹（右键菜单或命令行），前端就绪后取走一次。
struct StartupPaths(Mutex<Vec<String>>);

/// 从命令行参数中挑出存在的路径（相对路径按 `cwd` 解析），忽略 `--xxx` 之类的开关。
fn paths_from_args<I: IntoIterator<Item = String>>(args: I, cwd: &Path) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for a in args {
        let a = a.trim().trim_matches('"').to_string();
        if a.is_empty() || a.starts_with("--") {
            continue;
        }
        let p = PathBuf::from(&a);
        let p = if p.is_absolute() { p } else { cwd.join(p) };
        if p.exists() {
            let s = p.display().to_string();
            if !out.contains(&s) {
                out.push(s);
            }
        }
    }
    out
}

/// 追加待入队路径（保持顺序、去重）。
fn push_pending(queue: &mut Vec<String>, paths: Vec<String>) {
    for p in paths {
        if !queue.iter().any(|q| q.eq_ignore_ascii_case(&p)) {
            queue.push(p);
        }
    }
}

#[tauri::command]
fn take_startup_paths(state: tauri::State<StartupPaths>) -> Vec<String> {
    std::mem::take(&mut *state.0.lock().unwrap())
}

#[tauri::command]
fn context_menu_status() -> shell_ext::ContextMenuStatus {
    shell_ext::is_context_menu_enabled()
}

#[tauri::command]
fn set_context_menu(app: AppHandle, enabled: bool, label: Option<String>) -> Result<shell_ext::ContextMenuStatus, String> {
    let st = shell_ext::set_context_menu_enabled(enabled, label.as_deref())?;
    if let Some(l) = label {
        let mut s = load_settings(&app);
        s.context_menu_label = l;
        let _ = save_settings(app, s);
    }
    Ok(st)
}

fn focus_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let cwd = std::env::current_dir().unwrap_or_default();
    let startup = paths_from_args(std::env::args().skip(1), &cwd);
    tauri::Builder::default()
        // 单实例必须最先注册：第二次启动（右键菜单 / 命令行）时把路径转交给已运行的窗口
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            let paths = paths_from_args(argv.into_iter().skip(1), Path::new(&cwd));
            focus_main(app);
            if !paths.is_empty() {
                // 先放进待处理队列再通知前端来取：窗口还没加载完（冷启动时多选右键会同时拉起多个进程）
                // 也不会丢项；前端在监听就绪后会主动取一次。
                if let Some(state) = app.try_state::<StartupPaths>() {
                    push_pending(&mut state.0.lock().unwrap(), paths);
                }
                let _ = app.emit("deep-unpack://open-paths", ());
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        // 应用内更新：读取 GitHub Releases 上的签名 latest.json；没有签名清单时前端会降级为查询最新 Release
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(StartupPaths(Mutex::new(startup)))
        .setup(|app| {
            let mut dirs = Vec::new();
            if let Ok(d) = app.path().resource_dir() {
                dirs.push(d);
            }
            sevenzip::register_resource_dirs(dirs);
            // 便携版被移动位置后，自动把已开启的右键菜单指向新位置
            // 老版本升级后补齐新增的注册项（文件夹空白处右键）
            let label = load_settings(app.handle()).context_menu_label;
            std::thread::spawn(move || shell_ext::refresh_registration(Some(&label)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            save_settings,
            detect_tools,
            expand_inputs,
            cancel_expand,
            expand_rename_inputs,
            extract_job,
            retry_job,
            inspect_archive,
            extract_archive_entries,
            cancel_extract,
            guess_password,
            cancel_guess,
            list_passwords,
            add_passwords,
            remove_password,
            scan_dir,
            read_text_preview,
            video_thumbnail,
            reveal_path,
            open_path,
            preview_rename,
            execute_rename,
            rename_one,
            last_undo,
            undo_last,
            move_files,
            organize_by_type,
            delete_files,
            take_startup_paths,
            context_menu_status,
            set_context_menu,
        ])
        .run(tauri::generate_context!())
        .expect("error while running DeepUnpack");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn startup_args_keep_existing_paths_only() {
        let tmp = tempfile::tempdir().unwrap();
        let f = tmp.path().join("a.zip");
        std::fs::write(&f, b"x").unwrap();
        let args = vec![
            "--flag".to_string(),
            "a.zip".to_string(),
            f.display().to_string(),
            tmp.path().join("missing.7z").display().to_string(),
            tmp.path().display().to_string(),
        ];
        let got = paths_from_args(args, tmp.path());
        assert_eq!(got, vec![f.display().to_string(), tmp.path().display().to_string()]);
    }

    #[test]
    fn pending_paths_merge_without_loss_or_duplicates() {
        let mut q = vec![r"D:\a".to_string()];
        push_pending(&mut q, vec![r"D:\b".into(), r"d:\A".into()]);
        push_pending(&mut q, vec![r"D:\c".into(), r"D:\b".into()]);
        assert_eq!(q, vec![r"D:\a".to_string(), r"D:\b".into(), r"D:\c".into()]);
    }
}

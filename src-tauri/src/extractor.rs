//! 一键递归“解到底”引擎。
//!
//! 流程：首层解压 → 在输出目录里用魔数扫描新的压缩包 → 逐层继续，直到再也找不到压缩包
//! 或到达深度/体积上限。每个包先用 `7z t` 探测密码（无密码 → 本次候选 → 旁路文件 → 密码本），
//! 失败的包被隔离到失败列表而不会中断整体流程。

use crate::detect::{self, archive_stem, unique_dir};
use crate::passwords;
use crate::sevenzip::{self, Probe};
use serde::{Deserialize, Serialize};
use std::collections::{HashSet, VecDeque};
use std::hash::{Hash, Hasher};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::time::Instant;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ExtractOptions {
    pub max_depth: u32,
    pub max_total_bytes: u64,
    pub cleanup_intermediate: bool,
    pub flatten_single_dir: bool,
    pub remove_junk: bool,
    pub remember_passwords: bool,
    /// 自定义输出根目录；为空时输出到压缩包所在目录下的同名文件夹。
    pub output_root: Option<String>,
    /// 解压时自动尝试剪贴板里的解压码（默认开启）
    pub use_clipboard: bool,
    /// ZIP 文件名代码页：auto（默认）/ utf8 / gbk / shift_jis / big5 / cp866
    pub code_page: String,
    /// 拖入 / 选择文件夹时是否扫描子文件夹（默认开启）
    pub scan_subfolders: bool,
    /// 全部完成后自动打开输出文件夹（默认关闭，由前端执行）
    pub open_output_when_done: bool,
}

impl Default for ExtractOptions {
    fn default() -> Self {
        Self {
            max_depth: 10,
            // 200 GB；0 表示不限制
            max_total_bytes: 200 * 1024 * 1024 * 1024,
            cleanup_intermediate: true,
            flatten_single_dir: true,
            remove_junk: true,
            remember_passwords: true,
            output_root: None,
            use_clipboard: true,
            code_page: "auto".into(),
            scan_subfolders: true,
            open_output_when_done: false,
        }
    }
}

pub struct ExtractCtx<'a> {
    pub seven_zip: PathBuf,
    /// 本次手动输入的候选密码
    pub session_passwords: Vec<String>,
    /// 剪贴板里提取出的候选密码（任务开始时读取一次）
    pub clipboard_passwords: Vec<String>,
    /// 密码本（已按命中率排序）
    pub book_passwords: Vec<String>,
    pub cancel: &'a AtomicBool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractEvent {
    /// log | progress
    pub kind: String,
    /// info | warn | error | success
    pub level: String,
    pub message: String,
    pub depth: u32,
    pub current: Option<String>,
    pub percent: Option<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FailedItem {
    pub path: String,
    pub reason: String,
    pub need_password: bool,
    pub depth: u32,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum JobStatus {
    Success,
    Partial,
    NeedPassword,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractReport {
    pub source: String,
    pub output_dir: Option<String>,
    pub status: JobStatus,
    pub layers: u32,
    pub archives_extracted: u32,
    pub files_count: u64,
    pub total_bytes: u64,
    pub used_passwords: Vec<String>,
    pub failed: Vec<FailedItem>,
    pub message: String,
    pub elapsed_ms: u64,
}

enum Fail {
    NeedPassword,
    NotArchive,
    Cancelled,
    Other(String),
}

const JUNK_FILES: &[&str] = &[".ds_store", "thumbs.db", "desktop.ini", "ehthumbs.db"];
const JUNK_DIRS: &[&str] = &["__macosx"];

/// 内容指纹（大小 + 头尾各 64KB），用于识别“自己包含自己”的死循环压缩包。
pub fn fingerprint(path: &Path) -> Option<u64> {
    let mut f = std::fs::File::open(path).ok()?;
    let len = f.metadata().ok()?.len();
    let mut h = std::collections::hash_map::DefaultHasher::new();
    len.hash(&mut h);
    let mut buf = vec![0u8; 64 * 1024];
    let n = f.read(&mut buf).ok()?;
    buf[..n].hash(&mut h);
    if len > 128 * 1024 {
        f.seek(SeekFrom::End(-(64 * 1024))).ok()?;
        let n = f.read(&mut buf).ok()?;
        buf[..n].hash(&mut h);
    }
    Some(h.finish())
}

fn canon(p: &Path) -> PathBuf {
    std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf())
}

pub fn is_inside(child: &Path, root: &Path) -> bool {
    let c = canon(child);
    let r = canon(root);
    c != r && c.starts_with(&r)
}

fn dir_is_empty(p: &Path) -> bool {
    std::fs::read_dir(p).map(|mut r| r.next().is_none()).unwrap_or(false)
}

/// 删除垃圾文件（只在我们自己的输出目录里调用）。返回删除数量。
pub fn remove_junk(root: &Path) -> usize {
    let mut removed = 0;
    let mut dirs = Vec::new();
    let mut files = Vec::new();
    for e in walkdir::WalkDir::new(root).follow_links(false).into_iter().flatten() {
        if e.depth() == 0 {
            continue;
        }
        let name = e.file_name().to_string_lossy().to_lowercase();
        if e.file_type().is_dir() && JUNK_DIRS.contains(&name.as_str()) {
            dirs.push(e.path().to_path_buf());
        } else if e.file_type().is_file() && JUNK_FILES.contains(&name.as_str()) {
            files.push(e.path().to_path_buf());
        }
    }
    for d in dirs {
        if std::fs::remove_dir_all(&d).is_ok() {
            removed += 1;
        }
    }
    for f in files {
        if f.exists() && std::fs::remove_file(&f).is_ok() {
            removed += 1;
        }
    }
    removed
}

/// 展平“单层嵌套目录”：当 dir 里只有一个子目录（没有其他文件）时，把子目录内容提上来，可重复多层。
pub fn flatten_single_dir(dir: &Path) -> u32 {
    let mut times = 0;
    for _ in 0..32 {
        let entries: Vec<_> = match std::fs::read_dir(dir) {
            Ok(r) => r.flatten().collect(),
            Err(_) => break,
        };
        if entries.len() != 1 {
            break;
        }
        let only = &entries[0];
        let ft = match only.file_type() {
            Ok(t) => t,
            Err(_) => break,
        };
        if !ft.is_dir() || ft.is_symlink() {
            break;
        }
        let tmp = dir.join(format!(".du_flatten_{}_{}", std::process::id(), times));
        if std::fs::rename(only.path(), &tmp).is_err() {
            break;
        }
        let mut ok = true;
        if let Ok(rd) = std::fs::read_dir(&tmp) {
            for c in rd.flatten() {
                if std::fs::rename(c.path(), dir.join(c.file_name())).is_err() {
                    ok = false;
                }
            }
        }
        if ok {
            let _ = std::fs::remove_dir(&tmp);
            times += 1;
        } else {
            // 回滚不完整时保留临时目录名并恢复原名
            let _ = std::fs::rename(&tmp, only.path());
            break;
        }
    }
    times
}

pub fn remove_symlinks(root: &Path) -> usize {
    let mut n = 0;
    for e in walkdir::WalkDir::new(root).follow_links(false).into_iter().flatten() {
        if e.path_is_symlink() {
            let p = e.path();
            let _ = std::fs::remove_file(p).or_else(|_| std::fs::remove_dir(p));
            n += 1;
        }
    }
    n
}

/// 人类可读的体积（用于提示文案）。
pub fn human_bytes(n: u64) -> String {
    const U: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
    let mut v = n as f64;
    let mut i = 0;
    while v >= 1024.0 && i < U.len() - 1 {
        v /= 1024.0;
        i += 1;
    }
    if i == 0 {
        format!("{n} B")
    } else {
        format!("{v:.1} {}", U[i])
    }
}

/// 找到路径本身或最近一个已存在的上级目录（输出目录在解压前往往还不存在）。
fn existing_ancestor(p: &Path) -> Option<PathBuf> {
    let mut cur = Some(p);
    while let Some(c) = cur {
        if c.exists() {
            return Some(c.to_path_buf());
        }
        cur = c.parent();
    }
    None
}

/// 查询路径所在磁盘对当前用户可用的剩余空间；查询失败返回 `None`（不拦截）。
#[cfg(windows)]
pub fn free_space(p: &Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let dir = existing_ancestor(p)?;
    let dir = if dir.is_file() { dir.parent()?.to_path_buf() } else { dir };
    let wide: Vec<u16> = dir.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let mut avail: u64 = 0;
    let mut total: u64 = 0;
    let mut free: u64 = 0;
    let ok = unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut avail, &mut total, &mut free) };
    if ok == 0 {
        None
    } else {
        Some(avail)
    }
}

#[cfg(not(windows))]
pub fn free_space(_p: &Path) -> Option<u64> {
    None
}

/// 剩余空间小于预计需要的空间时返回带具体数字的错误提示。
pub fn check_free_space(required: u64, available: u64, target: &Path) -> Result<(), String> {
    if required > available {
        Err(format!(
            "目标磁盘空间不足：预计需要 {}，当前剩余 {}（{}）。请清理磁盘或在「高级选项」里换一个输出位置后重试",
            human_bytes(required),
            human_bytes(available),
            existing_ancestor(target).unwrap_or_else(|| target.to_path_buf()).display()
        ))
    } else {
        Ok(())
    }
}

fn dir_stats(root: &Path) -> (u64, u64) {
    let mut files = 0;
    let mut bytes = 0;
    for e in walkdir::WalkDir::new(root).follow_links(false).into_iter().flatten() {
        if e.file_type().is_file() {
            files += 1;
            bytes += e.metadata().map(|m| m.len()).unwrap_or(0);
        }
    }
    (files, bytes)
}

struct Runner<'a, 'b> {
    ctx: &'a ExtractCtx<'a>,
    opts: &'a ExtractOptions,
    emit: &'b mut dyn FnMut(ExtractEvent),
    source: PathBuf,
    root: PathBuf,
    seen: HashSet<u64>,
    out_dirs: Vec<PathBuf>,
    total_bytes: u64,
    used_passwords: Vec<String>,
    failed: Vec<FailedItem>,
    layers: u32,
    extracted: u32,
    cancelled: bool,
}

impl<'a, 'b> Runner<'a, 'b> {
    fn log(&mut self, level: &str, depth: u32, msg: impl Into<String>, current: Option<&Path>) {
        (self.emit)(ExtractEvent {
            kind: "log".into(),
            level: level.into(),
            message: msg.into(),
            depth,
            current: current.map(|p| p.display().to_string()),
            percent: None,
        });
    }

    fn rel(&self, p: &Path) -> String {
        p.strip_prefix(&self.root)
            .map(|r| r.display().to_string())
            .unwrap_or_else(|_| p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default())
    }

    fn candidates(&self, archive: &Path) -> Vec<String> {
        let hints = passwords::filename_hints(archive);
        let side = passwords::sidecar_passwords(archive);
        passwords::merge_unique(&[
            &self.used_passwords,
            &self.ctx.session_passwords,
            &self.ctx.clipboard_passwords,
            &hints,
            &side,
            &self.ctx.book_passwords,
        ])
    }

    /// 找到能打开 archive 的密码。Ok(None) 表示无需密码。
    fn find_password(&mut self, archive: &Path, depth: u32) -> Result<(Option<String>, Option<sevenzip::Listing>), Fail> {
        let exe = self.ctx.seven_zip.clone();
        let cancel = Some(self.ctx.cancel);
        // 快速路径：未加密的包直接 list 成功且无加密条目，不必再 test 一遍
        let plain_listing = sevenzip::list(&exe, archive, None);
        if let Some(l) = &plain_listing {
            if !l.any_encrypted && !l.paths.is_empty() {
                return Ok((None, plain_listing));
            }
        }
        // 文件头未加密时，只拿一个最小条目来测密码，而不是把整个包完整测一遍
        let probe = plain_listing.as_ref().and_then(|l| l.probe_entry());
        match sevenzip::test_with(&exe, archive, None, probe.as_deref(), cancel) {
            Probe::Ok => return Ok((None, None)),
            Probe::NotArchive => return Err(Fail::NotArchive),
            Probe::Error(m) => return Err(Fail::Other(m)),
            Probe::Cancelled => return Err(Fail::Cancelled),
            Probe::WrongPassword => {}
        }
        let cands = self.candidates(archive);
        self.log("info", depth, format!("检测到加密，尝试 {} 个候选密码…", cands.len()), Some(archive));
        for (i, pw) in cands.iter().enumerate() {
            if self.ctx.cancel.load(std::sync::atomic::Ordering::SeqCst) {
                return Err(Fail::Cancelled);
            }
            // 文件头加密（如 7z -mhe）时：密码对了才能列出目录，列出来后同样只测一个条目
            let mut listing = None;
            let entry = match &probe {
                Some(e) => Some(e.clone()),
                None => {
                    listing = sevenzip::list(&exe, archive, Some(pw));
                    listing.as_ref().and_then(|l| l.probe_entry())
                }
            };
            match sevenzip::test_with(&exe, archive, Some(pw), entry.as_deref(), cancel) {
                Probe::Ok => {
                    let from_clipboard = self.ctx.clipboard_passwords.contains(pw)
                        && !self.ctx.session_passwords.contains(pw)
                        && !self.used_passwords.contains(pw);
                    let msg = if from_clipboard {
                        format!("密码命中（剪贴板，第 {} 个候选）", i + 1)
                    } else {
                        format!("密码命中（第 {} 个候选）", i + 1)
                    };
                    self.log("success", depth, msg, Some(archive));
                    if !self.used_passwords.contains(pw) {
                        self.used_passwords.insert(0, pw.clone());
                    }
                    return Ok((Some(pw.clone()), listing));
                }
                Probe::WrongPassword => continue,
                Probe::Cancelled => return Err(Fail::Cancelled),
                Probe::NotArchive => return Err(Fail::NotArchive),
                Probe::Error(m) => {
                    // 某些格式密码错误时只报 CRC/Data Error，继续尝试下一个
                    if m.to_lowercase().contains("data error") || m.to_lowercase().contains("crc") {
                        continue;
                    }
                    return Err(Fail::Other(m));
                }
            }
        }
        Err(Fail::NeedPassword)
    }

    fn extract_one(&mut self, archive: &Path, out: &Path, depth: u32) -> Result<(), Fail> {
        if self.ctx.cancel.load(std::sync::atomic::Ordering::SeqCst) {
            return Err(Fail::Cancelled);
        }
        let (pw, listing) = self.find_password(archive, depth)?;
        let exe = self.ctx.seven_zip.clone();
        let listing = listing.or_else(|| sevenzip::list(&exe, archive, pw.as_deref()));
        // 中间层压缩包本身已经算进累计体积里了（它是上一层解出来的文件），它的内容是“替换”它，
        // 不能再叠加一次；否则 17 GB 的外层包里套 17 GB 的内层包，就会被误判成 34 GB 超限。
        let container_bytes: u64 = if is_inside(archive, &self.root) {
            detect::volume_siblings(archive)
                .iter()
                .filter_map(|v| std::fs::metadata(v).ok())
                .map(|m| m.len())
                .sum()
        } else {
            0
        };
        if let Some(l) = &listing {
            if let Some(bad) = l.paths.iter().find(|p| sevenzip::is_unsafe_entry(p)) {
                return Err(Fail::Other(format!("包含可疑路径（路径穿越）：{bad}，已拒绝解压")));
            }
            if self.opts.max_total_bytes > 0
                && self.total_bytes.saturating_sub(container_bytes).saturating_add(l.total_size) > self.opts.max_total_bytes
            {
                return Err(Fail::Other(format!(
                    "超出累计解压体积上限（{} GB），可在「高级选项」里调大后重试",
                    self.opts.max_total_bytes / 1024 / 1024 / 1024
                )));
            }
            // 目标磁盘剩余空间预检：中间包要等解压成功后才删除，所以解压期间需要完整的解出体积
            if let Some(avail) = free_space(out) {
                check_free_space(l.total_size, avail, out).map_err(Fail::Other)?;
            }
        }
        let name = archive.display().to_string();
        let mut emit_progress = |p: u8| {
            (self.emit)(ExtractEvent {
                kind: "progress".into(),
                level: "info".into(),
                message: String::new(),
                depth,
                current: Some(name.clone()),
                percent: Some(p),
            });
        };
        // 文件名代码页只对 ZIP 生效（7z / RAR 自带 Unicode 文件名，不传 -mcp）
        let cp = listing.as_ref().and_then(|l| sevenzip::codepage_arg(&l.kind, &self.opts.code_page));
        sevenzip::extract_with(&exe, archive, out, pw.as_deref(), cp.as_deref(), self.ctx.cancel, &mut emit_progress).map_err(|e| {
            if e == "已取消" {
                Fail::Cancelled
            } else if e.contains("密码") {
                Fail::NeedPassword
            } else {
                Fail::Other(e)
            }
        })?;
        let n = remove_symlinks(out);
        if n > 0 {
            self.log("warn", depth, format!("已移除 {n} 个符号链接（防止路径逃逸）"), Some(out));
        }
        let size = match &listing {
            Some(l) if l.total_size > 0 => l.total_size,
            _ => dir_stats(out).1,
        };
        self.total_bytes = self.total_bytes.saturating_sub(container_bytes).saturating_add(size);
        if self.opts.remove_junk {
            remove_junk(out);
        }
        self.extracted += 1;
        self.layers = self.layers.max(depth);
        self.out_dirs.push(out.to_path_buf());
        Ok(())
    }

    fn handle_fail(&mut self, f: Fail, archive: &Path, out: &Path, depth: u32) {
        // `out` 是本次刚用 unique_dir 新建的目录：失败 / 取消时连同解了一半的内容一起移除，
        // 否则会留下残缺目录，重试时还会再生成一个「name (2)」。
        if out.exists() && (out == self.root.as_path() || is_inside(out, &self.root)) {
            let _ = std::fs::remove_dir_all(out);
        } else if out.exists() && dir_is_empty(out) {
            let _ = std::fs::remove_dir(out);
        }
        let (reason, need_pw) = match f {
            Fail::NeedPassword => ("需要密码：所有候选密码均不正确".to_string(), true),
            Fail::Other(m) => (m, false),
            Fail::Cancelled => {
                self.cancelled = true;
                return;
            }
            Fail::NotArchive => return,
        };
        self.log(if need_pw { "warn" } else { "error" }, depth, format!("{}：{}", self.rel(archive), reason), Some(archive));
        self.failed.push(FailedItem {
            path: archive.display().to_string(),
            reason,
            need_password: need_pw,
            depth,
        });
    }

    fn cleanup_archive(&mut self, archive: &Path, depth: u32) {
        if !self.opts.cleanup_intermediate {
            return;
        }
        let src = canon(&self.source);
        for v in detect::volume_siblings(archive) {
            // 双重保护：只删输出根目录里的中间层，绝不删除最外层原始压缩包
            if canon(&v) == src || !is_inside(&v, &self.root) {
                continue;
            }
            if std::fs::remove_file(&v).is_ok() {
                self.log("info", depth, format!("已清理中间层：{}", self.rel(&v)), None);
            }
        }
    }

    fn deep_from(&mut self, mut queue: VecDeque<(PathBuf, u32)>) {
        while let Some((dir, depth)) = queue.pop_front() {
            if self.cancelled {
                return;
            }
            let archives = detect::scan_archives(&dir, true);
            for a in archives {
                if self.cancelled {
                    return;
                }
                if !a.exists() {
                    continue;
                }
                if let Some(fp) = fingerprint(&a) {
                    if !self.seen.insert(fp) {
                        self.log("warn", depth + 1, format!("检测到自引用/重复的压缩包，已跳过：{}", self.rel(&a)), Some(&a));
                        continue;
                    }
                }
                if depth + 1 > self.opts.max_depth {
                    let reason = format!("超过最大递归深度 {} 层，已停止", self.opts.max_depth);
                    self.log("warn", depth + 1, format!("{}：{}", self.rel(&a), reason), Some(&a));
                    self.failed.push(FailedItem { path: a.display().to_string(), reason, need_password: false, depth: depth + 1 });
                    continue;
                }
                let parent = a.parent().unwrap_or(&dir).to_path_buf();
                let out = unique_dir(&parent, &archive_stem(&a));
                self.log("info", depth + 1, format!("第 {} 层：解压 {}", depth + 1, self.rel(&a)), Some(&a));
                match self.extract_one(&a, &out, depth + 1) {
                    Ok(()) => {
                        self.cleanup_archive(&a, depth + 1);
                        queue.push_back((out, depth + 1));
                    }
                    Err(f) => self.handle_fail(f, &a, &out, depth + 1),
                }
            }
        }
    }

    fn finish(mut self, started: Instant, output_dir: Option<PathBuf>) -> ExtractReport {
        if let Some(root) = &output_dir {
            if root.exists() {
                if self.opts.flatten_single_dir {
                    let mut dirs = self.out_dirs.clone();
                    dirs.reverse();
                    for d in dirs {
                        if d.exists() {
                            flatten_single_dir(&d);
                        }
                    }
                }
                if self.opts.remove_junk {
                    remove_junk(root);
                }
            }
        }
        let (files, bytes) = output_dir.as_ref().filter(|p| p.exists()).map(|p| dir_stats(p)).unwrap_or((0, 0));
        // 展平可能改变了失败项所在路径：仍然存在的才保留，否则按文件名重新定位
        if let Some(root) = &output_dir {
            for f in self.failed.iter_mut() {
                let p = PathBuf::from(&f.path);
                if !p.exists() {
                    if let Some(name) = p.file_name() {
                        if let Some(found) = walkdir::WalkDir::new(root)
                            .into_iter()
                            .flatten()
                            .find(|e| e.file_name() == name && e.file_type().is_file())
                        {
                            f.path = found.path().display().to_string();
                        }
                    }
                }
            }
        }
        let status = if self.cancelled {
            JobStatus::Cancelled
        } else if output_dir.is_none() {
            if self.failed.iter().any(|f| f.need_password) { JobStatus::NeedPassword } else { JobStatus::Failed }
        } else if self.failed.is_empty() {
            JobStatus::Success
        } else if self.failed.iter().any(|f| f.need_password) {
            JobStatus::NeedPassword
        } else {
            JobStatus::Partial
        };
        let message = match status {
            JobStatus::Success => format!("完成：解开 {} 层 / {} 个压缩包，得到 {} 个文件", self.layers, self.extracted, files),
            JobStatus::Partial => format!(
                "部分完成：{} 个包失败（{}）",
                self.failed.len(),
                self.failed.first().map(|f| f.reason.as_str()).unwrap_or("")
            ),
            JobStatus::NeedPassword => format!("{} 个包需要密码，补充密码后可一键重试", self.failed.iter().filter(|f| f.need_password).count()),
            JobStatus::Failed => self.failed.first().map(|f| f.reason.clone()).unwrap_or_else(|| "失败".into()),
            JobStatus::Cancelled => "已取消".into(),
        };
        let level = if status == JobStatus::Success { "success" } else { "warn" };
        self.log(level, self.layers, message.clone(), None);
        ExtractReport {
            source: self.source.display().to_string(),
            output_dir: output_dir.map(|p| p.display().to_string()),
            status,
            layers: self.layers,
            archives_extracted: self.extracted,
            files_count: files,
            total_bytes: bytes,
            used_passwords: self.used_passwords,
            failed: self.failed,
            message,
            elapsed_ms: started.elapsed().as_millis() as u64,
        }
    }
}

fn failed_report(source: &Path, msg: String, started: Instant) -> ExtractReport {
    ExtractReport {
        source: source.display().to_string(),
        output_dir: None,
        status: JobStatus::Failed,
        layers: 0,
        archives_extracted: 0,
        files_count: 0,
        total_bytes: 0,
        used_passwords: vec![],
        failed: vec![FailedItem { path: source.display().to_string(), reason: msg.clone(), need_password: false, depth: 1 }],
        message: msg,
        elapsed_ms: started.elapsed().as_millis() as u64,
    }
}

/// 一键解到底：解压 `source`（用户的原始压缩包，永不删除），并递归解开其中所有压缩包。
pub fn extract_deep(
    source: &Path,
    opts: &ExtractOptions,
    ctx: &ExtractCtx,
    emit: &mut dyn FnMut(ExtractEvent),
) -> ExtractReport {
    let started = Instant::now();
    if !source.is_file() {
        return failed_report(source, "文件不存在".into(), started);
    }
    if detect::is_secondary_volume(source) {
        return failed_report(source, "这是分卷的后续卷，请选择首卷（.001 / .part1.rar / .rar）".into(), started);
    }
    let out_root = opts
        .output_root
        .as_ref()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .or_else(|| source.parent().map(Path::to_path_buf))
        .unwrap_or_else(|| PathBuf::from("."));
    let _ = std::fs::create_dir_all(&out_root);
    let out = unique_dir(&out_root, &archive_stem(source));
    let mut r = Runner {
        ctx,
        opts,
        emit,
        source: source.to_path_buf(),
        root: out.clone(),
        seen: HashSet::new(),
        out_dirs: vec![],
        total_bytes: 0,
        used_passwords: vec![],
        failed: vec![],
        layers: 0,
        extracted: 0,
        cancelled: false,
    };
    if let Some(fp) = fingerprint(source) {
        r.seen.insert(fp);
    }
    r.log("info", 1, format!("第 1 层：解压 {}", source.display()), Some(source));
    match r.extract_one(source, &out, 1) {
        Ok(()) => {}
        Err(Fail::NotArchive) => {
            let _ = std::fs::remove_dir(&out);
            return failed_report(source, "不是可识别的压缩包".into(), started);
        }
        Err(f) => {
            r.handle_fail(f, source, &out, 1);
            return r.finish(started, None);
        }
    }
    let mut q = VecDeque::new();
    q.push_back((out.clone(), 1));
    r.deep_from(q);
    r.finish(started, Some(out))
}

/// 对失败/缺密码的中间层压缩包补充密码后重试，并继续解到底。
pub fn retry_items(
    source: &Path,
    output_dir: &Path,
    items: &[FailedItem],
    opts: &ExtractOptions,
    ctx: &ExtractCtx,
    emit: &mut dyn FnMut(ExtractEvent),
) -> ExtractReport {
    let started = Instant::now();
    let mut r = Runner {
        ctx,
        opts,
        emit,
        source: source.to_path_buf(),
        root: output_dir.to_path_buf(),
        seen: HashSet::new(),
        out_dirs: vec![output_dir.to_path_buf()],
        total_bytes: dir_stats(output_dir).1,
        used_passwords: vec![],
        failed: vec![],
        layers: 0,
        extracted: 0,
        cancelled: false,
    };
    let mut q = VecDeque::new();
    if items.is_empty() {
        // 中途取消后继续：输出目录里剩下的（未解开的）中间层压缩包接着往下解
        r.log("info", 1, format!("继续：{}", output_dir.display()), None);
        q.push_back((output_dir.to_path_buf(), 1));
    }
    for it in items {
        let a = PathBuf::from(&it.path);
        if !a.is_file() {
            continue;
        }
        if let Some(fp) = fingerprint(&a) {
            r.seen.insert(fp);
        }
        let parent = a.parent().unwrap_or(output_dir).to_path_buf();
        let out = unique_dir(&parent, &archive_stem(&a));
        r.log("info", it.depth, format!("重试：{}", r.rel(&a)), Some(&a));
        match r.extract_one(&a, &out, it.depth) {
            Ok(()) => {
                r.cleanup_archive(&a, it.depth);
                q.push_back((out, it.depth));
            }
            Err(f) => r.handle_fail(f, &a, &out, it.depth),
        }
    }
    r.deep_from(q);
    r.finish(started, Some(output_dir.to_path_buf()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn free_space_check_reports_required_and_available() {
        let tmp = tempfile::tempdir().unwrap();
        let err = check_free_space(30 * 1024 * 1024 * 1024, 2 * 1024 * 1024 * 1024, tmp.path()).unwrap_err();
        assert!(err.contains("30.0 GB"), "{err}");
        assert!(err.contains("2.0 GB"), "{err}");
        assert!(err.contains("空间不足"), "{err}");
        assert!(check_free_space(1024, 1024, tmp.path()).is_ok());
        assert!(check_free_space(0, 0, tmp.path()).is_ok());
    }

    #[test]
    fn free_space_queries_nearest_existing_dir() {
        let tmp = tempfile::tempdir().unwrap();
        let not_yet = tmp.path().join("a").join("b").join("c");
        assert_eq!(existing_ancestor(&not_yet).as_deref(), Some(tmp.path()));
        #[cfg(windows)]
        {
            let a = free_space(&not_yet).expect("应能查询到临时目录所在磁盘的剩余空间");
            assert!(a > 0);
        }
    }

    #[test]
    fn human_bytes_formats_units() {
        assert_eq!(human_bytes(512), "512 B");
        assert_eq!(human_bytes(1536), "1.5 KB");
        assert_eq!(human_bytes(200 * 1024 * 1024 * 1024), "200.0 GB");
    }
}

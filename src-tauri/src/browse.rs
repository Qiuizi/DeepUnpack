//! 免解压浏览压缩包 + 只提取选中的条目。
//!
//! - [`inspect`]：复用内置 7z 的 `l -slt` 列出包内目录，自动走候选密码（本次候选 / 剪贴板 / 文件名提示 /
//!   旁路密码文件 / 密码本）试密；文件头加密（7z `-mhe`）的包只有密码正确才能列出目录。
//! - [`extract_selected`]：调用 `7z x -spd` 只提取选中的文件 / 文件夹到输出目录，
//!   提取前做路径穿越检查与磁盘空间预检，提取后移除符号链接。

use crate::detect::{archive_stem, unique_dir};
use crate::extractor;
use crate::sevenzip::{self, ArchiveEntry, Probe};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PasswordStatus {
    /// 未加密
    None,
    /// 已用候选密码打开
    Found,
    /// 加密且所有候选密码都不对
    Missing,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectResult {
    pub source: String,
    /// 7z 报告的格式（zip / 7z / Rar5 …）
    pub kind: String,
    pub entries: Vec<ArchiveEntry>,
    pub file_count: usize,
    pub dir_count: usize,
    pub total_size: u64,
    pub encrypted: bool,
    /// 文件头加密：没有正确密码时连目录都看不到
    pub headers_encrypted: bool,
    pub password_status: PasswordStatus,
    /// 命中的密码（仅在本机前端之间传递，用于随后的提取）
    pub password: Option<String>,
    /// 命中的密码来自剪贴板
    pub from_clipboard: bool,
    /// 实际生效的文件名代码页参数（如 `-mcp=936`），未使用时为空
    pub code_page_arg: Option<String>,
}

fn is_data_error(m: &str) -> bool {
    let m = m.to_lowercase();
    m.contains("data error") || m.contains("crc")
}

fn finish(source: &Path, listing: sevenzip::Listing, status: PasswordStatus, password: Option<String>, clipboard: &[String], cp: Option<String>, headers_encrypted: bool) -> InspectResult {
    let file_count = listing.entries.iter().filter(|e| !e.is_dir).count();
    let dir_count = listing.entries.len() - file_count;
    InspectResult {
        source: source.display().to_string(),
        kind: listing.kind,
        file_count,
        dir_count,
        total_size: listing.total_size,
        encrypted: listing.any_encrypted || headers_encrypted,
        headers_encrypted,
        password_status: status,
        from_clipboard: password.as_ref().map(|p| clipboard.contains(p)).unwrap_or(false),
        password,
        code_page_arg: cp,
        entries: listing.entries,
    }
}

/// 按代码页重新列一次（仅 ZIP），失败则沿用原列表。
fn with_codepage(exe: &Path, archive: &Path, listing: sevenzip::Listing, password: Option<&str>, code_page: &str) -> (sevenzip::Listing, Option<String>) {
    match sevenzip::codepage_arg(&listing.kind, code_page) {
        Some(cp) => match sevenzip::list_with(exe, archive, password, Some(&cp)) {
            Some(l) => (l, Some(cp)),
            None => (listing, None),
        },
        None => (listing, None),
    }
}

/// 列出压缩包内容并自动试密。`candidates` 已按优先级合并去重；`clipboard` 仅用于标注命中来源。
pub fn inspect(
    exe: &Path,
    archive: &Path,
    candidates: &[String],
    clipboard: &[String],
    code_page: &str,
    cancel: Option<&AtomicBool>,
) -> Result<InspectResult, String> {
    if !archive.is_file() {
        return Err("文件不存在".into());
    }
    if let Some(plain) = sevenzip::list(exe, archive, None) {
        if !plain.any_encrypted {
            let (l, cp) = with_codepage(exe, archive, plain, None, code_page);
            return Ok(finish(archive, l, PasswordStatus::None, None, clipboard, cp, false));
        }
        // 文件头未加密：目录直接可见，只拿最小条目测密码
        let probe = plain.probe_entry();
        for pw in candidates {
            match sevenzip::test_with(exe, archive, Some(pw), probe.as_deref(), cancel) {
                Probe::Ok => {
                    let (l, cp) = with_codepage(exe, archive, plain, Some(pw), code_page);
                    return Ok(finish(archive, l, PasswordStatus::Found, Some(pw.clone()), clipboard, cp, false));
                }
                Probe::Cancelled => return Err("已取消".into()),
                Probe::WrongPassword => continue,
                Probe::Error(m) if is_data_error(&m) => continue,
                Probe::NotArchive | Probe::Error(_) => break,
            }
        }
        let (l, cp) = with_codepage(exe, archive, plain, None, code_page);
        return Ok(finish(archive, l, PasswordStatus::Missing, None, clipboard, cp, false));
    }
    // 列不出来：要么不是压缩包，要么文件头加密
    match sevenzip::test_with(exe, archive, None, None, cancel) {
        Probe::NotArchive => return Err("不是可识别的压缩包".into()),
        Probe::Cancelled => return Err("已取消".into()),
        Probe::Error(m) if !is_data_error(&m) => return Err(m),
        _ => {}
    }
    for pw in candidates {
        if cancel.map(|c| c.load(std::sync::atomic::Ordering::SeqCst)).unwrap_or(false) {
            return Err("已取消".into());
        }
        if let Some(l) = sevenzip::list(exe, archive, Some(pw)) {
            let (l, cp) = with_codepage(exe, archive, l, Some(pw), code_page);
            return Ok(finish(archive, l, PasswordStatus::Found, Some(pw.clone()), clipboard, cp, true));
        }
    }
    Ok(finish(archive, sevenzip::Listing::default(), PasswordStatus::Missing, None, clipboard, None, true))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractEntriesResult {
    pub output_dir: String,
    pub files_count: u64,
    pub total_bytes: u64,
    /// 提取出的文件（最多 200 个，便于前端直接定位 / 预览）
    pub files: Vec<String>,
}

fn norm(p: &str) -> String {
    p.replace('/', "\\").trim_end_matches('\\').to_lowercase()
}

/// 选中项（文件或文件夹）在包内实际覆盖到的条目。
pub fn covered<'a>(all: &'a [ArchiveEntry], selected: &[String]) -> Vec<&'a ArchiveEntry> {
    let sel: Vec<String> = selected.iter().map(|s| norm(s)).collect();
    all.iter()
        .filter(|e| {
            let p = norm(&e.path);
            sel.iter().any(|s| p == *s || p.starts_with(&format!("{s}\\")))
        })
        .collect()
}

/// 只提取选中的条目。`output_dir` 为空时输出到 `output_root`（或压缩包所在目录）下的同名新文件夹。
#[allow(clippy::too_many_arguments)]
pub fn extract_selected(
    exe: &Path,
    archive: &Path,
    entries: &[String],
    output_dir: Option<&Path>,
    output_root: Option<&Path>,
    password: Option<&str>,
    code_page: &str,
    cancel: Option<&AtomicBool>,
) -> Result<ExtractEntriesResult, String> {
    if !archive.is_file() {
        return Err("文件不存在".into());
    }
    let entries: Vec<String> = entries.iter().map(|e| e.trim().to_string()).filter(|e| !e.is_empty()).collect();
    if entries.is_empty() {
        return Err("没有选择要提取的条目".into());
    }
    if let Some(bad) = entries.iter().find(|e| sevenzip::is_unsafe_entry(e)) {
        return Err(format!("包含可疑路径（路径穿越）：{bad}，已拒绝解压"));
    }
    let listing = sevenzip::list(exe, archive, password);
    let cp = listing.as_ref().and_then(|l| sevenzip::codepage_arg(&l.kind, code_page));
    let listing = match (&listing, &cp) {
        (Some(_), Some(c)) => sevenzip::list_with(exe, archive, password, Some(c)).or(listing),
        _ => listing,
    };
    let out = match output_dir {
        Some(d) => d.to_path_buf(),
        None => {
            let root = output_root
                .map(Path::to_path_buf)
                .or_else(|| archive.parent().map(Path::to_path_buf))
                .unwrap_or_else(|| PathBuf::from("."));
            unique_dir(&root, &archive_stem(archive))
        }
    };
    if let Some(l) = &listing {
        let hit = covered(&l.entries, &entries);
        if hit.is_empty() {
            return Err("所选条目在压缩包中不存在".into());
        }
        if let Some(bad) = hit.iter().find(|e| sevenzip::is_unsafe_entry(&e.path)) {
            return Err(format!("包含可疑路径（路径穿越）：{}，已拒绝解压", bad.path));
        }
        let need: u64 = hit.iter().map(|e| e.size).sum();
        if let Some(avail) = extractor::free_space(&out) {
            extractor::check_free_space(need, avail, &out)?;
        }
    }
    let existed = out.exists();
    let res = sevenzip::extract_entries(exe, archive, &out, &entries, password, cp.as_deref(), cancel);
    if let Err(e) = res {
        // 输出目录是本次新建的：失败时连同可能残留的半截文件一起清掉（绝不触碰已有目录）
        if !existed && out.is_dir() {
            let _ = std::fs::remove_dir_all(&out);
        }
        return Err(e);
    }
    extractor::remove_symlinks(&out);
    let mut files = Vec::new();
    let mut count = 0u64;
    let mut bytes = 0u64;
    for e in walkdir::WalkDir::new(&out).into_iter().flatten() {
        if e.file_type().is_file() {
            count += 1;
            bytes += e.metadata().map(|m| m.len()).unwrap_or(0);
            if files.len() < 200 {
                files.push(e.path().display().to_string());
            }
        }
    }
    Ok(ExtractEntriesResult { output_dir: out.display().to_string(), files_count: count, total_bytes: bytes, files })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn e(path: &str, is_dir: bool) -> ArchiveEntry {
        ArchiveEntry { path: path.into(), size: if is_dir { 0 } else { 10 }, is_dir, modified: None, encrypted: false }
    }

    #[test]
    fn covered_matches_files_and_folder_subtrees() {
        let all = vec![e("docs", true), e("docs\\a.pdf", false), e("docs\\sub\\b.txt", false), e("docs2\\c.txt", false), e("x.mp4", false)];
        let names = |v: Vec<&ArchiveEntry>| v.into_iter().map(|x| x.path.clone()).collect::<Vec<_>>();
        assert_eq!(names(covered(&all, &["x.mp4".into()])), vec!["x.mp4"]);
        // 选中文件夹 → 包含整棵子树，但不会误伤同前缀的 docs2
        assert_eq!(names(covered(&all, &["docs".into()])), vec!["docs", "docs\\a.pdf", "docs\\sub\\b.txt"]);
        // 正斜杠 / 大小写不敏感
        assert_eq!(names(covered(&all, &["DOCS/sub/b.txt".into()])), vec!["docs\\sub\\b.txt"]);
        assert!(covered(&all, &["missing.bin".into()]).is_empty());
    }
}

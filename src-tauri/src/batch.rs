//! 批量整理：批量移动到目录、按类型归类、批量删除（默认进回收站）。

use crate::journal::{self, MoveOp};
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BatchFailure {
    pub path: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BatchResult {
    pub ok: Vec<MoveOp>,
    pub failed: Vec<BatchFailure>,
}

pub fn kind_folder(kind: &str) -> &'static str {
    match kind {
        "image" => "图片",
        "video" => "视频",
        "audio" => "音频",
        "document" => "文档",
        "archive" => "压缩包",
        _ => "其他",
    }
}

/// 在目标目录里给 `name` 找一个不冲突的名字：`a.jpg` → `a (1).jpg`…
pub fn unique_target(dir: &Path, name: &str, reserved: &[PathBuf]) -> PathBuf {
    let taken = |p: &Path| p.exists() || reserved.iter().any(|r| r.to_string_lossy().eq_ignore_ascii_case(&p.to_string_lossy()));
    let first = dir.join(name);
    if !taken(&first) {
        return first;
    }
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    for i in 1..100_000 {
        let p = dir.join(format!("{stem} ({i}){ext}"));
        if !taken(&p) {
            return p;
        }
    }
    dir.join(format!("{stem}-{}{ext}", crate::passwords::now_ms()))
}

fn move_many(plan: Vec<(PathBuf, PathBuf)>, journal_path: &Path, kind: &str, label: String) -> BatchResult {
    let mut res = BatchResult::default();
    for (from, to) in plan {
        if from == to {
            continue;
        }
        if let Some(d) = to.parent() {
            if let Err(e) = std::fs::create_dir_all(d) {
                res.failed.push(BatchFailure { path: from.display().to_string(), reason: e.to_string() });
                continue;
            }
        }
        match journal::move_path(&from, &to) {
            Ok(()) => res.ok.push(MoveOp { from: from.display().to_string(), to: to.display().to_string() }),
            Err(e) => res.failed.push(BatchFailure { path: from.display().to_string(), reason: e.to_string() }),
        }
    }
    let _ = journal::push(journal_path, kind, label, res.ok.clone());
    res
}

/// 批量移动到目录；同名时自动追加 (1)(2)… 不覆盖任何文件。
pub fn move_files(paths: &[String], dest: &Path, journal_path: &Path) -> BatchResult {
    let mut reserved: Vec<PathBuf> = Vec::new();
    let mut plan = Vec::new();
    let mut pre_failed = Vec::new();
    for p in paths {
        let from = PathBuf::from(p);
        if !from.exists() {
            pre_failed.push(BatchFailure { path: p.clone(), reason: "文件不存在".into() });
            continue;
        }
        if from.parent() == Some(dest) {
            continue;
        }
        let name = from.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        let to = unique_target(dest, &name, &reserved);
        reserved.push(to.clone());
        plan.push((from, to));
    }
    let n = plan.len();
    let mut r = move_many(plan, journal_path, "move", format!("移动 {n} 个文件到 {}", dest.display()));
    r.failed.extend(pre_failed);
    r
}

/// 一键按类型归类：在 base 下建立 图片/视频/音频/文档/压缩包/其他 子文件夹并移动。
pub fn organize_by_type(paths: &[String], base: &Path, journal_path: &Path) -> BatchResult {
    let mut reserved: Vec<PathBuf> = Vec::new();
    let mut plan = Vec::new();
    let mut pre_failed = Vec::new();
    for p in paths {
        let from = PathBuf::from(p);
        if !from.is_file() {
            pre_failed.push(BatchFailure { path: p.clone(), reason: "文件不存在".into() });
            continue;
        }
        let dir = base.join(kind_folder(crate::files::kind_of(&from)));
        if from.parent() == Some(dir.as_path()) {
            continue;
        }
        let name = from.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        let to = unique_target(&dir, &name, &reserved);
        reserved.push(to.clone());
        plan.push((from, to));
    }
    let n = plan.len();
    let mut r = move_many(plan, journal_path, "organize", format!("按类型归类 {n} 个文件"));
    r.failed.extend(pre_failed);
    r
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DeleteResult {
    pub deleted: Vec<String>,
    pub failed: Vec<BatchFailure>,
    pub to_trash: bool,
}

/// 批量删除。`permanent = false`（默认）时移入回收站，可在系统回收站中恢复。
pub fn delete_files(paths: &[String], permanent: bool) -> DeleteResult {
    let mut res = DeleteResult { to_trash: !permanent, ..Default::default() };
    for p in paths {
        let pb = PathBuf::from(p);
        if !pb.exists() {
            res.failed.push(BatchFailure { path: p.clone(), reason: "文件不存在".into() });
            continue;
        }
        let r = if permanent {
            if pb.is_dir() { std::fs::remove_dir_all(&pb) } else { std::fs::remove_file(&pb) }.map_err(|e| e.to_string())
        } else {
            trash::delete(&pb).map_err(|e| e.to_string())
        };
        match r {
            Ok(()) => res.deleted.push(p.clone()),
            Err(e) => res.failed.push(BatchFailure { path: p.clone(), reason: e }),
        }
    }
    res
}

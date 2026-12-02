//! 把拖入 / 选择 / 右键 / 命令行传入的文件与文件夹展开成待解压队列。
//!
//! - 文件：是压缩包（魔数或后缀）就入队；拖入了分卷的后续卷时自动换成首卷；
//! - 文件夹：异步递归扫描（可关闭递归），识别其中全部压缩包（含伪装后缀），分卷归组成一项；
//! - 全部输入统一去重（大小写不敏感），同一个包不会重复入队；
//! - 扫描可取消，进度通过回调上报。

use crate::detect::{self, ScanStats};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InputItem {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub kind: String,
    pub volumes: usize,
    /// 来自哪个被拖入 / 选择的文件夹（直接传入的文件为 None）
    pub origin: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FolderSummary {
    pub path: String,
    pub name: String,
    /// 在该文件夹中找到的压缩包数（分卷算一个）
    pub found: usize,
    #[serde(flatten)]
    pub stats: ScanStats,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExpandResult {
    pub items: Vec<InputItem>,
    /// 直接传入、但不是压缩包的文件
    pub skipped: Vec<String>,
    /// 每个传入文件夹的扫描结果
    pub folders: Vec<FolderSummary>,
    /// 输入里重复的压缩包（同一个包只入队一次）
    pub duplicates: usize,
    pub cancelled: bool,
}

/// 扫描进度
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgress {
    pub folder: String,
    pub files: u64,
    pub found: usize,
    pub current: String,
}

fn key(p: &Path) -> String {
    p.to_string_lossy().to_lowercase()
}

fn file_name(p: &Path) -> String {
    p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| p.display().to_string())
}

/// 同目录文件名缓存：大量压缩包在同一目录时，避免每个包都重新列一次目录。
#[derive(Default)]
struct DirCache(HashMap<PathBuf, Vec<(String, u64)>>);

impl DirCache {
    fn list(&mut self, dir: &Path) -> &Vec<(String, u64)> {
        self.0.entry(dir.to_path_buf()).or_insert_with(|| {
            std::fs::read_dir(dir)
                .map(|rd| {
                    rd.flatten()
                        .filter_map(|e| {
                            let m = e.metadata().ok()?;
                            m.is_file().then(|| (e.file_name().to_string_lossy().to_string(), m.len()))
                        })
                        .collect()
                })
                .unwrap_or_default()
        })
    }

    /// 首卷所在分卷组的 (卷数, 总大小)。
    fn volumes(&mut self, first: &Path) -> (usize, u64) {
        let own = std::fs::metadata(first).map(|m| m.len()).unwrap_or(0);
        let (Some(dir), Some(name)) = (first.parent(), first.file_name().and_then(|n| n.to_str())) else {
            return (1, own);
        };
        let lower = name.to_ascii_lowercase();
        let group = match detect::volume_info(&lower) {
            Some(v) => v.group,
            None if lower.ends_with(".rar") || lower.ends_with(".zip") => lower.clone(),
            None => return (1, own),
        };
        let mut n = 1;
        let mut size = own;
        for (other, len) in self.list(dir) {
            if other.eq_ignore_ascii_case(name) {
                continue;
            }
            if let Some(v) = detect::volume_info(other) {
                if v.group == group {
                    n += 1;
                    size += len;
                }
            }
        }
        (n, size)
    }
}

/// 展开输入。`progress` 在扫描文件夹时被调用（调用方自行节流）。
pub fn expand(paths: &[String], recursive: bool, cancel: Option<&AtomicBool>, progress: &mut dyn FnMut(ScanProgress)) -> ExpandResult {
    let mut res = ExpandResult::default();
    let mut seen: HashSet<String> = HashSet::new();
    let mut picked: Vec<(PathBuf, Option<String>)> = Vec::new();
    let mut push = |p: PathBuf, origin: Option<String>, seen: &mut HashSet<String>, res: &mut ExpandResult| -> bool {
        if seen.insert(key(&p)) {
            picked.push((p, origin));
            true
        } else {
            res.duplicates += 1;
            false
        }
    };
    for raw in paths {
        if cancel.map(|c| c.load(Ordering::Relaxed)).unwrap_or(false) {
            res.cancelled = true;
            break;
        }
        let pb = PathBuf::from(raw);
        if pb.is_dir() {
            let folder = pb.display().to_string();
            let (archives, stats, cancelled) = detect::scan_archives_with(&pb, recursive, cancel, &mut |st, found, cur| {
                progress(ScanProgress { folder: folder.clone(), files: st.files, found, current: cur.display().to_string() });
            });
            let mut found = 0;
            for a in archives {
                if push(a, Some(folder.clone()), &mut seen, &mut res) {
                    found += 1;
                }
            }
            res.folders.push(FolderSummary { name: file_name(&pb), path: folder, found, stats });
            if cancelled {
                res.cancelled = true;
                break;
            }
        } else if pb.is_file() {
            if detect::is_secondary_volume(&pb) {
                // 拖入了后续卷：换成首卷
                let first = detect::volume_siblings(&pb).into_iter().find(|s| !detect::is_secondary_volume(s) && s.is_file());
                match first {
                    Some(f) => {
                        push(f, None, &mut seen, &mut res);
                    }
                    None => res.skipped.push(raw.clone()),
                }
            } else if detect::detect_archive(&pb).is_some() {
                push(pb, None, &mut seen, &mut res);
            } else {
                res.skipped.push(raw.clone());
            }
        }
    }
    let mut cache = DirCache::default();
    res.items = picked
        .into_iter()
        .map(|(p, origin)| {
            let (volumes, size) = cache.volumes(&p);
            InputItem {
                name: file_name(&p),
                kind: detect::detect_archive(&p).map(|k| format!("{k:?}").to_lowercase()).unwrap_or_else(|| "archive".into()),
                path: p.display().to_string(),
                size,
                volumes,
                origin,
            }
        })
        .collect();
    res
}

/// 「批量重命名」的输入展开结果。
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameInputs {
    pub paths: Vec<String>,
    /// `paths` 中哪些是文件夹本身
    pub folders: Vec<String>,
    pub truncated: bool,
}

/// 「批量重命名」的输入展开：文件原样保留；文件夹展开为其中的文件（可含子文件夹），
/// `include_folders` 为真时把文件夹本身也加入（可以一起改名）。最多 `max` 项。
pub fn expand_for_rename(paths: &[String], recursive: bool, include_folders: bool, max: usize) -> RenameInputs {
    let mut out = Vec::new();
    let mut folders = Vec::new();
    let mut seen = HashSet::new();
    let mut truncated = false;
    let mut add = |p: &Path, out: &mut Vec<String>| {
        if seen.insert(key(p)) {
            out.push(p.display().to_string());
        }
    };
    'outer: for raw in paths {
        let pb = PathBuf::from(raw);
        if pb.is_dir() {
            if include_folders {
                add(&pb, &mut out);
                folders.push(pb.display().to_string());
            }
            let mut files: Vec<PathBuf> = walkdir::WalkDir::new(&pb)
                .follow_links(false)
                .min_depth(1)
                .max_depth(if recursive { 64 } else { 1 })
                .into_iter()
                .flatten()
                .filter(|e| e.file_type().is_file())
                .map(|e| e.into_path())
                .collect();
            files.sort_by_key(|p| key(p));
            for f in files {
                if out.len() >= max {
                    truncated = true;
                    break 'outer;
                }
                add(&f, &mut out);
            }
        } else if pb.exists() {
            if out.len() >= max {
                truncated = true;
                break;
            }
            add(&pb, &mut out);
        }
    }
    RenameInputs { paths: out, folders, truncated }
}

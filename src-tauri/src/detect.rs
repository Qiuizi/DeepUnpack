//! 压缩包识别（魔数优先 + 后缀兜底）与分卷归组。

use regex::Regex;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

/// 后缀兜底识别的压缩格式。
pub const ARCHIVE_EXTS: &[&str] = &[
    "zip", "7z", "rar", "tar", "gz", "tgz", "bz2", "tbz", "tbz2", "xz", "txz", "zst", "tzst", "lz",
    "lzma", "cab", "z", "wim", "arj", "lzh", "cpio", "001",
];

/// 基于 zip 容器、但本身是“正常文件”的格式，不应当被当成压缩包解开。
const ZIP_BASED_DOCS: &[&str] = &[
    "docx", "xlsx", "pptx", "odt", "ods", "odp", "epub", "jar", "apk", "xpi", "ipa", "aar",
    "vsix", "nupkg", "whl", "3mf", "kmz", "sketch", "xd", "fig", "msix", "appx",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ArchiveKind {
    Zip,
    SevenZ,
    Rar,
    Gzip,
    Bzip2,
    Xz,
    Tar,
    Zstd,
    Other,
}

fn ext_lower(p: &Path) -> String {
    p.extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}

fn kind_from_mime(mime: &str) -> Option<ArchiveKind> {
    Some(match mime {
        "application/zip" => ArchiveKind::Zip,
        "application/x-7z-compressed" => ArchiveKind::SevenZ,
        "application/vnd.rar" | "application/x-rar-compressed" => ArchiveKind::Rar,
        "application/gzip" => ArchiveKind::Gzip,
        "application/x-bzip2" => ArchiveKind::Bzip2,
        "application/x-xz" => ArchiveKind::Xz,
        "application/x-tar" => ArchiveKind::Tar,
        "application/zstd" => ArchiveKind::Zstd,
        "application/vnd.ms-cab-compressed"
        | "application/x-compress"
        | "application/x-lzip"
        | "application/x-unix-archive"
        | "application/x-cpio" => ArchiveKind::Other,
        _ => return None,
    })
}

/// 识别一个文件是不是压缩包：先读魔数（可识破伪装成 .jpg/.pdf/无后缀的压缩包），
/// 魔数不认识时再按后缀兜底。zip 容器的 Office/EPUB/JAR 等正常文件不会被当成压缩包。
pub fn detect_archive(path: &Path) -> Option<ArchiveKind> {
    if !path.is_file() {
        return None;
    }
    let ext = ext_lower(path);
    if ZIP_BASED_DOCS.contains(&ext.as_str()) {
        return None;
    }
    if let Ok(Some(t)) = infer::get_from_path(path) {
        if let Some(k) = kind_from_mime(t.mime_type()) {
            return Some(k);
        }
        // infer 认出 docx/xlsx/epub 等 zip 衍生格式时，视为普通文档
        if t.matcher_type() == infer::MatcherType::Doc || t.matcher_type() == infer::MatcherType::Book {
            return None;
        }
        // 魔数明确是其他类型（图片、视频……）就不是压缩包
        if !ARCHIVE_EXTS.contains(&ext.as_str()) {
            return None;
        }
    }
    if ARCHIVE_EXTS.contains(&ext.as_str()) {
        return Some(match ext.as_str() {
            "zip" => ArchiveKind::Zip,
            "7z" => ArchiveKind::SevenZ,
            "rar" => ArchiveKind::Rar,
            "gz" | "tgz" => ArchiveKind::Gzip,
            "bz2" | "tbz" | "tbz2" => ArchiveKind::Bzip2,
            "xz" | "txz" => ArchiveKind::Xz,
            "tar" => ArchiveKind::Tar,
            "zst" | "tzst" => ArchiveKind::Zstd,
            _ => ArchiveKind::Other,
        });
    }
    None
}

/// 是否“看起来像压缩包”（含分卷首卷），仅凭名字，不读文件，供快速扫描用。
pub fn looks_like_archive_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    if volume_info(&lower).is_some() {
        return true;
    }
    let ext = lower.rsplit('.').next().unwrap_or("");
    lower.contains('.') && ARCHIVE_EXTS.contains(&ext)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VolumeInfo {
    /// 归组用的基名（小写），同一组分卷相同
    pub group: String,
    /// 是否为首卷（应当入队的那一个）
    pub is_first: bool,
}

fn re(cell: &'static OnceLock<Regex>, pat: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pat).unwrap())
}

/// 识别分卷命名：
/// - `name.7z.001` / `name.zip.001` / `name.001`（首卷 .001）
/// - `name.part1.rar` / `name.part01.rar` / `name.part001.rar`（首卷 part1）
/// - `name.r00`、`name.r01`…（首卷是 `name.rar`，这些都是后续卷）
/// - `name.z01`、`name.z02`…（首卷是 `name.zip`，这些都是后续卷）
pub fn volume_info(file_name: &str) -> Option<VolumeInfo> {
    static NUM: OnceLock<Regex> = OnceLock::new();
    static PART: OnceLock<Regex> = OnceLock::new();
    static RNN: OnceLock<Regex> = OnceLock::new();
    static ZNN: OnceLock<Regex> = OnceLock::new();
    let lower = file_name.to_ascii_lowercase();
    if let Some(c) = re(&PART, r"^(.*)\.part(\d+)\.rar$").captures(&lower) {
        let n: u64 = c[2].parse().unwrap_or(0);
        return Some(VolumeInfo { group: format!("{}.rar", &c[1]), is_first: n == 1 });
    }
    if let Some(c) = re(&NUM, r"^(.*)\.(\d{3})$").captures(&lower) {
        let n: u64 = c[2].parse().unwrap_or(0);
        return Some(VolumeInfo { group: c[1].to_string(), is_first: n == 1 });
    }
    if let Some(c) = re(&RNN, r"^(.*)\.r(\d{2,3})$").captures(&lower) {
        return Some(VolumeInfo { group: format!("{}.rar", &c[1]), is_first: false });
    }
    if let Some(c) = re(&ZNN, r"^(.*)\.z(\d{2,3})$").captures(&lower) {
        return Some(VolumeInfo { group: format!("{}.zip", &c[1]), is_first: false });
    }
    None
}

/// 是否为分卷中的“非首卷”（不应单独解压）。
pub fn is_secondary_volume(path: &Path) -> bool {
    let name = match path.file_name().and_then(|n| n.to_str()) {
        Some(n) => n,
        None => return false,
    };
    matches!(volume_info(name), Some(v) if !v.is_first)
}

/// 给一批路径做分卷归组：只保留首卷/普通文件，去重。
pub fn group_entry_points(paths: &[PathBuf]) -> Vec<PathBuf> {
    let mut seen = BTreeSet::new();
    let mut out = Vec::new();
    for p in paths {
        if is_secondary_volume(p) {
            continue;
        }
        let key = p.to_string_lossy().to_lowercase();
        if seen.insert(key) {
            out.push(p.clone());
        }
    }
    out
}

/// 找到与首卷同组的全部分卷文件（含首卷自己），用于清理中间层分卷。
pub fn volume_siblings(first: &Path) -> Vec<PathBuf> {
    let mut v = vec![first.to_path_buf()];
    let (Some(dir), Some(name)) = (first.parent(), first.file_name().and_then(|n| n.to_str())) else {
        return v;
    };
    let lower = name.to_ascii_lowercase();
    let group = match volume_info(&lower) {
        Some(info) => info.group,
        None => {
            // 普通 .rar / .zip 首卷可能带 .r00 / .z01 续卷
            if lower.ends_with(".rar") || lower.ends_with(".zip") {
                lower.clone()
            } else {
                return v;
            }
        }
    };
    if let Ok(rd) = std::fs::read_dir(dir) {
        for e in rd.flatten() {
            let p = e.path();
            if p == first {
                continue;
            }
            if let Some(n) = p.file_name().and_then(|n| n.to_str()) {
                if let Some(info) = volume_info(n) {
                    if info.group == group {
                        v.push(p);
                    }
                }
            }
        }
    }
    v
}

/// 去掉压缩相关后缀得到“干净”的名字：`a.tar.gz`→`a`，`a.part1.rar`→`a`，`a.7z.001`→`a`。
pub fn archive_stem(path: &Path) -> String {
    let mut s = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "output".into());
    static PART: OnceLock<Regex> = OnceLock::new();
    static NUM: OnceLock<Regex> = OnceLock::new();
    let p = re(&PART, r"(?i)\.part\d+\.rar$");
    s = p.replace(&s, "").to_string();
    let n = re(&NUM, r"\.\d{3}$");
    s = n.replace(&s, "").to_string();
    let mut stripped_any = false;
    loop {
        let lower = s.to_ascii_lowercase();
        let Some(idx) = lower.rfind('.') else { break };
        if idx == 0 || !ARCHIVE_EXTS.contains(&&lower[idx + 1..]) {
            break;
        }
        s.truncate(idx);
        stripped_any = true;
    }
    if !stripped_any {
        // 伪装后缀（photo.jpg 其实是 zip）只去掉一层
        if let Some(idx) = s.rfind('.') {
            if idx > 0 {
                s.truncate(idx);
            }
        }
    }
    let s = s.trim().trim_end_matches('.').to_string();
    if s.is_empty() {
        "output".into()
    } else {
        s
    }
}

/// 在 `dir` 下找一个不存在的 `name` / `name (2)` / `name (3)`…
pub fn unique_dir(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    for i in 2..10_000 {
        let p = dir.join(format!("{name} ({i})"));
        if !p.exists() {
            return p;
        }
    }
    dir.join(format!("{name}-{}", std::process::id()))
}

/// 文件夹扫描统计（用于“在文件夹 X 中找到 N 个压缩包”的反馈）。
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanStats {
    /// 检查过的文件数
    pub files: u64,
    /// 进入过的子文件夹数
    pub dirs: u64,
    /// 无权限 / 无法读取而跳过的目录或文件数
    pub denied: u64,
    /// 跳过的符号链接 / 目录联接（不跟随，避免循环）
    pub links: u64,
}

/// 系统保留目录：扫描整个磁盘或下载目录时直接跳过。
const SKIP_DIRS: &[&str] = &["$recycle.bin", "system volume information", "$windows.~bt", "$windows.~ws"];

/// 在目录中（可递归）收集压缩包入口，带取消与进度回调：
/// - 魔数 + 后缀识别（含伪装后缀），自动跳过分卷的非首卷；
/// - 不跟随符号链接 / 目录联接（不会陷入循环），无权限的目录计数后跳过；
/// - `progress(stats, found, current)` 每检查 64 个文件回调一次。
///
/// 返回 `(压缩包列表, 统计, 是否被取消)`。
pub fn scan_archives_with(
    root: &Path,
    recursive: bool,
    cancel: Option<&std::sync::atomic::AtomicBool>,
    progress: &mut dyn FnMut(&ScanStats, usize, &Path),
) -> (Vec<PathBuf>, ScanStats, bool) {
    let mut found = Vec::new();
    let mut stats = ScanStats::default();
    let mut cancelled = false;
    let walker = walkdir::WalkDir::new(root)
        .follow_links(false)
        .max_depth(if recursive { usize::MAX } else { 1 })
        .into_iter()
        .filter_entry(|e| {
            e.depth() == 0
                || !e.file_type().is_dir()
                || !SKIP_DIRS.contains(&e.file_name().to_string_lossy().to_ascii_lowercase().as_str())
        });
    for res in walker {
        if cancel.map(|c| c.load(std::sync::atomic::Ordering::Relaxed)).unwrap_or(false) {
            cancelled = true;
            break;
        }
        let e = match res {
            Ok(e) => e,
            Err(_) => {
                stats.denied += 1;
                continue;
            }
        };
        if e.depth() == 0 {
            continue;
        }
        let ft = e.file_type();
        if ft.is_symlink() {
            stats.links += 1;
            continue;
        }
        if ft.is_dir() {
            stats.dirs += 1;
            continue;
        }
        if !ft.is_file() {
            continue;
        }
        stats.files += 1;
        let p = e.path();
        if stats.files % 64 == 0 {
            progress(&stats, found.len(), p);
        }
        if is_secondary_volume(p) {
            continue;
        }
        if detect_archive(p).is_some() {
            found.push(p.to_path_buf());
        }
    }
    progress(&stats, found.len(), root);
    found.sort();
    (found, stats, cancelled)
}

/// 在目录中（可递归）收集压缩包入口：自动跳过非首卷。
pub fn scan_archives(root: &Path, recursive: bool) -> Vec<PathBuf> {
    scan_archives_with(root, recursive, None, &mut |_, _, _| {}).0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn volume_names() {
        assert!(volume_info("a.7z.001").unwrap().is_first);
        assert!(!volume_info("a.7z.002").unwrap().is_first);
        assert!(volume_info("a.zip.001").unwrap().is_first);
        assert!(volume_info("A.Part1.RAR").unwrap().is_first);
        assert!(volume_info("a.part01.rar").unwrap().is_first);
        assert!(!volume_info("a.part02.rar").unwrap().is_first);
        assert!(!volume_info("a.r00").unwrap().is_first);
        assert!(!volume_info("a.z01").unwrap().is_first);
        assert!(volume_info("a.rar").is_none());
        assert_eq!(volume_info("x.part3.rar").unwrap().group, "x.rar");
        assert_eq!(volume_info("x.r01").unwrap().group, "x.rar");
    }

    #[test]
    fn stems() {
        assert_eq!(archive_stem(Path::new("/x/a.tar.gz")), "a");
        assert_eq!(archive_stem(Path::new("/x/a.part1.rar")), "a");
        assert_eq!(archive_stem(Path::new("/x/a.7z.001")), "a");
        assert_eq!(archive_stem(Path::new("/x/photo.jpg")), "photo");
        assert_eq!(archive_stem(Path::new("/x/my.files.zip")), "my.files");
        assert_eq!(archive_stem(Path::new("/x/noext")), "noext");
    }
}

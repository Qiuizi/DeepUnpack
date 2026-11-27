//! 文件扫描、分类、文本预览、视频缩略图、在资源管理器中定位。

use serde::Serialize;
use std::path::{Path, PathBuf};

pub const IMAGE_EXTS: &[&str] = &["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg", "ico", "avif", "tif", "tiff", "heic", "jfif"];
pub const VIDEO_EXTS: &[&str] = &["mp4", "mkv", "mov", "avi", "webm", "flv", "wmv", "m4v", "ts", "mts", "m2ts", "3gp", "mpg", "mpeg", "rmvb"];
pub const AUDIO_EXTS: &[&str] = &["mp3", "flac", "wav", "aac", "m4a", "ogg", "opus", "wma", "ape", "alac", "aiff"];
pub const DOC_EXTS: &[&str] = &[
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "md", "markdown", "rtf", "csv", "json", "xml", "yaml",
    "yml", "toml", "ini", "log", "html", "htm", "epub", "odt", "ods", "odp", "srt", "ass", "vtt",
];
pub const TEXT_EXTS: &[&str] = &[
    "txt", "md", "markdown", "csv", "json", "xml", "yaml", "yml", "toml", "ini", "cfg", "conf", "log", "html", "htm",
    "css", "js", "ts", "tsx", "jsx", "py", "rs", "go", "java", "c", "h", "cpp", "hpp", "cs", "sh", "bat", "ps1",
    "sql", "srt", "ass", "vtt", "nfo", "lrc", "env", "gitignore", "vue", "svelte", "kt", "swift", "rb", "php",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub path: String,
    pub name: String,
    pub ext: String,
    pub size: u64,
    pub modified: i64,
    /// image | video | audio | document | archive | other
    pub kind: String,
    pub rel_dir: String,
    pub is_text: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub root: String,
    pub files: Vec<FileEntry>,
    pub truncated: bool,
}

pub fn kind_of(path: &Path) -> &'static str {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let e = ext.as_str();
    if IMAGE_EXTS.contains(&e) {
        return "image";
    }
    if VIDEO_EXTS.contains(&e) {
        return "video";
    }
    if AUDIO_EXTS.contains(&e) {
        return "audio";
    }
    if DOC_EXTS.contains(&e) || TEXT_EXTS.contains(&e) {
        return "document";
    }
    if crate::detect::looks_like_archive_name(&path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()) {
        return "archive";
    }
    // 没有可识别后缀时用魔数兜底
    if let Ok(Some(t)) = infer::get_from_path(path) {
        return match t.matcher_type() {
            infer::MatcherType::Image => "image",
            infer::MatcherType::Video => "video",
            infer::MatcherType::Audio => "audio",
            infer::MatcherType::Doc | infer::MatcherType::Book | infer::MatcherType::Text => "document",
            infer::MatcherType::Archive => "archive",
            _ => "other",
        };
    }
    "other"
}

pub fn scan_dir(root: &Path, recursive: bool, max: usize) -> Result<ScanResult, String> {
    if !root.is_dir() {
        return Err("目录不存在".into());
    }
    let mut files = Vec::new();
    let mut truncated = false;
    let walker = walkdir::WalkDir::new(root).follow_links(false).max_depth(if recursive { 64 } else { 1 });
    for e in walker.into_iter().flatten() {
        if !e.file_type().is_file() {
            continue;
        }
        if files.len() >= max {
            truncated = true;
            break;
        }
        let p = e.path();
        let meta = e.metadata().ok();
        let ext = p.extension().and_then(|x| x.to_str()).unwrap_or("").to_ascii_lowercase();
        let rel_dir = p
            .parent()
            .and_then(|d| d.strip_prefix(root).ok())
            .map(|d| d.display().to_string())
            .unwrap_or_default();
        files.push(FileEntry {
            path: p.display().to_string(),
            name: e.file_name().to_string_lossy().to_string(),
            is_text: TEXT_EXTS.contains(&ext.as_str()),
            ext,
            size: meta.as_ref().map(|m| m.len()).unwrap_or(0),
            modified: meta
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0),
            kind: kind_of(p).into(),
            rel_dir,
        });
    }
    Ok(ScanResult { root: root.display().to_string(), files, truncated })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextPreview {
    pub content: String,
    pub truncated: bool,
    pub encoding: String,
    pub size: u64,
}

/// 读取文本前 `limit` 字节（默认 200KB），自动识别 UTF-8 / UTF-16 / GBK。
pub fn read_text(path: &Path, limit: usize) -> Result<TextPreview, String> {
    use std::io::Read;
    let mut f = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let size = f.metadata().map(|m| m.len()).unwrap_or(0);
    let mut buf = Vec::with_capacity(limit.min(size as usize));
    f.by_ref().take(limit as u64).read_to_end(&mut buf).map_err(|e| e.to_string())?;
    let truncated = size as usize > buf.len();
    if buf.iter().take(4096).filter(|b| **b == 0).count() > 16 && !(buf.starts_with(&[0xFF, 0xFE]) || buf.starts_with(&[0xFE, 0xFF])) {
        return Err("看起来是二进制文件，无法以文本预览".into());
    }
    let (content, encoding) = if let Some((enc, _)) = encoding_rs::Encoding::for_bom(&buf) {
        let (s, _, _) = enc.decode(&buf);
        (s.into_owned(), enc.name().to_string())
    } else {
        match std::str::from_utf8(&buf) {
            Ok(s) => (s.to_string(), "UTF-8".into()),
            Err(e) if truncated && e.valid_up_to() + 4 >= buf.len() => {
                (String::from_utf8_lossy(&buf[..e.valid_up_to()]).into_owned(), "UTF-8".into())
            }
            Err(_) => {
                let (s, _, had_err) = encoding_rs::GBK.decode(&buf);
                if had_err {
                    (String::from_utf8_lossy(&buf).into_owned(), "UTF-8 (lossy)".into())
                } else {
                    (s.into_owned(), "GBK".into())
                }
            }
        }
    };
    Ok(TextPreview { content, truncated, encoding, size })
}

pub fn thumb_cache_dir() -> PathBuf {
    std::env::temp_dir().join("DeepUnpack").join("thumbs")
}

/// 用 ffmpeg 截取视频缩略图并缓存，失败返回 None（前端优雅降级为图标）。
pub fn video_thumbnail(ffmpeg: &Path, video: &Path) -> Option<PathBuf> {
    use std::hash::{Hash, Hasher};
    let meta = std::fs::metadata(video).ok()?;
    let mut h = std::collections::hash_map::DefaultHasher::new();
    video.to_string_lossy().hash(&mut h);
    meta.len().hash(&mut h);
    meta.modified().ok().hash(&mut h);
    let dir = thumb_cache_dir();
    std::fs::create_dir_all(&dir).ok()?;
    let out = dir.join(format!("{:016x}.jpg", h.finish()));
    if out.is_file() && std::fs::metadata(&out).map(|m| m.len() > 0).unwrap_or(false) {
        return Some(out);
    }
    for seek in ["00:00:01", "00:00:00"] {
        let status = crate::sevenzip::command(ffmpeg)
            .args(["-hide_banner", "-loglevel", "error", "-y", "-ss", seek, "-i"])
            .arg(video)
            .args(["-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "5"])
            .arg(&out)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .ok()?;
        if status.success() && out.is_file() && std::fs::metadata(&out).map(|m| m.len() > 0).unwrap_or(false) {
            return Some(out);
        }
    }
    None
}

pub fn reveal(path: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let arg = if path.is_dir() {
            format!("\"{}\"", path.display())
        } else {
            format!("/select,\"{}\"", path.display())
        };
        std::process::Command::new("explorer").raw_arg(arg).spawn().map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let target = if path.is_dir() { path } else { path.parent().unwrap_or(path) };
        std::process::Command::new("xdg-open").arg(target).spawn().map_err(|e| e.to_string())?;
        Ok(())
    }
}

pub fn open_default(path: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer")
            .raw_arg(format!("\"{}\"", path.display()))
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        std::process::Command::new("xdg-open").arg(path).spawn().map_err(|e| e.to_string())?;
        Ok(())
    }
}

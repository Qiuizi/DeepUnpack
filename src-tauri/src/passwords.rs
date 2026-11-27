//! 密码本（持久化到 app data）、旁路密码文件与文件名密码提示。

use regex::Regex;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PasswordEntry {
    pub password: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub uses: u32,
    #[serde(default)]
    pub last_used: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PasswordBook {
    pub entries: Vec<PasswordEntry>,
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

impl PasswordBook {
    pub fn load(path: &Path) -> Self {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, path: &Path) -> Result<(), String> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let tmp = path.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_string_pretty(self).unwrap())
            .map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, path).map_err(|e| e.to_string())
    }

    /// 添加密码（去重），返回新增数量。
    pub fn add<I: IntoIterator<Item = String>>(&mut self, pws: I) -> usize {
        let mut added = 0;
        for p in pws {
            let p = p.trim().to_string();
            if p.is_empty() || self.entries.iter().any(|e| e.password == p) {
                continue;
            }
            self.entries.push(PasswordEntry { password: p, note: String::new(), uses: 0, last_used: 0 });
            added += 1;
        }
        added
    }

    pub fn remove(&mut self, pw: &str) {
        self.entries.retain(|e| e.password != pw);
    }

    pub fn bump(&mut self, pw: &str) {
        if let Some(e) = self.entries.iter_mut().find(|e| e.password == pw) {
            e.uses += 1;
            e.last_used = now_ms();
        }
    }

    /// 尝试顺序：命中次数多的、最近用过的优先。
    pub fn ordered(&self) -> Vec<String> {
        let mut v = self.entries.clone();
        v.sort_by(|a, b| b.uses.cmp(&a.uses).then(b.last_used.cmp(&a.last_used)));
        v.into_iter().map(|e| e.password).collect()
    }
}

/// 把多行/逗号分隔文本拆成候选密码。
pub fn split_candidates(text: &str) -> Vec<String> {
    text.lines()
        .map(|l| l.trim().trim_start_matches('\u{feff}').to_string())
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .collect()
}

fn read_text_lossy(p: &Path) -> Option<String> {
    let meta = std::fs::metadata(p).ok()?;
    if !meta.is_file() || meta.len() > 64 * 1024 {
        return None;
    }
    let bytes = std::fs::read(p).ok()?;
    if let Ok(s) = String::from_utf8(bytes.clone()) {
        return Some(s);
    }
    let (s, _, _) = encoding_rs::GBK.decode(&bytes);
    Some(s.into_owned())
}

/// 从一行文本里提取密码：支持 `密码：xxx`、`解压密码: xxx`、`password=xxx`，否则整行即密码。
fn extract_from_line(line: &str) -> Option<String> {
    static KV: OnceLock<Regex> = OnceLock::new();
    let re = KV.get_or_init(|| {
        Regex::new(r"(?i)(?:解压密码|密码|口令|pass(?:word)?|pwd)\s*[:：=]\s*(\S+)").unwrap()
    });
    if let Some(c) = re.captures(line) {
        return Some(c[1].trim().to_string());
    }
    let l = line.trim();
    if l.is_empty() || l.chars().count() > 128 {
        None
    } else {
        Some(l.to_string())
    }
}

/// 旁路密码文件：`<包名>.pwd.txt`、`<包名去后缀>.pwd.txt`、`passwords.txt`、`password.txt`、`密码.txt`、`解压密码.txt` 等。
pub fn sidecar_files(archive: &Path) -> Vec<PathBuf> {
    let Some(dir) = archive.parent() else { return vec![] };
    let name = archive.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let stem = crate::detect::archive_stem(archive);
    let mut cands = vec![
        format!("{name}.pwd.txt"),
        format!("{name}.password.txt"),
        format!("{stem}.pwd.txt"),
        format!("{stem}.password.txt"),
        format!("{stem}.密码.txt"),
        "passwords.txt".into(),
        "password.txt".into(),
        "pwd.txt".into(),
        "密码.txt".into(),
        "解压密码.txt".into(),
    ];
    cands.dedup();
    cands.into_iter().map(|c| dir.join(c)).filter(|p| p.is_file()).collect()
}

pub fn sidecar_passwords(archive: &Path) -> Vec<String> {
    let mut out = Vec::new();
    for f in sidecar_files(archive) {
        if let Some(text) = read_text_lossy(&f) {
            for line in split_candidates(&text) {
                if let Some(p) = extract_from_line(&line) {
                    if !out.contains(&p) {
                        out.push(p);
                    }
                }
            }
        }
    }
    out
}

/// 文件名里携带的密码提示，例如 `资料【密码：abc123】.zip`、`pack(pwd=xyz).7z`。
pub fn filename_hints(archive: &Path) -> Vec<String> {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| {
        Regex::new(r"(?i)(?:解压密码|密码|pass(?:word)?|pwd)\s*[:：=_]\s*([^\s\]】)）\.]+)").unwrap()
    });
    let name = archive.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    re.captures_iter(&name).map(|c| c[1].to_string()).collect()
}

/// 合并去重，保持顺序。
pub fn merge_unique(lists: &[&[String]]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for l in lists {
        for p in l.iter() {
            if !p.is_empty() && !out.contains(p) {
                out.push(p.clone());
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hints_and_lines() {
        assert_eq!(filename_hints(Path::new("资料【密码：abc123】.zip")), vec!["abc123"]);
        assert_eq!(filename_hints(Path::new("pack(pwd=xyz).7z")), vec!["xyz"]);
        assert_eq!(extract_from_line("解压密码: hello"), Some("hello".into()));
        assert_eq!(extract_from_line("plainpw"), Some("plainpw".into()));
    }

    #[test]
    fn book_order() {
        let mut b = PasswordBook::default();
        assert_eq!(b.add(vec!["a".into(), "b".into(), "a".into(), " ".into()]), 2);
        b.bump("b");
        assert_eq!(b.ordered(), vec!["b", "a"]);
    }
}

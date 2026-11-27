//! 密码本（持久化到 app data，Windows 下用 DPAPI 加密）、旁路密码文件与文件名密码提示。
//!
//! 存储格式：`passwords.dpapi` = 魔数 `DUPW` + 版本字节 + 载荷。
//! - 版本 1：载荷是 `CryptProtectData`（当前 Windows 用户作用域）加密后的 JSON；
//! - 版本 0：非 Windows 平台的明文 JSON 兜底。
//! 旧版的明文 `passwords.json` 会在首次读取时自动无损迁移为加密文件，校验能解密回同样内容后才删除明文。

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

const MAGIC: &[u8; 4] = b"DUPW";
const VER_DPAPI: u8 = 1;
#[cfg_attr(windows, allow(dead_code))]
const VER_PLAIN: u8 = 0;

/// 由明文 `passwords.json` 路径推出加密文件路径（同目录 `passwords.dpapi`）。
pub fn encrypted_path(legacy_json: &Path) -> PathBuf {
    legacy_json.with_extension("dpapi")
}

#[cfg(windows)]
pub mod dpapi {
    //! Win32 DPAPI 封装：数据只能由同一 Windows 用户在本机解密。
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    const ENTROPY: &[u8] = b"DeepUnpack.PasswordBook.v1";

    fn blob(data: &[u8]) -> CRYPT_INTEGER_BLOB {
        CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 }
    }

    unsafe fn take(out: CRYPT_INTEGER_BLOB) -> Vec<u8> {
        let v = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData as _);
        v
    }

    pub fn protect(plain: &[u8]) -> Result<Vec<u8>, String> {
        let input = blob(plain);
        let entropy = blob(ENTROPY);
        let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
        let ok = unsafe {
            CryptProtectData(&input, std::ptr::null(), &entropy, std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        };
        if ok == 0 {
            return Err(format!("DPAPI 加密失败：{}", std::io::Error::last_os_error()));
        }
        Ok(unsafe { take(out) })
    }

    pub fn unprotect(cipher: &[u8]) -> Result<Vec<u8>, String> {
        let input = blob(cipher);
        let entropy = blob(ENTROPY);
        let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
        let ok = unsafe {
            CryptUnprotectData(&input, std::ptr::null_mut(), &entropy, std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        };
        if ok == 0 {
            return Err(format!("DPAPI 解密失败：{}", std::io::Error::last_os_error()));
        }
        Ok(unsafe { take(out) })
    }
}

/// 把 JSON 字节封装成加密存储格式。
pub fn seal(json: &[u8]) -> Result<Vec<u8>, String> {
    let mut out = MAGIC.to_vec();
    #[cfg(windows)]
    {
        out.push(VER_DPAPI);
        out.extend(dpapi::protect(json)?);
    }
    #[cfg(not(windows))]
    {
        out.push(VER_PLAIN);
        out.extend_from_slice(json);
    }
    Ok(out)
}

/// 解开加密存储格式，返回 JSON 字节。
pub fn unseal(data: &[u8]) -> Result<Vec<u8>, String> {
    if data.len() < 5 || &data[..4] != MAGIC {
        return Err("密码本文件格式无法识别".into());
    }
    match data[4] {
        #[cfg(windows)]
        VER_DPAPI => dpapi::unprotect(&data[5..]),
        #[cfg(not(windows))]
        VER_PLAIN => Ok(data[5..].to_vec()),
        v => Err(format!("不支持的密码本版本：{v}")),
    }
}

impl PasswordBook {
    fn parse_json(bytes: &[u8]) -> Option<Self> {
        serde_json::from_slice(bytes).ok()
    }

    fn read_encrypted(enc: &Path) -> Result<Option<Self>, String> {
        let Ok(data) = std::fs::read(enc) else { return Ok(None) };
        let json = unseal(&data)?;
        Self::parse_json(&json).map(Some).ok_or_else(|| "密码本内容损坏".to_string())
    }

    /// 读取密码本。`path` 是旧版明文 `passwords.json` 的路径，加密文件在同目录 `passwords.dpapi`。
    ///
    /// - 有加密文件：解密读取；若还残留明文（例如上次迁移中途被打断），合并后重新加密并删除明文。
    /// - 只有明文：读取后立即迁移为加密存储，确认可解密回同样内容后才删除明文，绝不丢失数据。
    /// - 加密文件无法解密（例如被拷到另一个 Windows 账户）：改名备份为 `.unreadable-<时间>`，避免被覆盖。
    pub fn load(path: &Path) -> Self {
        let enc = encrypted_path(path);
        let legacy = std::fs::read(path).ok().and_then(|b| Self::parse_json(&b));
        let mut book = match Self::read_encrypted(&enc) {
            Ok(Some(b)) => b,
            Ok(None) => Self::default(),
            Err(_) => {
                let bak = enc.with_extension(format!("dpapi.unreadable-{}", now_ms()));
                let _ = std::fs::rename(&enc, bak);
                Self::default()
            }
        };
        if let Some(old) = legacy {
            for e in old.entries {
                if !book.entries.iter().any(|x| x.password == e.password) {
                    book.entries.push(e);
                }
            }
            if book.save(path).is_ok() {
                // 再读一遍确认加密文件完整可解密，才删除明文
                if let Ok(Some(check)) = Self::read_encrypted(&enc) {
                    if check.entries == book.entries {
                        let _ = std::fs::remove_file(path);
                    }
                }
            }
        }
        book
    }

    /// 加密保存（写临时文件后原子替换）。`path` 同 [`PasswordBook::load`]。
    pub fn save(&self, path: &Path) -> Result<(), String> {
        let enc = encrypted_path(path);
        if let Some(dir) = enc.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let json = serde_json::to_vec(self).map_err(|e| e.to_string())?;
        let data = seal(&json)?;
        let tmp = enc.with_extension("dpapi.tmp");
        std::fs::write(&tmp, data).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &enc).map_err(|e| e.to_string())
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
    fn seal_roundtrip_hides_plaintext() {
        let json = br#"{"entries":[{"password":"s3cret-\u5bc6\u7801","note":"","uses":0,"lastUsed":0}]}"#;
        let sealed = seal(json).unwrap();
        assert_eq!(&sealed[..4], b"DUPW");
        #[cfg(windows)]
        {
            assert_eq!(sealed[4], VER_DPAPI);
            assert!(!sealed.windows(6).any(|w| w == b"s3cret"), "加密后不应包含明文");
        }
        assert_eq!(unseal(&sealed).unwrap(), json.to_vec());
        assert!(unseal(b"garbage").is_err());
    }

    #[test]
    fn migrates_plaintext_book_without_loss() {
        let tmp = tempfile::tempdir().unwrap();
        let legacy = tmp.path().join("passwords.json");
        let old = r#"{"entries":[
            {"password":"one","note":"n1","uses":5,"lastUsed":123},
            {"password":"中文密码 with space","uses":1},
            {"password":"two"}
        ]}"#;
        std::fs::write(&legacy, old).unwrap();

        let b = PasswordBook::load(&legacy);
        assert_eq!(b.entries.len(), 3);
        assert_eq!(b.entries[0].password, "one");
        assert_eq!(b.entries[0].uses, 5);
        assert_eq!(b.entries[0].last_used, 123);
        assert_eq!(b.entries[1].password, "中文密码 with space");
        // 迁移后：明文删除、加密文件存在且不含明文
        assert!(!legacy.exists(), "迁移成功后应删除明文 passwords.json");
        let enc = encrypted_path(&legacy);
        let raw = std::fs::read(&enc).unwrap();
        #[cfg(windows)]
        assert!(!raw.windows(3).any(|w| w == b"one" || w == b"two"));
        // 再次读取一致
        let again = PasswordBook::load(&legacy);
        assert_eq!(again.entries, b.entries);
    }

    #[test]
    fn leftover_plaintext_is_merged_into_encrypted_book() {
        let tmp = tempfile::tempdir().unwrap();
        let legacy = tmp.path().join("passwords.json");
        let mut b = PasswordBook::default();
        b.add(vec!["a".into(), "b".into()]);
        b.save(&legacy).unwrap();
        std::fs::write(&legacy, r#"{"entries":[{"password":"b"},{"password":"c"}]}"#).unwrap();
        let m = PasswordBook::load(&legacy);
        let pws: Vec<_> = m.entries.iter().map(|e| e.password.as_str()).collect();
        assert_eq!(pws, vec!["a", "b", "c"]);
        assert!(!legacy.exists());
    }

    #[test]
    fn unreadable_encrypted_book_is_backed_up_not_overwritten() {
        let tmp = tempfile::tempdir().unwrap();
        let legacy = tmp.path().join("passwords.json");
        let enc = encrypted_path(&legacy);
        std::fs::write(&enc, b"DUPW\x01not-a-valid-dpapi-blob").unwrap();
        let b = PasswordBook::load(&legacy);
        assert!(b.entries.is_empty());
        let backups = std::fs::read_dir(tmp.path())
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().contains("unreadable"))
            .count();
        assert_eq!(backups, 1);
    }

    #[test]
    fn book_order() {
        let mut b = PasswordBook::default();
        assert_eq!(b.add(vec!["a".into(), "b".into(), "a".into(), " ".into()]), 2);
        b.bump("b");
        assert_eq!(b.ordered(), vec!["b", "a"]);
    }
}

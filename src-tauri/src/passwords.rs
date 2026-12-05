//! 密码本（持久化到 app data，Windows 下用 DPAPI 加密）、旁路密码文件与文件名密码提示。
//!
//! 存储格式：`passwords.dpapi` = 魔数 `DUPW` + 版本字节 + 载荷。
//! - 版本 1：载荷是 `CryptProtectData`（当前 Windows 用户作用域）加密后的 JSON；
//! - 版本 0：非 Windows 平台的明文 JSON 兜底。
//! 旧版的明文 `passwords.json` 会在首次读取时自动无损迁移为加密文件，校验能解密回同样内容后才删除明文。

use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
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

// ---------- 密码猜测：由用户线索生成有界候选 ----------
//
// 只用于找回用户自己忘记密码的压缩包：候选空间完全由用户给的线索（词、掩码、前后缀）
// 展开而来，并始终受 `max_candidates` 硬上限约束，绝不盲目穷举整个密码空间。

/// 用户记得的密码线索。
#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct GuessHints {
    /// 记得的词 / 名字 / 生日片段，每行一个。
    pub tokens: Vec<String>,
    pub min_len: Option<usize>,
    pub max_len: Option<usize>,
    /// hashcat 风格掩码（例如 `?l?l?d?d`）；空 = 不使用。
    pub mask: String,
    pub prefix: String,
    pub suffix: String,
    /// 额外尝试首字母大写与全大写变体
    pub capitalize: bool,
    /// 额外追加 ""、0..=9、00..=99
    pub append_digits: bool,
    /// 额外追加 1950..=2030
    pub append_years: bool,
    /// 额外尝试基础 leet 替换（a→@/4、e→3、i→1、o→0、s→$/5）
    pub leet: bool,
    /// 两个词拼接时也尝试 `.`、`_`、`-` 分隔
    pub separators: bool,
    /// 硬上限，钳制到 1..=2_000_000；0 表示默认 100_000
    pub max_candidates: usize,
}

pub struct GuessGen {
    pub candidates: Vec<String>,
    pub truncated: bool,
    pub estimated_total: u64,
}

const DEFAULT_MAX_GUESS_CANDIDATES: usize = 100_000;
const MAX_GUESS_CANDIDATES: usize = 2_000_000;

struct CandidateSink {
    out: Vec<String>,
    seen: HashSet<String>,
    cap: usize,
    min: Option<usize>,
    max: Option<usize>,
    truncated: bool,
}

impl CandidateSink {
    /// 加入一个候选；返回 false 表示已达上限、调用方应停止生成。
    fn push(&mut self, s: String) -> bool {
        let n = s.chars().count();
        if self.min.map_or(false, |m| n < m) || self.max.map_or(false, |m| n > m) {
            return true;
        }
        if self.seen.contains(&s) {
            return true;
        }
        if self.out.len() >= self.cap {
            self.truncated = true;
            return false;
        }
        self.seen.insert(s.clone());
        self.out.push(s);
        true
    }
}

fn capitalize_first(s: &str) -> String {
    let mut it = s.chars();
    match it.next() {
        Some(c) => c.to_uppercase().collect::<String>() + it.as_str(),
        None => String::new(),
    }
}

fn leet_variant(s: &str, alt: bool) -> String {
    s.chars()
        .map(|c| match c.to_ascii_lowercase() {
            'a' if alt => '4',
            'a' => '@',
            'e' => '3',
            'i' => '1',
            'o' => '0',
            's' if alt => '5',
            's' => '$',
            _ => c,
        })
        .collect()
}

fn token_variants(token: &str, h: &GuessHints) -> Vec<String> {
    let mut v = vec![token.to_string()];
    if h.capitalize {
        for x in [capitalize_first(token), token.to_uppercase()] {
            if !v.contains(&x) {
                v.push(x);
            }
        }
    }
    if h.leet {
        for alt in [false, true] {
            let x = leet_variant(token, alt);
            if !v.contains(&x) {
                v.push(x);
            }
        }
    }
    v
}

/// 对每个基础串应用前缀 / 后缀，并按开关追加数字与年份。
fn push_with_affixes(sink: &mut CandidateSink, h: &GuessHints, s: &str) -> bool {
    let core = format!("{}{}{}", h.prefix, s, h.suffix);
    if !sink.push(core.clone()) {
        return false;
    }
    if h.append_digits {
        for d in 0..10 {
            if !sink.push(format!("{core}{d}")) {
                return false;
            }
        }
        for d in 0..100 {
            if !sink.push(format!("{core}{d:02}")) {
                return false;
            }
        }
    }
    if h.append_years {
        for y in 1950..=2030 {
            if !sink.push(format!("{core}{y}")) {
                return false;
            }
        }
    }
    true
}

fn mask_classes(kind: char) -> Option<Vec<char>> {
    let range = |a: char, b: char| (a..=b).collect::<Vec<_>>();
    Some(match kind {
        'l' => range('a', 'z'),
        'u' => range('A', 'Z'),
        'd' => range('0', '9'),
        's' => "!@#$%^&*._-".chars().collect(),
        'a' => {
            let mut v = range('a', 'z');
            v.extend(range('A', 'Z'));
            v.extend(range('0', '9'));
            v.extend("!@#$%^&*._-".chars());
            v
        }
        _ => return None,
    })
}

/// 解析掩码为逐位字符集合：`?l ?u ?d ?s ?a`，`??` 为字面 `?`，其它字符原样。
fn parse_mask(mask: &str) -> Vec<Vec<char>> {
    let chars: Vec<char> = mask.chars().collect();
    let mut segs = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c == '?' {
            match chars.get(i + 1) {
                Some('?') => {
                    segs.push(vec!['?']);
                    i += 2;
                    continue;
                }
                Some(k) => {
                    if let Some(set) = mask_classes(*k) {
                        segs.push(set);
                        i += 2;
                        continue;
                    }
                }
                None => {}
            }
        }
        segs.push(vec![c]);
        i += 1;
    }
    segs
}

/// 掩码里程表进一位；返回 false 表示已枚举完所有组合。
fn advance_mask(idx: &mut [usize], lens: &[usize]) -> bool {
    for k in (0..idx.len()).rev() {
        idx[k] += 1;
        if idx[k] < lens[k] {
            return true;
        }
        idx[k] = 0;
    }
    false
}

fn expand_mask(segs: &[Vec<char>], sink: &mut CandidateSink, cap: usize) {
    let total = mask_size(segs);
    let lens: Vec<usize> = segs.iter().map(Vec::len).collect();
    let mut idx = vec![0usize; segs.len()];
    let mut produced: u64 = 0;
    loop {
        let mut s = String::new();
        for (k, seg) in segs.iter().enumerate() {
            s.push(seg[idx[k]]);
        }
        produced += 1;
        if !sink.push(s) {
            break;
        }
        if produced >= cap as u64 {
            if produced < total {
                sink.truncated = true;
            }
            break;
        }
        if !advance_mask(&mut idx, &lens) {
            break;
        }
    }
}

fn mask_size(segs: &[Vec<char>]) -> u64 {
    segs.iter().fold(1u64, |acc, s| acc.saturating_mul(s.len() as u64))
}

/// 由线索生成候选密码：确定、去重、按“最可能命中”排序，并受 [`GuessHints::max_candidates`] 限制。
pub fn generate_guess_candidates(h: &GuessHints) -> GuessGen {
    let cap = if h.max_candidates == 0 {
        DEFAULT_MAX_GUESS_CANDIDATES
    } else {
        h.max_candidates.clamp(1, MAX_GUESS_CANDIDATES)
    };

    let mut tokens: Vec<String> = Vec::new();
    for raw in &h.tokens {
        let t = raw.trim();
        if !t.is_empty() && !tokens.iter().any(|x| x == t) {
            tokens.push(t.to_string());
        }
    }
    let groups: Vec<Vec<String>> = tokens.iter().map(|t| token_variants(t, h)).collect();

    let per_string: u64 = 1 + if h.append_digits { 110 } else { 0 } + if h.append_years { 81 } else { 0 };
    let sep_count: u64 = if h.separators { 4 } else { 1 };
    let mask_segs = parse_mask(&h.mask);
    let has_mask = !mask_segs.is_empty();

    // estimated_total 是“不设上限时”的大致规模（去重前、忽略长度过滤），可能饱和。
    let mut estimated: u64 = 0;
    for g in &groups {
        estimated = estimated.saturating_add((g.len() as u64).saturating_mul(per_string));
    }
    for (i, gi) in groups.iter().enumerate() {
        for (j, gj) in groups.iter().enumerate() {
            if i != j {
                estimated = estimated.saturating_add(
                    (gi.len() as u64).saturating_mul(gj.len() as u64).saturating_mul(sep_count).saturating_mul(per_string),
                );
            }
        }
    }
    if has_mask {
        estimated = estimated.saturating_add(mask_size(&mask_segs));
    }

    let mut sink = CandidateSink { out: Vec::new(), seen: HashSet::new(), cap, min: h.min_len, max: h.max_len, truncated: false };

    // 单词（含大小写 / leet 变体）最可能命中，排在最前。
    'singles: for g in &groups {
        for s in g {
            if !push_with_affixes(&mut sink, h, s) {
                break 'singles;
            }
        }
    }

    if !sink.truncated {
        'pairs: for (i, gi) in groups.iter().enumerate() {
            for (j, gj) in groups.iter().enumerate() {
                if i == j {
                    continue;
                }
                for a in gi {
                    for b in gj {
                        let continued = if h.separators {
                            ["", ".", "_", "-"]
                                .iter()
                                .all(|sep| push_with_affixes(&mut sink, h, &format!("{a}{sep}{b}")))
                        } else {
                            push_with_affixes(&mut sink, h, &format!("{a}{b}"))
                        };
                        if !continued {
                            break 'pairs;
                        }
                    }
                }
            }
        }
    }

    if has_mask && !sink.truncated {
        expand_mask(&mask_segs, &mut sink, cap);
    }

    let candidates = sink.out;
    GuessGen { estimated_total: estimated.max(candidates.len() as u64), truncated: sink.truncated, candidates }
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

    #[test]
    fn guess_token_with_digits() {
        let h = GuessHints { tokens: vec!["abc".into()], append_digits: true, ..Default::default() };
        let g = generate_guess_candidates(&h);
        assert!(g.candidates.iter().any(|c| c == "abc"));
        assert!(g.candidates.iter().any(|c| c == "abc7"));
        assert!(g.candidates.iter().any(|c| c == "abc42"));
        assert!(!g.truncated);
        assert!(g.estimated_total >= g.candidates.len() as u64);
    }

    #[test]
    fn guess_capitalize_variants() {
        let h = GuessHints { tokens: vec!["abc".into()], capitalize: true, ..Default::default() };
        let g = generate_guess_candidates(&h);
        for want in ["abc", "Abc", "ABC"] {
            assert!(g.candidates.iter().any(|c| c == want), "missing {want}");
        }
    }

    #[test]
    fn guess_mask_expands_full_product() {
        let h = GuessHints { mask: "?l?d".into(), ..Default::default() };
        let g = generate_guess_candidates(&h);
        assert_eq!(g.candidates.len(), 26 * 10);
        assert!(g.candidates.iter().any(|c| c == "a0"));
        assert!(g.candidates.iter().any(|c| c == "z9"));
        assert!(!g.truncated);
        assert_eq!(g.estimated_total, 260);
    }

    #[test]
    fn guess_length_filter_is_inclusive() {
        let h = GuessHints {
            tokens: vec!["abc".into()],
            min_len: Some(4),
            max_len: Some(4),
            append_digits: true,
            ..Default::default()
        };
        let g = generate_guess_candidates(&h);
        assert_eq!(g.candidates.len(), 10);
        assert!(g.candidates.iter().all(|c| c.chars().count() == 4));
    }

    #[test]
    fn guess_cap_is_respected_and_reported() {
        let h = GuessHints { tokens: vec!["abc".into()], append_digits: true, max_candidates: 5, ..Default::default() };
        let g = generate_guess_candidates(&h);
        assert_eq!(g.candidates.len(), 5);
        assert!(g.truncated);
        assert!(g.estimated_total > g.candidates.len() as u64);
    }

    #[test]
    fn guess_mask_cap_is_bounded() {
        let h = GuessHints { mask: "?l?l?d?d".into(), max_candidates: 100, ..Default::default() };
        let g = generate_guess_candidates(&h);
        assert_eq!(g.candidates.len(), 100);
        assert!(g.truncated);
        // 完整空间：26 * 26 * 10 * 10
        assert_eq!(g.estimated_total, 26 * 26 * 10 * 10);
    }
}

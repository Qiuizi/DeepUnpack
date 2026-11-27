//! 剪贴板解压码：解压时自动读取剪贴板文本，提取候选密码。
//!
//! 中文网盘 / 论坛最常见的动作是「网页上复制密码 → 拖包解压」，所以每次解压任务开始时读一次剪贴板，
//! 兼容 `提取码: xxxx`、`解压密码：xxxx`、`?pwd=xxxx` 和单独一行的纯密码。
//! 只在本机内存中使用；只有真正命中、且开启了「记住密码」时才会写入（DPAPI 加密的）密码本。

use regex::Regex;
use std::sync::OnceLock;

/// 剪贴板文本最多处理的字节数（过长文本安全截断）
pub const MAX_CLIPBOARD_BYTES: usize = 4096;
/// 最多处理的行数
const MAX_LINES: usize = 32;
/// 最多产生的候选密码数
pub const MAX_CANDIDATES: usize = 12;
/// 单独一行作为「纯密码」时允许的最大字符数
const MAX_PLAIN_CHARS: usize = 64;

/// 在字符边界上把文本截断到最多 `max` 字节。
pub fn truncate_utf8(text: &str, max: usize) -> &str {
    if text.len() <= max {
        return text;
    }
    let mut end = max;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

fn clean_value(v: &str) -> String {
    v.trim()
        .trim_matches(|c: char| matches!(c, '"' | '\'' | '“' | '”' | '‘' | '’' | '「' | '」' | '『' | '』' | '`'))
        .trim_end_matches(|c: char| matches!(c, '，' | '。' | ',' | '.' | ';' | '；' | ')' | '）' | '】' | ']' | '>' | '》' | '!' | '！'))
        .trim()
        .to_string()
}

fn looks_like_plain_password(line: &str) -> bool {
    let n = line.chars().count();
    if n == 0 || n > MAX_PLAIN_CHARS {
        return false;
    }
    if line.contains("://") || (line.starts_with("www.") && line.contains('/')) {
        return false;
    }
    // 含空白的一般是句子而不是密码
    !line.chars().any(char::is_whitespace)
}

/// 从剪贴板文本中提取候选密码（去重，保持出现顺序）。
pub fn candidates_from_text(text: &str) -> Vec<String> {
    static KV: OnceLock<Regex> = OnceLock::new();
    let re = KV.get_or_init(|| {
        Regex::new(r"(?i)(?:解压密码|解压码|提取码|提取密码|访问码|密码|口令|password|passwd|pass|pwd|code)\s*[:：=]\s*([^\s，。,;；]+)").unwrap()
    });
    let text = truncate_utf8(text, MAX_CLIPBOARD_BYTES).trim_start_matches('\u{feff}');
    let mut out: Vec<String> = Vec::new();
    let push = |v: String, out: &mut Vec<String>| {
        if !v.is_empty() && v.chars().count() <= 128 && !out.contains(&v) && out.len() < MAX_CANDIDATES {
            out.push(v);
        }
    };
    for line in text.lines().take(MAX_LINES) {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let mut hit = false;
        for c in re.captures_iter(line) {
            hit = true;
            push(clean_value(&c[1]), &mut out);
        }
        if !hit && looks_like_plain_password(line) {
            push(line.to_string(), &mut out);
        }
    }
    out
}

/// 读取系统剪贴板中的文本（仅 Windows；其他平台返回 `None`）。最多读取约 64K 个 UTF-16 单元。
#[cfg(windows)]
pub fn read_text() -> Option<String> {
    use windows_sys::Win32::System::DataExchange::{CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard};
    use windows_sys::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
    const CF_UNICODETEXT: u32 = 13;
    const MAX_UNITS: usize = 64 * 1024;
    unsafe {
        if IsClipboardFormatAvailable(CF_UNICODETEXT) == 0 {
            return None;
        }
        // 剪贴板可能正被别的程序占用，稍微重试几次
        let mut opened = false;
        for _ in 0..10 {
            if OpenClipboard(std::ptr::null_mut()) != 0 {
                opened = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(15));
        }
        if !opened {
            return None;
        }
        let mut out = None;
        let h = GetClipboardData(CF_UNICODETEXT);
        if !h.is_null() {
            let p = GlobalLock(h as _) as *const u16;
            if !p.is_null() {
                let max = (GlobalSize(h as _) / 2).min(MAX_UNITS);
                let mut len = 0usize;
                while len < max && *p.add(len) != 0 {
                    len += 1;
                }
                out = Some(String::from_utf16_lossy(std::slice::from_raw_parts(p, len)));
                GlobalUnlock(h as _);
            }
        }
        CloseClipboard();
        out
    }
}

#[cfg(not(windows))]
pub fn read_text() -> Option<String> {
    None
}

/// 读取剪贴板并提取候选密码。
pub fn candidates() -> Vec<String> {
    read_text().map(|t| candidates_from_text(&t)).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn netdisk_formats() {
        assert_eq!(candidates_from_text("提取码: ab12"), vec!["ab12"]);
        assert_eq!(candidates_from_text("解压密码：www.example.com"), vec!["www.example.com"]);
        assert_eq!(candidates_from_text("  plainPass#2026  "), vec!["plainPass#2026"]);
        assert_eq!(
            candidates_from_text("链接: https://pan.baidu.com/s/1AbCd?pwd=x9y8 提取码: x9y8 复制这段内容后打开App"),
            vec!["x9y8"]
        );
        assert_eq!(
            candidates_from_text("链接：https://example.com/s/abc\n提取码：k7m2\n解压码：「资源站2026」"),
            vec!["k7m2", "资源站2026"]
        );
        assert_eq!(candidates_from_text("password=hunter2, pwd: 2026！"), vec!["hunter2", "2026"]);
    }

    #[test]
    fn ignores_sentences_urls_and_noise() {
        assert!(candidates_from_text("这是一段很普通的聊天记录 没有密码").is_empty());
        assert!(candidates_from_text("https://github.com/Qiuizi/DeepUnpack").is_empty());
        assert!(candidates_from_text("").is_empty());
        assert!(candidates_from_text(&"x".repeat(200)).is_empty());
    }

    #[test]
    fn long_text_is_truncated_safely() {
        // 多字节字符跨越截断点也不能 panic
        let long = "密".repeat(5000);
        let t = truncate_utf8(&long, MAX_CLIPBOARD_BYTES);
        assert!(t.len() <= MAX_CLIPBOARD_BYTES && t.chars().all(|c| c == '密'));
        let many: String = (0..500).map(|i| format!("pwd: p{i}\n")).collect();
        let c = candidates_from_text(&many);
        assert_eq!(c.len(), MAX_CANDIDATES);
        assert_eq!(c[0], "p0");
    }
}

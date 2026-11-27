//! 文件名乱码修复：把「被错误按 CP437 / Windows-1252 / Latin-1 解码」的文件名还原成
//! GBK / Shift-JIS / Big5 / UTF-8 原文。
//!
//! 典型场景：国内老 ZIP（GBK 文件名、无 UTF-8 标志）在英文系统或其他工具里解压后，
//! `中文.txt` 变成 `╓╨╬─.txt`（CP437）或 `ÖÐÎÄ.txt`（Windows-1252）。
//! 做法是先把乱码字符按「错误的编码」逆向还原成原始字节，再按正确编码严格解码；
//! 任何一步失败（字符无法逆向、字节不是合法的目标编码）都返回 `None`，绝不产生新的乱码。

use encoding_rs::{Encoding, BIG5, GBK, SHIFT_JIS, UTF_8, WINDOWS_1252};

/// CP437 高半区（0x80–0xFF）对应的 Unicode 字符。
const CP437_HIGH: [char; 128] = [
    'Ç', 'ü', 'é', 'â', 'ä', 'à', 'å', 'ç', 'ê', 'ë', 'è', 'ï', 'î', 'ì', 'Ä', 'Å', //
    'É', 'æ', 'Æ', 'ô', 'ö', 'ò', 'û', 'ù', 'ÿ', 'Ö', 'Ü', '¢', '£', '¥', '₧', 'ƒ', //
    'á', 'í', 'ó', 'ú', 'ñ', 'Ñ', 'ª', 'º', '¿', '⌐', '¬', '½', '¼', '¡', '«', '»', //
    '░', '▒', '▓', '│', '┤', '╡', '╢', '╖', '╕', '╣', '║', '╗', '╝', '╜', '╛', '┐', //
    '└', '┴', '┬', '├', '─', '┼', '╞', '╟', '╚', '╔', '╩', '╦', '╠', '═', '╬', '╧', //
    '╨', '╤', '╥', '╙', '╘', '╒', '╓', '╫', '╪', '┘', '┌', '█', '▄', '▌', '▐', '▀', //
    'α', 'ß', 'Γ', 'π', 'Σ', 'σ', 'µ', 'τ', 'Φ', 'Θ', 'Ω', 'δ', '∞', 'φ', 'ε', '∩', //
    '≡', '±', '≥', '≤', '⌠', '⌡', '÷', '≈', '°', '∙', '·', '√', 'ⁿ', '²', '■', '\u{a0}',
];

/// 支持还原的目标编码。
pub fn target_encoding(name: &str) -> Option<&'static Encoding> {
    match name.trim().to_ascii_lowercase().replace('-', "_").as_str() {
        "gbk" | "gb2312" | "gb18030" | "cp936" | "936" => Some(GBK),
        "shift_jis" | "sjis" | "cp932" | "932" => Some(SHIFT_JIS),
        "big5" | "cp950" | "950" => Some(BIG5),
        "utf8" | "utf_8" => Some(UTF_8),
        _ => None,
    }
}

fn encode_cp437(s: &str) -> Option<Vec<u8>> {
    s.chars()
        .map(|c| {
            if (c as u32) < 0x80 {
                Some(c as u8)
            } else {
                CP437_HIGH.iter().position(|&x| x == c).map(|i| 0x80 + i as u8)
            }
        })
        .collect()
}

fn encode_latin1(s: &str) -> Option<Vec<u8>> {
    s.chars().map(|c| if (c as u32) <= 0xFF { Some(c as u32 as u8) } else { None }).collect()
}

fn encode_1252(s: &str) -> Option<Vec<u8>> {
    let (bytes, _, had_errors) = WINDOWS_1252.encode(s);
    if had_errors {
        None
    } else {
        Some(bytes.into_owned())
    }
}

/// 把乱码文件名还原为 `target` 编码（gbk / shift_jis / big5 / utf8）的原文；无法还原或无需还原时返回 `None`。
pub fn fix_mojibake(name: &str, target: &str) -> Option<String> {
    if name.is_ascii() {
        return None;
    }
    let enc = target_encoding(target)?;
    let sources: [fn(&str) -> Option<Vec<u8>>; 3] = [encode_cp437, encode_1252, encode_latin1];
    for to_bytes in sources {
        let Some(bytes) = to_bytes(name) else { continue };
        if bytes.is_ascii() {
            continue;
        }
        if let Some(fixed) = enc.decode_without_bom_handling_and_without_replacement(&bytes) {
            let fixed = fixed.into_owned();
            // 还原结果里不应再有控制字符
            if fixed != name && !fixed.chars().any(|c| c.is_control()) {
                return Some(fixed);
            }
        }
    }
    None
}

/// 测试 / 演示用：把原文按 `target` 编码成字节，再按 CP437 显示，得到典型乱码。
pub fn garble_cp437(original: &str, target: &str) -> Option<String> {
    let enc = target_encoding(target)?;
    let (bytes, _, had_errors) = enc.encode(original);
    if had_errors {
        return None;
    }
    Some(bytes.iter().map(|&b| if b < 0x80 { b as char } else { CP437_HIGH[(b - 0x80) as usize] }).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gbk_from_cp437_and_1252() {
        assert_eq!(fix_mojibake("╓╨╬─.txt", "gbk").as_deref(), Some("中文.txt"));
        assert_eq!(fix_mojibake("ÖÐÎÄ.txt", "gbk").as_deref(), Some("中文.txt"));
        assert_eq!(garble_cp437("中文.txt", "gbk").as_deref(), Some("╓╨╬─.txt"));
    }

    #[test]
    fn shift_jis_big5_and_utf8_roundtrip() {
        for (orig, enc) in [("日本語のファイル.png", "shift_jis"), ("繁體中文資料.docx", "big5"), ("冰岛旅行_黑沙滩.jpg", "gbk")] {
            let bad = garble_cp437(orig, enc).unwrap();
            assert_ne!(bad, orig);
            assert_eq!(fix_mojibake(&bad, enc).as_deref(), Some(orig), "{enc}: {bad}");
        }
        // macOS 压缩的 UTF-8 文件名被按 Windows-1252 显示
        let (b, _, _) = WINDOWS_1252.decode("中文.txt".as_bytes());
        assert_eq!(fix_mojibake(&b, "utf8").as_deref(), Some("中文.txt"));
    }

    #[test]
    fn leaves_normal_names_alone() {
        assert_eq!(fix_mojibake("hello.txt", "gbk"), None);
        assert_eq!(fix_mojibake("正常的中文.txt", "gbk"), None);
        assert_eq!(fix_mojibake("╓╨╬─.txt", "unknown"), None);
    }
}

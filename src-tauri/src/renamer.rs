//! 批量重命名：规则叠加、实时预览、冲突/非法名校验、两阶段落盘与一键撤销。

use crate::journal::{self, MoveOp};
use regex::RegexBuilder;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Numbering {
    pub enabled: bool,
    pub start: i64,
    pub step: i64,
    pub pad: u32,
    /// prefix | suffix | replace
    pub position: String,
    pub separator: String,
}

impl Default for Numbering {
    fn default() -> Self {
        Self { enabled: false, start: 1, step: 1, pad: 3, position: "prefix".into(), separator: "_".into() }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RenameRules {
    pub find: String,
    pub replace: String,
    pub use_regex: bool,
    pub case_sensitive: bool,
    pub prefix: String,
    pub suffix: String,
    pub numbering: Numbering,
    /// keep | lower | upper | title
    pub case_mode: String,
    /// keep | lower | upper | custom
    pub ext_mode: String,
    pub custom_ext: String,
    /// 修复文件名乱码："" 关闭；gbk / shift_jis / big5 / utf8 为原始编码（先于其他规则执行）
    pub fix_encoding: String,
}

impl Default for RenameRules {
    fn default() -> Self {
        Self {
            find: String::new(),
            replace: String::new(),
            use_regex: false,
            case_sensitive: false,
            prefix: String::new(),
            suffix: String::new(),
            numbering: Numbering::default(),
            case_mode: "keep".into(),
            ext_mode: "keep".into(),
            custom_ext: String::new(),
            fix_encoding: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewItem {
    pub path: String,
    pub old_name: String,
    pub new_name: String,
    pub changed: bool,
    pub error: Option<String>,
}

const RESERVED: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1",
    "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// Windows 文件名合法性校验，返回错误原因。
pub fn validate_name(name: &str) -> Option<String> {
    if name.trim().is_empty() {
        return Some("文件名为空".into());
    }
    if let Some(c) = name.chars().find(|c| "<>:\"/\\|?*".contains(*c) || (*c as u32) < 32) {
        return Some(format!("包含非法字符 “{}”", if (c as u32) < 32 { '?' } else { c }));
    }
    if name.ends_with(' ') || name.ends_with('.') {
        return Some("不能以空格或点结尾".into());
    }
    let base = name.split('.').next().unwrap_or("").trim_end().to_ascii_uppercase();
    if RESERVED.contains(&base.as_str()) {
        return Some(format!("“{base}” 是 Windows 保留名"));
    }
    if name.chars().count() > 255 {
        return Some("文件名过长（>255）".into());
    }
    None
}

fn split_name(name: &str) -> (String, String) {
    match name.rfind('.') {
        Some(i) if i > 0 => (name[..i].to_string(), name[i + 1..].to_string()),
        _ => (name.to_string(), String::new()),
    }
}

fn title_case(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut new_word = true;
    for c in s.chars() {
        if c.is_whitespace() || c == '_' || c == '-' || c == '.' {
            new_word = true;
            out.push(c);
        } else if new_word {
            out.extend(c.to_uppercase());
            new_word = false;
        } else {
            out.extend(c.to_lowercase());
        }
    }
    out
}

/// 按规则计算第 index 个文件的新名字。
pub fn apply_rules(name: &str, index: usize, rules: &RenameRules) -> Result<String, String> {
    apply_rules_for(name, index, rules, false)
}

/// 同 [`apply_rules`]；`is_dir` 为真时整个名字都算主名（文件夹没有扩展名，扩展名规则不生效）。
pub fn apply_rules_for(name: &str, index: usize, rules: &RenameRules, is_dir: bool) -> Result<String, String> {
    let fixed = if rules.fix_encoding.trim().is_empty() {
        None
    } else {
        crate::mojibake::fix_mojibake(name, &rules.fix_encoding)
    };
    let name = fixed.as_deref().unwrap_or(name);
    let (mut stem, ext) = if is_dir { (name.to_string(), String::new()) } else { split_name(name) };
    if !rules.find.is_empty() {
        if rules.use_regex {
            let re = RegexBuilder::new(&rules.find)
                .case_insensitive(!rules.case_sensitive)
                .build()
                .map_err(|e| format!("正则表达式无效：{e}"))?;
            stem = re.replace_all(&stem, rules.replace.as_str()).to_string();
        } else if rules.case_sensitive {
            stem = stem.replace(&rules.find, &rules.replace);
        } else {
            let re = RegexBuilder::new(&regex::escape(&rules.find)).case_insensitive(true).build().unwrap();
            stem = re.replace_all(&stem, regex::NoExpand(&rules.replace)).to_string();
        }
    }
    stem = match rules.case_mode.as_str() {
        "lower" => stem.to_lowercase(),
        "upper" => stem.to_uppercase(),
        "title" => title_case(&stem),
        _ => stem,
    };
    let n = &rules.numbering;
    if n.enabled {
        let v = n.start + n.step * index as i64;
        let num = if v < 0 {
            format!("-{:0width$}", -v, width = n.pad as usize)
        } else {
            format!("{:0width$}", v, width = n.pad as usize)
        };
        stem = match n.position.as_str() {
            "suffix" => format!("{stem}{}{num}", n.separator),
            "replace" => num,
            _ => format!("{num}{}{stem}", n.separator),
        };
    }
    stem = format!("{}{}{}", rules.prefix, stem, rules.suffix);
    let ext = match rules.ext_mode.as_str() {
        _ if is_dir => ext,
        "lower" => ext.to_lowercase(),
        "upper" => ext.to_uppercase(),
        "custom" => rules.custom_ext.trim().trim_start_matches('.').to_string(),
        _ => ext,
    };
    Ok(if ext.is_empty() { stem } else { format!("{stem}.{ext}") })
}

fn key(p: &Path) -> String {
    // Windows 文件系统大小写不敏感
    p.to_string_lossy().to_lowercase()
}

/// 校验一组 (原路径, 新名字)，返回带错误标记的预览。
pub fn check(pairs: Vec<(PathBuf, Result<String, String>)>) -> Vec<PreviewItem> {
    let sources: HashMap<String, usize> = pairs.iter().enumerate().map(|(i, (p, _))| (key(p), i)).collect();
    let mut targets: HashMap<String, Vec<usize>> = HashMap::new();
    let mut items: Vec<PreviewItem> = Vec::with_capacity(pairs.len());
    for (i, (p, res)) in pairs.iter().enumerate() {
        let old_name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        let (new_name, mut error) = match res {
            Ok(n) => (n.clone(), validate_name(n)),
            Err(e) => (old_name.clone(), Some(e.clone())),
        };
        if error.is_none() && !p.exists() {
            error = Some("原文件不存在".into());
        }
        let target = p.with_file_name(&new_name);
        if error.is_none() && new_name != old_name {
            targets.entry(key(&target)).or_default().push(i);
            // 已存在同名文件（且不是本批次中会被挪走的文件）
            if target.exists() && key(&target) != key(p) && !sources.contains_key(&key(&target)) {
                error = Some("已存在同名文件".into());
            }
        }
        items.push(PreviewItem {
            path: p.display().to_string(),
            changed: new_name != old_name,
            old_name,
            new_name,
            error,
        });
    }
    // 本批次中保持不变的文件也会占用名字
    for (i, it) in items.iter().enumerate() {
        if !it.changed {
            let k = key(Path::new(&it.path));
            if let Some(v) = targets.get_mut(&k) {
                v.push(i);
            }
        }
    }
    for idxs in targets.values() {
        if idxs.len() > 1 {
            for &i in idxs {
                if items[i].changed && items[i].error.is_none() {
                    items[i].error = Some("与本批次其他文件重名".into());
                }
            }
        }
    }
    items
}

pub fn preview(paths: &[String], rules: &RenameRules) -> Vec<PreviewItem> {
    let pairs = paths
        .iter()
        .enumerate()
        .map(|(i, p)| {
            let pb = PathBuf::from(p);
            let name = pb.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            let r = apply_rules_for(&name, i, rules, pb.is_dir());
            (pb, r)
        })
        .collect();
    check(pairs)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameResult {
    pub renamed: usize,
    pub ops: Vec<MoveOp>,
}

fn execute_items(items: Vec<PreviewItem>, journal_path: &Path, label: String) -> Result<RenameResult, String> {
    if let Some(bad) = items.iter().find(|i| i.error.is_some()) {
        return Err(format!("存在冲突，已取消执行：{} → {}（{}）", bad.old_name, bad.new_name, bad.error.clone().unwrap()));
    }
    let ops: Vec<MoveOp> = items
        .iter()
        .filter(|i| i.changed)
        .map(|i| MoveOp {
            from: i.path.clone(),
            to: Path::new(&i.path).with_file_name(&i.new_name).display().to_string(),
        })
        .collect();
    // 文件夹与其中的文件一起改名时，先改深层的，再改外层文件夹
    let ops = journal::order_deepest_first(ops);
    journal::apply_layered(&ops)?;
    journal::push(journal_path, "rename", label, ops.clone())?;
    Ok(RenameResult { renamed: ops.len(), ops })
}

/// 批量执行（重新计算并校验，存在任何冲突则整体不执行）。
pub fn execute(paths: &[String], rules: &RenameRules, journal_path: &Path) -> Result<RenameResult, String> {
    let items = preview(paths, rules);
    let n = items.iter().filter(|i| i.changed).count();
    execute_items(items, journal_path, format!("批量重命名 {n} 个文件"))
}

/// 单文件快捷改名。
pub fn rename_one(path: &str, new_name: &str, journal_path: &Path) -> Result<RenameResult, String> {
    let pb = PathBuf::from(path);
    let items = check(vec![(pb, Ok(new_name.trim().to_string()))]);
    let label = format!("重命名 {} → {}", items[0].old_name, items[0].new_name);
    execute_items(items, journal_path, label)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rules_compose() {
        let mut r = RenameRules::default();
        r.find = "IMG".into();
        r.replace = "photo".into();
        r.prefix = "2024-".into();
        r.numbering = Numbering { enabled: true, start: 1, step: 1, pad: 3, position: "suffix".into(), separator: "_".into() };
        r.ext_mode = "lower".into();
        assert_eq!(apply_rules("img_001.JPG", 0, &r).unwrap(), "2024-photo_001_001.jpg");
        r.use_regex = true;
        r.find = r"(\d+)".into();
        r.replace = "n$1".into();
        r.numbering.enabled = false;
        r.prefix.clear();
        assert_eq!(apply_rules("a12.txt", 0, &r).unwrap(), "an12.txt");
        r.find.clear();
        r.case_mode = "title".into();
        assert_eq!(apply_rules("hello world.TXT", 0, &r).unwrap(), "Hello World.txt");
    }

    #[test]
    fn fix_encoding_rule_runs_before_other_rules() {
        let mut r = RenameRules::default();
        r.fix_encoding = "gbk".into();
        assert_eq!(apply_rules("╓╨╬─.TXT", 0, &r).unwrap(), "中文.TXT");
        r.ext_mode = "lower".into();
        r.prefix = "fixed_".into();
        assert_eq!(apply_rules("ÖÐÎÄ.TXT", 0, &r).unwrap(), "fixed_中文.txt");
        // 正常文件名不受影响
        assert_eq!(apply_rules("readme.TXT", 0, &r).unwrap(), "fixed_readme.txt");
    }

    #[test]
    fn folders_have_no_extension() {
        let mut r = RenameRules::default();
        r.ext_mode = "upper".into();
        r.prefix = "2026-".into();
        assert_eq!(apply_rules_for("My.Album", 0, &r, true).unwrap(), "2026-My.Album");
        assert_eq!(apply_rules_for("My.Album", 0, &r, false).unwrap(), "2026-My.ALBUM");
    }

    #[test]
    fn invalid_names() {
        assert!(validate_name("a<b.txt").is_some());
        assert!(validate_name("CON.txt").is_some());
        assert!(validate_name("com3").is_some());
        assert!(validate_name("console.txt").is_none());
        assert!(validate_name("x.").is_some());
    }
}

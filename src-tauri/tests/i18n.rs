//! 后端文案双语化校验：Rust 侧产生的真实中文错误 / 状态文案，必须都能被前端
//! `src/lib/backend-i18n.json` 的映射表翻译成英文（English 界面不再冒出中文报错）。

use deep_unpack_lib::extractor::{self, ExtractCtx, ExtractOptions};
use deep_unpack_lib::{browse, renamer};
use regex::Regex;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

const TABLE: &str = include_str!("../../src/lib/backend-i18n.json");
static NO_CANCEL: AtomicBool = AtomicBool::new(false);

fn rules() -> Vec<(Regex, String)> {
    let v: serde_json::Value = serde_json::from_str(TABLE).expect("backend-i18n.json 必须是合法 JSON");
    v["patterns"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| (Regex::new(p["re"].as_str().unwrap()).expect("正则需同时兼容 JS 与 Rust"), p["en"].as_str().unwrap().to_string()))
        .collect()
}

fn has_cjk(s: &str) -> bool {
    s.chars().any(|c| ('\u{4e00}'..='\u{9fff}').contains(&c))
}

/// 与前端 translateBackend 相同的算法：按顺序匹配，捕获组递归翻译。
fn translate(rules: &[(Regex, String)], msg: &str, depth: u32) -> String {
    if depth > 3 || !has_cjk(msg) {
        return msg.to_string();
    }
    for (re, en) in rules {
        if let Some(c) = re.captures(msg) {
            let dollar = Regex::new(r"\$(\d)").unwrap();
            return dollar
                .replace_all(en, |m: &regex::Captures| {
                    let i: usize = m[1].parse().unwrap();
                    translate(rules, c.get(i).map(|g| g.as_str()).unwrap_or(""), depth + 1)
                })
                .to_string();
        }
    }
    msg.to_string()
}

fn real_messages(tmp: &Path) -> Vec<String> {
    let mut v = Vec::new();
    // 磁盘空间不足
    v.push(extractor::check_free_space(10 << 30, 1 << 30, tmp).unwrap_err());
    // 文件名校验
    let long = "n".repeat(300);
    for bad in ["a<b.txt", "CON.txt", "x.", "", long.as_str()] {
        v.push(renamer::validate_name(bad).unwrap());
    }
    let mut r = renamer::RenameRules::default();
    r.find = "(".into();
    r.use_regex = true;
    v.push(renamer::apply_rules("a.txt", 0, &r).unwrap_err());
    // 精准提取 / 浏览的参数错误
    let archive = tmp.join("dummy.zip");
    std::fs::write(&archive, b"PK").unwrap();
    let exe = PathBuf::from("7z-not-needed.exe");
    v.push(browse::extract_selected(&exe, &archive, &[], None, None, None, "auto", None).unwrap_err());
    v.push(browse::extract_selected(&exe, &archive, &["..\\evil.txt".into()], None, None, None, "auto", None).unwrap_err());
    v.push(browse::inspect(&exe, &tmp.join("missing.zip"), &[], &[], "auto", None).unwrap_err());
    // 解压报告
    let ctx = ExtractCtx { seven_zip: exe.clone(), session_passwords: vec![], clipboard_passwords: vec![], book_passwords: vec![], cancel: &NO_CANCEL };
    let rep = extractor::extract_deep(&tmp.join("missing.7z"), &ExtractOptions::default(), &ctx, &mut |_| {});
    v.push(rep.message);
    let vol = tmp.join("pack.7z.002");
    std::fs::write(&vol, b"x").unwrap();
    v.push(extractor::extract_deep(&vol, &ExtractOptions::default(), &ctx, &mut |_| {}).message);
    // 与后端 format! 完全一致的高频文案
    v.extend(
        [
            "未找到 7-Zip 引擎：内置引擎缺失且系统未安装 7-Zip / NanaZip，请重新安装 DeepUnpack 或在设置里指定 7z.exe 路径",
            "密码错误",
            "已取消",
            "不是可识别的压缩包",
            "需要密码：所有候选密码均不正确",
            "超出累计解压体积上限（200 GB），可在「高级选项」里调大后重试",
            "超过最大递归深度 10 层，已停止",
            "包含可疑路径（路径穿越）：../evil，已拒绝解压",
            "无法启动 7z：The system cannot find the file specified. (os error 2)",
            "7z 退出码 Some(2)",
            "完成：解开 3 层 / 5 个压缩包，得到 128 个文件",
            "部分完成：1 个包失败（超过最大递归深度 10 层，已停止）",
            "2 个包需要密码，补充密码后可一键重试",
            "第 1 层：解压 D:\\Downloads\\pack.7z",
            "第 3 层：解压 inner\\photo.jpg",
            "检测到加密，尝试 14 个候选密码…",
            "密码命中（第 2 个候选）",
            "密码命中（剪贴板，第 1 个候选）",
            "已清理中间层：inner\\photo.jpg",
            "已移除 2 个符号链接（防止路径逃逸）",
            "检测到自引用/重复的压缩包，已跳过：loop.zip",
            "重试：inner\\layer2.zip",
            "继续：D:\\Downloads\\pack",
            "inner\\layer2.zip：需要密码：所有候选密码均不正确",
            "a\\b.zip：超过最大递归深度 10 层，已停止",
            "所选条目在压缩包中不存在",
            "批量重命名 14 个文件",
            "重命名 a.txt → b.txt",
            "按类型归类 6 个文件",
            "移动 3 个文件到 D:\\Sorted",
            "没有可撤销的操作",
            "与本批次其他文件重名",
            "已存在同名文件",
            "原文件不存在",
            "看起来是二进制文件，无法以文本预览",
            "存在冲突，已取消执行：a.txt → b.txt（已存在同名文件）",
        ]
        .map(String::from),
    );
    v
}

#[test]
fn every_backend_message_translates_to_english() {
    let rules = rules();
    let tmp = tempfile::tempdir().unwrap();
    let msgs = real_messages(tmp.path());
    assert!(msgs.len() >= 45, "覆盖的文案数量：{}", msgs.len());
    let mut untranslated = Vec::new();
    for m in &msgs {
        let en = translate(&rules, m, 0);
        // 嵌入的路径可能本身含中文（临时目录不会），这里的样例都只含 ASCII 路径
        if has_cjk(&en) {
            untranslated.push(format!("{m}  →  {en}"));
        }
    }
    assert!(untranslated.is_empty(), "以下后端文案在 English 界面仍会显示中文：\n{}", untranslated.join("\n"));
}

#[test]
fn translation_keeps_numbers_and_nested_reasons() {
    let rules = rules();
    assert_eq!(
        translate(&rules, "部分完成：1 个包失败（超过最大递归深度 10 层，已停止）", 0),
        "Partially done: 1 archive(s) failed (Stopped: exceeded the maximum nesting depth of 10 layers)"
    );
    assert_eq!(translate(&rules, "密码命中（剪贴板，第 1 个候选）", 0), "Password matched from the clipboard (candidate #1)");
    // 已经是英文（例如 7z 原生报错）的保持不变
    assert_eq!(translate(&rules, "ERROR: Data Error : a.bin", 0), "ERROR: Data Error : a.bin");
}

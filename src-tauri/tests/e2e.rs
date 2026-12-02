//! 端到端测试：用本机真实的 7z 构造多层嵌套加密伪装包并解到底；分卷归组；批量重命名与撤销；批量整理。

use deep_unpack_lib::detect;
use deep_unpack_lib::extractor::{self, ExtractCtx, ExtractEvent, ExtractOptions, JobStatus};
use deep_unpack_lib::{batch, browse, journal, mojibake, renamer, sevenzip};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

static NO_CANCEL: AtomicBool = AtomicBool::new(false);

fn seven_zip() -> PathBuf {
    sevenzip::detect(None).expect("本机需要安装 7-Zip / NanaZip（7z.exe 或 NanaZipC.exe）才能运行端到端测试")
}

fn file_bytes(p: &Path) -> Vec<u8> {
    fs::read(p).unwrap()
}

fn find_file(root: &Path, name: &str) -> Option<PathBuf> {
    walkdir::WalkDir::new(root)
        .into_iter()
        .flatten()
        .find(|e| e.file_type().is_file() && e.file_name().to_string_lossy() == name)
        .map(|e| e.path().to_path_buf())
}

fn remaining_archives(root: &Path) -> Vec<PathBuf> {
    detect::scan_archives(root, true)
}

/// 构造：outer.7z(密码 one) → photo.jpg(实为 zip，密码 two) → layer3.7z(密码 three，头加密) → secret.txt
/// 第三层的密码 “three” 放在第二层里的 `密码.txt` 旁路文件中；第二层密码 “two” 只在密码本里。
fn build_nested(work: &Path, exe: &Path) -> PathBuf {
    let stage = work.join("stage");
    fs::create_dir_all(&stage).unwrap();
    let secret = stage.join("secret.txt");
    fs::write(&secret, "DeepUnpack 深层秘密 ✓\n").unwrap();
    fs::write(stage.join("cover.png.txt"), "not an archive").unwrap();

    // 第 3 层：7z + 头加密
    let l3 = stage.join("layer3.7z");
    sevenzip::create(exe, &l3, &[&secret], Some("three"), &["-t7z", "-mhe=on"]).unwrap();

    // 第 2 层：zip（ZipCrypto 密码 two），含 layer3.7z + 密码.txt，然后伪装成 photo.jpg
    let pw = stage.join("密码.txt");
    fs::write(&pw, "解压密码：three\n").unwrap();
    let l2 = stage.join("layer2.zip");
    sevenzip::create(exe, &l2, &[&l3, &pw], Some("two"), &["-tzip"]).unwrap();
    let disguised = stage.join("photo.jpg");
    fs::rename(&l2, &disguised).unwrap();

    // 第 1 层：7z（密码 one）
    let outer = work.join("outer.7z");
    sevenzip::create(exe, &outer, &[&disguised], Some("one"), &["-t7z"]).unwrap();
    fs::remove_dir_all(&stage).unwrap();
    outer
}

#[test]
fn e2e_three_layer_encrypted_disguised() {
    let exe = seven_zip();
    let tmp = tempfile::tempdir().unwrap();
    let work = tmp.path();
    let outer = build_nested(work, &exe);
    let outer_before = file_bytes(&outer);

    // 伪装识别：魔数优先
    let probe_dir = work.join("probe");
    fs::create_dir_all(&probe_dir).unwrap();

    let opts = ExtractOptions::default();
    let ctx = ExtractCtx {
        seven_zip: exe.clone(),
        session_passwords: vec!["wrong-1".into(), "one".into()],
        clipboard_passwords: vec![],
        book_passwords: vec!["nope".into(), "two".into()],
        cancel: &NO_CANCEL,
    };
    let mut events: Vec<ExtractEvent> = Vec::new();
    let mut emit = |e: ExtractEvent| events.push(e);
    let report = extractor::extract_deep(&outer, &opts, &ctx, &mut emit);
    for e in events.iter().filter(|e| e.kind == "log") {
        println!("[L{}][{}] {}", e.depth, e.level, e.message);
    }
    println!("report = {report:#?}");

    assert_eq!(report.status, JobStatus::Success, "{}", report.message);
    assert_eq!(report.layers, 3);
    assert_eq!(report.archives_extracted, 3);
    assert!(report.used_passwords.contains(&"one".to_string()));
    assert!(report.used_passwords.contains(&"two".to_string()));
    assert!(report.used_passwords.contains(&"three".to_string()));

    let out = PathBuf::from(report.output_dir.clone().unwrap());
    let secret = find_file(&out, "secret.txt").expect("最终应解出 secret.txt");
    assert_eq!(fs::read_to_string(&secret).unwrap(), "DeepUnpack 深层秘密 ✓\n");

    // 中间层已清理、没有残留压缩包
    assert!(find_file(&out, "photo.jpg").is_none(), "伪装的中间层 photo.jpg 应被清理");
    assert!(find_file(&out, "layer3.7z").is_none(), "中间层 layer3.7z 应被清理");
    assert!(remaining_archives(&out).is_empty(), "输出目录里不应再有压缩包");

    // 原始外层包完好无损
    assert!(outer.is_file());
    assert_eq!(file_bytes(&outer), outer_before, "原始外层压缩包必须完好无损");
    assert!(events.iter().any(|e| e.kind == "progress"), "应推送进度事件");
}

#[test]
fn e2e_keep_intermediate_when_cleanup_off() {
    let exe = seven_zip();
    let tmp = tempfile::tempdir().unwrap();
    let outer = build_nested(tmp.path(), &exe);
    let opts = ExtractOptions { cleanup_intermediate: false, flatten_single_dir: false, ..Default::default() };
    let ctx = ExtractCtx {
        seven_zip: exe,
        session_passwords: vec!["one".into(), "two".into()],
        clipboard_passwords: vec![],
        book_passwords: vec![],
        cancel: &NO_CANCEL,
    };
    let report = extractor::extract_deep(&outer, &opts, &ctx, &mut |_| {});
    assert_eq!(report.status, JobStatus::Success, "{}", report.message);
    let out = PathBuf::from(report.output_dir.unwrap());
    assert!(find_file(&out, "photo.jpg").is_some(), "关闭清理时应保留中间层");
    assert!(find_file(&out, "secret.txt").is_some());
}

/// 取消后不留下解了一半的输出目录（否则重试会再生成一个「outer (2)」）。
#[test]
fn e2e_cancel_leaves_no_partial_output_dir() {
    let exe = seven_zip();
    let tmp = tempfile::tempdir().unwrap();
    let outer = build_nested(tmp.path(), &exe);
    let cancel = AtomicBool::new(true);
    let ctx = ExtractCtx { seven_zip: exe, session_passwords: vec!["one".into()], clipboard_passwords: vec![], book_passwords: vec![], cancel: &cancel };
    let report = extractor::extract_deep(&outer, &ExtractOptions::default(), &ctx, &mut |_| {});
    assert_eq!(report.status, JobStatus::Cancelled);
    assert!(report.output_dir.is_none());
    let dirs: Vec<_> = fs::read_dir(tmp.path()).unwrap().flatten().filter(|e| e.path().is_dir()).collect();
    assert!(dirs.is_empty(), "不应留下输出目录：{:?}", dirs.iter().map(|d| d.path()).collect::<Vec<_>>());
}

/// 中途停下（这里用最大深度 1 模拟只解了第一层）后点「重试」：从输出目录里剩下的中间层继续，不从头再解。
#[test]
fn e2e_resume_continues_from_existing_output() {
    let exe = seven_zip();
    let tmp = tempfile::tempdir().unwrap();
    let outer = build_nested(tmp.path(), &exe);
    let ctx = ExtractCtx {
        seven_zip: exe,
        session_passwords: vec!["one".into(), "two".into()],
        clipboard_passwords: vec![],
        book_passwords: vec![],
        cancel: &NO_CANCEL,
    };
    let shallow = ExtractOptions { max_depth: 1, ..Default::default() };
    let first = extractor::extract_deep(&outer, &shallow, &ctx, &mut |_| {});
    let out = PathBuf::from(first.output_dir.clone().unwrap());
    assert!(find_file(&out, "secret.txt").is_none());
    let resumed = extractor::retry_items(&outer, &out, &[], &ExtractOptions::default(), &ctx, &mut |_| {});
    assert_eq!(resumed.status, JobStatus::Success, "{}", resumed.message);
    assert_eq!(resumed.output_dir.as_deref(), Some(out.to_string_lossy().as_ref()));
    assert!(find_file(&out, "secret.txt").is_some());
    assert!(remaining_archives(&out).is_empty());
    // 没有生成第二份输出目录
    let dirs = fs::read_dir(tmp.path()).unwrap().flatten().filter(|e| e.path().is_dir()).count();
    assert_eq!(dirs, 1);
}

/// 回归：外层 7z(仅存储) 里套一个几乎同样大的加密 rar/zip，中间层不能被重复计入累计体积上限。
/// （真实案例：17 GB 的外层包里是 17 GB 的内层包，默认 20 GB 上限却报“超出累计解压体积上限”。）
#[test]
fn e2e_size_cap_does_not_double_count_intermediate() {
    let exe = seven_zip();
    let tmp = tempfile::tempdir().unwrap();
    let stage = tmp.path().join("stage");
    fs::create_dir_all(&stage).unwrap();
    let data = stage.join("video.bin");
    // 伪随机数据，压缩不了，模拟视频
    let mut x: u32 = 12345;
    let bytes: Vec<u8> = (0..600 * 1024).map(|_| { x = x.wrapping_mul(1103515245).wrapping_add(12345); (x >> 16) as u8 }).collect();
    fs::write(&data, &bytes).unwrap();
    let inner = stage.join("v4.zip");
    sevenzip::create(&exe, &inner, &[&data], Some("inner-pw"), &["-tzip", "-mx0"]).unwrap();
    let outer = tmp.path().join("v4.7删除z");
    sevenzip::create(&exe, &tmp.path().join("o.7z"), &[&inner], Some("outer-pw"), &["-t7z", "-mx0"]).unwrap();
    fs::rename(tmp.path().join("o.7z"), &outer).unwrap();
    // 上限 1 MB：真实内容只有 600 KB，但「外层内容 + 内层内容」叠加会是 1.2 MB
    let opts = ExtractOptions { max_total_bytes: 1024 * 1024, ..Default::default() };
    let ctx = ExtractCtx {
        seven_zip: exe.clone(),
        session_passwords: vec!["outer-pw".into(), "inner-pw".into()],
        clipboard_passwords: vec![],
        book_passwords: vec![],
        cancel: &NO_CANCEL,
    };
    let report = extractor::extract_deep(&outer, &opts, &ctx, &mut |_| {});
    assert_eq!(report.status, JobStatus::Success, "{}", report.message);
    assert_eq!(report.layers, 2);
    let out = PathBuf::from(report.output_dir.unwrap());
    assert_eq!(fs::read(find_file(&out, "video.bin").unwrap()).unwrap(), bytes);

    // 真正超限仍然会被拦下
    let tiny = ExtractOptions { max_total_bytes: 300 * 1024, ..Default::default() };
    let report = extractor::extract_deep(&outer, &tiny, &ctx, &mut |_| {});
    assert_ne!(report.status, JobStatus::Success);
    assert!(report.message.contains("上限"), "{}", report.message);

    // 0 = 不限制
    let unlimited = ExtractOptions { max_total_bytes: 0, ..Default::default() };
    let report = extractor::extract_deep(&outer, &unlimited, &ctx, &mut |_| {});
    assert_eq!(report.status, JobStatus::Success, "{}", report.message);
    // 默认上限 200 GB
    assert_eq!(ExtractOptions::default().max_total_bytes, 200 * 1024 * 1024 * 1024);
}

#[test]
fn e2e_need_password_then_retry() {
    let exe = seven_zip();
    let tmp = tempfile::tempdir().unwrap();
    let outer = build_nested(tmp.path(), &exe);
    // 只给第一层密码：第二层应被隔离为“需要密码”，流程不中断
    let ctx = ExtractCtx { seven_zip: exe.clone(), session_passwords: vec!["one".into()], clipboard_passwords: vec![], book_passwords: vec![], cancel: &NO_CANCEL };
    let opts = ExtractOptions::default();
    let r1 = extractor::extract_deep(&outer, &opts, &ctx, &mut |_| {});
    assert_eq!(r1.status, JobStatus::NeedPassword, "{}", r1.message);
    assert_eq!(r1.failed.len(), 1);
    assert!(r1.failed[0].need_password);
    let out = PathBuf::from(r1.output_dir.clone().unwrap());

    // 补充密码后一键重试
    let ctx2 = ExtractCtx { seven_zip: exe, session_passwords: vec!["two".into()], clipboard_passwords: vec![], book_passwords: vec![], cancel: &NO_CANCEL };
    let r2 = extractor::retry_items(&outer, &out, &r1.failed, &opts, &ctx2, &mut |_| {});
    assert_eq!(r2.status, JobStatus::Success, "{}", r2.message);
    let secret = find_file(&out, "secret.txt").expect("重试后应解出 secret.txt");
    assert_eq!(fs::read_to_string(secret).unwrap(), "DeepUnpack 深层秘密 ✓\n");
    assert!(remaining_archives(&out).is_empty());
    assert!(outer.is_file());
}

#[test]
fn e2e_top_level_wrong_password_isolated() {
    let exe = seven_zip();
    let tmp = tempfile::tempdir().unwrap();
    let outer = build_nested(tmp.path(), &exe);
    let ctx = ExtractCtx { seven_zip: exe, session_passwords: vec!["bad".into()], clipboard_passwords: vec![], book_passwords: vec![], cancel: &NO_CANCEL };
    let r = extractor::extract_deep(&outer, &ExtractOptions::default(), &ctx, &mut |_| {});
    assert_eq!(r.status, JobStatus::NeedPassword);
    assert!(r.output_dir.is_none());
    // 不应留下空的输出目录
    assert!(!tmp.path().join("outer").exists());
}

#[test]
fn e2e_split_volumes_real() {
    let exe = seven_zip();
    let tmp = tempfile::tempdir().unwrap();
    let work = tmp.path();
    let data = work.join("big.bin");
    // 伪随机不可压缩数据，保证分成多卷
    let mut x: u32 = 12345;
    let bytes: Vec<u8> = (0..60_000)
        .map(|_| {
            x ^= x << 13;
            x ^= x >> 17;
            x ^= x << 5;
            (x & 0xff) as u8
        })
        .collect();
    fs::write(&data, &bytes).unwrap();
    let arc = work.join("vol.7z");
    sevenzip::create(&exe, &arc, &[&data], None, &["-t7z", "-mx0", "-v20k"]).unwrap();
    fs::remove_file(&data).unwrap();
    let vols: Vec<PathBuf> = fs::read_dir(work).unwrap().flatten().map(|e| e.path()).collect();
    assert!(vols.len() >= 3, "应生成至少 3 个分卷，实际 {:?}", vols);
    let entries = detect::group_entry_points(&vols);
    assert_eq!(entries.len(), 1, "分卷应归为一组：{:?}", entries);
    assert!(entries[0].to_string_lossy().ends_with(".7z.001"));
    assert_eq!(detect::volume_siblings(&entries[0]).len(), vols.len());
    assert_eq!(detect::scan_archives(work, true).len(), 1);

    let ctx = ExtractCtx { seven_zip: exe, session_passwords: vec![], clipboard_passwords: vec![], book_passwords: vec![], cancel: &NO_CANCEL };
    let r = extractor::extract_deep(&entries[0], &ExtractOptions::default(), &ctx, &mut |_| {});
    assert_eq!(r.status, JobStatus::Success, "{}", r.message);
    let out = PathBuf::from(r.output_dir.unwrap());
    assert_eq!(fs::read(out.join("big.bin")).unwrap(), bytes);
}

#[test]
fn volume_grouping_names() {
    let names = [
        "a.7z.001", "a.7z.002", "a.7z.003", "b.part1.rar", "b.part2.rar", "c.part01.rar", "c.part02.rar", "d.rar",
        "d.r00", "d.r01", "e.zip", "e.z01", "e.z02", "f.zip.001", "f.zip.002", "plain.zip",
    ];
    let paths: Vec<PathBuf> = names.iter().map(|n| PathBuf::from(format!("/x/{n}"))).collect();
    let got: Vec<String> = detect::group_entry_points(&paths)
        .iter()
        .map(|p| p.file_name().unwrap().to_string_lossy().to_string())
        .collect();
    assert_eq!(got, vec!["a.7z.001", "b.part1.rar", "c.part01.rar", "d.rar", "e.zip", "f.zip.001", "plain.zip"]);
}

#[test]
fn magic_detection_ignores_extension() {
    let exe = seven_zip();
    let tmp = tempfile::tempdir().unwrap();
    let f = tmp.path().join("a.txt");
    fs::write(&f, "hello").unwrap();
    let z = tmp.path().join("z.zip");
    sevenzip::create(&exe, &z, &[&f], None, &["-tzip"]).unwrap();
    let fake_pdf = tmp.path().join("report.pdf");
    let noext = tmp.path().join("noext");
    fs::copy(&z, &fake_pdf).unwrap();
    fs::copy(&z, &noext).unwrap();
    assert!(detect::detect_archive(&fake_pdf).is_some());
    assert!(detect::detect_archive(&noext).is_some());
    assert!(detect::detect_archive(&f).is_none());
    // zip 容器的 docx 不当作压缩包
    let docx = tmp.path().join("x.docx");
    fs::copy(&z, &docx).unwrap();
    assert!(detect::detect_archive(&docx).is_none());
}

/// 测密码只测单个条目：正确/错误密码都能判对；头加密的包用 list 拿到条目；取消标志能立即中止。
#[test]
fn password_probe_single_entry_and_cancel() {
    let exe = seven_zip();
    let tmp = tempfile::tempdir().unwrap();
    let small = tmp.path().join("小 文件.txt");
    let big = tmp.path().join("big.bin");
    fs::write(&small, "hi").unwrap();
    fs::write(&big, vec![7u8; 512 * 1024]).unwrap();
    for (name, extra) in [("p.zip", vec!["-tzip"]), ("p.7z", vec!["-t7z"]), ("h.7z", vec!["-t7z", "-mhe=on"])] {
        let arc = tmp.path().join(name);
        sevenzip::create(&exe, &arc, &[&big, &small], Some("right"), &extra).unwrap();
        let listing = sevenzip::list(&exe, &arc, Some("right")).expect("list with right password");
        let entry = listing.probe_entry().expect("probe entry");
        if name == "p.zip" {
            assert!(entry.ends_with("小 文件.txt"), "zip 应选最小条目，实际 {entry}");
        }
        assert_eq!(sevenzip::test_with(&exe, &arc, Some("right"), Some(&entry), None), sevenzip::Probe::Ok, "{name}");
        assert_eq!(sevenzip::test_with(&exe, &arc, Some("wrong"), Some(&entry), None), sevenzip::Probe::WrongPassword, "{name}");
        assert_eq!(sevenzip::test_with(&exe, &arc, Some("wrong"), None, None), sevenzip::Probe::WrongPassword, "{name}");
        // 不存在的条目：回退整包测试，不会误判为 Ok
        assert_eq!(sevenzip::test_with(&exe, &arc, Some("wrong"), Some("nope.txt"), None), sevenzip::Probe::WrongPassword, "{name}");
        let cancel = AtomicBool::new(true);
        assert_eq!(sevenzip::test_with(&exe, &arc, Some("right"), None, Some(&cancel)), sevenzip::Probe::Cancelled, "{name}");
    }
    // 头加密：不给密码列不出来
    assert!(sevenzip::list(&exe, &tmp.path().join("h.7z"), None).is_none());
}

// ---------------- 批量重命名 ----------------

fn touch(dir: &Path, name: &str, content: &str) -> String {
    let p = dir.join(name);
    fs::write(&p, content).unwrap();
    p.display().to_string()
}

#[test]
fn rename_cycle_two_phase_and_undo() {
    let tmp = tempfile::tempdir().unwrap();
    let d = tmp.path();
    let j = d.join("journal.json");
    let p1 = touch(d, "1.txt", "one");
    let p2 = touch(d, "2.txt", "two");
    // 1.txt -> 2.txt, 2.txt -> 3.txt：用编号规则 “替换主文件名”，起始 2
    let mut rules = renamer::RenameRules::default();
    rules.numbering = renamer::Numbering { enabled: true, start: 2, step: 1, pad: 0, position: "replace".into(), separator: String::new() };
    let preview = renamer::preview(&[p1.clone(), p2.clone()], &rules);
    assert_eq!(preview[0].new_name, "2.txt");
    assert_eq!(preview[1].new_name, "3.txt");
    assert!(preview.iter().all(|i| i.error.is_none()), "{preview:?}");
    let r = renamer::execute(&[p1.clone(), p2.clone()], &rules, &j).unwrap();
    assert_eq!(r.renamed, 2);
    assert_eq!(fs::read_to_string(d.join("2.txt")).unwrap(), "one");
    assert_eq!(fs::read_to_string(d.join("3.txt")).unwrap(), "two");
    assert!(!d.join("1.txt").exists());

    let u = journal::undo_last(&j).unwrap();
    assert_eq!(u.restored, 2);
    assert_eq!(fs::read_to_string(d.join("1.txt")).unwrap(), "one");
    assert_eq!(fs::read_to_string(d.join("2.txt")).unwrap(), "two");
    assert!(!d.join("3.txt").exists());
    assert!(journal::undo_last(&j).is_err(), "撤销后日志应为空");
    // 不应残留临时文件
    assert!(fs::read_dir(d).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().starts_with(".du_tmp")));
}

#[test]
fn rename_conflicts_blocked() {
    let tmp = tempfile::tempdir().unwrap();
    let d = tmp.path();
    let j = d.join("journal.json");
    let a = touch(d, "a.txt", "a");
    let b = touch(d, "b.txt", "b");
    touch(d, "existing.txt", "keep");

    // 两个文件改成同一个名字 → 本批次重名
    let mut rules = renamer::RenameRules::default();
    rules.use_regex = true;
    rules.find = "^(a|b)$".into();
    rules.replace = "same".into();
    let p = renamer::preview(&[a.clone(), b.clone()], &rules);
    assert!(p.iter().all(|i| i.error.as_deref() == Some("与本批次其他文件重名")), "{p:?}");
    assert!(renamer::execute(&[a.clone(), b.clone()], &rules, &j).is_err());
    assert!(d.join("a.txt").exists() && d.join("b.txt").exists(), "有冲突时不得执行任何改名");

    // 已存在同名文件
    rules.replace = "existing".into();
    let p = renamer::preview(&[a.clone()], &rules);
    assert_eq!(p[0].error.as_deref(), Some("已存在同名文件"));

    // Windows 保留名 / 非法字符
    for bad in ["CON", "nul", "COM1", "LPT9", "a<b", "x|y", "q?"] {
        rules.replace = bad.into();
        let p = renamer::preview(&[a.clone()], &rules);
        assert!(p[0].error.is_some(), "{bad} 应被拦截");
    }
    assert!(renamer::rename_one(&a, "AUX.txt", &j).is_err());
    assert!(renamer::rename_one(&a, "ok:name.txt", &j).is_err());

    // 单文件快捷改名 + 撤销
    renamer::rename_one(&a, "renamed.txt", &j).unwrap();
    assert!(d.join("renamed.txt").exists());
    journal::undo_last(&j).unwrap();
    assert!(d.join("a.txt").exists() && !d.join("renamed.txt").exists());
}

#[test]
fn rename_subset_with_rules() {
    let tmp = tempfile::tempdir().unwrap();
    let d = tmp.path();
    let j = d.join("journal.json");
    let files: Vec<String> = ["IMG_a.JPG", "IMG_b.JPG", "IMG_c.JPG"].iter().map(|n| touch(d, n, n)).collect();
    let mut rules = renamer::RenameRules::default();
    rules.find = "img_".into();
    rules.replace = "".into();
    rules.prefix = "trip-".into();
    rules.numbering = renamer::Numbering { enabled: true, start: 1, step: 1, pad: 2, position: "suffix".into(), separator: "-".into() };
    rules.ext_mode = "lower".into();
    // 只对勾选的子集（第 1、3 个）执行
    let subset = vec![files[0].clone(), files[2].clone()];
    let r = renamer::execute(&subset, &rules, &j).unwrap();
    assert_eq!(r.renamed, 2);
    assert!(d.join("trip-a-01.jpg").exists());
    assert!(d.join("trip-c-02.jpg").exists());
    assert!(d.join("IMG_b.JPG").exists());
}

// ---------------- 批量整理 ----------------

#[test]
fn batch_move_organize_delete_and_undo() {
    let tmp = tempfile::tempdir().unwrap();
    let d = tmp.path();
    let j = d.join("journal.json");
    let src = d.join("src");
    fs::create_dir_all(&src).unwrap();
    let a = touch(&src, "a.jpg", "img");
    let b = touch(&src, "b.mp4", "vid");
    let c = touch(&src, "c.mp3", "aud");
    let e = touch(&src, "e.pdf", "doc");
    let f = touch(&src, "f.xyz", "other");

    // 批量移动，目标同名时自动改名不覆盖
    let dest = d.join("dest");
    fs::create_dir_all(&dest).unwrap();
    touch(&dest, "a.jpg", "already");
    let r = batch::move_files(&[a.clone(), b.clone()], &dest, &j);
    assert!(r.failed.is_empty(), "{:?}", r.failed);
    assert_eq!(fs::read_to_string(dest.join("a.jpg")).unwrap(), "already");
    assert_eq!(fs::read_to_string(dest.join("a (1).jpg")).unwrap(), "img");
    assert!(dest.join("b.mp4").exists());
    // 撤销移动
    journal::undo_last(&j).unwrap();
    assert!(Path::new(&a).exists() && Path::new(&b).exists());
    assert!(!dest.join("a (1).jpg").exists());

    // 按类型归类
    let r = batch::organize_by_type(&[a.clone(), b.clone(), c.clone(), e.clone(), f.clone()], &src, &j);
    assert!(r.failed.is_empty(), "{:?}", r.failed);
    assert!(src.join("图片").join("a.jpg").exists());
    assert!(src.join("视频").join("b.mp4").exists());
    assert!(src.join("音频").join("c.mp3").exists());
    assert!(src.join("文档").join("e.pdf").exists());
    assert!(src.join("其他").join("f.xyz").exists());
    journal::undo_last(&j).unwrap();
    assert!(Path::new(&e).exists());

    // 批量删除（永久模式，避免测试往回收站塞文件）；不存在的路径单独报告失败
    let missing = src.join("missing.txt").display().to_string();
    let r = batch::delete_files(&[c.clone(), f.clone(), missing.clone()], true);
    assert_eq!(r.deleted.len(), 2);
    assert_eq!(r.failed.len(), 1);
    assert_eq!(r.failed[0].path, missing);
    assert!(!Path::new(&c).exists() && !Path::new(&f).exists());
}

/// 内置引擎：`scripts/fetch-7zip.ps1` 准备好 `src-tauri/resources/7zip/` 后，
/// 用它（而不是系统 7z）真实解开 3 层嵌套加密伪装包。没有准备内置引擎时跳过。
#[test]
fn e2e_bundled_engine_detected_and_extracts() {
    let base = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let Some(bundled) = sevenzip::find_bundled(&[base.clone()]) else {
        println!("跳过：未找到 resources/7zip/7z.exe（先运行 scripts/fetch-7zip.ps1）");
        return;
    };
    assert_eq!(bundled, base.join("resources").join("7zip").join(if cfg!(windows) { "7z.exe" } else { "7zz" }));
    let ver = sevenzip::version(&bundled).expect("内置 7z 应能运行并输出版本");
    println!("内置引擎：{ver} @ {}", bundled.display());
    assert!(ver.contains("7-Zip"), "{ver}");

    let tmp = tempfile::tempdir().unwrap();
    let outer = build_nested(tmp.path(), &bundled);
    let ctx = ExtractCtx {
        seven_zip: bundled.clone(),
        session_passwords: vec!["one".into()],
        clipboard_passwords: vec![],
        book_passwords: vec!["two".into()],
        cancel: &NO_CANCEL,
    };
    let report = extractor::extract_deep(&outer, &ExtractOptions::default(), &ctx, &mut |_| {});
    assert_eq!(report.status, JobStatus::Success, "{}", report.message);
    assert_eq!(report.layers, 3);
    let out = PathBuf::from(report.output_dir.unwrap());
    assert!(find_file(&out, "secret.txt").is_some());
}

// ---------------- v0.2.0：免解压浏览 / 精准提取 / 文件名代码页 ----------------

fn entry_path(r: &browse::InspectResult, name: &str) -> String {
    r.entries
        .iter()
        .find(|e| !e.is_dir && e.path.replace('\\', "/").ends_with(name))
        .map(|e| e.path.clone())
        .unwrap_or_else(|| panic!("包内应有 {name}：{:?}", r.entries))
}

/// 构造 browse.zip（ZipCrypto 密码 pw1）：docs/a.txt、docs/sub/b.txt、video.bin
fn build_browse_zip(work: &Path, exe: &Path) -> PathBuf {
    let stage = work.join("browse-stage");
    fs::create_dir_all(stage.join("docs").join("sub")).unwrap();
    fs::write(stage.join("docs").join("a.txt"), "A").unwrap();
    fs::write(stage.join("docs").join("sub").join("b.txt"), "B 内容").unwrap();
    fs::write(stage.join("video.bin"), vec![7u8; 64 * 1024]).unwrap();
    let zip = work.join("browse.zip");
    sevenzip::create(exe, &zip, &[&stage.join("docs"), &stage.join("video.bin")], Some("pw1"), &["-tzip"]).unwrap();
    fs::remove_dir_all(&stage).unwrap();
    zip
}

#[test]
fn e2e_inspect_encrypted_zip_lists_without_extracting_and_finds_password() {
    let exe = seven_zip();
    let tmp = tempfile::tempdir().unwrap();
    let zip = build_browse_zip(tmp.path(), &exe);
    let clip = vec!["pw1".to_string()];
    let cands = vec!["wrong".to_string(), "pw1".to_string()];
    let r = browse::inspect(&exe, &zip, &cands, &clip, "auto", Some(&NO_CANCEL)).unwrap();
    assert_eq!(r.password_status, browse::PasswordStatus::Found);
    assert_eq!(r.password.as_deref(), Some("pw1"));
    assert!(r.from_clipboard, "命中的密码来自剪贴板候选");
    assert!(r.encrypted && !r.headers_encrypted);
    assert_eq!(r.file_count, 3);
    assert!(r.dir_count >= 1);
    assert_eq!(r.total_size, 1 + "B 内容".len() as u64 + 64 * 1024);
    assert!(r.entries.iter().any(|e| e.is_dir && e.path == "docs"));
    // 浏览不会在磁盘上产生任何解压结果
    assert_eq!(fs::read_dir(tmp.path()).unwrap().count(), 1);

    // 密码都不对：仍然能看到目录（文件头未加密），状态为 Missing
    let r2 = browse::inspect(&exe, &zip, &["nope".to_string()], &[], "auto", Some(&NO_CANCEL)).unwrap();
    assert_eq!(r2.password_status, browse::PasswordStatus::Missing);
    assert_eq!(r2.file_count, 3);
}

#[test]
fn e2e_extract_only_selected_entries() {
    let exe = seven_zip();
    let tmp = tempfile::tempdir().unwrap();
    let zip = build_browse_zip(tmp.path(), &exe);
    let r = browse::inspect(&exe, &zip, &["pw1".to_string()], &[], "auto", Some(&NO_CANCEL)).unwrap();
    let b = entry_path(&r, "sub/b.txt");

    // 单文件
    let res = browse::extract_selected(&exe, &zip, &[b.clone()], None, None, Some("pw1"), "auto", Some(&NO_CANCEL)).unwrap();
    let out = PathBuf::from(&res.output_dir);
    assert_eq!(out, tmp.path().join("browse"));
    assert_eq!(res.files_count, 1);
    assert_eq!(fs::read_to_string(out.join("docs").join("sub").join("b.txt")).unwrap(), "B 内容");
    assert!(!out.join("video.bin").exists());
    assert!(!out.join("docs").join("a.txt").exists());

    // 选中整个文件夹 + 另一个文件，输出到指定目录
    let dest = tmp.path().join("picked");
    let res2 = browse::extract_selected(&exe, &zip, &["docs".into(), entry_path(&r, "video.bin")], Some(&dest), None, Some("pw1"), "auto", Some(&NO_CANCEL)).unwrap();
    assert_eq!(res2.files_count, 3);
    assert!(dest.join("docs").join("a.txt").is_file() && dest.join("video.bin").is_file());

    // 原始压缩包永不删除
    assert!(zip.is_file());
}

#[test]
fn e2e_extract_selected_rejects_traversal_wrong_password_and_missing() {
    let exe = seven_zip();
    let tmp = tempfile::tempdir().unwrap();
    let zip = build_browse_zip(tmp.path(), &exe);
    let e = browse::extract_selected(&exe, &zip, &["..\\evil.txt".into()], None, None, Some("pw1"), "auto", None).unwrap_err();
    assert!(e.contains("路径穿越"), "{e}");
    let e = browse::extract_selected(&exe, &zip, &["nope.txt".into()], None, None, Some("pw1"), "auto", None).unwrap_err();
    assert!(e.contains("不存在"), "{e}");
    let e = browse::extract_selected(&exe, &zip, &[], None, None, Some("pw1"), "auto", None).unwrap_err();
    assert!(e.contains("没有选择"), "{e}");
    let r = browse::inspect(&exe, &zip, &["pw1".to_string()], &[], "auto", None).unwrap();
    let e = browse::extract_selected(&exe, &zip, &[entry_path(&r, "a.txt")], None, None, Some("bad"), "auto", None).unwrap_err();
    assert_eq!(e, "密码错误");
    // 失败时不留下空的输出目录
    assert!(!tmp.path().join("browse").exists());
}

#[test]
fn e2e_inspect_header_encrypted_7z() {
    let exe = seven_zip();
    let tmp = tempfile::tempdir().unwrap();
    let f = tmp.path().join("inner.txt");
    fs::write(&f, "hidden").unwrap();
    let a = tmp.path().join("hidden.7z");
    sevenzip::create(&exe, &a, &[&f], Some("h3"), &["-t7z", "-mhe=on"]).unwrap();
    let miss = browse::inspect(&exe, &a, &["x".into()], &[], "auto", None).unwrap();
    assert_eq!(miss.password_status, browse::PasswordStatus::Missing);
    assert!(miss.headers_encrypted && miss.entries.is_empty());
    let ok = browse::inspect(&exe, &a, &["x".into(), "h3".into()], &[], "auto", None).unwrap();
    assert_eq!(ok.password_status, browse::PasswordStatus::Found);
    assert_eq!(ok.entries.len(), 1);
    assert_eq!(ok.entries[0].path, "inner.txt");
    // 不是压缩包
    let txt = tmp.path().join("plain.txt");
    fs::write(&txt, "hello").unwrap();
    assert_eq!(browse::inspect(&exe, &txt, &[], &[], "auto", None).unwrap_err(), "不是可识别的压缩包");
}

fn crc32(data: &[u8]) -> u32 {
    let mut c = 0xFFFF_FFFFu32;
    for &b in data {
        c ^= b as u32;
        for _ in 0..8 {
            c = if c & 1 != 0 { (c >> 1) ^ 0xEDB8_8320 } else { c >> 1 };
        }
    }
    !c
}

/// 手工构造「国内老 ZIP」：MS-DOS 创建、无 UTF-8 标志、文件名是原始 GBK 字节（stored，无压缩）。
fn make_legacy_zip(path: &Path, name_bytes: &[u8], content: &[u8]) {
    let crc = crc32(content);
    let mut z: Vec<u8> = Vec::new();
    let le16 = |v: &mut Vec<u8>, x: u16| v.extend_from_slice(&x.to_le_bytes());
    let le32 = |v: &mut Vec<u8>, x: u32| v.extend_from_slice(&x.to_le_bytes());
    // local file header
    le32(&mut z, 0x0403_4b50);
    for x in [20u16, 0, 0, 0, 0x21] {
        le16(&mut z, x);
    }
    for x in [crc, content.len() as u32, content.len() as u32] {
        le32(&mut z, x);
    }
    le16(&mut z, name_bytes.len() as u16);
    le16(&mut z, 0);
    z.extend_from_slice(name_bytes);
    z.extend_from_slice(content);
    // central directory
    let cd_off = z.len() as u32;
    le32(&mut z, 0x0201_4b50);
    for x in [20u16, 20, 0, 0, 0, 0x21] {
        le16(&mut z, x);
    }
    for x in [crc, content.len() as u32, content.len() as u32] {
        le32(&mut z, x);
    }
    for x in [name_bytes.len() as u16, 0, 0, 0, 0] {
        le16(&mut z, x);
    }
    le32(&mut z, 0);
    le32(&mut z, 0);
    z.extend_from_slice(name_bytes);
    let cd_size = z.len() as u32 - cd_off;
    // end of central directory
    le32(&mut z, 0x0605_4b50);
    for x in [0u16, 0, 1, 1] {
        le16(&mut z, x);
    }
    le32(&mut z, cd_size);
    le32(&mut z, cd_off);
    le16(&mut z, 0);
    fs::write(path, z).unwrap();
}

#[test]
fn e2e_zip_codepage_gbk_names_and_mojibake_fix() {
    let exe = seven_zip();
    let tmp = tempfile::tempdir().unwrap();
    // 「中文资料.txt」的 GBK 字节
    let mut name = vec![0xD6, 0xD0, 0xCE, 0xC4, 0xD7, 0xCA, 0xC1, 0xCF];
    name.extend_from_slice(b".txt");
    let zip = tmp.path().join("legacy.zip");
    make_legacy_zip(&zip, &name, b"gbk name");

    let gbk = sevenzip::list_with(&exe, &zip, None, Some("-mcp=936")).unwrap();
    assert_eq!(gbk.kind, "zip");
    assert_eq!(gbk.files[0].path, "中文资料.txt");
    // 按 CP437 读出来就是典型乱码，可以用「修复文件名乱码」还原
    let garbled = sevenzip::list_with(&exe, &zip, None, Some("-mcp=437")).unwrap().files[0].path.clone();
    assert_ne!(garbled, "中文资料.txt");
    assert_eq!(mojibake::fix_mojibake(&garbled, "gbk").as_deref(), Some("中文资料.txt"));

    // 解到底时指定 gbk 代码页 → 文件名正确
    let opts = ExtractOptions { code_page: "gbk".into(), ..Default::default() };
    let ctx = ExtractCtx { seven_zip: exe.clone(), session_passwords: vec![], clipboard_passwords: vec![], book_passwords: vec![], cancel: &NO_CANCEL };
    let r = extractor::extract_deep(&zip, &opts, &ctx, &mut |_| {});
    assert_eq!(r.status, JobStatus::Success, "{}", r.message);
    assert!(find_file(Path::new(r.output_dir.as_ref().unwrap()), "中文资料.txt").is_some());

    // 浏览时同样生效
    let ins = browse::inspect(&exe, &zip, &[], &[], "gbk", None).unwrap();
    assert_eq!(ins.code_page_arg.as_deref(), Some("-mcp=936"));
    assert_eq!(ins.entries[0].path, "中文资料.txt");
}

#[test]
fn e2e_codepage_never_breaks_7z() {
    let exe = seven_zip();
    let tmp = tempfile::tempdir().unwrap();
    let outer = build_nested(tmp.path(), &exe);
    // 代码页选项只对 ZIP 生效；7z / 伪装 zip / 头加密 7z 的多层嵌套仍然一次解到底
    let opts = ExtractOptions { code_page: "shift_jis".into(), ..Default::default() };
    let ctx = ExtractCtx { seven_zip: exe, session_passwords: vec!["one".into(), "two".into()], clipboard_passwords: vec!["three".into()], book_passwords: vec![], cancel: &NO_CANCEL };
    let mut logs = Vec::new();
    let r = extractor::extract_deep(&outer, &opts, &ctx, &mut |e| logs.push(e.message));
    assert_eq!(r.status, JobStatus::Success, "{}", r.message);
    assert!(find_file(Path::new(r.output_dir.as_ref().unwrap()), "secret.txt").is_some());
    assert_eq!(sevenzip::codepage_arg("7z", "gbk"), None);
    assert_eq!(sevenzip::codepage_arg("Rar5", "gbk"), None);
    assert_eq!(sevenzip::codepage_arg("zip", "auto"), None);
    assert_eq!(sevenzip::codepage_arg("zip", "big5").as_deref(), Some("-mcp=950"));
    assert_eq!(sevenzip::codepage_arg("zip", "cp866").as_deref(), Some("-mcp=866"));
    assert_eq!(sevenzip::codepage_arg("zip", "utf8").as_deref(), Some("-mcp=65001"));
}

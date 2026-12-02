//! 文件夹支持：拖入 / 选择 / 右键 / 命令行传入文件夹时的扫描、归组、去重，
//! 以及「批量重命名」加入文件夹、连同文件夹本身一起改名与撤销。

use deep_unpack_lib::inputs::{expand, expand_for_rename};
use deep_unpack_lib::{journal, renamer};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

const ZIP: &[u8] = b"PK\x03\x04\x14\x00\x00\x00\x08\x00fake-zip-payload";
const SEVEN: &[u8] = b"7z\xBC\xAF\x27\x1C\x00\x04fake-7z-payload";
const RAR: &[u8] = b"Rar!\x1A\x07\x01\x00fake-rar-payload";
const JPEG: &[u8] = b"\xFF\xD8\xFF\xE0\x00\x10JFIF\x00real-jpeg";

fn put(root: &Path, rel: &str, bytes: &[u8]) -> PathBuf {
    let p = root.join(rel);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(&p, bytes).unwrap();
    p
}

fn names(r: &deep_unpack_lib::inputs::ExpandResult) -> Vec<String> {
    let mut v: Vec<String> = r.items.iter().map(|i| i.name.clone()).collect();
    v.sort();
    v
}

fn s(p: &Path) -> String {
    p.display().to_string()
}

fn build_tree(root: &Path) {
    put(root, "a.zip", ZIP);
    put(root, "sub/b.7z", SEVEN);
    put(root, "sub/deep/deeper/c.rar", RAR);
    // 伪装后缀：其实是 zip / 7z
    put(root, "sub/holiday.jpg", ZIP);
    put(root, "sub/report.pdf", SEVEN);
    put(root, "noext", RAR);
    // 不是压缩包的文件
    put(root, "photo.jpg", JPEG);
    put(root, "notes.txt", b"hello");
    put(root, "doc.docx", ZIP);
    put(root, "empty.zip.tmp", b"");
}

#[test]
fn folder_scan_recursive_finds_nested_and_disguised_archives() {
    let tmp = tempfile::tempdir().unwrap();
    build_tree(tmp.path());
    let r = expand(&[s(tmp.path())], true, None, &mut |_| {});
    assert_eq!(names(&r), vec!["a.zip", "b.7z", "c.rar", "holiday.jpg", "noext", "report.pdf"]);
    assert!(r.skipped.is_empty(), "文件夹里的非压缩文件不算 skipped：{:?}", r.skipped);
    assert_eq!(r.folders.len(), 1);
    let f = &r.folders[0];
    assert_eq!(f.found, 6);
    assert_eq!(f.stats.files, 10);
    assert!(f.stats.dirs >= 3);
    // 每一项都标注了来源文件夹
    assert!(r.items.iter().all(|i| i.origin.as_deref() == Some(s(tmp.path()).as_str())));
    let kinds: Vec<_> = r.items.iter().filter(|i| i.name == "holiday.jpg").map(|i| i.kind.clone()).collect();
    assert_eq!(kinds, vec!["zip"]);
}

#[test]
fn folder_scan_non_recursive_only_top_level() {
    let tmp = tempfile::tempdir().unwrap();
    build_tree(tmp.path());
    let r = expand(&[s(tmp.path())], false, None, &mut |_| {});
    assert_eq!(names(&r), vec!["a.zip", "noext"]);
}

#[test]
fn split_volumes_are_grouped_into_one_item() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    put(root, "movie.7z.001", SEVEN);
    put(root, "movie.7z.002", b"second-volume-bytes");
    put(root, "movie.7z.003", b"third");
    put(root, "set/pack.part1.rar", RAR);
    put(root, "set/pack.part2.rar", b"part-two");
    put(root, "old/legacy.rar", RAR);
    put(root, "old/legacy.r00", b"r00");
    put(root, "old/legacy.r01", b"r01");
    let r = expand(&[s(root)], true, None, &mut |_| {});
    assert_eq!(names(&r), vec!["legacy.rar", "movie.7z.001", "pack.part1.rar"]);
    let movie = r.items.iter().find(|i| i.name == "movie.7z.001").unwrap();
    assert_eq!(movie.volumes, 3);
    assert_eq!(movie.size, (SEVEN.len() + "second-volume-bytes".len() + "third".len()) as u64);
    assert_eq!(r.items.iter().find(|i| i.name == "pack.part1.rar").unwrap().volumes, 2);
    assert_eq!(r.items.iter().find(|i| i.name == "legacy.rar").unwrap().volumes, 3);
}

#[test]
fn empty_folder_reports_zero() {
    let tmp = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(tmp.path().join("nothing/here")).unwrap();
    put(tmp.path(), "nothing/readme.txt", b"no archives");
    let dir = tmp.path().join("nothing");
    let r = expand(&[s(&dir)], true, None, &mut |_| {});
    assert!(r.items.is_empty());
    assert_eq!(r.folders.len(), 1);
    assert_eq!(r.folders[0].found, 0);
    assert_eq!(r.folders[0].name, "nothing");
    assert!(!r.cancelled);
}

#[test]
fn same_archive_is_queued_once_across_inputs() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let a = put(root, "a.zip", ZIP);
    put(root, "v.7z.001", SEVEN);
    let v2 = put(root, "v.7z.002", b"2");
    // 文件 + 它所在的文件夹 + 后续卷 + 重复的文件夹
    let r = expand(&[s(&a), s(root), s(&v2), s(root)], true, None, &mut |_| {});
    assert_eq!(names(&r), vec!["a.zip", "v.7z.001"]);
    assert!(r.duplicates >= 3, "duplicates = {}", r.duplicates);
    // 直接传入的文件没有来源文件夹
    assert_eq!(r.items.iter().find(|i| i.name == "a.zip").unwrap().origin, None);
}

#[test]
fn cancel_stops_scanning() {
    let tmp = tempfile::tempdir().unwrap();
    build_tree(tmp.path());
    let cancel = AtomicBool::new(true);
    let r = expand(&[s(tmp.path())], true, Some(&cancel), &mut |_| {});
    assert!(r.cancelled);
    assert!(r.items.is_empty());
}

#[test]
fn progress_is_reported_for_large_folders() {
    let tmp = tempfile::tempdir().unwrap();
    for i in 0..150 {
        put(tmp.path(), &format!("f/{i:03}.txt"), b"x");
    }
    put(tmp.path(), "f/z.zip", ZIP);
    let mut calls = Vec::new();
    let r = expand(&[s(tmp.path())], true, None, &mut |p| calls.push((p.files, p.found)));
    assert_eq!(r.items.len(), 1);
    assert!(calls.len() >= 3, "{calls:?}");
    assert_eq!(calls.last().unwrap().0, 151);
}

#[cfg(unix)]
#[test]
fn symlink_loops_are_not_followed() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    put(root, "inner/a.zip", ZIP);
    std::os::unix::fs::symlink(root, root.join("inner/loop")).unwrap();
    std::os::unix::fs::symlink(root.join("inner/a.zip"), root.join("link.zip")).unwrap();
    let r = expand(&[s(root)], true, None, &mut |_| {});
    assert_eq!(names(&r), vec!["a.zip"]);
    assert_eq!(r.folders[0].stats.links, 2);
}

#[cfg(windows)]
#[test]
fn symlink_or_junction_loops_are_not_followed() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    put(root, "inner/a.zip", ZIP);
    let link = root.join("inner").join("loop");
    // 目录符号链接需要开发者模式；没有权限时退回到目录联接（junction，无需权限）
    let made = std::os::windows::fs::symlink_dir(root, &link).is_ok()
        || std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(root)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);
    let r = expand(&[s(root)], true, None, &mut |_| {});
    assert_eq!(names(&r), vec!["a.zip"]);
    if made {
        assert_eq!(r.folders[0].stats.links, 1);
    }
}

#[cfg(unix)]
#[test]
fn unreadable_directories_are_skipped_and_counted() {
    use std::os::unix::fs::PermissionsExt;
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    put(root, "ok/a.zip", ZIP);
    put(root, "locked/b.zip", ZIP);
    let locked = root.join("locked");
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
    let readable = std::fs::read_dir(&locked).is_ok(); // root 用户无视权限
    let r = expand(&[s(root)], true, None, &mut |_| {});
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();
    if !readable {
        assert_eq!(names(&r), vec!["a.zip"]);
        assert!(r.folders[0].stats.denied >= 1);
    }
}

#[test]
fn rename_inputs_expand_folders() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("Album");
    put(&root, "b.jpg", JPEG);
    put(&root, "a.jpg", JPEG);
    put(&root, "sub/c.jpg", JPEG);
    let loose = put(tmp.path(), "loose.txt", b"x");
    let flat = expand_for_rename(&[s(&root), s(&loose)], false, false, 1000).paths;
    let base = |v: &Vec<String>| v.iter().map(|p| Path::new(p).file_name().unwrap().to_string_lossy().to_string()).collect::<Vec<_>>();
    assert_eq!(base(&flat), vec!["a.jpg", "b.jpg", "loose.txt"]);
    let deep = expand_for_rename(&[s(&root)], true, true, 1000);
    assert_eq!(base(&deep.paths), vec!["Album", "a.jpg", "b.jpg", "c.jpg"]);
    assert_eq!(deep.folders, vec![s(&root)]);
    let cap = expand_for_rename(&[s(&root)], true, false, 2);
    assert_eq!(cap.paths.len(), 2);
    assert!(cap.truncated);
}

#[test]
fn rename_folder_together_with_its_files_then_undo() {
    let tmp = tempfile::tempdir().unwrap();
    let j = tmp.path().join("journal.json");
    let album = tmp.path().join("trip.2026");
    put(&album, "IMG_1.JPG", JPEG);
    put(&album, "IMG_2.JPG", JPEG);
    let paths = expand_for_rename(&[s(&album)], false, true, 1000).paths;
    assert_eq!(paths.len(), 3);
    let mut rules = renamer::RenameRules::default();
    rules.prefix = "x_".into();
    rules.ext_mode = "lower".into();
    let preview = renamer::preview(&paths, &rules);
    let folder = preview.iter().find(|p| p.old_name == "trip.2026").unwrap();
    // 文件夹名里的点不当扩展名处理
    assert_eq!(folder.new_name, "x_trip.2026");
    let res = renamer::execute(&paths, &rules, &j).unwrap();
    assert_eq!(res.renamed, 3);
    let new_album = tmp.path().join("x_trip.2026");
    assert!(new_album.join("x_IMG_1.jpg").is_file());
    assert!(new_album.join("x_IMG_2.jpg").is_file());
    assert!(!album.exists());

    let u = journal::undo_last(&j).unwrap();
    assert!(u.failed.is_empty(), "{:?}", u.failed);
    assert_eq!(u.restored, 3);
    assert!(album.join("IMG_1.JPG").is_file());
    assert!(album.join("IMG_2.JPG").is_file());
    assert!(!new_album.exists());
}

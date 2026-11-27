//! 7-Zip / NanaZip 命令行封装：自动探测路径、测试密码、列出条目、带进度解压。

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};

/// 当没有密码时传给 7z 的占位密码：未加密的包会忽略它，加密的包会报“密码错误”，
/// 这样 7z 永远不会停下来等待交互式输入。
const NO_PASSWORD_PLACEHOLDER: &str = "__deepunpack_no_password__";

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub fn command(exe: &Path) -> Command {
    let mut cmd = Command::new(exe);
    cmd.stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn path_exists_loose(p: &Path) -> bool {
    // WindowsApps 下的“应用执行别名”是 0 字节重解析点，metadata() 可能失败，symlink_metadata 可以。
    p.exists() || std::fs::symlink_metadata(p).is_ok()
}

fn search_path(names: &[&str]) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path) {
        for name in names {
            let cand = dir.join(name);
            if path_exists_loose(&cand) && !cand.is_dir() {
                return Some(cand);
            }
        }
    }
    None
}

/// 探测 7z 可执行文件。优先使用用户自定义路径，其次环境变量 DEEPUNPACK_7Z，
/// 再其次常见安装目录与 PATH（7-Zip / NanaZip / p7zip）。
pub fn detect(custom: Option<&str>) -> Option<PathBuf> {
    if let Some(c) = custom.map(str::trim).filter(|c| !c.is_empty()) {
        let p = PathBuf::from(c);
        if path_exists_loose(&p) {
            return Some(p);
        }
    }
    if let Some(env) = std::env::var_os("DEEPUNPACK_7Z") {
        let p = PathBuf::from(env);
        if path_exists_loose(&p) {
            return Some(p);
        }
    }
    let mut fixed: Vec<PathBuf> = vec![
        PathBuf::from(r"C:\Program Files\7-Zip\7z.exe"),
        PathBuf::from(r"C:\Program Files (x86)\7-Zip\7z.exe"),
        PathBuf::from(r"C:\Program Files\7-Zip-Zstandard\7z.exe"),
    ];
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        let wa = PathBuf::from(local).join("Microsoft").join("WindowsApps");
        fixed.push(wa.join("NanaZipC.exe"));
        fixed.push(wa.join("7z.exe"));
    }
    for p in fixed {
        if path_exists_loose(&p) {
            return Some(p);
        }
    }
    search_path(&[
        "7z.exe", "NanaZipC.exe", "7zz.exe", "7za.exe", "7z", "7zz", "7za",
    ])
}

pub fn detect_ffmpeg(custom: Option<&str>) -> Option<PathBuf> {
    if let Some(c) = custom.map(str::trim).filter(|c| !c.is_empty()) {
        let p = PathBuf::from(c);
        if path_exists_loose(&p) {
            return Some(p);
        }
    }
    search_path(&["ffmpeg.exe", "ffmpeg"])
}

pub fn version(exe: &Path) -> Option<String> {
    let out = command(exe).arg("i").output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    text.lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .map(|l| l.to_string())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Probe {
    Ok,
    WrongPassword,
    NotArchive,
    Error(String),
}

fn pw_arg(password: Option<&str>) -> String {
    match password {
        Some(p) if !p.is_empty() => format!("-p{p}"),
        _ => format!("-p{NO_PASSWORD_PLACEHOLDER}"),
    }
}

fn classify(code: Option<i32>, stdout: &str, stderr: &str) -> Probe {
    if code == Some(0) {
        return Probe::Ok;
    }
    let all = format!("{stdout}\n{stderr}");
    let low = all.to_lowercase();
    if low.contains("wrong password") || low.contains("密码错误") {
        return Probe::WrongPassword;
    }
    if low.contains("can not open the file as archive")
        || low.contains("cannot open the file as archive")
        || low.contains("is not archive")
        || low.contains("unsupported archive")
    {
        return Probe::NotArchive;
    }
    let msg = stderr
        .lines()
        .chain(stdout.lines())
        .map(str::trim)
        .filter(|l| {
            let l = l.to_lowercase();
            l.starts_with("error") || l.contains("error") || l.contains("missing volume") || l.contains("unexpected end")
        })
        .take(4)
        .collect::<Vec<_>>()
        .join(" | ");
    Probe::Error(if msg.is_empty() {
        format!("7z 退出码 {:?}", code)
    } else {
        msg
    })
}

/// 用 `7z t` 测试压缩包完整性/密码。
pub fn test(exe: &Path, archive: &Path, password: Option<&str>) -> Probe {
    let out = command(exe)
        .args(["t", "-y", "-sccUTF-8", "-bd"])
        .arg(pw_arg(password))
        .arg("--")
        .arg(archive)
        .output();
    match out {
        Ok(o) => classify(
            o.status.code(),
            &String::from_utf8_lossy(&o.stdout),
            &String::from_utf8_lossy(&o.stderr),
        ),
        Err(e) => Probe::Error(format!("无法启动 7z：{e}")),
    }
}

#[derive(Debug, Clone, Default)]
pub struct Listing {
    pub paths: Vec<String>,
    pub total_size: u64,
    pub any_encrypted: bool,
}

/// `7z l -slt` 列出条目路径与解压后总体积。
pub fn list(exe: &Path, archive: &Path, password: Option<&str>) -> Option<Listing> {
    let out = command(exe)
        .args(["l", "-slt", "-y", "-sccUTF-8"])
        .arg(pw_arg(password))
        .arg("--")
        .arg(archive)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let mut listing = Listing::default();
    // 条目部分在 "----------" 分隔线之后
    let body = match text.find("\n----------") {
        Some(i) => &text[i..],
        None => &text[..],
    };
    let mut is_folder = false;
    let mut size: u64 = 0;
    let mut path: Option<String> = None;
    let flush = |listing: &mut Listing, path: &mut Option<String>, size: u64, is_folder: bool| {
        if let Some(p) = path.take() {
            if !is_folder {
                listing.total_size = listing.total_size.saturating_add(size);
            }
            listing.paths.push(p);
        }
    };
    for line in body.lines() {
        let line = line.trim_end_matches('\r');
        if line.is_empty() {
            flush(&mut listing, &mut path, size, is_folder);
            is_folder = false;
            size = 0;
            continue;
        }
        if let Some(v) = line.strip_prefix("Path = ") {
            flush(&mut listing, &mut path, size, is_folder);
            is_folder = false;
            size = 0;
            path = Some(v.to_string());
        } else if let Some(v) = line.strip_prefix("Size = ") {
            size = v.trim().parse().unwrap_or(0);
        } else if let Some(v) = line.strip_prefix("Encrypted = ") {
            if v.trim() == "+" {
                listing.any_encrypted = true;
            }
        } else if let Some(v) = line.strip_prefix("Folder = ") {
            is_folder = v.trim() == "+";
        } else if let Some(v) = line.strip_prefix("Attributes = ") {
            if v.starts_with('D') {
                is_folder = true;
            }
        }
    }
    flush(&mut listing, &mut path, size, is_folder);
    Some(listing)
}

/// 条目路径是否试图逃逸出目标目录（绝对路径 / 盘符 / `..`）。
pub fn is_unsafe_entry(path: &str) -> bool {
    let p = path.replace('\\', "/");
    if p.starts_with('/') || p.starts_with("//") {
        return true;
    }
    if p.len() >= 2 && p.as_bytes()[1] == b':' {
        return true;
    }
    p.split('/').any(|seg| seg == "..")
}

/// 解压到 `out_dir`，通过 `-bsp1` 解析百分比进度。支持通过 `cancel` 中止。
pub fn extract(
    exe: &Path,
    archive: &Path,
    out_dir: &Path,
    password: Option<&str>,
    cancel: &AtomicBool,
    mut on_progress: impl FnMut(u8),
) -> Result<(), String> {
    std::fs::create_dir_all(out_dir).map_err(|e| format!("创建输出目录失败：{e}"))?;
    let mut child = command(exe)
        .args(["x", "-y", "-aou", "-sccUTF-8", "-bsp1", "-bso0"])
        .arg(pw_arg(password))
        .arg(format!("-o{}", out_dir.display()))
        .arg("--")
        .arg(archive)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("无法启动 7z：{e}"))?;

    let mut stderr = child.stderr.take();
    let err_thread = std::thread::spawn(move || {
        let mut s = String::new();
        if let Some(e) = stderr.as_mut() {
            let _ = e.read_to_string(&mut s);
        }
        s
    });

    let mut stdout = child.stdout.take().expect("piped stdout");
    let mut buf = [0u8; 1024];
    let mut tail = String::new();
    let mut last: i32 = -1;
    let mut all_out = String::new();
    loop {
        if cancel.load(Ordering::SeqCst) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("已取消".into());
        }
        let n = match stdout.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => n,
        };
        let chunk = String::from_utf8_lossy(&buf[..n]);
        tail.push_str(&chunk);
        if all_out.len() < 16 * 1024 {
            all_out.push_str(&chunk);
        }
        // 找最后一个 “NN%”
        if let Some(pos) = tail.rfind('%') {
            let digits: String = tail[..pos]
                .chars()
                .rev()
                .take_while(|c| c.is_ascii_digit())
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect();
            if let Ok(v) = digits.parse::<i32>() {
                if v != last && (0..=100).contains(&v) {
                    last = v;
                    on_progress(v as u8);
                }
            }
        }
        if tail.len() > 256 {
            let mut start = tail.len() - 64;
            while !tail.is_char_boundary(start) {
                start += 1;
            }
            tail = tail[start..].to_string();
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    let err = err_thread.join().unwrap_or_default();
    match classify(status.code(), &all_out, &err) {
        Probe::Ok => {
            on_progress(100);
            Ok(())
        }
        Probe::WrongPassword => Err("密码错误".into()),
        Probe::NotArchive => Err("不是可识别的压缩包".into()),
        Probe::Error(m) => Err(m),
    }
}

/// 用 7z 创建压缩包（测试与工具用途）。
pub fn create(
    exe: &Path,
    archive: &Path,
    inputs: &[&Path],
    password: Option<&str>,
    extra: &[&str],
) -> Result<(), String> {
    let mut cmd = command(exe);
    cmd.args(["a", "-y", "-bd", "-sccUTF-8"]);
    if let Some(p) = password {
        cmd.arg(format!("-p{p}"));
    }
    cmd.args(extra);
    cmd.arg("--").arg(archive);
    for i in inputs {
        cmd.arg(i);
    }
    let out = cmd.output().map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(())
    } else {
        Err(format!(
            "{}{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        ))
    }
}

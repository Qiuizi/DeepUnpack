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

/// 7z 引擎来源：用户自定义 / 环境变量 / 应用内置 / 系统安装。
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum EngineSource {
    Custom,
    Env,
    Bundled,
    System,
}

/// 由 Tauri 在启动时注册的资源目录（安装版 / 便携版里 `resources/7zip/` 的上级目录）。
static RESOURCE_DIRS: std::sync::OnceLock<Vec<PathBuf>> = std::sync::OnceLock::new();

/// 启动时登记资源目录，供 [`detect`] 优先查找内置 7-Zip。
pub fn register_resource_dirs(dirs: Vec<PathBuf>) {
    let _ = RESOURCE_DIRS.set(dirs);
}

#[cfg(windows)]
const BUNDLED_EXE: &str = "7z.exe";
#[cfg(not(windows))]
const BUNDLED_EXE: &str = "7zz";

/// 给定一个基准目录（资源目录或 exe 所在目录），列出内置 7z 可能的位置。
pub fn bundled_candidates(base: &Path) -> Vec<PathBuf> {
    vec![
        base.join("resources").join("7zip").join(BUNDLED_EXE),
        base.join("7zip").join(BUNDLED_EXE),
    ]
}

/// 在若干基准目录中查找内置 7z（必须是真实存在的文件，且同目录有 7z.dll 时才算完整——
/// 7z.exe 离开 7z.dll 只能处理 .7z 格式）。
pub fn find_bundled(bases: &[PathBuf]) -> Option<PathBuf> {
    for b in bases {
        for c in bundled_candidates(b) {
            if c.is_file() {
                #[cfg(windows)]
                {
                    if !c.with_file_name("7z.dll").is_file() {
                        continue;
                    }
                }
                return Some(c);
            }
        }
    }
    None
}

fn bundled_bases() -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = RESOURCE_DIRS.get().cloned().unwrap_or_default();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(d) = exe.parent() {
            v.push(d.to_path_buf());
        }
    }
    v
}

fn detect_system() -> Option<PathBuf> {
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

/// 探测 7z 并返回来源。优先级：用户自定义路径 → 环境变量 DEEPUNPACK_7Z → 应用内置
/// `resources/7zip/7z.exe`（或同级 `7zip/7z.exe`）→ 系统安装的 7-Zip / NanaZip / PATH。
pub fn detect_with_source(custom: Option<&str>) -> Option<(PathBuf, EngineSource)> {
    if let Some(c) = custom.map(str::trim).filter(|c| !c.is_empty()) {
        let p = PathBuf::from(c);
        if path_exists_loose(&p) {
            return Some((p, EngineSource::Custom));
        }
    }
    if let Some(env) = std::env::var_os("DEEPUNPACK_7Z") {
        let p = PathBuf::from(env);
        if path_exists_loose(&p) {
            return Some((p, EngineSource::Env));
        }
    }
    if let Some(p) = find_bundled(&bundled_bases()) {
        return Some((p, EngineSource::Bundled));
    }
    detect_system().map(|p| (p, EngineSource::System))
}

/// 探测 7z 可执行文件（见 [`detect_with_source`]）。
pub fn detect(custom: Option<&str>) -> Option<PathBuf> {
    detect_with_source(custom).map(|(p, _)| p)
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
    Cancelled,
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

/// 运行一个 7z 子进程并收集输出；`cancel` 置位时立即结束子进程（返回 `None`）。
/// 之前用 `Command::output()` 会一直阻塞到 7z 结束，大包测密码时点「停止」毫无反应。
fn run_cancellable(mut cmd: Command, cancel: Option<&AtomicBool>) -> Result<Option<(Option<i32>, String, String)>, String> {
    let mut child = cmd
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("无法启动 7z：{e}"))?;
    let mut so = child.stdout.take();
    let mut se = child.stderr.take();
    let t_out = std::thread::spawn(move || {
        let mut b = Vec::new();
        if let Some(s) = so.as_mut() {
            let _ = s.read_to_end(&mut b);
        }
        b
    });
    let t_err = std::thread::spawn(move || {
        let mut b = Vec::new();
        if let Some(s) = se.as_mut() {
            let _ = s.read_to_end(&mut b);
        }
        b
    });
    let status = loop {
        if cancel.map(|c| c.load(Ordering::SeqCst)).unwrap_or(false) {
            let _ = child.kill();
            let _ = child.wait();
            let _ = t_out.join();
            let _ = t_err.join();
            return Ok(None);
        }
        match child.try_wait() {
            Ok(Some(st)) => break st,
            Ok(None) => std::thread::sleep(std::time::Duration::from_millis(40)),
            Err(e) => return Err(e.to_string()),
        }
    };
    let out = t_out.join().unwrap_or_default();
    let err = t_err.join().unwrap_or_default();
    Ok(Some((
        status.code(),
        String::from_utf8_lossy(&out).into_owned(),
        String::from_utf8_lossy(&err).into_owned(),
    )))
}

/// 用 `7z t` 测试压缩包完整性/密码。
pub fn test(exe: &Path, archive: &Path, password: Option<&str>) -> Probe {
    test_with(exe, archive, password, None, None)
}

/// 用 `7z t` 测试密码，可只测试包内单个条目（`entry`，来自 `7z l` 的路径），并支持取消。
///
/// 只测一个小条目可以避免「为了验证密码把整个大包完整解压一遍、随后真正解压时再解一遍」。
/// 单条目测试同样会校验 CRC，因此 ZipCrypto 的 1/256 误判也会被识破。
pub fn test_with(exe: &Path, archive: &Path, password: Option<&str>, entry: Option<&str>, cancel: Option<&AtomicBool>) -> Probe {
    let mut cmd = command(exe);
    cmd.args(["t", "-y", "-sccUTF-8", "-bd"]);
    if entry.is_some() {
        // -spd：关闭通配符匹配，按字面路径匹配条目
        cmd.arg("-spd");
    }
    cmd.arg(pw_arg(password)).arg("--").arg(archive);
    if let Some(e) = entry {
        cmd.arg(e);
    }
    match run_cancellable(cmd, cancel) {
        Ok(None) => Probe::Cancelled,
        Ok(Some((code, stdout, stderr))) => {
            let probe = classify(code, &stdout, &stderr);
            if probe == Probe::Ok && entry.is_some() && nothing_tested(&stdout) {
                // 条目路径没匹配上（不应发生），退回整包测试，保证结论可靠
                return test_with(exe, archive, password, None, cancel);
            }
            probe
        }
        Err(e) => Probe::Error(e),
    }
}

fn nothing_tested(stdout: &str) -> bool {
    let low = stdout.to_lowercase();
    if low.contains("no files to process") {
        return true;
    }
    // 只测单个条目时，输出里会有 "Size: N"（单文件）或 "Files: N"；明确为 0 视为没测到
    low.lines().map(str::trim).any(|l| l == "files: 0")
}

#[derive(Debug, Clone, Default)]
pub struct ListEntry {
    pub path: String,
    pub size: u64,
    pub encrypted: bool,
}

/// 包内条目（含目录），用于「免解压浏览」。
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveEntry {
    pub path: String,
    pub size: u64,
    pub is_dir: bool,
    /// 7z 报告的修改时间（如 `2026-07-12 09:34:00`），可能为空
    pub modified: Option<String>,
    pub encrypted: bool,
}

#[derive(Debug, Clone, Default)]
pub struct Listing {
    pub paths: Vec<String>,
    pub total_size: u64,
    pub any_encrypted: bool,
    /// 7z 报告的格式，如 "7z" / "zip" / "Rar5"
    pub kind: String,
    /// 文件条目（不含目录），按包内顺序
    pub files: Vec<ListEntry>,
    /// 全部条目（含目录），按包内顺序
    pub entries: Vec<ArchiveEntry>,
}

impl Listing {
    /// 选一个「测密码最便宜」的条目：优先加密条目；7z（常为固实压缩）取包内第一个，
    /// 其它格式取体积最小的。
    pub fn probe_entry(&self) -> Option<String> {
        let enc: Vec<&ListEntry> = self.files.iter().filter(|f| f.encrypted).collect();
        let pool: Vec<&ListEntry> = if enc.is_empty() { self.files.iter().collect() } else { enc };
        let pick = if self.kind.eq_ignore_ascii_case("7z") {
            pool.first().copied()
        } else {
            pool.iter().min_by_key(|f| f.size).copied()
        };
        pick.map(|f| f.path.clone()).filter(|p| !p.is_empty() && !p.contains('*') && !p.contains('?'))
    }
}

/// `7z l -slt` 列出条目路径与解压后总体积。
pub fn list(exe: &Path, archive: &Path, password: Option<&str>) -> Option<Listing> {
    list_with(exe, archive, password, None)
}

/// 同 [`list`]，可指定文件名代码页（仅对 ZIP 生效，见 [`codepage_arg`]）。
pub fn list_with(exe: &Path, archive: &Path, password: Option<&str>, codepage: Option<&str>) -> Option<Listing> {
    let mut cmd = command(exe);
    cmd.args(["l", "-slt", "-y", "-sccUTF-8"]).arg(pw_arg(password));
    if let Some(cp) = codepage {
        cmd.arg(cp);
    }
    let out = cmd.arg("--").arg(archive).output().ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    Some(parse_listing(&text))
}

/// 解析 `7z l -slt` 的输出。
pub fn parse_listing(text: &str) -> Listing {
    let mut listing = Listing::default();
    // 条目部分在 "----------" 分隔线之后；之前是压缩包本身的信息（Type = zip 等）
    let (head, body) = match text.find("\n----------") {
        Some(i) => (&text[..i], &text[i..]),
        None => ("", text),
    };
    if let Some(t) = head.lines().rev().find_map(|l| l.trim_end_matches('\r').strip_prefix("Type = ")) {
        listing.kind = t.trim().to_string();
    }
    #[derive(Default)]
    struct Cur {
        path: Option<String>,
        size: u64,
        is_folder: bool,
        encrypted: bool,
        modified: Option<String>,
    }
    let flush = |listing: &mut Listing, cur: &mut Cur| {
        if let Some(p) = cur.path.take() {
            if !cur.is_folder {
                listing.total_size = listing.total_size.saturating_add(cur.size);
                listing.files.push(ListEntry { path: p.clone(), size: cur.size, encrypted: cur.encrypted });
            }
            listing.entries.push(ArchiveEntry {
                path: p.clone(),
                size: if cur.is_folder { 0 } else { cur.size },
                is_dir: cur.is_folder,
                modified: cur.modified.take(),
                encrypted: cur.encrypted,
            });
            listing.paths.push(p);
        }
        *cur = Cur::default();
    };
    let mut cur = Cur::default();
    for line in body.lines() {
        let line = line.trim_end_matches('\r');
        if line.is_empty() {
            flush(&mut listing, &mut cur);
            continue;
        }
        if let Some(v) = line.strip_prefix("Path = ") {
            flush(&mut listing, &mut cur);
            cur.path = Some(v.to_string());
        } else if let Some(v) = line.strip_prefix("Size = ") {
            cur.size = v.trim().parse().unwrap_or(0);
        } else if let Some(v) = line.strip_prefix("Encrypted = ") {
            if v.trim() == "+" {
                listing.any_encrypted = true;
                cur.encrypted = true;
            }
        } else if let Some(v) = line.strip_prefix("Modified = ") {
            let v = v.trim();
            if !v.is_empty() {
                // 去掉 7z 输出的 100ns 小数部分：2026-07-12 09:34:00.1234567 → 2026-07-12 09:34:00
                cur.modified = Some(v.split('.').next().unwrap_or(v).to_string());
            }
        } else if let Some(v) = line.strip_prefix("Folder = ") {
            cur.is_folder = v.trim() == "+";
        } else if let Some(v) = line.strip_prefix("Attributes = ") {
            if v.starts_with('D') {
                cur.is_folder = true;
            }
        }
    }
    flush(&mut listing, &mut cur);
    listing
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
    on_progress: impl FnMut(u8),
) -> Result<(), String> {
    extract_with(exe, archive, out_dir, password, None, cancel, on_progress)
}

/// 同 [`extract`]，可指定文件名代码页参数（`-mcp=936` 等，由 [`codepage_arg`] 生成）。
pub fn extract_with(
    exe: &Path,
    archive: &Path,
    out_dir: &Path,
    password: Option<&str>,
    codepage: Option<&str>,
    cancel: &AtomicBool,
    mut on_progress: impl FnMut(u8),
) -> Result<(), String> {
    std::fs::create_dir_all(out_dir).map_err(|e| format!("创建输出目录失败：{e}"))?;
    let mut cmd = command(exe);
    cmd.args(["x", "-y", "-aou", "-sccUTF-8", "-bsp1", "-bso0"]).arg(pw_arg(password));
    if let Some(cp) = codepage {
        cmd.arg(cp);
    }
    let mut child = cmd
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
        Probe::Cancelled => Err("已取消".into()),
    }
}

/// 文件名代码页选项 → Windows 代码页编号。`auto`（默认）/ 未知值返回 `None`，交给 7z 自动判断
/// （有 UTF-8 标志按 UTF-8，否则按系统 OEM 代码页）。
pub fn codepage_number(name: &str) -> Option<u32> {
    match name.trim().to_ascii_lowercase().replace('-', "_").as_str() {
        "utf8" | "utf_8" | "65001" => Some(65001),
        "gbk" | "cp936" | "936" | "gb2312" => Some(936),
        "shift_jis" | "sjis" | "cp932" | "932" => Some(932),
        "big5" | "cp950" | "950" => Some(950),
        "cp866" | "866" => Some(866),
        _ => None,
    }
}

/// 只有 ZIP 在文件名里不带编码信息、需要（也支持）`-mcp`；7z / RAR 等格式自带 Unicode 文件名，
/// 绝不传入，避免影响其解压。`kind` 为 `7z l` 报告的 `Type`。
pub fn codepage_arg(kind: &str, codepage: &str) -> Option<String> {
    if !kind.eq_ignore_ascii_case("zip") {
        return None;
    }
    codepage_number(codepage).map(|n| format!("-mcp={n}"))
}

/// 只提取包内选中的条目（按字面路径匹配，`-spd` 关闭通配符），保持包内目录结构。
///
/// 条目通过 UTF-8 列表文件传给 7z，避免 Windows 命令行长度上限；调用方负责路径安全检查。
pub fn extract_entries(
    exe: &Path,
    archive: &Path,
    out_dir: &Path,
    entries: &[String],
    password: Option<&str>,
    codepage: Option<&str>,
    cancel: Option<&AtomicBool>,
) -> Result<(), String> {
    if entries.is_empty() {
        return Err("没有选择要提取的条目".into());
    }
    std::fs::create_dir_all(out_dir).map_err(|e| format!("创建输出目录失败：{e}"))?;
    let list_file = std::env::temp_dir().join(format!(
        "deepunpack-entries-{}-{}.txt",
        std::process::id(),
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0)
    ));
    std::fs::write(&list_file, entries.join("\n")).map_err(|e| e.to_string())?;
    let mut cmd = command(exe);
    cmd.args(["x", "-y", "-aou", "-sccUTF-8", "-scsUTF-8", "-spd", "-bd"]).arg(pw_arg(password));
    if let Some(cp) = codepage {
        cmd.arg(cp);
    }
    // 注意：7z 在 `--` 之后不再展开 @列表文件，所以这里不用 `--`（压缩包是绝对路径，不会以 - 或 @ 开头）
    cmd.arg(format!("-o{}", out_dir.display()))
        .arg(archive)
        .arg(format!("@{}", list_file.display()));
    let res = run_cancellable(cmd, cancel);
    let _ = std::fs::remove_file(&list_file);
    match res? {
        None => Err("已取消".into()),
        Some((code, stdout, stderr)) => match classify(code, &stdout, &stderr) {
            Probe::Ok if nothing_tested(&stdout) => Err("所选条目在压缩包中不存在".into()),
            Probe::Ok => Ok(()),
            Probe::WrongPassword => Err("密码错误".into()),
            Probe::NotArchive => Err("不是可识别的压缩包".into()),
            Probe::Error(m) => Err(m),
            Probe::Cancelled => Err("已取消".into()),
        },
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

#[cfg(test)]
mod tests {
    use super::*;

    const SLT: &str = "7-Zip 25\n\nListing archive: a.zip\n\n--\nPath = a.zip\nType = zip\nPhysical Size = 100\n\n----------\nPath = dir\nFolder = +\nSize = 0\nEncrypted = -\n\nPath = dir\\big.mp4\nFolder = -\nSize = 5000\nEncrypted = +\n\nPath = small.txt\nFolder = -\nSize = 12\nEncrypted = +\n\nPath = plain.txt\nFolder = -\nSize = 1\nEncrypted = -\n";

    #[test]
    fn parse_listing_collects_files_kind_and_sizes() {
        let l = parse_listing(SLT);
        assert_eq!(l.kind, "zip");
        assert!(l.any_encrypted);
        assert_eq!(l.paths.len(), 4);
        assert_eq!(l.files.len(), 3);
        assert_eq!(l.total_size, 5013);
        // 非 7z：取最小的加密条目
        assert_eq!(l.probe_entry().as_deref(), Some("small.txt"));
    }

    #[test]
    fn probe_entry_for_7z_takes_first_encrypted() {
        let l = parse_listing(&SLT.replace("Type = zip", "Type = 7z"));
        assert_eq!(l.probe_entry().as_deref(), Some("dir\\big.mp4"));
    }

    #[test]
    fn bundled_engine_is_found_in_resources_dir() {
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path().to_path_buf();
        // 什么都没有 → 找不到
        assert_eq!(find_bundled(&[base.clone()]), None);
        // 只有 exe、缺 dll（Windows 下不完整，不能算内置引擎）
        let dir = base.join("resources").join("7zip");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(BUNDLED_EXE), b"x").unwrap();
        #[cfg(windows)]
        {
            assert_eq!(find_bundled(&[base.clone()]), None);
            std::fs::write(dir.join("7z.dll"), b"x").unwrap();
        }
        assert_eq!(find_bundled(&[base.clone()]), Some(dir.join(BUNDLED_EXE)));
    }

    #[test]
    fn bundled_engine_falls_back_to_sibling_7zip_dir() {
        let tmp = tempfile::tempdir().unwrap();
        let other = tmp.path().join("empty");
        std::fs::create_dir_all(&other).unwrap();
        let base = tmp.path().join("app");
        let dir = base.join("7zip");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(BUNDLED_EXE), b"x").unwrap();
        std::fs::write(dir.join("7z.dll"), b"x").unwrap();
        assert_eq!(find_bundled(&[other, base.clone()]), Some(dir.join(BUNDLED_EXE)));
    }

    #[test]
    fn custom_path_has_highest_priority() {
        let tmp = tempfile::tempdir().unwrap();
        let exe = tmp.path().join("my7z.exe");
        std::fs::write(&exe, b"x").unwrap();
        let (p, src) = detect_with_source(Some(exe.to_str().unwrap())).unwrap();
        assert_eq!(p, exe);
        assert_eq!(src, EngineSource::Custom);
    }

    #[test]
    fn nothing_tested_detects_empty_match() {
        assert!(nothing_tested("No files to process\nEverything is Ok\n\nFiles: 0\nSize: 0\n"));
        assert!(!nothing_tested("Everything is Ok\n\nSize:       26\nCompressed: 300\n"));
    }
}

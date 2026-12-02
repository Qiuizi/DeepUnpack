//! Windows 资源管理器右键菜单「用 DeepUnpack 解到底」。
//!
//! 只写当前用户的注册表 `HKCU\Software\Classes`，不需要管理员权限：
//! - `*\shell\DeepUnpack`：所有文件（`%1`）
//! - `Directory\shell\DeepUnpack`：在文件夹上右键（`%1`，扫描其中全部压缩包）
//! - `Directory\Background\shell\DeepUnpack`：在打开的文件夹空白处右键（`%V`，扫描当前文件夹）
//!
//! 多选时资源管理器会为每一项各启动一次，由单实例插件把路径转交给已运行的窗口统一入队。

use serde::Serialize;
use std::path::Path;

pub const MENU_KEY: &str = "DeepUnpack";
pub const DEFAULT_LABEL: &str = "用 DeepUnpack 解到底";

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ContextMenuStatus {
    /// 当前平台是否支持（仅 Windows）
    pub supported: bool,
    /// 是否已开启（至少注册了一处）
    pub enabled: bool,
    /// 三处菜单（文件 / 文件夹 / 文件夹空白处）是否都已注册
    pub complete: bool,
    /// 已注册的命令行（用于展示 / 排查）
    pub command: Option<String>,
    /// 已注册的命令是否指向当前运行的程序（便携版挪动位置后会变成 false）
    pub up_to_date: bool,
    pub exe_path: String,
}

pub fn command_line(exe: &Path) -> String {
    command_for(exe, "%1")
}

/// 指定占位符的命令行：文件 / 文件夹用 `%1`，文件夹空白处用 `%V`。
pub fn command_for(exe: &Path, placeholder: &str) -> String {
    format!("\"{}\" \"{placeholder}\"", exe.display())
}

fn current_exe() -> Result<std::path::PathBuf, String> {
    std::env::current_exe().map_err(|e| e.to_string())
}

#[cfg(windows)]
mod imp {
    use super::*;
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};
    use winreg::RegKey;

    pub const CLASSES: &str = r"Software\Classes";
    /// (注册位置, 占位符)
    pub const TARGETS: [(&str, &str); 3] = [(r"*\shell", "%1"), (r"Directory\shell", "%1"), (r"Directory\Background\shell", "%V")];

    fn key_path(classes: &str, target: &str) -> String {
        format!(r"{classes}\{target}\{MENU_KEY}")
    }

    pub fn install_at(root: &RegKey, classes: &str, exe: &Path, label: &str) -> Result<(), String> {
        let icon = format!("\"{}\",0", exe.display());
        for (t, ph) in TARGETS {
            let (k, _) = root.create_subkey(key_path(classes, t)).map_err(|e| format!("写入注册表失败：{e}"))?;
            k.set_value("", &label.to_string()).map_err(|e| e.to_string())?;
            k.set_value("Icon", &icon).map_err(|e| e.to_string())?;
            // 允许一次多选超过 15 个文件时依然显示菜单
            k.set_value("MultiSelectModel", &"Player".to_string()).map_err(|e| e.to_string())?;
            let (c, _) = k.create_subkey("command").map_err(|e| e.to_string())?;
            c.set_value("", &command_for(exe, ph)).map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn uninstall_at(root: &RegKey, classes: &str) -> Result<(), String> {
        for (t, _) in TARGETS {
            let p = key_path(classes, t);
            if root.open_subkey_with_flags(&p, KEY_READ).is_ok() {
                root.delete_subkey_all(&p).map_err(|e| format!("删除注册表项失败：{e}"))?;
            }
        }
        Ok(())
    }

    fn read(root: &RegKey, classes: &str, target: &str, name: &str) -> Option<String> {
        root.open_subkey_with_flags(format!(r"{}{}", key_path(classes, target), name), KEY_READ)
            .ok()
            .and_then(|k| k.get_value("").ok())
    }

    pub fn status_at(root: &RegKey, classes: &str, exe: &Path) -> ContextMenuStatus {
        let cmds: Vec<Option<String>> = TARGETS.iter().map(|(t, _)| read(root, classes, t, r"\command")).collect();
        let enabled = cmds.iter().any(|c| c.is_some());
        let complete = cmds.iter().all(|c| c.is_some());
        let up_to_date = complete
            && cmds
                .iter()
                .zip(TARGETS)
                .all(|(c, (_, ph))| c.as_deref().map(|s| s.eq_ignore_ascii_case(&command_for(exe, ph))).unwrap_or(false));
        ContextMenuStatus {
            supported: true,
            enabled,
            complete,
            command: cmds.into_iter().flatten().next(),
            up_to_date,
            exe_path: exe.display().to_string(),
        }
    }

    /// 已开启的菜单缺项（老版本只注册了文件 / 文件夹两处）或命令格式过期时补齐。
    /// 注册的程序仍然存在就继续指向它（不和另一份安装版 / 便携版抢），否则指向当前程序。
    /// 返回是否改动了注册表。
    pub fn refresh_at(root: &RegKey, classes: &str, current: &Path, label: Option<&str>) -> Result<bool, String> {
        let s = status_at(root, classes, current);
        if !s.enabled {
            return Ok(false);
        }
        let registered = s.command.as_deref().and_then(exe_from_command).map(std::path::PathBuf::from);
        let target = match registered {
            Some(p) if p.is_file() => p,
            _ => current.to_path_buf(),
        };
        if status_at(root, classes, &target).up_to_date {
            return Ok(false);
        }
        let label = label
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .map(str::to_string)
            .or_else(|| read(root, classes, TARGETS[0].0, ""))
            .unwrap_or_else(|| DEFAULT_LABEL.to_string());
        install_at(root, classes, &target, &label)?;
        Ok(true)
    }

    pub fn hkcu() -> RegKey {
        RegKey::predef(HKEY_CURRENT_USER)
    }

    pub fn notify_shell() {
        use windows_sys::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};
        unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED as _, SHCNF_IDLIST, std::ptr::null(), std::ptr::null()) };
    }
}

/// 右键菜单当前的注册状态。
pub fn is_context_menu_enabled() -> ContextMenuStatus {
    let exe = current_exe().unwrap_or_default();
    #[cfg(windows)]
    {
        imp::status_at(&imp::hkcu(), imp::CLASSES, &exe)
    }
    #[cfg(not(windows))]
    {
        ContextMenuStatus { supported: false, enabled: false, complete: false, command: None, up_to_date: false, exe_path: exe.display().to_string() }
    }
}

/// 开启 / 关闭右键菜单；`label` 为空时使用默认中文文案。
pub fn set_context_menu_enabled(enabled: bool, label: Option<&str>) -> Result<ContextMenuStatus, String> {
    #[cfg(windows)]
    {
        let exe = current_exe()?;
        let root = imp::hkcu();
        if enabled {
            let label = label.map(str::trim).filter(|l| !l.is_empty()).unwrap_or(DEFAULT_LABEL);
            imp::install_at(&root, imp::CLASSES, &exe, label)?;
        } else {
            imp::uninstall_at(&root, imp::CLASSES)?;
        }
        imp::notify_shell();
        Ok(is_context_menu_enabled())
    }
    #[cfg(not(windows))]
    {
        let _ = (enabled, label);
        Err("右键菜单仅支持 Windows".into())
    }
}

/// 从已注册的命令行里取出程序路径（第一个引号内的内容）。
pub fn exe_from_command(cmd: &str) -> Option<String> {
    let rest = cmd.trim().strip_prefix('"')?;
    rest.split('"').next().map(str::to_string)
}

/// 启动时调用：右键菜单已开启时，补齐新版本新增的注册项（文件夹空白处），
/// 并在注册的程序已不存在（便携版被移动 / 删除了旧目录）时改为指向当前程序。
pub fn refresh_registration(label: Option<&str>) {
    #[cfg(windows)]
    {
        if let Ok(exe) = current_exe() {
            if let Ok(true) = imp::refresh_at(&imp::hkcu(), imp::CLASSES, &exe, label) {
                imp::notify_shell();
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = label;
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::imp::*;
    use super::*;

    #[test]
    fn install_status_uninstall_roundtrip_in_isolated_hive() {
        let root = hkcu();
        let base = format!(r"Software\DeepUnpackTest\{}", std::process::id());
        let exe = Path::new(r"C:\Apps\DeepUnpack\deep-unpack.exe");
        let s0 = status_at(&root, &base, exe);
        assert!(!s0.enabled);

        install_at(&root, &base, exe, DEFAULT_LABEL).unwrap();
        let s1 = status_at(&root, &base, exe);
        assert!(s1.enabled && s1.complete && s1.up_to_date, "{s1:?}");
        assert_eq!(s1.command.as_deref(), Some(r#""C:\Apps\DeepUnpack\deep-unpack.exe" "%1""#));
        // 文件夹空白处用 %V
        let bg: String = root
            .open_subkey(format!(r"{base}\Directory\Background\shell\{MENU_KEY}\command"))
            .unwrap()
            .get_value("")
            .unwrap();
        assert_eq!(bg, r#""C:\Apps\DeepUnpack\deep-unpack.exe" "%V""#);
        // 程序挪了位置 → 仍然 enabled，但不是最新
        let moved = Path::new(r"D:\Portable\deep-unpack.exe");
        let s2 = status_at(&root, &base, moved);
        assert!(s2.enabled && !s2.up_to_date);

        assert_eq!(exe_from_command(s1.command.as_deref().unwrap()).as_deref(), Some(r"C:\Apps\DeepUnpack\deep-unpack.exe"));

        uninstall_at(&root, &base).unwrap();
        assert!(!status_at(&root, &base, exe).enabled);
        let _ = root.delete_subkey_all(format!(r"Software\DeepUnpackTest\{}", std::process::id()));
    }

    #[test]
    fn upgrade_from_two_entry_layout_adds_background_entry() {
        let root = hkcu();
        let base = format!(r"Software\DeepUnpackTest\up{}", std::process::id());
        let exe = std::env::current_exe().unwrap();
        // 模拟 v0.2.0：只有文件与文件夹两处
        for t in [r"*\shell", r"Directory\shell"] {
            let (k, _) = root.create_subkey(format!(r"{base}\{t}\{MENU_KEY}")).unwrap();
            k.set_value("", &"Unpack with DeepUnpack".to_string()).unwrap();
            let (c, _) = k.create_subkey("command").unwrap();
            c.set_value("", &command_line(&exe)).unwrap();
        }
        let before = status_at(&root, &base, &exe);
        assert!(before.enabled && !before.complete && !before.up_to_date);
        assert!(refresh_at(&root, &base, &exe, None).unwrap());
        let after = status_at(&root, &base, &exe);
        assert!(after.complete && after.up_to_date, "{after:?}");
        // 沿用原来的菜单文案；再次刷新不会改动
        let label: String = root.open_subkey(format!(r"{base}\Directory\Background\shell\{MENU_KEY}")).unwrap().get_value("").unwrap();
        assert_eq!(label, "Unpack with DeepUnpack");
        assert!(!refresh_at(&root, &base, &exe, None).unwrap());
        // 未开启时不会擅自注册
        let base2 = format!(r"Software\DeepUnpackTest\off{}", std::process::id());
        assert!(!refresh_at(&root, &base2, &exe, None).unwrap());
        assert!(!status_at(&root, &base2, &exe).enabled);
        let _ = root.delete_subkey_all(&base);
    }
}

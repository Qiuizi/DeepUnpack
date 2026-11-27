//! Windows 资源管理器右键菜单「用 DeepUnpack 解到底」。
//!
//! 只写当前用户的注册表 `HKCU\Software\Classes`，不需要管理员权限：
//! - `*\shell\DeepUnpack`：所有文件
//! - `Directory\shell\DeepUnpack`：文件夹（会扫描其中全部压缩包）
//!
//! 菜单命令为 `"<deep-unpack.exe>" "%1"`；多选时资源管理器会为每个文件各启动一次，
//! 由单实例插件把路径转交给已运行的窗口统一入队。

use serde::Serialize;
use std::path::Path;

pub const MENU_KEY: &str = "DeepUnpack";
pub const DEFAULT_LABEL: &str = "用 DeepUnpack 解到底";

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ContextMenuStatus {
    /// 当前平台是否支持（仅 Windows）
    pub supported: bool,
    /// 文件与文件夹两处菜单是否都已注册
    pub enabled: bool,
    /// 已注册的命令行（用于展示 / 排查）
    pub command: Option<String>,
    /// 已注册的命令是否指向当前运行的程序（便携版挪动位置后会变成 false）
    pub up_to_date: bool,
    pub exe_path: String,
}

pub fn command_line(exe: &Path) -> String {
    format!("\"{}\" \"%1\"", exe.display())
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
    const TARGETS: [&str; 2] = [r"*\shell", r"Directory\shell"];

    fn key_path(classes: &str, target: &str) -> String {
        format!(r"{classes}\{target}\{MENU_KEY}")
    }

    pub fn install_at(root: &RegKey, classes: &str, exe: &Path, label: &str) -> Result<(), String> {
        let cmd = command_line(exe);
        let icon = format!("\"{}\",0", exe.display());
        for t in TARGETS {
            let (k, _) = root.create_subkey(key_path(classes, t)).map_err(|e| format!("写入注册表失败：{e}"))?;
            k.set_value("", &label.to_string()).map_err(|e| e.to_string())?;
            k.set_value("Icon", &icon).map_err(|e| e.to_string())?;
            // 允许一次多选超过 15 个文件时依然显示菜单
            k.set_value("MultiSelectModel", &"Player".to_string()).map_err(|e| e.to_string())?;
            let (c, _) = k.create_subkey("command").map_err(|e| e.to_string())?;
            c.set_value("", &cmd).map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn uninstall_at(root: &RegKey, classes: &str) -> Result<(), String> {
        for t in TARGETS {
            let p = key_path(classes, t);
            if root.open_subkey_with_flags(&p, KEY_READ).is_ok() {
                root.delete_subkey_all(&p).map_err(|e| format!("删除注册表项失败：{e}"))?;
            }
        }
        Ok(())
    }

    pub fn status_at(root: &RegKey, classes: &str, exe: &Path) -> ContextMenuStatus {
        let mut cmds = Vec::new();
        for t in TARGETS {
            let c: Option<String> = root
                .open_subkey_with_flags(format!(r"{}\command", key_path(classes, t)), KEY_READ)
                .ok()
                .and_then(|k| k.get_value("").ok());
            cmds.push(c);
        }
        let enabled = cmds.iter().all(|c| c.is_some());
        let expected = command_line(exe);
        let up_to_date = enabled && cmds.iter().all(|c| c.as_deref().map(|s| s.eq_ignore_ascii_case(&expected)).unwrap_or(false));
        ContextMenuStatus {
            supported: true,
            enabled,
            command: cmds.into_iter().flatten().next(),
            up_to_date,
            exe_path: exe.display().to_string(),
        }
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
        ContextMenuStatus { supported: false, enabled: false, command: None, up_to_date: false, exe_path: exe.display().to_string() }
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

/// 启动时调用：菜单已开启、但注册的程序已不存在（便携版被移动 / 删除了旧目录）时，
/// 静默改为指向当前程序。注册的程序仍然存在时不动它，避免安装版与便携版来回抢占。
pub fn refresh_if_stale(label: Option<&str>) {
    let s = is_context_menu_enabled();
    if !(s.supported && s.enabled && !s.up_to_date) {
        return;
    }
    let registered_exists = s.command.as_deref().and_then(exe_from_command).map(|p| Path::new(&p).is_file()).unwrap_or(false);
    if !registered_exists {
        let _ = set_context_menu_enabled(true, label);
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
        assert!(s1.enabled && s1.up_to_date, "{s1:?}");
        assert_eq!(s1.command.as_deref(), Some(r#""C:\Apps\DeepUnpack\deep-unpack.exe" "%1""#));
        // 程序挪了位置 → 仍然 enabled，但不是最新
        let moved = Path::new(r"D:\Portable\deep-unpack.exe");
        let s2 = status_at(&root, &base, moved);
        assert!(s2.enabled && !s2.up_to_date);

        assert_eq!(exe_from_command(s1.command.as_deref().unwrap()).as_deref(), Some(r"C:\Apps\DeepUnpack\deep-unpack.exe"));

        uninstall_at(&root, &base).unwrap();
        assert!(!status_at(&root, &base, exe).enabled);
        let _ = root.delete_subkey_all(r"Software\DeepUnpackTest");
    }
}

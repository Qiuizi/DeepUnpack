//! 撤销日志：每次批量重命名 / 批量移动都记录 {from → to}，可一键撤销上一次操作。

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MoveOp {
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JournalEntry {
    pub id: i64,
    /// rename | move | organize
    pub kind: String,
    pub label: String,
    pub ops: Vec<MoveOp>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Journal {
    pub entries: Vec<JournalEntry>,
}

const MAX_ENTRIES: usize = 30;

impl Journal {
    pub fn load(path: &Path) -> Self {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, path: &Path) -> Result<(), String> {
        if let Some(d) = path.parent() {
            std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
        }
        std::fs::write(path, serde_json::to_string_pretty(self).unwrap()).map_err(|e| e.to_string())
    }
}

pub fn push(path: &Path, kind: &str, label: String, ops: Vec<MoveOp>) -> Result<(), String> {
    if ops.is_empty() {
        return Ok(());
    }
    let mut j = Journal::load(path);
    j.entries.push(JournalEntry { id: crate::passwords::now_ms(), kind: kind.into(), label, ops });
    if j.entries.len() > MAX_ENTRIES {
        let drop = j.entries.len() - MAX_ENTRIES;
        j.entries.drain(0..drop);
    }
    j.save(path)
}

pub fn last(path: &Path) -> Option<JournalEntry> {
    Journal::load(path).entries.last().cloned()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoResult {
    pub restored: usize,
    pub failed: Vec<String>,
    pub label: String,
}

fn tmp_name(p: &Path, i: usize) -> PathBuf {
    let dir = p.parent().unwrap_or(Path::new("."));
    dir.join(format!(".du_tmp_{}_{}_{}", std::process::id(), crate::passwords::now_ms(), i))
}

/// 两阶段执行一组移动：先全部挪到临时名，再挪到目标名，避免循环冲突。失败时尽力回滚。
pub fn apply_two_phase(ops: &[MoveOp]) -> Result<(), String> {
    let mut staged: Vec<(PathBuf, PathBuf, PathBuf)> = Vec::new(); // (from, tmp, to)
    for (i, op) in ops.iter().enumerate() {
        let from = PathBuf::from(&op.from);
        let to = PathBuf::from(&op.to);
        // 临时文件放在目标所在目录（同盘符，rename 原子）
        let tmp = tmp_name(&to, i);
        if let Some(d) = to.parent() {
            let _ = std::fs::create_dir_all(d);
        }
        if let Err(e) = move_path(&from, &tmp) {
            for (f, t, _) in staged.iter().rev() {
                let _ = move_path(t, f);
            }
            return Err(format!("{}：{e}", op.from));
        }
        staged.push((from, tmp, to));
    }
    let mut done: Vec<usize> = Vec::new();
    for (i, (_, tmp, to)) in staged.iter().enumerate() {
        if to.exists() {
            // 回滚
            for &j in done.iter().rev() {
                let _ = move_path(&staged[j].2, &staged[j].1);
            }
            for (f, t, _) in staged.iter().rev() {
                let _ = move_path(t, f);
            }
            return Err(format!("目标已存在：{}", to.display()));
        }
        if let Err(e) = move_path(tmp, to) {
            for &j in done.iter().rev() {
                let _ = move_path(&staged[j].2, &staged[j].1);
            }
            for (f, t, _) in staged.iter().rev() {
                let _ = move_path(t, f);
            }
            return Err(format!("{}：{e}", to.display()));
        }
        done.push(i);
    }
    Ok(())
}

fn depth_of(p: &str) -> usize {
    Path::new(p).components().count()
}

/// 按源路径深度从深到浅排序（同深度保持原顺序）：先改文件夹里的文件，再改文件夹本身。
pub fn order_deepest_first(mut ops: Vec<MoveOp>) -> Vec<MoveOp> {
    ops.sort_by_key(|o| std::cmp::Reverse(depth_of(&o.from)));
    ops
}

/// 按深度分层执行（`ops` 需已按深→浅排好）：每一层内部两阶段执行；
/// 某层失败时把已完成的层按相反顺序撤回。
pub fn apply_layered(ops: &[MoveOp]) -> Result<(), String> {
    let mut done: Vec<&[MoveOp]> = Vec::new();
    let mut i = 0;
    while i < ops.len() {
        let d = depth_of(&ops[i].from);
        let mut j = i;
        while j < ops.len() && depth_of(&ops[j].from) == d {
            j += 1;
        }
        let layer = &ops[i..j];
        if let Err(e) = apply_two_phase(layer) {
            for l in done.iter().rev() {
                let back: Vec<MoveOp> = l.iter().map(|o| MoveOp { from: o.to.clone(), to: o.from.clone() }).collect();
                let _ = apply_two_phase(&back);
            }
            return Err(e);
        }
        done.push(layer);
        i = j;
    }
    Ok(())
}

/// rename，跨盘失败时退回到 复制 + 删除。
pub fn move_path(from: &Path, to: &Path) -> std::io::Result<()> {
    match std::fs::rename(from, to) {
        Ok(()) => Ok(()),
        Err(e) => {
            if from.is_file() {
                std::fs::copy(from, to)?;
                std::fs::remove_file(from)?;
                Ok(())
            } else {
                Err(e)
            }
        }
    }
}

/// 撤销最近一次操作。
///
/// 按与执行时相反的顺序分层恢复：先把外层文件夹改回原名，再恢复其中的文件
/// （执行时记录的文件路径是基于文件夹原名的）。
pub fn undo_last(path: &Path) -> Result<UndoResult, String> {
    let mut j = Journal::load(path);
    let entry = j.entries.pop().ok_or_else(|| "没有可撤销的操作".to_string())?;
    let mut failed = Vec::new();
    let mut restored = 0;
    // 反向操作，按“执行后路径”的深度从浅到深分层
    let mut reverse: Vec<MoveOp> = entry.ops.iter().rev().map(|op| MoveOp { from: op.to.clone(), to: op.from.clone() }).collect();
    reverse.sort_by_key(|o| depth_of(&o.from));
    let mut i = 0;
    while i < reverse.len() {
        let d = depth_of(&reverse[i].from);
        let mut k = i;
        while k < reverse.len() && depth_of(&reverse[k].from) == d {
            k += 1;
        }
        let mut layer: Vec<MoveOp> = Vec::new();
        for op in &reverse[i..k] {
            if !Path::new(&op.from).exists() {
                failed.push(format!("找不到 {}", op.from));
            } else {
                layer.push(op.clone());
            }
        }
        // 若原位置已被其他文件占用，跳过该项
        let busy: Vec<String> = layer
            .iter()
            .filter(|op| Path::new(&op.to).exists() && !layer.iter().any(|o| o.from.eq_ignore_ascii_case(&op.to)))
            .map(|op| op.to.clone())
            .collect();
        layer.retain(|op| !busy.contains(&op.to));
        failed.extend(busy.into_iter().map(|b| format!("原位置已被占用：{b}")));
        match apply_two_phase(&layer) {
            Ok(()) => restored += layer.len(),
            Err(e) => failed.push(e),
        }
        i = k;
    }
    j.save(path)?;
    Ok(UndoResult { restored, failed, label: entry.label })
}

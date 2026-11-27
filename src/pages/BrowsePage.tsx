import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  ArrowDownAZ,
  ArrowUpAZ,
  Copy,
  FolderInput,
  FolderOpen,
  FolderTree,
  LayoutGrid,
  List,
  Pencil,
  RefreshCw,
  Search,
  TextCursorInput,
  Trash2,
  X,
} from "lucide-react";
import { api, errText } from "../lib/api";
import { cx, formatBytes, formatTime, naturalCompare } from "../lib/format";
import type { FileEntry, FileKind } from "../lib/types";
import { Button, Checkbox, Dialog, EmptyState, Input, Segmented, Toggle, useToast } from "../components/ui";
import { KIND_ICON, Thumb } from "../components/Thumb";
import { PreviewModal, RenameInline } from "../components/PreviewModal";

type Cat = "all" | FileKind;
const CATS: { id: Cat; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "image", label: "图片" },
  { id: "video", label: "视频" },
  { id: "audio", label: "音频" },
  { id: "document", label: "文档" },
  { id: "archive", label: "压缩包" },
  { id: "other", label: "其他" },
];
type SortKey = "name" | "size" | "modified";
const PAGE = 400;

export default function BrowsePage({
  roots,
  setRoots,
  onSendToRename,
  active,
  dragging,
}: {
  roots: string[];
  setRoots: (r: string[]) => void;
  onSendToRename: (paths: string[]) => void;
  active: boolean;
  dragging: boolean;
}) {
  const toast = useToast();
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const [recursive, setRecursive] = useState(true);
  const [cat, setCat] = useState<Cat>("all");
  const [q, setQ] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [asc, setAsc] = useState(true);
  const [view, setView] = useState<"grid" | "list">("grid");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [confirmDel, setConfirmDel] = useState(false);
  const [permanent, setPermanent] = useState(false);
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    if (!roots.length) {
      setFiles([]);
      return;
    }
    const seq = ++loadSeq.current;
    setLoading(true);
    try {
      const results = await Promise.all(
        roots.map((r) =>
          api.scanDir(r, recursive).catch(async (e) => {
            // 拖进来的是文件：扫描它所在目录
            const parent = r.replace(/[\\/][^\\/]+$/, "");
            if (parent && parent !== r) return api.scanDir(parent, false);
            throw e;
          }),
        ),
      );
      if (seq !== loadSeq.current) return;
      const seen = new Set<string>();
      const merged: FileEntry[] = [];
      for (const res of results)
        for (const f of res.files) {
          const k = f.path.toLowerCase();
          if (!seen.has(k)) {
            seen.add(k);
            merged.push(f);
          }
        }
      setFiles(merged);
      setTruncated(results.some((r) => r.truncated));
      setSelected((s) => new Set([...s].filter((p) => seen.has(p.toLowerCase()))));
    } catch (e) {
      toast({ kind: "error", text: errText(e) });
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [roots, recursive, toast]);

  useEffect(() => {
    load();
    setLimit(PAGE);
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: files.length };
    for (const f of files) c[f.kind] = (c[f.kind] ?? 0) + 1;
    return c;
  }, [files]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const xs = files.filter((f) => (cat === "all" || f.kind === cat) && (!needle || f.name.toLowerCase().includes(needle) || f.relDir.toLowerCase().includes(needle)));
    const dir = asc ? 1 : -1;
    xs.sort((a, b) => {
      if (sortKey === "size") return (a.size - b.size) * dir;
      if (sortKey === "modified") return (a.modified - b.modified) * dir;
      return naturalCompare(a.relDir + "/" + a.name, b.relDir + "/" + b.name) * dir;
    });
    return xs;
  }, [files, cat, q, sortKey, asc]);

  const selectedList = useMemo(() => shown.filter((f) => selected.has(f.path)), [shown, selected]);
  const selCount = selected.size;
  const allShownSelected = shown.length > 0 && shown.every((f) => selected.has(f.path));

  const toggle = (i: number, shift: boolean) => {
    const f = shown[i];
    setSelected((s) => {
      const n = new Set(s);
      if (shift && anchor !== null) {
        const [a, b] = anchor < i ? [anchor, i] : [i, anchor];
        const target = !s.has(f.path) || s.has(shown[anchor]?.path);
        for (let k = a; k <= b; k++) target ? n.add(shown[k].path) : n.delete(shown[k].path);
      } else if (n.has(f.path)) n.delete(f.path);
      else n.add(f.path);
      return n;
    });
    setAnchor(i);
  };
  const selectAll = () => setSelected((s) => new Set([...s, ...shown.map((f) => f.path)]));
  const invert = () => setSelected((s) => new Set(shown.filter((f) => !s.has(f.path)).map((f) => f.path)));
  const clearSel = () => setSelected(new Set());

  useEffect(() => {
    if (!active || preview !== null) return;
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        selectAll();
      } else if (e.key === "Escape") clearSel();
      else if (e.key === "Delete" && selected.size) setConfirmDel(true);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const applyRename = (oldPath: string, newPath: string, newName: string) => {
    setFiles((xs) => xs.map((f) => (f.path === oldPath ? { ...f, path: newPath, name: newName, ext: newName.includes(".") ? newName.split(".").pop()!.toLowerCase() : "" } : f)));
    setSelected((s) => {
      if (!s.has(oldPath)) return s;
      const n = new Set(s);
      n.delete(oldPath);
      n.add(newPath);
      return n;
    });
  };

  const undoToast = (text: string) =>
    toast({
      kind: "success",
      text,
      action: {
        label: "撤销",
        run: async () => {
          try {
            const r = await api.undoLast();
            toast({ kind: "success", text: `已撤销：${r.label}` });
            load();
          } catch (e) {
            toast({ kind: "error", text: errText(e) });
          }
        },
      },
    });

  const paths = () => selectedList.map((f) => f.path);

  const doMove = async () => {
    const dest = await openDialog({ directory: true, multiple: false, title: `把 ${selCount} 个文件移动到…`, defaultPath: roots[0] });
    if (typeof dest !== "string") return;
    const r = await api.moveFiles(paths(), dest);
    if (r.failed.length) toast({ kind: "error", text: `${r.failed.length} 个移动失败：${r.failed[0].reason}` });
    undoToast(`已移动 ${r.ok.length} 个文件`);
    clearSel();
    load();
  };

  const doOrganize = async () => {
    const base = await openDialog({ directory: true, multiple: false, title: "归类到哪个目录？将在其中创建 图片/视频/音频/文档… 子文件夹", defaultPath: roots[0] });
    if (typeof base !== "string") return;
    const r = await api.organizeByType(paths(), base);
    if (r.failed.length) toast({ kind: "error", text: `${r.failed.length} 个归类失败：${r.failed[0].reason}` });
    undoToast(`已按类型归类 ${r.ok.length} 个文件`);
    clearSel();
    if (!roots.some((x) => base.toLowerCase().startsWith(x.toLowerCase()))) setRoots([...roots, base]);
    else load();
  };

  const doDelete = async () => {
    setConfirmDel(false);
    const r = await api.deleteFiles(paths(), permanent);
    if (r.failed.length) toast({ kind: "error", text: `${r.failed.length} 个删除失败：${r.failed[0].reason}` });
    toast({ kind: "success", text: r.toTrash ? `已将 ${r.deleted.length} 个文件移入回收站` : `已永久删除 ${r.deleted.length} 个文件` });
    clearSel();
    setPermanent(false);
    load();
  };

  const pickRoot = async () => {
    const p = await openDialog({ directory: true, multiple: true, title: "选择要浏览的目录" });
    if (p) setRoots(Array.isArray(p) ? p : [p]);
  };

  if (!roots.length) {
    return (
      <div className={cx("h-full transition", dragging && "bg-zinc-100")}>
        <EmptyState icon={<FolderOpen size={22} />} title="选择一个目录开始筛选与预览" desc="也可以把文件夹拖进来，或在「一键解到底」完成后点「查看结果」直接跳过来。">
          <Button variant="primary" onClick={pickRoot}>
            <FolderOpen size={14} /> 选择目录
          </Button>
        </EmptyState>
      </div>
    );
  }

  const visible = shown.slice(0, limit);

  return (
    <div className={cx("flex h-full flex-col", dragging && "bg-zinc-100")}>
      {/* 工具栏 */}
      <div className="flex shrink-0 flex-col gap-3 border-b border-zinc-200/80 bg-white px-5 py-3">
        <div className="flex items-center gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
            {roots.map((r) => (
              <span key={r} className="inline-flex max-w-[360px] min-w-0 items-center gap-1 rounded-lg bg-zinc-100 py-1 pr-1 pl-2.5 text-xs text-zinc-700" title={r}>
                <FolderOpen size={12} className="shrink-0 text-zinc-400" />
                <span className="truncate">{r}</span>
                <button className="rounded p-0.5 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700" onClick={() => setRoots(roots.filter((x) => x !== r))}>
                  <X size={12} />
                </button>
              </span>
            ))}
            <Button size="sm" variant="ghost" onClick={pickRoot}>
              更换目录
            </Button>
          </div>
          <Toggle checked={recursive} onChange={setRecursive} label="包含子文件夹" />
          <Button size="sm" variant="ghost" onClick={load} title="刷新">
            <RefreshCw size={14} className={cx(loading && "animate-spin")} />
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {CATS.map((c) => {
              const n = counts[c.id] ?? 0;
              if (c.id !== "all" && !n && cat !== c.id) return null;
              return (
                <button
                  key={c.id}
                  onClick={() => {
                    setCat(c.id);
                    setLimit(PAGE);
                  }}
                  className={cx(
                    "flex h-7 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition",
                    cat === c.id ? "bg-zinc-900 text-white" : "text-zinc-600 hover:bg-zinc-100",
                  )}
                >
                  {c.label}
                  <span className={cx("text-xs", cat === c.id ? "text-white/60" : "text-zinc-400")}>{n}</span>
                </button>
              );
            })}
          </div>
          <div className="relative ml-auto w-56">
            <Search size={14} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-zinc-400" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索文件名" className="pl-8" />
          </div>
          <Segmented<SortKey>
            size="sm"
            value={sortKey}
            onChange={setSortKey}
            options={[
              { value: "name", label: "名称" },
              { value: "size", label: "大小" },
              { value: "modified", label: "时间" },
            ]}
          />
          <Button size="sm" variant="ghost" onClick={() => setAsc(!asc)} title={asc ? "升序" : "降序"}>
            {asc ? <ArrowDownAZ size={15} /> : <ArrowUpAZ size={15} />}
          </Button>
          <Segmented<"grid" | "list">
            size="sm"
            value={view}
            onChange={setView}
            options={[
              { value: "grid", label: <LayoutGrid size={14} />, title: "网格" },
              { value: "list", label: <List size={14} />, title: "列表" },
            ]}
          />
        </div>
      </div>

      {/* 选择条 */}
      <div className="flex h-9 shrink-0 items-center gap-3 border-b border-zinc-100 bg-zinc-50/60 px-5 text-xs text-zinc-500">
        <Checkbox checked={allShownSelected} indeterminate={!allShownSelected && selectedList.length > 0} onChange={(v) => (v ? selectAll() : clearSel())} />
        <span>
          {shown.length} 个文件 · {formatBytes(shown.reduce((s, f) => s + f.size, 0))}
          {truncated && <span className="text-amber-600"> · 文件过多，仅显示前 50000 个</span>}
        </span>
        <button className="hover:text-zinc-900" onClick={selectAll}>
          全选
        </button>
        <button className="hover:text-zinc-900" onClick={invert}>
          反选
        </button>
        <span className="text-zinc-400">Shift 连选 · Ctrl+A 全选 · 双击预览</span>
      </div>

      {/* 内容 */}
      <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
        {!loading && shown.length === 0 && <EmptyState icon={<Search size={22} />} title="没有匹配的文件" />}
        {view === "grid" ? (
          <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))" }}>
            {visible.map((f, i) => {
              const sel = selected.has(f.path);
              return (
                <div
                  key={f.path}
                  onClick={(e) => (e.shiftKey || e.ctrlKey || selCount > 0 ? toggle(i, e.shiftKey) : setPreview(i))}
                  onDoubleClick={() => setPreview(i)}
                  className={cx(
                    "group relative cursor-pointer overflow-hidden rounded-xl border bg-white transition",
                    sel ? "border-zinc-900 ring-2 ring-zinc-900/10" : "border-zinc-200 hover:border-zinc-300 hover:shadow-sm",
                  )}
                >
                  <div className="aspect-[4/3]">
                    <Thumb file={f} />
                  </div>
                  <Checkbox
                    checked={sel}
                    onChange={(_, e) => toggle(i, e.shiftKey)}
                    className={cx("absolute top-2 left-2 shadow-sm", !sel && selCount === 0 && "opacity-0 group-hover:opacity-100")}
                  />
                  <div className="px-2.5 py-2">
                    {renaming === f.path ? (
                      <RenameInline file={f} onCancel={() => setRenaming(null)} onDone={(p, n) => (applyRename(f.path, p, n), setRenaming(null))} />
                    ) : (
                      <div className="flex items-center gap-1">
                        <div className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-zinc-800" title={f.name}>
                          {f.name}
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setRenaming(f.path);
                          }}
                          className="rounded p-0.5 text-zinc-400 opacity-0 group-hover:opacity-100 hover:bg-zinc-100 hover:text-zinc-800"
                          title="改名"
                        >
                          <Pencil size={12} />
                        </button>
                      </div>
                    )}
                    <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                      {formatBytes(f.size)}
                      {f.relDir && ` · ${f.relDir}`}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
            {visible.map((f, i) => {
              const sel = selected.has(f.path);
              const Icon = KIND_ICON[f.kind];
              return (
                <div
                  key={f.path}
                  onClick={(e) => (e.shiftKey || e.ctrlKey ? toggle(i, e.shiftKey) : setPreview(i))}
                  className={cx("group flex h-11 cursor-pointer items-center gap-3 border-b border-zinc-100 px-3 last:border-0", sel ? "bg-zinc-100" : "hover:bg-zinc-50")}
                >
                  <Checkbox checked={sel} onChange={(_, e) => toggle(i, e.shiftKey)} />
                  <div className="h-8 w-8 shrink-0 overflow-hidden rounded-md">
                    {f.kind === "image" || f.kind === "video" ? <Thumb file={f} size="sm" /> : <div className="flex h-full w-full items-center justify-center bg-zinc-100 text-zinc-400"><Icon size={15} /></div>}
                  </div>
                  <div className="min-w-0 flex-1">
                    {renaming === f.path ? (
                      <RenameInline file={f} className="max-w-md" onCancel={() => setRenaming(null)} onDone={(p, n) => (applyRename(f.path, p, n), setRenaming(null))} />
                    ) : (
                      <div className="truncate text-[13px] text-zinc-800">{f.name}</div>
                    )}
                  </div>
                  <div className="w-48 truncate text-xs text-zinc-400" title={f.relDir}>
                    {f.relDir}
                  </div>
                  <div className="w-20 text-right text-xs text-zinc-500 tabular-nums">{formatBytes(f.size)}</div>
                  <div className="w-32 text-right text-xs text-zinc-400 tabular-nums">{formatTime(f.modified)}</div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setRenaming(f.path);
                    }}
                    className="rounded p-1 text-zinc-400 opacity-0 group-hover:opacity-100 hover:bg-zinc-200 hover:text-zinc-800"
                    title="改名"
                  >
                    <Pencil size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {shown.length > limit && (
          <div className="mt-4 flex justify-center">
            <Button onClick={() => setLimit(limit + PAGE * 2)}>再显示 {Math.min(PAGE * 2, shown.length - limit)} 个（共 {shown.length}）</Button>
          </div>
        )}
        <div className="h-20" />
      </div>

      {/* 批量操作栏 */}
      {selCount > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-30 flex justify-center">
          <div className="du-fade-in pointer-events-auto flex items-center gap-1 rounded-2xl bg-zinc-900 py-1.5 pr-1.5 pl-4 text-[13px] text-white shadow-2xl">
            <span className="mr-2 font-medium">已选 {selCount} 项</span>
            {[
              { icon: TextCursorInput, label: "送去批量重命名", run: () => onSendToRename(selectedList.map((f) => f.path)) },
              { icon: FolderInput, label: "移动到…", run: doMove },
              { icon: FolderTree, label: "按类型归类", run: doOrganize },
              {
                icon: Copy,
                label: "复制路径",
                run: () => {
                  navigator.clipboard.writeText(selectedList.map((f) => f.path).join("\r\n"));
                  toast({ kind: "success", text: `已复制 ${selectedList.length} 个路径` });
                },
              },
            ].map((a) => (
              <button key={a.label} onClick={a.run} className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-white/85 hover:bg-white/10 hover:text-white">
                <a.icon size={14} /> {a.label}
              </button>
            ))}
            <button onClick={() => setConfirmDel(true)} className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-red-300 hover:bg-red-500/20 hover:text-red-200">
              <Trash2 size={14} /> 删除
            </button>
            <div className="mx-1 h-5 w-px bg-white/15" />
            <button onClick={clearSel} className="flex h-8 w-8 items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white" title="取消选择（Esc）">
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      <Dialog
        open={confirmDel}
        onClose={() => setConfirmDel(false)}
        title={`删除 ${selCount} 个文件？`}
        width={440}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDel(false)}>
              取消
            </Button>
            <Button variant="danger" onClick={doDelete}>
              <Trash2 size={14} /> {permanent ? "永久删除" : "移入回收站"}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-[13px] text-zinc-600">
          <p>默认移入系统回收站，可以随时从回收站恢复。</p>
          <div className="max-h-32 overflow-auto rounded-lg bg-zinc-50 p-2 font-mono text-xs text-zinc-500">
            {selectedList.slice(0, 50).map((f) => (
              <div key={f.path} className="truncate">
                {f.name}
              </div>
            ))}
            {selectedList.length > 50 && <div>… 还有 {selectedList.length - 50} 个</div>}
          </div>
          <label className="flex items-center gap-2 text-red-600">
            <input type="checkbox" checked={permanent} onChange={(e) => setPermanent(e.target.checked)} />
            永久删除（不进回收站，无法恢复）
          </label>
        </div>
      </Dialog>

      {preview !== null && shown[preview] && (
        <PreviewModal files={shown} index={preview} setIndex={setPreview} onClose={() => setPreview(null)} onRenamed={applyRename} />
      )}
    </div>
  );
}

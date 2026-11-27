import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { ArrowDown, ArrowUp, Copy, FolderInput, FolderOpen, FolderTree, LayoutGrid, List, Pencil, RefreshCw, Search, TextCursorInput, Trash2, X } from "lucide-react";
import { api, errText } from "../lib/api";
import { cx, formatBytes, formatTime, naturalCompare } from "../lib/format";
import { isDemo } from "../lib/env";
import { demoBrowseSelected } from "../lib/demo";
import type { FileEntry, FileKind } from "../lib/types";
import { Button, Checkbox, Dialog, EmptyState, Kbd, Segmented, Toggle, useToast } from "../components/ui";
import { KIND_ICON, Thumb } from "../components/Thumb";
import { PreviewModal, RenameInline } from "../components/PreviewModal";
import { t } from "../lib/i18n";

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
const KIND_LABEL: Record<FileKind, string> = { image: "图片", video: "视频", audio: "音频", document: "文档", archive: "压缩包", other: "其他" };
type SortKey = "name" | "size" | "modified";
const PAGE = 400;

export default function BrowsePage({
  roots,
  setRoots,
  onSendToRename,
  onSelectionChange,
  active,
  dragging,
}: {
  roots: string[];
  setRoots: (r: string[]) => void;
  onSendToRename: (paths: string[]) => void;
  onSelectionChange?: (n: number) => void;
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
  const [selected, setSelected] = useState<Set<string>>(() => new Set(isDemo ? demoBrowseSelected : []));
  const [anchor, setAnchor] = useState<number | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [confirmDel, setConfirmDel] = useState(false);
  const [permanent, setPermanent] = useState(false);
  const loadSeq = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);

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

  // 从其它页面（批量重命名 / 解到底）切回来时自动刷新，避免显示已被改名或移走的旧文件
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) load();
    wasActive.current = active;
  }, [active, load]);

  useEffect(() => onSelectionChange?.(selected.size), [selected, onSelectionChange]);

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

  // 快捷键：Space 预览 · Ctrl+A 全选 · Ctrl+F 搜索 · F2 改名 · Delete 删除 · Esc 取消选择
  useEffect(() => {
    if (!active || preview !== null) return;
    const h = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      const focus = anchor ?? (selectedList.length ? shown.indexOf(selectedList[0]) : shown.length ? 0 : null);
      if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        selectAll();
      } else if (e.key === " " && focus !== null && shown[focus]) {
        e.preventDefault();
        setPreview(focus);
      } else if (e.key === "F2" && focus !== null && shown[focus]) {
        e.preventDefault();
        setRenaming(shown[focus].path);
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
        label: t("撤销"),
        run: async () => {
          try {
            const r = await api.undoLast();
            toast({ kind: "success", text: t("已撤销：{0}", r.label) });
            load();
          } catch (e) {
            toast({ kind: "error", text: errText(e) });
          }
        },
      },
    });

  const paths = () => selectedList.map((f) => f.path);

  const doMove = async () => {
    const dest = await openDialog({ directory: true, multiple: false, title: t("把 {0} 个文件移动到…", selCount), defaultPath: roots[0] }).catch(() => null);
    if (typeof dest !== "string") return;
    const r = await api.moveFiles(paths(), dest);
    if (r.failed.length) toast({ kind: "error", text: t("{0} 个移动失败：{1}", r.failed.length, r.failed[0].reason) });
    undoToast(t("已移动 {0} 个文件", r.ok.length));
    clearSel();
    load();
  };

  const doOrganize = async () => {
    const base = await openDialog({ directory: true, multiple: false, title: t("归类到哪个目录？将在其中创建 图片/视频/音频/文档… 子文件夹"), defaultPath: roots[0] }).catch(() => null);
    if (typeof base !== "string") return;
    const r = await api.organizeByType(paths(), base);
    if (r.failed.length) toast({ kind: "error", text: t("{0} 个归类失败：{1}", r.failed.length, r.failed[0].reason) });
    undoToast(t("已按类型归类 {0} 个文件", r.ok.length));
    clearSel();
    if (!roots.some((x) => base.toLowerCase().startsWith(x.toLowerCase()))) setRoots([...roots, base]);
    else load();
  };

  const doDelete = async () => {
    setConfirmDel(false);
    const r = await api.deleteFiles(paths(), permanent);
    if (r.failed.length) toast({ kind: "error", text: t("{0} 个删除失败：{1}", r.failed.length, r.failed[0].reason) });
    toast({ kind: "success", text: r.toTrash ? t("已将 {0} 个文件移入回收站", r.deleted.length) : t("已永久删除 {0} 个文件", r.deleted.length) });
    clearSel();
    setPermanent(false);
    load();
  };

  const pickRoot = async () => {
    const p = await openDialog({ directory: true, multiple: true, title: t("选择要浏览的目录") }).catch(() => null);
    if (p) setRoots(Array.isArray(p) ? p : [p]);
  };

  if (!roots.length) {
    return (
      <div className={cx("du-ease h-full", dragging && "bg-accent-soft")}>
        <EmptyState icon={<FolderOpen size={22} strokeWidth={1.6} />} title={t("选择一个文件夹，开始筛选与预览")} desc={t("也可以把文件夹拖进来，或在「解到底」完成后点「查看结果」直接跳过来。")}>
          <Button variant="primary" onClick={pickRoot}>
            <FolderOpen size={15} strokeWidth={1.75} /> {t("打开文件夹")}
          </Button>
        </EmptyState>
      </div>
    );
  }

  const visible = shown.slice(0, limit);
  const startRename = (e: React.MouseEvent, p: string) => {
    e.stopPropagation();
    setRenaming(p);
  };

  return (
    <div className={cx("du-ease relative flex h-full flex-col", dragging && "bg-accent-soft")}>
      {/* 路径条 */}
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-hairline bg-surface px-5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          {roots.map((r) => (
            <span key={r} className="inline-flex h-7 max-w-[420px] min-w-0 items-center gap-1.5 rounded-full bg-subtle pr-1 pl-2.5 text-[12.5px] text-ink" title={r}>
              <FolderOpen size={13} strokeWidth={1.75} className="shrink-0 text-accent" />
              <span className="truncate">{r}</span>
              <button className="du-ease flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-hover hover:text-ink" onClick={() => setRoots(roots.filter((x) => x !== r))} aria-label={t("移除")}>
                <X size={11} strokeWidth={2} />
              </button>
            </span>
          ))}
          <Button size="sm" variant="ghost" onClick={pickRoot}>
            <FolderOpen size={14} strokeWidth={1.75} /> {t("打开文件夹")}
          </Button>
        </div>
        <Toggle checked={recursive} onChange={setRecursive} label={t("包含子文件夹")} />
        <Button size="icon-sm" variant="ghost" onClick={load} title={t("刷新")}>
          <RefreshCw size={14} strokeWidth={1.75} className={cx(loading && "animate-spin")} />
        </Button>
      </div>

      {/* 44px 工具条 */}
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-hairline bg-surface px-5">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {CATS.map((c) => {
            const n = counts[c.id] ?? 0;
            if (c.id !== "all" && !n && cat !== c.id) return null;
            const on = cat === c.id;
            return (
              <button
                key={c.id}
                onClick={() => {
                  setCat(c.id);
                  setLimit(PAGE);
                }}
                className={cx("du-ease flex h-7 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium", on ? "bg-ink text-canvas" : "text-ink-2 hover:bg-hover hover:text-ink")}
              >
                {t(c.label)}
                <span className={cx("tnum text-[11.5px]", on ? "opacity-60" : "text-ink-3")}>{n}</span>
              </button>
            );
          })}
        </div>
        <div className="relative w-[220px] shrink-0">
          <Search size={14} strokeWidth={1.75} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3" />
          <input
            ref={searchRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && (setQ(""), (e.target as HTMLInputElement).blur())}
            placeholder={t("搜索文件名")}
            className="du-ease h-8 w-full rounded-[8px] border border-transparent bg-subtle pr-14 pl-8 text-[13px] text-ink outline-none placeholder:text-ink-3 focus:border-accent focus:bg-surface focus:ring-3 focus:ring-accent-soft"
          />
          <span className="pointer-events-none absolute top-1/2 right-2 flex -translate-y-1/2 gap-0.5">
            <Kbd>Ctrl</Kbd>
            <Kbd>F</Kbd>
          </span>
        </div>
        <div className="flex shrink-0 items-center">
          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            className="du-ease h-8 cursor-pointer appearance-none rounded-l-[8px] bg-subtle py-0 pr-2 pl-3 text-[12.5px] font-medium text-ink-2 outline-none hover:text-ink"
            title={t("排序方式")}
          >
            <option value="name">{t("按名称")}</option>
            <option value="size">{t("按大小")}</option>
            <option value="modified">{t("按时间")}</option>
          </select>
          <button onClick={() => setAsc(!asc)} title={asc ? t("升序") : t("降序")} className="du-ease flex h-8 w-7 items-center justify-center rounded-r-[8px] border-l border-hairline bg-subtle text-ink-2 hover:text-ink">
            {asc ? <ArrowUp size={13} strokeWidth={2} /> : <ArrowDown size={13} strokeWidth={2} />}
          </button>
        </div>
        <Segmented<"grid" | "list">
          value={view}
          onChange={setView}
          options={[
            { value: "grid", label: <LayoutGrid size={14} strokeWidth={1.75} />, title: t("网格") },
            { value: "list", label: <List size={14} strokeWidth={1.75} />, title: t("列表") },
          ]}
        />
      </div>

      {/* 选择信息 */}
      <div className="tnum flex h-9 shrink-0 items-center gap-3 px-5 text-[12px] text-ink-3">
        <Checkbox checked={allShownSelected} indeterminate={!allShownSelected && selectedList.length > 0} onChange={(v) => (v ? selectAll() : clearSel())} />
        <span className="text-ink-2">
          {t("{0} 个文件 · {1}", shown.length, formatBytes(shown.reduce((s, f) => s + f.size, 0)))}
          {truncated && <span className="text-warn"> {t("· 文件过多，仅显示前 50000 个")}</span>}
        </span>
        <button className="du-ease hover:text-accent" onClick={selectAll}>
          {t("全选")}
        </button>
        <button className="du-ease hover:text-accent" onClick={invert}>
          {t("反选")}
        </button>
        <span className="ml-auto hidden items-center gap-1.5 lg:flex">
          <Kbd>Space</Kbd> {t("预览")} <Kbd>Shift</Kbd> {t("连选")} <Kbd>F2</Kbd> {t("改名")}
        </span>
      </div>

      {/* 内容 */}
      <div className="min-h-0 flex-1 overflow-auto px-5 pt-1">
        {!loading && shown.length === 0 && <EmptyState icon={<Search size={22} strokeWidth={1.6} />} title={t("没有匹配的文件")} />}
        {view === "grid" ? (
          <div className="grid gap-x-4 gap-y-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(164px, 1fr))" }}>
            {visible.map((f, i) => {
              const sel = selected.has(f.path);
              return (
                <div
                  key={f.path}
                  onClick={(e) => (e.shiftKey || e.ctrlKey || e.metaKey || selCount > 0 ? toggle(i, e.shiftKey) : (setAnchor(i), setPreview(i)))}
                  onDoubleClick={() => setPreview(i)}
                  className="group relative cursor-default"
                >
                  <div
                    className={cx(
                      "du-ease relative aspect-[4/3] overflow-hidden rounded-[8px]",
                      sel ? "ring-2 ring-accent ring-offset-2 ring-offset-canvas" : "ring-1 ring-hairline group-hover:ring-strong",
                    )}
                  >
                    <Thumb file={f} />
                    <div className={cx("du-ease absolute inset-0 bg-black/0", !sel && "group-hover:bg-black/[0.04]")} />
                    <Checkbox
                      round
                      checked={sel}
                      onChange={(_, e) => toggle(i, e.shiftKey)}
                      className={cx("absolute top-2 left-2", !sel && selCount === 0 && "opacity-0 group-hover:opacity-100")}
                    />
                  </div>
                  <div className="px-0.5 pt-2">
                    {renaming === f.path ? (
                      <RenameInline file={f} onCancel={() => setRenaming(null)} onDone={(from, p, n) => (applyRename(from, p, n), setRenaming(null))} />
                    ) : (
                      <div className="flex items-center gap-1">
                        <div className={cx("min-w-0 flex-1 truncate text-[12.5px] font-medium", sel ? "text-accent" : "text-ink")} title={f.name}>
                          {f.name}
                        </div>
                        <button onClick={(e) => startRename(e, f.path)} className="du-ease rounded-[5px] p-0.5 text-ink-3 opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-ink" title={t("改名（F2）")}>
                          <Pencil size={12} strokeWidth={1.75} />
                        </button>
                      </div>
                    )}
                    <div className="tnum mt-0.5 truncate text-[11.5px] text-ink-3">
                      {formatBytes(f.size)} · {f.ext ? f.ext.toUpperCase() : t(KIND_LABEL[f.kind])}
                      {f.relDir && ` · ${f.relDir}`}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-hidden rounded-[12px] border border-hairline bg-surface">
            <div className="sticky top-0 z-[1] flex h-8 items-center gap-3 border-b border-hairline bg-surface px-3 text-[11.5px] font-medium text-ink-3">
              <span className="w-4" />
              <span className="w-7" />
              <span className="flex-1">{t("名称")}</span>
              <span className="w-44">{t("位置")}</span>
              <span className="w-20 text-right">{t("大小")}</span>
              <span className="w-14">{t("类型")}</span>
              <span className="w-32 text-right">{t("修改时间")}</span>
              <span className="w-6" />
            </div>
            {visible.map((f, i) => {
              const sel = selected.has(f.path);
              const Icon = KIND_ICON[f.kind];
              return (
                <div
                  key={f.path}
                  onClick={(e) => (e.shiftKey || e.ctrlKey || e.metaKey || selCount > 0 ? toggle(i, e.shiftKey) : (setAnchor(i), setPreview(i)))}
                  className={cx("du-ease group flex h-[38px] cursor-default items-center gap-3 border-b border-hairline px-3 last:border-0", sel ? "bg-accent-soft" : "hover:bg-canvas")}
                >
                  <Checkbox checked={sel} onChange={(_, e) => toggle(i, e.shiftKey)} />
                  <div className="h-7 w-7 shrink-0 overflow-hidden rounded-[6px]">
                    {f.kind === "image" || f.kind === "video" ? (
                      <Thumb file={f} size="sm" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-subtle text-ink-3">
                        <Icon size={14} strokeWidth={1.75} />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    {renaming === f.path ? (
                      <RenameInline file={f} className="max-w-md" onCancel={() => setRenaming(null)} onDone={(from, p, n) => (applyRename(from, p, n), setRenaming(null))} />
                    ) : (
                      <div className="truncate text-[13px] text-ink">{f.name}</div>
                    )}
                  </div>
                  <div className="w-44 truncate text-[12px] text-ink-3" title={f.relDir}>
                    {f.relDir || "—"}
                  </div>
                  <div className="tnum w-20 text-right text-[12px] text-ink-2">{formatBytes(f.size)}</div>
                  <div className="w-14 truncate text-[12px] text-ink-3">{t(KIND_LABEL[f.kind])}</div>
                  <div className="tnum w-32 text-right text-[12px] text-ink-3">{formatTime(f.modified)}</div>
                  <button onClick={(e) => startRename(e, f.path)} className="du-ease w-6 rounded-[5px] p-1 text-ink-3 opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-ink" title={t("改名（F2）")}>
                    <Pencil size={13} strokeWidth={1.75} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {shown.length > limit && (
          <div className="mt-5 flex justify-center">
            <Button onClick={() => setLimit(limit + PAGE * 2)}>
              {t("再显示 {0} 个（共 {1}）", Math.min(PAGE * 2, shown.length - limit), shown.length)}
            </Button>
          </div>
        )}
        <div className="h-24" />
      </div>

      {/* 底部悬浮毛玻璃批量操作栏 */}
      {selCount > 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-5 z-30 flex justify-center px-6">
          <div className="du-glass du-pop du-rise pointer-events-auto flex items-center gap-0.5 rounded-full border border-glass py-1.5 pr-1.5 pl-4 text-[13px]">
            <span className="tnum mr-2 font-semibold whitespace-nowrap text-ink">{t("已选 {0} 项", selCount)}</span>
            <button
              onClick={() => onSendToRename(selectedList.map((f) => f.path))}
              className="du-ease mr-1 flex h-8 items-center gap-1.5 rounded-full bg-accent px-3.5 font-medium whitespace-nowrap text-white hover:bg-accent-hover active:scale-[0.98]"
            >
              <TextCursorInput size={14} strokeWidth={1.9} /> {t("送去重命名")}
            </button>
            {[
              { icon: FolderInput, label: t("移动"), run: doMove },
              { icon: FolderTree, label: t("按类型归类"), run: doOrganize },
              {
                icon: Copy,
                label: t("复制路径"),
                run: () => {
                  navigator.clipboard.writeText(selectedList.map((f) => f.path).join("\r\n"));
                  toast({ kind: "success", text: t("已复制 {0} 个路径", selectedList.length) });
                },
              },
            ].map((a) => (
              <button key={a.label} onClick={a.run} className="du-ease flex h-8 items-center gap-1.5 rounded-full px-3 whitespace-nowrap text-ink-2 hover:bg-hover hover:text-ink">
                <a.icon size={14} strokeWidth={1.75} /> {a.label}
              </button>
            ))}
            <button onClick={() => setConfirmDel(true)} className="du-ease flex h-8 items-center gap-1.5 rounded-full px-3 whitespace-nowrap text-ink-2 hover:bg-danger-soft hover:text-danger">
              <Trash2 size={14} strokeWidth={1.75} /> {t("移至回收站")}
            </button>
            <div className="mx-1 h-5 w-px bg-hairline" />
            <button onClick={clearSel} className="du-ease flex h-8 w-8 items-center justify-center rounded-full text-ink-3 hover:bg-hover hover:text-ink" title={t("取消选择（Esc）")} aria-label={t("取消选择")}>
              <X size={15} strokeWidth={1.75} />
            </button>
          </div>
        </div>
      )}

      <Dialog
        open={confirmDel}
        onClose={() => setConfirmDel(false)}
        title={t("删除 {0} 个文件？", selCount)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDel(false)}>
              {t("取消")}
            </Button>
            <Button variant="danger" onClick={doDelete}>
              <Trash2 size={14} strokeWidth={1.75} /> {permanent ? t("永久删除") : t("移至回收站")}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-[13px] text-ink-2">
          <p>{t("默认移入系统回收站，可以随时从回收站恢复。")}</p>
          <div className="max-h-32 overflow-auto rounded-[8px] bg-canvas p-2.5 font-mono text-[12px] text-ink-2">
            {selectedList.slice(0, 50).map((f) => (
              <div key={f.path} className="truncate">
                {f.name}
              </div>
            ))}
            {selectedList.length > 50 && <div>{t("… 还有 {0} 个", selectedList.length - 50)}</div>}
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-danger">
            <input type="checkbox" className="accent-[var(--danger)]" checked={permanent} onChange={(e) => setPermanent(e.target.checked)} />
            {t("永久删除（不进回收站，无法恢复）")}
          </label>
        </div>
      </Dialog>

      {preview !== null && shown[preview] && (
        <PreviewModal
          files={shown}
          index={preview}
          setIndex={(i) => {
            setPreview(i);
            setAnchor(i);
          }}
          onClose={() => setPreview(null)}
          onRenamed={applyRename}
        />
      )}
    </div>
  );
}

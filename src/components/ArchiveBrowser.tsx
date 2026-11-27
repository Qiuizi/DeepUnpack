import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  Eye,
  File,
  FileArchive,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Folder,
  FolderOpen,
  KeyRound,
  Loader2,
  Lock,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { api, errText } from "../lib/api";
import { cx, formatBytes } from "../lib/format";
import type { ArchiveEntry, ExtractEntriesResult, ExtractOptions, InspectResult } from "../lib/types";
import { Button, Checkbox, Dialog } from "./ui";
import { t } from "../lib/i18n";

const MAX_ROWS = 2000;

const EXT_ICON: [RegExp, typeof File][] = [
  [/\.(jpe?g|png|gif|webp|bmp|heic|avif|svg|tiff?|raw|cr2|nef|arw)$/i, FileImage],
  [/\.(mp4|mkv|mov|avi|wmv|flv|webm|m4v|ts)$/i, FileVideo],
  [/\.(mp3|flac|wav|aac|m4a|ogg|ape|wma)$/i, FileAudio],
  [/\.(zip|7z|rar|tar|gz|tgz|bz2|xz|zst|iso|cab|\d{3})$/i, FileArchive],
  [/\.(txt|md|pdf|docx?|xlsx?|pptx?|csv|json|log|ini|nfo|srt|ass)$/i, FileText],
];
const iconFor = (name: string) => EXT_ICON.find(([re]) => re.test(name))?.[1] ?? File;

const sep = (p: string) => p.replace(/\//g, "\\");
const depthOf = (p: string) => sep(p).split("\\").length - 1;
const leaf = (p: string) => {
  const parts = sep(p).split("\\");
  return parts[parts.length - 1] || p;
};

interface Row {
  entry: ArchiveEntry;
  depth: number;
}

/** 苹果 Sheet 风格「包内预览」：免解压浏览、搜索、多选、只提取选中项。 */
export function ArchiveBrowser({
  source,
  name,
  open,
  onClose,
  options,
  passwords,
  onOpenInBrowser,
}: {
  source: string;
  name: string;
  open: boolean;
  onClose: () => void;
  options: ExtractOptions;
  passwords: string[];
  onOpenInBrowser: (roots: string[]) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [res, setRes] = useState<InspectResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [pwDraft, setPwDraft] = useState("");
  const [extra, setExtra] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<ExtractEntriesResult | null>(null);

  const load = (more: string[] = extra) => {
    setLoading(true);
    setError(null);
    setDone(null);
    api
      .inspectArchive(source, [...more, ...passwords], options)
      .then((r) => {
        setRes(r);
        setSel(new Set());
      })
      .catch((e) => setError(errText(e)))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!open) return;
    setRes(null);
    setQuery("");
    setExtra([]);
    setPwDraft("");
    load([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, source]);

  const entries = res?.entries ?? [];
  const files = useMemo(() => entries.filter((e) => !e.isDir), [entries]);
  const sizeOf = useMemo(() => new Map(files.map((f) => [f.path, f.size])), [files]);

  // 文件夹 → 其下所有文件
  const childrenOf = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const d of entries.filter((e) => e.isDir)) {
      const prefix = sep(d.path).toLowerCase() + "\\";
      m.set(
        d.path,
        files.filter((f) => sep(f.path).toLowerCase().startsWith(prefix)).map((f) => f.path),
      );
    }
    return m;
  }, [entries, files]);

  const q = query.trim().toLowerCase();
  const rows: Row[] = useMemo(() => {
    const list = q ? files.filter((f) => f.path.toLowerCase().includes(q)) : entries;
    return [...list]
      .sort((a, b) => sep(a.path).localeCompare(sep(b.path), "zh-CN", { numeric: true }))
      .map((e) => ({ entry: e, depth: q ? 0 : depthOf(e.path) }));
  }, [entries, files, q]);
  const visibleFiles = useMemo(() => rows.filter((r) => !r.entry.isDir).map((r) => r.entry.path), [rows]);

  const selSize = useMemo(() => [...sel].reduce((s, p) => s + (sizeOf.get(p) ?? 0), 0), [sel, sizeOf]);
  const allVisibleOn = visibleFiles.length > 0 && visibleFiles.every((p) => sel.has(p));
  const someVisibleOn = visibleFiles.some((p) => sel.has(p));

  const toggle = (paths: string[], on: boolean) =>
    setSel((s) => {
      const n = new Set(s);
      for (const p of paths) on ? n.add(p) : n.delete(p);
      return n;
    });

  const needPw = res?.passwordStatus === "missing";
  const addPw = () => {
    const p = pwDraft.trim();
    if (!p) return;
    const next = Array.from(new Set([p, ...extra]));
    setExtra(next);
    setPwDraft("");
    load(next);
  };

  const extract = async () => {
    if (!res || !sel.size) return;
    setBusy(true);
    try {
      const r = await api.extractArchiveEntries(source, [...sel], null, res.password, options);
      setDone(r);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const statusChip = () => {
    if (!res) return null;
    const base = "inline-flex h-[22px] items-center gap-1 rounded-full px-2 text-[11.5px] font-medium";
    if (res.passwordStatus === "none")
      return (
        <span className={cx(base, "bg-subtle text-ink-2")}>
          <ShieldCheck size={12} strokeWidth={2} /> {t("未加密")}
        </span>
      );
    if (res.passwordStatus === "found")
      return (
        <span className={cx(base, "bg-ok-soft text-ok")}>
          {res.fromClipboard ? <ClipboardCheck size={12} strokeWidth={2} /> : <KeyRound size={12} strokeWidth={2} />}
          {res.fromClipboard ? t("已用剪贴板密码打开") : t("密码已命中")}
        </span>
      );
    return (
      <span className={cx(base, "bg-warn-soft text-warn")}>
        <Lock size={12} strokeWidth={2} /> {t("需要密码")}
      </span>
    );
  };

  const footer = done ? (
    <>
      <Button variant="ghost" onClick={onClose}>
        {t("完成")}
      </Button>
      <Button onClick={() => api.reveal(done.outputDir)}>
        <FolderOpen size={14} strokeWidth={1.75} /> {t("打开文件夹")}
      </Button>
      <Button
        variant="primary"
        onClick={() => {
          onOpenInBrowser([done.outputDir]);
          onClose();
        }}
      >
        <Eye size={14} strokeWidth={1.9} /> {t("去筛选预览")}
      </Button>
    </>
  ) : (
    <>
      <div className="tnum mr-auto flex items-center text-[12px] text-ink-3">
        {sel.size > 0 ? t("已选 {0} 个文件 · {1}", sel.size, formatBytes(selSize)) : t("勾选要提取的文件或文件夹")}
      </div>
      <Button variant="ghost" onClick={onClose}>
        {t("取消")}
      </Button>
      <Button variant="primary" disabled={!sel.size || busy || needPw} onClick={extract} title={needPw ? t("需要先补充正确的密码") : ""}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : null}
        <span className="tnum">{t("仅提取选中项（{0}）", sel.size)}</span>
      </Button>
    </>
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      width={780}
      title={
        <span className="flex min-w-0 items-center gap-2">
          <FileArchive size={16} strokeWidth={1.75} className="shrink-0 text-accent" />
          <span className="truncate">{t("包内预览")}</span>
          <span className="truncate text-[12.5px] font-normal text-ink-3" title={source}>
            {name}
          </span>
        </span>
      }
      footer={footer}
    >
      <div className="flex h-[min(60vh,520px)] flex-col gap-2.5">
        {/* 概要条 */}
        <div className="tnum flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-ink-3">
          {statusChip()}
          {res && (
            <>
              <span>{(res.kind || "archive").toUpperCase()}</span>
              <span>{t("{0} 个文件", res.fileCount)}</span>
              {res.dirCount > 0 && <span>{t("{0} 个文件夹", res.dirCount)}</span>}
              <span>{t("解压后 {0}", formatBytes(res.totalSize))}</span>
              {res.codePageArg && <span className="font-mono">{res.codePageArg}</span>}
            </>
          )}
          <span className="ml-auto text-ink-3">{t("免解压浏览 · 原始压缩包不会被改动")}</span>
        </div>

        {needPw && (
          <div className="du-fade-in flex shrink-0 items-center gap-2 rounded-[10px] bg-warn-soft py-1.5 pr-1.5 pl-3">
            <span className="shrink-0 text-[12.5px] font-medium text-warn">
              {res?.headersEncrypted ? t("文件头已加密，输入密码后才能查看目录") : t("所有候选密码都不对，补充密码后才能提取")}
            </span>
            <input
              value={pwDraft}
              onChange={(e) => setPwDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addPw()}
              placeholder={t("输入密码后回车")}
              className="du-ease h-7 min-w-0 flex-1 rounded-[7px] border border-hairline bg-surface px-2 font-mono text-[12.5px] text-ink outline-none focus:border-accent"
            />
            <Button size="sm" variant="primary" onClick={addPw} disabled={!pwDraft.trim() || loading}>
              <RotateCcw size={12} strokeWidth={2} /> {t("重新读取")}
            </Button>
          </div>
        )}

        {done ? (
          <div className="du-fade-in flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-ok-soft text-ok">
              <CheckCircle2 size={28} strokeWidth={1.75} />
            </div>
            <div className="text-[16px] font-semibold text-ink">{t("已提取 {0} 个文件", done.filesCount)}</div>
            <div className="selectable max-w-[560px] truncate font-mono text-[12px] text-ink-3" title={done.outputDir}>
              {done.outputDir} · {formatBytes(done.totalBytes)}
            </div>
          </div>
        ) : (
          <>
            <div className="flex shrink-0 items-center gap-2">
              <div className="relative flex-1">
                <Search size={14} strokeWidth={1.75} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("搜索包内文件 / 目录")}
                  className="du-ease h-8 w-full rounded-[8px] border border-hairline bg-surface pr-8 pl-8 text-[13px] text-ink outline-none placeholder:text-ink-3 focus:border-accent focus:ring-3 focus:ring-accent-soft"
                />
                {query && (
                  <button className="absolute top-1/2 right-1.5 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 hover:bg-hover" onClick={() => setQuery("")} aria-label={t("清除")}>
                    <X size={12} />
                  </button>
                )}
              </div>
              <Button size="sm" onClick={() => toggle(visibleFiles, !allVisibleOn)} disabled={!visibleFiles.length}>
                {allVisibleOn ? t("取消全选") : t("全选")}
              </Button>
            </div>

            <div className="min-h-0 flex-1 overflow-auto rounded-[10px] border border-hairline bg-canvas">
              <div className="sticky top-0 z-10 grid grid-cols-[28px_1fr_90px_140px] items-center gap-2 border-b border-hairline bg-surface/90 px-3 py-1.5 text-[11.5px] font-medium text-ink-3 backdrop-blur">
                <Checkbox checked={allVisibleOn} indeterminate={!allVisibleOn && someVisibleOn} onChange={(v) => toggle(visibleFiles, v)} />
                <span>{t("名称")}</span>
                <span className="text-right">{t("大小")}</span>
                <span>{t("修改时间")}</span>
              </div>
              {loading && (
                <div className="flex h-40 items-center justify-center gap-2 text-[13px] text-ink-3">
                  <Loader2 size={16} className="animate-spin" /> {t("正在读取包内目录…")}
                </div>
              )}
              {!loading && error && <div className="selectable px-4 py-6 text-center text-[13px] text-danger">{error}</div>}
              {!loading && !error && res && rows.length === 0 && (
                <div className="px-4 py-10 text-center text-[13px] text-ink-3">{q ? t("没有匹配的条目") : needPw ? t("输入正确密码后显示目录") : t("压缩包是空的")}</div>
              )}
              {!loading &&
                rows.slice(0, MAX_ROWS).map(({ entry: e, depth }) => {
                  const kids = e.isDir ? (childrenOf.get(e.path) ?? []) : [];
                  const on = e.isDir ? kids.length > 0 && kids.every((k) => sel.has(k)) : sel.has(e.path);
                  const some = e.isDir && !on && kids.some((k) => sel.has(k));
                  const Icon = e.isDir ? Folder : iconFor(e.path);
                  return (
                    <div
                      key={e.path}
                      className={cx("du-ease grid cursor-default grid-cols-[28px_1fr_90px_140px] items-center gap-2 px-3 py-[5px] text-[12.5px] hover:bg-hover", on && "bg-accent-soft/60")}
                      onClick={() => toggle(e.isDir ? kids : [e.path], !on)}
                    >
                      <Checkbox checked={on} indeterminate={some} onChange={(v) => toggle(e.isDir ? kids : [e.path], v)} />
                      <span className="flex min-w-0 items-center gap-1.5" style={{ paddingLeft: depth * 16 }} title={e.path}>
                        <Icon size={15} strokeWidth={1.6} className={cx("shrink-0", e.isDir ? "text-accent" : "text-ink-3")} />
                        <span className={cx("truncate", e.isDir ? "font-medium text-ink" : "text-ink")}>{q ? e.path : leaf(e.path)}</span>
                        {e.encrypted && <Lock size={11} strokeWidth={2} className="shrink-0 text-ink-3" />}
                      </span>
                      <span className="tnum text-right text-ink-3">{e.isDir ? t("{0} 项", kids.length) : formatBytes(e.size)}</span>
                      <span className="tnum truncate text-ink-3">{e.modified ?? ""}</span>
                    </div>
                  );
                })}
              {rows.length > MAX_ROWS && <div className="px-4 py-2 text-center text-[12px] text-ink-3">{t("仅显示前 {0} 项，请用搜索缩小范围", MAX_ROWS)}</div>}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

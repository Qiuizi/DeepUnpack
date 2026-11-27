import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Copy, ExternalLink, FolderSearch, Minus, Pencil, Plus, X } from "lucide-react";
import { api, errText, fileSrc } from "../lib/api";
import { cx, formatBytes, formatTime } from "../lib/format";
import type { FileEntry, TextPreview } from "../lib/types";
import { KIND_ICON } from "./Thumb";
import { useToast } from "./ui";
import { t } from "../lib/i18n";

export function RenameInline({
  file,
  onDone,
  onCancel,
  className,
  tone = "auto",
}: {
  file: FileEntry;
  /** 改名完成（或被撤销）后回调：fromPath 是列表里当前的路径 */
  onDone: (fromPath: string, newPath: string, newName: string) => void;
  onCancel: () => void;
  className?: string;
  tone?: "auto" | "dark";
}) {
  const toast = useToast();
  const [v, setV] = useState(file.name);
  const ref = useRef<HTMLInputElement>(null);
  // Enter 提交后输入框随即卸载/失焦，防止 onBlur 再提交一次（会对旧路径重复改名而报错）
  const committed = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const dot = file.name.lastIndexOf(".");
    el.setSelectionRange(0, dot > 0 ? dot : file.name.length);
  }, [file.name]);
  const commit = async () => {
    if (committed.current) return;
    committed.current = true;
    const name = v.trim();
    if (!name || name === file.name) return onCancel();
    const from = file.path;
    const oldName = file.name;
    try {
      const r = await api.renameOne(from, name);
      const to = r.ops[0]?.to ?? from;
      onDone(from, to, name);
      toast({
        kind: "success",
        text: t("已改名为 {0}", name),
        action: {
          label: t("撤销"),
          run: () => {
            // 撤销后要把列表里「新路径」那一项改回旧路径（之前误用旧路径去匹配，列表不会恢复）
            api
              .undoLast()
              .then((u) => {
                if (u.failed.length) toast({ kind: "error", text: t("撤销失败：{0}", u.failed[0]) });
                else onDone(to, from, oldName);
              })
              .catch((e) => toast({ kind: "error", text: errText(e) }));
          },
        },
      });
    } catch (e) {
      committed.current = false;
      toast({ kind: "error", text: errText(e) });
    }
  };
  return (
    <input
      ref={ref}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") commit();
        if (e.key === "Escape") {
          committed.current = true;
          onCancel();
        }
      }}
      onBlur={commit}
      className={cx(
        "h-7 w-full rounded-[6px] border px-2 text-[13px] outline-none",
        tone === "dark" ? "border-white/25 bg-white/10 text-white ring-3 ring-white/10" : "border-accent bg-surface text-ink ring-3 ring-accent-soft",
        className,
      )}
    />
  );
}

/** Quick Look 风格预览灯箱 */
export function PreviewModal({
  files,
  index,
  setIndex,
  onClose,
  onRenamed,
}: {
  files: FileEntry[];
  index: number;
  setIndex: (i: number) => void;
  onClose: () => void;
  onRenamed: (oldPath: string, newPath: string, newName: string) => void;
}) {
  const toast = useToast();
  const file = files[index];
  const [text, setText] = useState<TextPreview | null>(null);
  const [textErr, setTextErr] = useState<string | null>(null);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [renaming, setRenaming] = useState(false);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
    setText(null);
    setTextErr(null);
    setRenaming(false);
    if (file && (file.isText || (file.kind === "document" && ["txt", "md", "json", "csv", "xml", "log", "srt", "ass", "ini", "yaml", "yml"].includes(file.ext)))) {
      api.readText(file.path).then(setText).catch((e) => setTextErr(errText(e)));
    }
  }, [file?.path]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (renaming) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === " " && (tag === "VIDEO" || tag === "AUDIO" || tag === "INPUT")) return;
      if (e.key === "Escape" || e.key === " ") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft" && index > 0) setIndex(index - 1);
      else if (e.key === "ArrowRight" && index < files.length - 1) setIndex(index + 1);
      else if (e.key === "+" || e.key === "=") setScale((s) => Math.min(8, s * 1.25));
      else if (e.key === "-") setScale((s) => Math.max(0.2, s / 1.25));
      else if (e.key === "0") {
        setScale(1);
        setOffset({ x: 0, y: 0 });
      } else if (e.key === "F2") {
        e.preventDefault();
        setRenaming(true);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [index, files.length, onClose, setIndex, renaming]);

  if (!file) return null;
  const src = fileSrc(file.path);
  const Icon = KIND_ICON[file.kind];

  let body: React.ReactNode;
  if (file.kind === "image") {
    body = (
      <div
        className="flex h-full w-full items-center justify-center overflow-hidden"
        onWheel={(e) => setScale((s) => Math.max(0.2, Math.min(8, s * (e.deltaY < 0 ? 1.15 : 1 / 1.15))))}
        onDoubleClick={() => {
          setScale((s) => (s === 1 ? 2 : 1));
          setOffset({ x: 0, y: 0 });
        }}
        onMouseDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
        }}
        onMouseMove={(e) => {
          if (drag.current && scale > 1) setOffset({ x: drag.current.ox + e.clientX - drag.current.x, y: drag.current.oy + e.clientY - drag.current.y });
        }}
        onMouseUp={() => (drag.current = null)}
        onMouseLeave={() => (drag.current = null)}
      >
        <img
          src={src}
          draggable={false}
          className={cx("max-h-full max-w-full rounded-[6px] object-contain shadow-[0_20px_60px_oklch(0_0_0/0.5)] transition-transform duration-75", scale > 1 ? "cursor-grab" : "cursor-zoom-in")}
          style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }}
        />
      </div>
    );
  } else if (file.kind === "video") {
    body = <video key={file.path} src={src} controls autoPlay className="max-h-full max-w-full rounded-[8px] bg-black shadow-[0_20px_60px_oklch(0_0_0/0.5)]" />;
  } else if (file.kind === "audio") {
    body = (
      <div className="flex flex-col items-center gap-6">
        <div className="flex h-36 w-36 items-center justify-center rounded-[28px] border border-white/10 bg-white/[0.06] text-white/70">
          <Icon size={56} strokeWidth={1.3} />
        </div>
        <audio key={file.path} src={src} controls autoPlay className="w-[420px]" />
      </div>
    );
  } else if (text) {
    body = (
      <div className="flex h-full w-full max-w-[920px] flex-col overflow-hidden rounded-[12px] border border-white/10 bg-[oklch(0.17_0.005_255)]">
        <div className="tnum flex items-center gap-2 border-b border-white/10 px-4 py-2 text-[12px] text-white/50">
          {text.encoding} · {formatBytes(text.size)}
          {text.truncated && <span className="text-[var(--warn)]">{t("· 仅显示前 200 KB")}</span>}
        </div>
        <pre className="selectable min-h-0 flex-1 overflow-auto p-4 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap text-white/85">{text.content}</pre>
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col items-center gap-3 text-center text-white/70">
        <Icon size={56} strokeWidth={1.3} />
        <div className="text-[13px]">{textErr ?? t("此类型暂不支持内置预览")}</div>
        <button onClick={() => api.open(file.path)} className="du-ease mt-2 h-8 rounded-full bg-white/10 px-4 text-[13px] text-white hover:bg-white/20">
          {t("用默认程序打开")}
        </button>
      </div>
    );
  }

  // 点空白处关闭。双击卡片时第一下已打开灯箱，第二下（detail≥2）会落在遮罩上，不能把刚打开的灯箱关掉
  const closeOnBackdrop = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget && e.detail < 2) onClose();
  };
  const btn = "du-ease flex h-8 items-center gap-1.5 rounded-[8px] px-2.5 text-[12.5px] text-white/75 hover:bg-white/10 hover:text-white";
  const nav = "du-ease absolute top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/10 bg-white/10 text-white/85 backdrop-blur-md hover:bg-white/20";

  return (
    <div className="du-fade-in fixed inset-0 z-40 flex flex-col bg-[oklch(0.1_0_0/0.82)] backdrop-blur-[24px]" onMouseDown={closeOnBackdrop}>
      <div className="flex shrink-0 justify-center px-4 pt-3">
        <div className="flex w-full max-w-[1100px] items-center gap-2 rounded-[12px] border border-white/10 bg-white/[0.07] py-1.5 pr-1.5 pl-4 backdrop-blur-xl">
          <div className="min-w-0 flex-1">
            {renaming ? (
              <div className="max-w-md">
                <RenameInline
                  tone="dark"
                  file={file}
                  onCancel={() => setRenaming(false)}
                  onDone={(from, p, n) => {
                    onRenamed(from, p, n);
                    setRenaming(false);
                  }}
                />
              </div>
            ) : (
              <button className="group flex max-w-full items-center gap-1.5 text-left" onClick={() => setRenaming(true)} title={t("点击改名（F2）")}>
                <span className="truncate text-[13.5px] font-semibold text-white">{file.name}</span>
                <Pencil size={12} strokeWidth={1.75} className="shrink-0 text-white/40 opacity-0 group-hover:opacity-100" />
              </button>
            )}
            <div className="tnum truncate text-[11.5px] text-white/45">
              {index + 1} / {files.length} · {formatBytes(file.size)} · {formatTime(file.modified)}
              {file.relDir && ` · ${file.relDir}`}
            </div>
          </div>
          {file.kind === "image" && (
            <div className="flex items-center">
              <button className={btn} onClick={() => setScale((s) => Math.max(0.2, s / 1.25))} aria-label={t("缩小")}>
                <Minus size={14} />
              </button>
              <span className="tnum w-11 text-center text-[12px] text-white/55">{Math.round(scale * 100)}%</span>
              <button className={btn} onClick={() => setScale((s) => Math.min(8, s * 1.25))} aria-label={t("放大")}>
                <Plus size={14} />
              </button>
            </div>
          )}
          <div className="mx-1 h-5 w-px bg-white/10" />
          <button
            className={btn}
            onClick={() => {
              navigator.clipboard.writeText(file.path);
              toast({ kind: "success", text: t("已复制路径") });
            }}
            title={t("复制路径")}
          >
            <Copy size={14} strokeWidth={1.75} />
          </button>
          <button className={btn} onClick={() => api.reveal(file.path)} title={t("在资源管理器中显示")}>
            <FolderSearch size={14} strokeWidth={1.75} /> {t("定位")}
          </button>
          <button className={btn} onClick={() => api.open(file.path)} title={t("用默认程序打开")}>
            <ExternalLink size={14} strokeWidth={1.75} />
          </button>
          <button className={cx(btn, "px-2")} onClick={onClose} title={t("关闭（Esc / Space）")} aria-label={t("关闭")}>
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-20 pt-6 pb-10" onMouseDown={closeOnBackdrop}>
        {body}
        {index > 0 && (
          <button onClick={() => setIndex(index - 1)} className={cx(nav, "left-5")} aria-label={t("上一个")}>
            <ChevronLeft size={20} strokeWidth={1.75} />
          </button>
        )}
        {index < files.length - 1 && (
          <button onClick={() => setIndex(index + 1)} className={cx(nav, "right-5")} aria-label={t("下一个")}>
            <ChevronRight size={20} strokeWidth={1.75} />
          </button>
        )}
      </div>
    </div>
  );
}

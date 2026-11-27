import { useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { ChevronLeft, ChevronRight, Copy, ExternalLink, FolderSearch, Minus, Pencil, Plus, X } from "lucide-react";
import { api, errText } from "../lib/api";
import { cx, formatBytes, formatTime } from "../lib/format";
import type { FileEntry, TextPreview } from "../lib/types";
import { KIND_ICON } from "./Thumb";
import { useToast } from "./ui";

export function RenameInline({ file, onDone, onCancel, className }: { file: FileEntry; onDone: (newPath: string, newName: string) => void; onCancel: () => void; className?: string }) {
  const toast = useToast();
  const [v, setV] = useState(file.name);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const dot = file.name.lastIndexOf(".");
    el.setSelectionRange(0, dot > 0 ? dot : file.name.length);
  }, [file.name]);
  const commit = async () => {
    const name = v.trim();
    if (!name || name === file.name) return onCancel();
    try {
      const r = await api.renameOne(file.path, name);
      const to = r.ops[0]?.to ?? file.path;
      onDone(to, name);
      toast({
        kind: "success",
        text: `已改名为 ${name}`,
        action: {
          label: "撤销",
          run: () => {
            api.undoLast().then(() => onDone(file.path, file.name));
          },
        },
      });
    } catch (e) {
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
        if (e.key === "Escape") onCancel();
      }}
      onBlur={commit}
      className={cx("h-7 w-full rounded-md border border-zinc-400 bg-white px-2 text-[13px] text-zinc-900 outline-none ring-3 ring-zinc-900/5", className)}
    />
  );
}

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
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && index > 0) setIndex(index - 1);
      else if (e.key === "ArrowRight" && index < files.length - 1) setIndex(index + 1);
      else if (e.key === "+" || e.key === "=") setScale((s) => Math.min(8, s * 1.25));
      else if (e.key === "-") setScale((s) => Math.max(0.2, s / 1.25));
      else if (e.key === "0") {
        setScale(1);
        setOffset({ x: 0, y: 0 });
      } else if (e.key === "F2") setRenaming(true);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [index, files.length, onClose, setIndex, renaming]);

  if (!file) return null;
  const src = convertFileSrc(file.path);
  const Icon = KIND_ICON[file.kind];
  const isText = !!text || !!textErr;
  const dark = !isText;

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
          className={cx("max-h-full max-w-full object-contain transition-transform duration-75", scale > 1 ? "cursor-grab" : "cursor-zoom-in")}
          style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }}
        />
      </div>
    );
  } else if (file.kind === "video") {
    body = <video key={file.path} src={src} controls autoPlay className="max-h-full max-w-full rounded-lg bg-black" />;
  } else if (file.kind === "audio") {
    body = (
      <div className="flex flex-col items-center gap-6">
        <div className="flex h-32 w-32 items-center justify-center rounded-3xl bg-white/10 text-white/70">
          <Icon size={56} strokeWidth={1.4} />
        </div>
        <audio key={file.path} src={src} controls autoPlay className="w-[420px]" />
      </div>
    );
  } else if (text) {
    body = (
      <div className="flex h-full w-full flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white">
        <div className="flex items-center gap-2 border-b border-zinc-100 px-4 py-2 text-xs text-zinc-500">
          {text.encoding} · {formatBytes(text.size)}
          {text.truncated && <span className="text-amber-600">· 仅显示前 200 KB</span>}
        </div>
        <pre className="min-h-0 flex-1 overflow-auto p-4 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap text-zinc-800">{text.content}</pre>
      </div>
    );
  } else {
    body = (
      <div className={cx("flex flex-col items-center gap-3 text-center", dark ? "text-white/70" : "text-zinc-500")}>
        <Icon size={56} strokeWidth={1.4} />
        <div className="text-sm">{textErr ?? "此类型暂不支持内置预览"}</div>
        <button onClick={() => api.open(file.path)} className="mt-2 rounded-lg bg-white/10 px-3 py-1.5 text-[13px] text-white hover:bg-white/20">
          用默认程序打开
        </button>
      </div>
    );
  }

  const btn = cx("flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px]", dark ? "text-white/80 hover:bg-white/10 hover:text-white" : "text-zinc-600 hover:bg-zinc-100");

  return (
    <div className={cx("fixed inset-0 z-40 flex flex-col", dark ? "bg-zinc-950/95" : "bg-zinc-100/95 backdrop-blur")}>
      <div className="flex h-14 shrink-0 items-center gap-3 px-4">
        <div className="min-w-0 flex-1">
          {renaming ? (
            <div className="max-w-md">
              <RenameInline
                file={file}
                onCancel={() => setRenaming(false)}
                onDone={(p, n) => {
                  onRenamed(file.path, p, n);
                  setRenaming(false);
                }}
              />
            </div>
          ) : (
            <div className={cx("truncate text-[14px] font-medium", dark ? "text-white" : "text-zinc-900")} title={file.path}>
              {file.name}
            </div>
          )}
          <div className={cx("text-xs", dark ? "text-white/50" : "text-zinc-500")}>
            {index + 1} / {files.length} · {formatBytes(file.size)} · {formatTime(file.modified)}
            {file.relDir && ` · ${file.relDir}`}
          </div>
        </div>
        {file.kind === "image" && (
          <div className="flex items-center gap-0.5">
            <button className={btn} onClick={() => setScale((s) => Math.max(0.2, s / 1.25))}>
              <Minus size={14} />
            </button>
            <span className={cx("w-12 text-center text-xs", dark ? "text-white/60" : "")}>{Math.round(scale * 100)}%</span>
            <button className={btn} onClick={() => setScale((s) => Math.min(8, s * 1.25))}>
              <Plus size={14} />
            </button>
          </div>
        )}
        <button className={btn} onClick={() => setRenaming(true)} title="改名（F2）">
          <Pencil size={14} /> 改名
        </button>
        <button
          className={btn}
          onClick={() => {
            navigator.clipboard.writeText(file.path);
            toast({ kind: "success", text: "已复制路径" });
          }}
        >
          <Copy size={14} /> 复制路径
        </button>
        <button className={btn} onClick={() => api.reveal(file.path)}>
          <FolderSearch size={14} /> 在资源管理器中显示
        </button>
        <button className={btn} onClick={() => api.open(file.path)} title="用默认程序打开">
          <ExternalLink size={14} />
        </button>
        <button className={btn} onClick={onClose} title="关闭（Esc）">
          <X size={16} />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-16 pb-8">
        {body}
        {index > 0 && (
          <button
            onClick={() => setIndex(index - 1)}
            className={cx("absolute top-1/2 left-3 -translate-y-1/2 rounded-full p-2", dark ? "bg-white/10 text-white hover:bg-white/20" : "bg-white text-zinc-700 shadow hover:bg-zinc-50")}
          >
            <ChevronLeft size={20} />
          </button>
        )}
        {index < files.length - 1 && (
          <button
            onClick={() => setIndex(index + 1)}
            className={cx("absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-2", dark ? "bg-white/10 text-white hover:bg-white/20" : "bg-white text-zinc-700 shadow hover:bg-zinc-50")}
          >
            <ChevronRight size={20} />
          </button>
        )}
      </div>
    </div>
  );
}

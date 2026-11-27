import { useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { Archive, File, FileText, Film, Image as ImageIcon, Music } from "lucide-react";
import { api } from "../lib/api";
import type { FileEntry, FileKind } from "../lib/types";

export const KIND_ICON: Record<FileKind, typeof File> = {
  image: ImageIcon,
  video: Film,
  audio: Music,
  document: FileText,
  archive: Archive,
  other: File,
};

// 视频缩略图生成排队，最多并发 2 个 ffmpeg
const queue: (() => Promise<void>)[] = [];
let active = 0;
const cache = new Map<string, string | null>();
function schedule(task: () => Promise<void>) {
  queue.push(task);
  pump();
}
function pump() {
  while (active < 2 && queue.length) {
    const t = queue.shift()!;
    active++;
    t().finally(() => {
      active--;
      pump();
    });
  }
}

function useInView<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen] as const;
}

export function Thumb({ file, size = "md" }: { file: FileEntry; size?: "sm" | "md" }) {
  const [ref, seen] = useInView<HTMLDivElement>();
  const [src, setSrc] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    if (!seen) return;
    if (file.kind === "image" && file.ext !== "heic" && file.ext !== "tif" && file.ext !== "tiff") {
      setSrc(convertFileSrc(file.path));
    } else if (file.kind === "video") {
      if (cache.has(file.path)) {
        const c = cache.get(file.path);
        setSrc(c ? convertFileSrc(c) : null);
        return;
      }
      let alive = true;
      schedule(async () => {
        const p = await api.videoThumb(file.path).catch(() => null);
        cache.set(file.path, p);
        if (alive) setSrc(p ? convertFileSrc(p) : null);
      });
      return () => {
        alive = false;
      };
    }
  }, [seen, file.path, file.kind, file.ext]);

  const Icon = KIND_ICON[file.kind];
  return (
    <div ref={ref} className="relative flex h-full w-full items-center justify-center overflow-hidden bg-zinc-100">
      {src && !broken ? (
        <img src={src} loading="lazy" decoding="async" onError={() => setBroken(true)} className="h-full w-full object-cover" draggable={false} />
      ) : (
        <div className="flex flex-col items-center gap-1 text-zinc-400">
          <Icon size={size === "sm" ? 16 : 28} strokeWidth={1.6} />
          {size === "md" && file.ext && <span className="text-[10px] font-medium tracking-wide uppercase">{file.ext}</span>}
        </div>
      )}
      {file.kind === "video" && src && !broken && size === "md" && (
        <div className="absolute right-1.5 bottom-1.5 rounded bg-black/60 px-1 py-0.5 text-[10px] text-white">
          <Film size={10} />
        </div>
      )}
    </div>
  );
}

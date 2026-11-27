import { useEffect, useRef, useState } from "react";
import { Archive, File, FileText, Film, Image as ImageIcon, Music, Play } from "lucide-react";
import { api, fileSrc } from "../lib/api";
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
      setSrc(fileSrc(file.path));
    } else if (file.kind === "video") {
      if (cache.has(file.path)) {
        const c = cache.get(file.path);
        setSrc(c ? fileSrc(c) : null);
        return;
      }
      let alive = true;
      schedule(async () => {
        const p = await api.videoThumb(file.path).catch(() => null);
        cache.set(file.path, p);
        if (alive) setSrc(p ? fileSrc(p) : null);
      });
      return () => {
        alive = false;
      };
    }
  }, [seen, file.path, file.kind, file.ext]);

  const Icon = KIND_ICON[file.kind];
  const hasImg = !!src && !broken;
  return (
    <div ref={ref} className="relative flex h-full w-full items-center justify-center overflow-hidden bg-subtle">
      {hasImg ? (
        <img src={src!} loading="lazy" decoding="async" onError={() => setBroken(true)} className="h-full w-full object-cover" draggable={false} />
      ) : (
        <div className="flex flex-col items-center gap-1.5 text-ink-3">
          <Icon size={size === "sm" ? 15 : 30} strokeWidth={1.5} />
          {size === "md" && file.ext && <span className="text-[10px] font-semibold tracking-[0.06em] uppercase">{file.ext}</span>}
        </div>
      )}
      {file.kind === "video" && hasImg && size === "md" && (
        <div className="absolute right-2 bottom-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm">
          <Play size={11} fill="currentColor" strokeWidth={0} className="ml-px" />
        </div>
      )}
    </div>
  );
}

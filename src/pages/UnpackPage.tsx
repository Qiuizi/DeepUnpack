import { useMemo, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  ClipboardList,
  Eye,
  FileArchive,
  Folder,
  FolderOpen,
  FolderSearch,
  KeyRound,
  Layers,
  Loader2,
  PackageSearch,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { api } from "../lib/api";
import { cx, formatBytes, formatDuration } from "../lib/format";
import { baseName, type useJobs } from "../lib/useJobs";
import { CODE_PAGES, type ExtractOptions, type Job, type JobStatus, type Tools } from "../lib/types";
import { Button, Input, Segmented, Toggle, useToast } from "../components/ui";
import { ArchiveBrowser } from "../components/ArchiveBrowser";
import { t } from "../lib/i18n";
import { tb } from "../lib/backendText";

type Jobs = ReturnType<typeof useJobs>;

const IC = { size: 16, strokeWidth: 1.75 } as const;

function statusView(job: Job): { text: string; cls: string; icon: React.ReactNode } {
  const r = job.report;
  const m: Record<JobStatus, { text: string; cls: string; icon: React.ReactNode }> = {
    queued: { text: t("等待中"), cls: "text-ink-3", icon: <CircleDashed {...IC} className="text-ink-3" /> },
    running: { text: job.percent ? t("解压中 {0}%", job.percent) : t("解压中"), cls: "text-accent", icon: <Loader2 {...IC} className="animate-spin text-accent" /> },
    success: { text: r ? t("已完成 · {0} 个文件", r.filesCount) : t("已完成"), cls: "text-ok", icon: <CheckCircle2 {...IC} className="text-ok" /> },
    partial: { text: t("部分完成"), cls: "text-warn", icon: <AlertTriangle {...IC} className="text-warn" /> },
    needPassword: { text: t("需要密码"), cls: "text-warn", icon: <KeyRound {...IC} className="text-warn" /> },
    failed: { text: t("失败"), cls: "text-danger", icon: <XCircle {...IC} className="text-danger" /> },
    cancelled: { text: t("已取消"), cls: "text-ink-3", icon: <X {...IC} className="text-ink-3" /> },
  };
  return m[job.status];
}

function PasswordChips({ value, onChange, placeholder, className }: { value: string[]; onChange: (v: string[]) => void; placeholder: string; className?: string }) {
  const [draft, setDraft] = useState("");
  const commit = () => {
    const parts = draft
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length) onChange(Array.from(new Set([...value, ...parts])));
    setDraft("");
  };
  return (
    <div
      className={cx(
        "du-ease flex min-h-8 flex-wrap items-center gap-1 rounded-[8px] border border-hairline bg-surface py-[3px] pr-1 pl-2.5 focus-within:border-accent focus-within:ring-3 focus-within:ring-accent-soft",
        className,
      )}
    >
      <KeyRound size={14} strokeWidth={1.75} className="mr-0.5 shrink-0 text-ink-3" />
      {value.map((p) => (
        <span key={p} className="inline-flex h-[22px] shrink-0 items-center gap-0.5 rounded-full bg-subtle pr-0.5 pl-2 font-mono text-[11.5px] text-ink">
          {p}
          <button className="du-ease flex h-4 w-4 items-center justify-center rounded-full text-ink-3 hover:bg-hover hover:text-ink" onClick={() => onChange(value.filter((x) => x !== p))} aria-label={t("移除")}>
            <X size={10} strokeWidth={2} />
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
        }}
        onPaste={(e) => {
          const t = e.clipboardData.getData("text");
          if (t.includes("\n")) {
            e.preventDefault();
            const parts = t.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
            onChange(Array.from(new Set([...value, ...parts])));
          }
        }}
        onBlur={commit}
        placeholder={value.length ? t("添加…") : placeholder}
        className="h-6 min-w-[64px] flex-1 bg-transparent px-1 font-mono text-[12.5px] text-ink outline-none placeholder:font-sans placeholder:text-ink-3"
      />
    </div>
  );
}

/** 队列项在来源文件夹中的相对位置，例如 `下载 › 子目录` */
function relFromOrigin(job: Job): string {
  const o = job.origin ?? "";
  const dir = job.source.slice(0, Math.max(0, job.source.length - job.name.length)).replace(/[\\/]+$/, "");
  const rel = dir.toLowerCase().startsWith(o.toLowerCase()) ? dir.slice(o.length).replace(/^[\\/]+/, "") : "";
  return rel ? `${baseName(o)} › ${rel.split(/[\\/]/).join(" › ")}` : baseName(o);
}

function JobRow({
  job,
  jobs,
  onOpenInBrowser,
  options,
  sessionPasswords,
}: {
  job: Job;
  jobs: Jobs;
  onOpenInBrowser: (roots: string[]) => void;
  options: ExtractOptions;
  sessionPasswords: string[];
}) {
  const [open, setOpen] = useState(false);
  const [peek, setPeek] = useState(false);
  const st = statusView(job);
  const r = job.report;
  const canRetry = job.status === "needPassword" || job.status === "failed" || job.status === "partial" || job.status === "cancelled";
  const needPw = job.status === "needPassword" || (canRetry && !!r?.failed.some((f) => f.needPassword));

  const meta: string[] = [formatBytes(job.size)];
  if (job.volumes > 1) meta.push(t("{0} 个分卷", job.volumes));
  if (job.status === "running" && job.depth > 0) meta.push(t("第 {0} 层", job.depth) + (job.current ? ` · ${job.current}` : ""));
  else if (r && job.status !== "queued") {
    meta.push(tb(r.message));
    if (r.elapsedMs > 0) meta.push(formatDuration(r.elapsedMs));
  }

  return (
    <div className="group border-b border-hairline last:border-b-0">
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-subtle text-ink-2">
          <FileArchive size={18} strokeWidth={1.6} />
          <span className="absolute -right-1 -bottom-1 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-surface [&>svg]:h-[14px] [&>svg]:w-[14px]">{st.icon}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[13.5px] font-medium text-ink" title={job.source}>
              {job.name}
            </span>
            {job.origin && (
              <span
                className="inline-flex max-w-[180px] shrink-0 items-center gap-1 truncate rounded-full bg-subtle px-1.5 text-[11px] leading-[18px] text-ink-3"
                title={t("来自文件夹：{0}", job.origin)}
              >
                <Folder size={11} strokeWidth={2} className="shrink-0" />
                <span className="truncate">{relFromOrigin(job)}</span>
              </span>
            )}
            {(r?.layers ?? 0) > 1 && (
              <span className="tnum inline-flex shrink-0 items-center gap-1 rounded-full bg-accent-soft px-1.5 text-[11px] leading-[18px] font-medium text-accent">
                <Layers size={11} strokeWidth={2} /> {t("{0} 层", r!.layers)}
              </span>
            )}
          </div>
          <div className="tnum mt-0.5 truncate text-[12px] text-ink-3">{meta.join(" · ")}</div>
        </div>
        <div className={cx("tnum shrink-0 text-right text-[12.5px] font-medium", st.cls)}>{st.text}</div>
        <div className="flex min-w-[150px] shrink-0 items-center justify-end gap-0.5">
          {job.status !== "running" && (
            <Button size="icon-sm" variant="ghost" onClick={() => setPeek(true)} title={t("预览包内（免解压浏览，可只提取选中项）")} aria-label={t("预览包内")}>
              <PackageSearch size={15} strokeWidth={1.75} />
            </Button>
          )}
          {job.status === "queued" && (
            <Button size="sm" onClick={() => jobs.runSingle(job.id)} disabled={jobs.running}>
              <Play size={12} strokeWidth={2} /> {t("解压")}
            </Button>
          )}
          {canRetry && !needPw && (
            <Button size="sm" onClick={() => jobs.runSingle(job.id)} disabled={jobs.running}>
              <RotateCcw size={12} strokeWidth={2} /> {t("重试")}
            </Button>
          )}
          {r?.outputDir && (
            <>
              <Button size="icon-sm" variant="ghost" onClick={() => api.reveal(r.outputDir!)} title={t("打开输出目录")}>
                <FolderOpen size={15} strokeWidth={1.75} />
              </Button>
              <Button size="icon-sm" variant="ghost" onClick={() => onOpenInBrowser([r.outputDir!])} title={t("查看结果")}>
                <Eye size={15} strokeWidth={1.75} />
              </Button>
            </>
          )}
          <Button size="icon-sm" variant="ghost" onClick={() => setOpen(!open)} title={t("详情")}>
            {open ? <ChevronDown size={15} strokeWidth={1.75} /> : <ChevronRight size={15} strokeWidth={1.75} />}
          </Button>
          {job.status !== "running" && (
            <Button size="icon-sm" variant="ghost" className="opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={() => jobs.remove(job.id)} title={t("从队列移除（不会删除文件）")}>
              <X size={15} strokeWidth={1.75} />
            </Button>
          )}
        </div>
      </div>

      {job.status === "running" && (
        <div className="mx-4 mb-3 -mt-0.5 h-[3px] overflow-hidden rounded-full bg-subtle">
          {job.percent > 0 ? (
            <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${job.percent}%` }} />
          ) : (
            <div className="du-indeterminate h-full rounded-full bg-accent" />
          )}
        </div>
      )}

      {needPw && (
        <div className="du-fade-in mx-4 mb-3 flex items-center gap-2 rounded-[10px] bg-warn-soft py-1.5 pr-1.5 pl-3">
          <span className="shrink-0 text-[12.5px] font-medium text-warn">{t("补充密码")}</span>
          <PasswordChips className="flex-1" value={job.extraPasswords} onChange={(v) => jobs.setExtraPasswords(job.id, v)} placeholder={t("输入密码后回车，可多个")} />
          <Button size="sm" variant="primary" disabled={jobs.running} onClick={() => jobs.runSingle(job.id)} title={t("用这里补充的密码 + 上方候选密码 + 密码本重试")}>
            <RotateCcw size={12} strokeWidth={2} /> {t("重试")}
          </Button>
        </div>
      )}

      {open && (
        <div className="du-fade-in mx-4 mb-3 space-y-2 rounded-[10px] bg-canvas p-3 text-[12px]">
          {r?.failed.length ? (
            <div className="space-y-1">
              {r.failed.map((f) => (
                <div key={f.path} className="flex items-start gap-2">
                  <span className={cx("tnum shrink-0 rounded-full px-1.5 leading-[18px] font-medium", f.needPassword ? "bg-warn-soft text-warn" : "bg-danger-soft text-danger")}>
                    {f.needPassword ? t("缺密码") : t("失败")} · L{f.depth}
                  </span>
                  <span className="selectable min-w-0 leading-[18px] break-all text-ink-2">
                    {f.path} — {tb(f.reason)}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
          {r?.outputDir && (
            <div className="selectable text-ink-3">
              {t("输出目录")} <span className="font-mono text-ink-2">{r.outputDir}</span>
              {r.usedPasswords.length > 0 && <span className="tnum">{t(" · 命中密码 {0} 个", r.usedPasswords.length)}</span>}
            </div>
          )}
          <div className="selectable max-h-48 overflow-auto font-mono text-[11.5px] leading-relaxed text-ink-2">
            {job.logs.length === 0 && <div className="text-ink-3">{t("暂无日志")}</div>}
            {job.logs.map((l, i) => (
              <div key={i} className={cx(l.level === "error" && "text-danger", l.level === "warn" && "text-warn", l.level === "success" && "text-ok")}>
                <span className="text-ink-3">L{l.depth} </span>
                {tb(l.message)}
              </div>
            ))}
          </div>
        </div>
      )}
      {peek && (
        <ArchiveBrowser
          open={peek}
          onClose={() => setPeek(false)}
          source={job.source}
          name={job.name}
          options={options}
          passwords={[...job.extraPasswords, ...sessionPasswords]}
          onOpenInBrowser={onOpenInBrowser}
        />
      )}
    </div>
  );
}

export default function UnpackPage({
  jobs,
  options,
  setOptions,
  sessionPasswords,
  setSessionPasswords,
  dragging,
  tools,
  onOpenSettings,
  onOpenInBrowser,
}: {
  jobs: Jobs;
  options: ExtractOptions;
  setOptions: (o: ExtractOptions) => void;
  sessionPasswords: string[];
  setSessionPasswords: (v: string[]) => void;
  dragging: boolean;
  tools: Tools | null;
  onOpenSettings: () => void;
  onOpenInBrowser: (roots: string[]) => void;
}) {
  const toast = useToast();
  const [adv, setAdv] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const scan = jobs.scan;
  const list = jobs.jobs;
  const count = (s: JobStatus[]) => list.filter((j) => s.includes(j.status)).length;
  const queued = count(["queued"]);
  const retryable = count(["needPassword", "failed", "partial", "cancelled"]);
  const done = count(["success"]);
  const outputs = Array.from(new Set(list.map((j) => j.report?.outputDir).filter((x): x is string => !!x)));
  const set = <K extends keyof ExtractOptions>(k: K, v: ExtractOptions[K]) => setOptions({ ...options, [k]: v });
  const compact = list.length > 0;

  const allLogs = useMemo(
    () =>
      list
        .flatMap((j) => j.logs.map((l) => ({ ...l, name: j.name })))
        .sort((a, b) => a.t - b.t)
        .slice(-500),
    [list],
  );

  const pickFiles = async () => {
    const p = await openDialog({ multiple: true, directory: false, title: t("选择压缩包（可多选）") }).catch(() => null);
    if (p) jobs.addPaths(Array.isArray(p) ? p : [p]);
  };
  const pickDirs = async () => {
    const p = await openDialog({ multiple: true, directory: true, title: t("选择文件夹（将扫描其中所有压缩包）") }).catch(() => null);
    if (p) jobs.addPaths(Array.isArray(p) ? p : [p]);
  };
  /** 把失败 / 缺密码 / 部分完成的项连同原因复制到剪贴板，方便发给别人或留档 */
  const copyFailures = async () => {
    const lines: string[] = [];
    for (const j of list) {
      if (!["needPassword", "failed", "partial", "cancelled"].includes(j.status)) continue;
      lines.push(`${j.source}\t${statusView(j).text}${j.report?.message ? `\t${tb(j.report.message)}` : ""}`);
      for (const f of j.report?.failed ?? []) lines.push(`  L${f.depth}\t${f.path}\t${f.needPassword ? t("缺密码") : t("失败")}\t${tb(f.reason)}`);
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      toast({ kind: "success", text: t("已复制 {0} 个待处理项的清单", retryable) });
    } catch (e) {
      toast({ kind: "error", text: String(e) });
    }
  };
  const pickOutput = async () => {
    const p = await openDialog({ multiple: false, directory: true, title: t("选择输出根目录") }).catch(() => null);
    if (typeof p === "string") set("outputRoot", p);
  };

  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto flex max-w-[840px] flex-col gap-3 px-6 py-6">
        {tools && !tools.sevenZip && (
          <div className="flex items-center gap-2.5 rounded-[12px] bg-danger-soft px-4 py-2.5 text-[13px] text-danger">
            <AlertTriangle size={16} strokeWidth={1.75} /> {t("没有找到 7-Zip 解压引擎（内置引擎缺失且系统未安装），暂时无法解压。")}
            <Button size="sm" className="ml-auto" onClick={onOpenSettings}>
              {t("去设置")}
            </Button>
          </div>
        )}

        {/* 主拖放区：空队列 216px，队列非空折叠为 72px 紧凑条 */}
        <div
          className={cx(
            "du-ease-size flex rounded-[12px] border-[1.5px] border-dashed",
            compact ? "h-[72px] flex-row items-center gap-3.5 px-5" : "h-[216px] flex-col items-center justify-center gap-0 px-6",
            dragging ? "border-accent bg-accent-soft" : "border-strong bg-surface hover:border-ink-3",
          )}
        >
          <div
            className={cx(
              "du-ease flex shrink-0 items-center justify-center rounded-[10px]",
              compact ? "h-9 w-9" : "mb-3.5 h-12 w-12",
              dragging ? "bg-accent text-white" : "bg-accent-soft text-accent",
            )}
          >
            <Layers size={compact ? 18 : 26} strokeWidth={1.6} />
          </div>
          <div className={cx("min-w-0", compact ? "flex-1" : "text-center")}>
            <div className={cx("font-semibold tracking-[-0.02em] text-ink", compact ? "text-[14px]" : "text-[20px]")}>
              {dragging ? t("松手，加入队列") : compact ? t("继续拖入压缩包或文件夹") : t("拖入压缩包或文件夹，一次解到底")}
            </div>
            <div className={cx("text-ink-2", compact ? "mt-0.5 truncate text-[12px]" : "mt-1.5 text-[13px]")}>{t("自动识别伪装后缀、分卷与多层加密")}{compact ? "" : t("，文件夹会扫描出其中全部压缩包")}</div>
          </div>
          <div className={cx("flex shrink-0 gap-2", !compact && "mt-5")}>
            <Button variant="primary" size={compact ? "sm" : "md"} onClick={pickFiles}>
              {t("选择文件")}
            </Button>
            <Button size={compact ? "sm" : "md"} onClick={pickDirs}>
              {t("选择文件夹")}
            </Button>
          </div>
        </div>

        {scan && (
          <div className="du-fade-in flex items-center gap-3 rounded-[12px] border border-hairline bg-surface px-4 py-2.5">
            <FolderSearch size={16} strokeWidth={1.75} className="shrink-0 text-accent" />
            <div className="min-w-0 flex-1">
              <div className="tnum truncate text-[13px] font-medium text-ink">
                {scan.folder ? t("正在扫描「{0}」…", baseName(scan.folder)) : t("正在扫描文件夹…")}
              </div>
              <div className="tnum mt-0.5 truncate text-[12px] text-ink-3">{t("已检查 {0} 个文件 · 找到 {1} 个压缩包", scan.files, scan.found)}</div>
              <div className="mt-1.5 h-[3px] overflow-hidden rounded-full bg-subtle">
                <div className="du-indeterminate h-full rounded-full bg-accent" />
              </div>
            </div>
            <Button size="sm" variant="ghost" onClick={jobs.cancelScan}>
              {t("取消扫描")}
            </Button>
          </div>
        )}

        {/* 轻量整理开关条 */}
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 px-1 py-0.5">
          <Toggle checked={options.cleanupIntermediate} onChange={(v) => set("cleanupIntermediate", v)} label={t("清理中间包")} hint={t("只删除解压过程中产生的中间层压缩包，绝不删除你的原始压缩包")} />
          <Toggle checked={options.flattenSingleDir} onChange={(v) => set("flattenSingleDir", v)} label={t("展平目录")} hint="a/a/files → a/files" />
          <Toggle checked={options.removeJunk} onChange={(v) => set("removeJunk", v)} label={t("清理垃圾")} hint="__MACOSX、.DS_Store、Thumbs.db、desktop.ini" />
          <Toggle checked={options.rememberPasswords} onChange={(v) => set("rememberPasswords", v)} label={t("记住密码")} hint={t("命中的密码自动存入密码本")} />
          <Toggle checked={options.useClipboard} onChange={(v) => set("useClipboard", v)} label={t("剪贴板密码")} hint={t("解压时自动尝试剪贴板里的解压码 / 提取码")} />
          <PasswordChips className="min-w-[170px] flex-1" value={sessionPasswords} onChange={setSessionPasswords} placeholder={t("候选密码，回车添加")} />
          <Button size="icon" variant={adv ? "secondary" : "ghost"} onClick={() => setAdv(!adv)} title={t("高级选项")}>
            <SlidersHorizontal size={15} strokeWidth={1.75} />
          </Button>
        </div>

        {adv && (
          <div className="du-fade-in grid grid-cols-[1fr_1fr_2fr] gap-3 rounded-[12px] border border-hairline bg-surface p-3.5">
            <div className="col-span-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-hairline pb-3">
              <Toggle
                checked={options.scanSubfolders}
                onChange={(v) => set("scanSubfolders", v)}
                label={t("扫描子文件夹")}
                hint={t("拖入 / 选择文件夹时，连同所有子文件夹里的压缩包一起找出来")}
              />
              <Toggle
                checked={options.openOutputWhenDone}
                onChange={(v) => set("openOutputWhenDone", v)}
                label={t("完成后打开输出文件夹")}
                hint={t("一批解压全部结束后，自动在资源管理器中打开结果所在位置")}
              />
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] text-ink-2">{t("最大递归深度")}</span>
              <Input className="tnum" type="number" min={1} max={50} value={options.maxDepth} onChange={(e) => set("maxDepth", Math.max(1, Math.min(50, Number(e.target.value) || 10)))} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] text-ink-2">{t("累计体积上限（GB，0 = 不限）")}</span>
              <Input
                className="tnum"
                type="number"
                min={0}
                step={1}
                title={t("防压缩炸弹：解出的内容累计超过这个体积就停止。填 0 表示不限制")}
                value={Math.round(options.maxTotalBytes / 1024 ** 3)}
                onChange={(e) => {
                  if (e.target.value === "") return;
                  const gb = Math.max(0, Math.trunc(Number(e.target.value)) || 0);
                  set("maxTotalBytes", gb * 1024 ** 3);
                }}
              />
            </label>
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-[12px] text-ink-2">{t("输出位置")}</span>
              <div className="flex gap-1.5">
                <Button className="h-8 min-w-0 flex-1 justify-start" onClick={pickOutput} title={options.outputRoot ?? ""}>
                  <FolderOpen size={14} strokeWidth={1.75} className="shrink-0 text-ink-3" />
                  <span className="truncate font-normal">{options.outputRoot ?? t("压缩包同目录（默认）")}</span>
                </Button>
                {options.outputRoot && (
                  <Button size="icon" variant="ghost" onClick={() => set("outputRoot", null)} title={t("恢复默认")}>
                    <X size={14} />
                  </Button>
                )}
              </div>
            </div>
            <div className="col-span-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-hairline pt-3">
              <span className="text-[12px] text-ink-2" title={t("只对 ZIP 生效：老 ZIP 的中文 / 日文文件名乱码时，指定原始编码即可；7z / RAR 不受影响")}>
                {t("ZIP 文件名编码")}
              </span>
              <Segmented
                size="sm"
                value={options.codePage}
                onChange={(v) => set("codePage", v)}
                options={CODE_PAGES.map((c) => ({ value: c.value, label: c.value === "auto" ? t("自动") : c.label }))}
              />
              <span className="text-[11.5px] text-ink-3">{t(CODE_PAGES.find((c) => c.value === options.codePage)?.hint ?? "")}</span>
            </div>
          </div>
        )}

        {/* Finder 风格单层传输队列 */}
        {list.length > 0 && (
          <div className="overflow-hidden rounded-[12px] border border-hairline bg-surface">
            <div className="flex h-12 items-center gap-2 border-b border-hairline pr-2.5 pl-4">
              <div className="tnum mr-auto flex min-w-0 items-baseline gap-2 overflow-hidden whitespace-nowrap text-[12.5px] text-ink-3">
                <span className="text-[13.5px] font-semibold text-ink">{t("队列")}</span>
                <span>{t("{0} 项", list.length)}</span>
                {queued > 0 && <span>{t("· 待解压 {0}", queued)}</span>}
                {done > 0 && <span className="text-ok">{t("· 完成 {0}", done)}</span>}
                {retryable > 0 && <span className="text-warn">{t("· 待处理 {0}", retryable)}</span>}
              </div>
              {jobs.running ? (
                <Button size="sm" variant="danger" onClick={jobs.stop}>
                  <Square size={11} strokeWidth={2.2} /> {t("停止")}
                </Button>
              ) : (
                <>
                  <Button size="sm" variant="primary" onClick={jobs.runAll} disabled={!queued}>
                    <Play size={12} strokeWidth={2} />
                    <span className="tnum">{queued ? t("全部解压（{0}）", queued) : t("全部解压")}</span>
                  </Button>
                  <Button size="sm" onClick={jobs.retryFailed} disabled={!retryable} title={t("用当前候选密码和各自补充的密码，批量重跑所有失败 / 缺密码项")}>
                    <RotateCcw size={12} strokeWidth={2} /> {t("重试失败项")}
                  </Button>
                </>
              )}
              {retryable > 0 && (
                <Button size="icon-sm" variant="ghost" onClick={copyFailures} title={t("复制失败清单（路径 + 原因）")} aria-label={t("复制失败清单（路径 + 原因）")}>
                  <ClipboardList size={14} strokeWidth={1.75} />
                </Button>
              )}
              <Button size="sm" onClick={() => onOpenInBrowser(outputs)} disabled={!outputs.length} title={t("把所有解压结果一起加载到「筛选预览」")}>
                <Eye size={13} strokeWidth={1.9} /> {t("全部结果去预览")}
              </Button>
              <Button size="sm" variant="ghost" onClick={jobs.clearDone} disabled={!done}>
                {t("清空已完成")}
              </Button>
              <Button size="icon-sm" variant="ghost" onClick={jobs.clearAll} disabled={jobs.running} title={t("清空队列（不会删除任何文件）")}>
                <Trash2 size={14} strokeWidth={1.75} />
              </Button>
            </div>
            {list.map((j) => (
              <JobRow key={j.id} job={j} jobs={jobs} onOpenInBrowser={onOpenInBrowser} options={options} sessionPasswords={sessionPasswords} />
            ))}
            <button
              onClick={() => setShowLog(!showLog)}
              className="du-ease tnum flex h-9 w-full items-center gap-1.5 border-t border-hairline px-4 text-[12px] text-ink-3 hover:bg-canvas hover:text-ink-2"
            >
              {showLog ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              {showLog ? t("收起详细日志") : t("展开详细日志（{0} 条）", allLogs.length)}
            </button>
            {showLog && (
              <div className="selectable max-h-60 overflow-auto border-t border-hairline bg-canvas px-4 py-3 font-mono text-[11.5px] leading-relaxed text-ink-2">
                {allLogs.length === 0 && <div className="text-ink-3">{t("暂无日志")}</div>}
                {allLogs.map((l, i) => (
                  <div key={i} className={cx("truncate", l.level === "error" && "text-danger", l.level === "warn" && "text-warn", l.level === "success" && "text-ok")}>
                    <span className="text-ink-3">
                      {l.name} · L{l.depth}{" "}
                    </span>
                    {tb(l.message)}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

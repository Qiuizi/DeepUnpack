import { useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  Eye,
  FileArchive,
  FolderInput,
  FolderOpen,
  KeyRound,
  Layers,
  Loader2,
  Play,
  RotateCcw,
  Square,
  Trash2,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { api } from "../lib/api";
import { cx, formatBytes, formatDuration } from "../lib/format";
import type { useJobs } from "../lib/useJobs";
import type { ExtractOptions, Job, JobStatus, Tools } from "../lib/types";
import { Button, Input, Toggle } from "../components/ui";

type Jobs = ReturnType<typeof useJobs>;

const STATUS: Record<JobStatus, { label: string; cls: string; icon: React.ReactNode }> = {
  queued: { label: "等待中", cls: "text-zinc-500", icon: <CircleDashed size={16} className="text-zinc-400" /> },
  running: { label: "解压中", cls: "text-zinc-900", icon: <Loader2 size={16} className="animate-spin text-zinc-900" /> },
  success: { label: "已解到底", cls: "text-emerald-700", icon: <CheckCircle2 size={16} className="text-emerald-600" /> },
  partial: { label: "部分完成", cls: "text-amber-700", icon: <AlertTriangle size={16} className="text-amber-500" /> },
  needPassword: { label: "需要密码", cls: "text-amber-700", icon: <KeyRound size={16} className="text-amber-500" /> },
  failed: { label: "失败", cls: "text-red-600", icon: <XCircle size={16} className="text-red-500" /> },
  cancelled: { label: "已取消", cls: "text-zinc-500", icon: <X size={16} className="text-zinc-400" /> },
};

function PasswordChips({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder: string }) {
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
    <div className="flex min-h-8 flex-1 flex-wrap items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-1.5 py-1 focus-within:border-zinc-400">
      {value.map((p) => (
        <span key={p} className="inline-flex items-center gap-1 rounded-md bg-zinc-100 py-0.5 pr-1 pl-2 font-mono text-xs text-zinc-700">
          {p}
          <button className="rounded text-zinc-400 hover:text-zinc-800" onClick={() => onChange(value.filter((x) => x !== p))}>
            <X size={12} />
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
        placeholder={value.length ? "" : placeholder}
        className="h-6 min-w-[140px] flex-1 bg-transparent px-1 font-mono text-[13px] outline-none placeholder:font-sans placeholder:text-zinc-400"
      />
    </div>
  );
}

function JobRow({ job, jobs, onOpenInBrowser }: { job: Job; jobs: Jobs; onOpenInBrowser: (roots: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const st = STATUS[job.status];
  const r = job.report;
  const canRetry = job.status === "needPassword" || job.status === "failed" || job.status === "partial" || job.status === "cancelled";
  return (
    <div className={cx("rounded-xl border bg-white transition", job.status === "running" ? "border-zinc-300 shadow-sm" : "border-zinc-200")}>
      <div className="flex items-center gap-3 px-4 py-3">
        <button onClick={() => setOpen(!open)} className="text-zinc-400 hover:text-zinc-700">
          {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </button>
        {st.icon}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[13px] font-medium text-zinc-900" title={job.source}>
              {job.name}
            </span>
            {job.volumes > 1 && <span className="shrink-0 rounded bg-zinc-100 px-1.5 text-[11px] text-zinc-500">{job.volumes} 个分卷</span>}
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-500">
            <span>{formatBytes(job.size)}</span>
            <span className={st.cls}>· {st.label}</span>
            {job.status === "running" && job.depth > 0 && (
              <span className="flex items-center gap-1">
                · <Layers size={11} /> 第 {job.depth} 层
              </span>
            )}
            {r && job.status !== "running" && <span className="truncate">· {r.message}</span>}
            {r && r.elapsedMs > 0 && job.status !== "running" && <span className="shrink-0">· {formatDuration(r.elapsedMs)}</span>}
          </div>
          {job.status === "running" && (
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-zinc-100">
              <div className={cx("h-full rounded-full bg-zinc-900 transition-[width] duration-200", job.percent === 0 && "du-indeterminate w-full bg-zinc-400")} style={job.percent ? { width: `${job.percent}%` } : undefined} />
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {r?.outputDir && (
            <>
              <Button size="sm" variant="ghost" onClick={() => api.reveal(r.outputDir!)} title="打开输出目录">
                <FolderOpen size={14} />
              </Button>
              <Button size="sm" onClick={() => onOpenInBrowser([r.outputDir!])}>
                <Eye size={13} /> 查看结果
              </Button>
            </>
          )}
          {job.status === "queued" && (
            <Button size="sm" onClick={() => jobs.runSingle(job.id)} disabled={jobs.running}>
              <Play size={13} /> 解压
            </Button>
          )}
          {canRetry && (
            <Button size="sm" onClick={() => jobs.runSingle(job.id)} disabled={jobs.running}>
              <RotateCcw size={13} /> 重试
            </Button>
          )}
          {job.status !== "running" && (
            <Button size="sm" variant="ghost" onClick={() => jobs.remove(job.id)} title="从队列移除（不会删除文件）">
              <X size={14} />
            </Button>
          )}
        </div>
      </div>
      {(job.status === "needPassword" || (canRetry && job.report?.failed.some((f) => f.needPassword))) && (
        <div className="flex items-center gap-2 border-t border-amber-100 bg-amber-50/50 px-4 py-2.5">
          <KeyRound size={14} className="shrink-0 text-amber-600" />
          <span className="shrink-0 text-xs text-amber-800">为这个包补充密码：</span>
          <PasswordChips value={job.extraPasswords} onChange={(v) => jobs.setExtraPasswords(job.id, v)} placeholder="输入密码后回车，可多个" />
          <Button size="sm" variant="primary" disabled={jobs.running || !job.extraPasswords.length} onClick={() => jobs.runSingle(job.id)}>
            用新密码重试
          </Button>
        </div>
      )}
      {open && (
        <div className="border-t border-zinc-100 px-4 py-3">
          {r?.failed.length ? (
            <div className="mb-3 space-y-1">
              {r.failed.map((f) => (
                <div key={f.path} className="flex items-start gap-2 text-xs">
                  <span className={cx("shrink-0 rounded px-1.5 py-0.5", f.needPassword ? "bg-amber-100 text-amber-800" : "bg-red-50 text-red-700")}>
                    {f.needPassword ? "缺密码" : "失败"} · L{f.depth}
                  </span>
                  <span className="selectable min-w-0 break-all text-zinc-600">
                    {f.path} — {f.reason}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
          {r?.outputDir && (
            <div className="selectable mb-2 text-xs text-zinc-500">
              输出目录：<span className="font-mono text-zinc-700">{r.outputDir}</span>
              {r.usedPasswords.length > 0 && <span> · 命中密码 {r.usedPasswords.length} 个</span>}
            </div>
          )}
          <div className="selectable max-h-56 overflow-auto rounded-lg bg-zinc-950 p-3 font-mono text-[11.5px] leading-relaxed text-zinc-300">
            {job.logs.length === 0 && <div className="text-zinc-500">暂无日志</div>}
            {job.logs.map((l, i) => (
              <div key={i} className={cx(l.level === "error" && "text-red-400", l.level === "warn" && "text-amber-300", l.level === "success" && "text-emerald-400")}>
                <span className="text-zinc-600">L{l.depth} </span>
                {l.message}
              </div>
            ))}
          </div>
        </div>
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
  const [adv, setAdv] = useState(false);
  const list = jobs.jobs;
  const count = (s: JobStatus[]) => list.filter((j) => s.includes(j.status)).length;
  const queued = count(["queued"]);
  const retryable = count(["needPassword", "failed", "partial", "cancelled"]);
  const done = count(["success"]);
  const outputs = Array.from(new Set(list.map((j) => j.report?.outputDir).filter((x): x is string => !!x)));
  const set = <K extends keyof ExtractOptions>(k: K, v: ExtractOptions[K]) => setOptions({ ...options, [k]: v });

  const pickFiles = async () => {
    const p = await openDialog({ multiple: true, directory: false, title: "选择压缩包（可多选）" });
    if (p) jobs.addPaths(Array.isArray(p) ? p : [p]);
  };
  const pickDirs = async () => {
    const p = await openDialog({ multiple: true, directory: true, title: "选择文件夹（将扫描其中所有压缩包）" });
    if (p) jobs.addPaths(Array.isArray(p) ? p : [p]);
  };
  const pickOutput = async () => {
    const p = await openDialog({ multiple: false, directory: true, title: "选择输出根目录" });
    if (typeof p === "string") set("outputRoot", p);
  };

  return (
    <div className="mx-auto flex h-full max-w-5xl flex-col gap-4 overflow-auto px-6 py-5">
      {tools && !tools.sevenZip && (
        <div className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800">
          <AlertTriangle size={16} /> 没有检测到 7-Zip / NanaZip，无法解压。
          <Button size="sm" className="ml-auto" onClick={onOpenSettings}>
            去设置
          </Button>
        </div>
      )}

      {/* 拖拽区 */}
      <div
        className={cx(
          "flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 transition-all",
          list.length ? "py-6" : "py-14",
          dragging ? "border-zinc-900 bg-zinc-100" : "border-zinc-300 bg-white hover:border-zinc-400",
        )}
      >
        <div className={cx("mb-3 flex h-12 w-12 items-center justify-center rounded-2xl transition", dragging ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-600")}>
          <Upload size={22} />
        </div>
        <div className="text-[17px] font-semibold tracking-tight text-zinc-900">{dragging ? "松手，加入队列" : "拖入压缩包或文件夹，一键解到底"}</div>
        <div className="mt-1.5 text-[13px] text-zinc-500">多层嵌套 · 带密码 · 伪装后缀 · 分卷，自动识别；文件夹会扫描出里面全部压缩包</div>
        <div className="mt-4 flex gap-2">
          <Button onClick={pickFiles}>
            <FileArchive size={14} /> 选择压缩包
          </Button>
          <Button onClick={pickDirs}>
            <FolderInput size={14} /> 选择文件夹
          </Button>
        </div>
      </div>

      {/* 选项 */}
      <div className="rounded-xl border border-zinc-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5">
          <Toggle checked={options.cleanupIntermediate} onChange={(v) => set("cleanupIntermediate", v)} label="清理中间层压缩包" hint="只删除解压过程中产生的中间层压缩包，绝不删除你的原始压缩包" />
          <Toggle checked={options.flattenSingleDir} onChange={(v) => set("flattenSingleDir", v)} label="展平单层嵌套目录" hint="a/a/files → a/files" />
          <Toggle checked={options.removeJunk} onChange={(v) => set("removeJunk", v)} label="清理垃圾文件" hint="__MACOSX、.DS_Store、Thumbs.db、desktop.ini" />
          <Toggle checked={options.rememberPasswords} onChange={(v) => set("rememberPasswords", v)} label="记住命中的密码" />
          <button onClick={() => setAdv(!adv)} className="ml-auto flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-800">
            高级 {adv ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <KeyRound size={14} className="shrink-0 text-zinc-400" />
          <PasswordChips value={sessionPasswords} onChange={setSessionPasswords} placeholder="本次候选密码（回车添加，可多个；会和密码本、旁路密码文件一起自动尝试）" />
        </div>
        {adv && (
          <div className="mt-3 grid grid-cols-3 gap-4 border-t border-zinc-100 pt-3 text-[13px]">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-zinc-500">最大递归深度</span>
              <Input type="number" min={1} max={50} value={options.maxDepth} onChange={(e) => set("maxDepth", Math.max(1, Math.min(50, Number(e.target.value) || 10)))} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-zinc-500">累计解压体积上限（GB）</span>
              <Input
                type="number"
                min={1}
                value={Math.round(options.maxTotalBytes / 1024 ** 3)}
                onChange={(e) => set("maxTotalBytes", Math.max(1, Number(e.target.value) || 20) * 1024 ** 3)}
              />
            </label>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-zinc-500">输出位置</span>
              <div className="flex gap-1.5">
                <Button className="min-w-0 flex-1 justify-start" onClick={pickOutput} title={options.outputRoot ?? ""}>
                  <FolderOpen size={14} className="shrink-0" />
                  <span className="truncate">{options.outputRoot ?? "压缩包同目录（默认）"}</span>
                </Button>
                {options.outputRoot && (
                  <Button variant="ghost" onClick={() => set("outputRoot", null)} title="恢复默认">
                    <X size={14} />
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 队列 */}
      {list.length > 0 && (
        <div className="flex flex-col gap-2.5 pb-6">
          <div className="flex flex-wrap items-center gap-2">
            <div className="mr-auto text-[13px] text-zinc-500">
              <span className="font-semibold text-zinc-900">队列 {list.length}</span>
              {queued > 0 && <span> · 待解压 {queued}</span>}
              {done > 0 && <span className="text-emerald-700"> · 完成 {done}</span>}
              {retryable > 0 && <span className="text-amber-700"> · 待处理 {retryable}</span>}
            </div>
            {jobs.running ? (
              <Button variant="danger" onClick={jobs.stop}>
                <Square size={13} /> 停止
              </Button>
            ) : (
              <>
                <Button variant="primary" onClick={jobs.runAll} disabled={!queued}>
                  <Play size={14} /> 全部解压{queued ? ` (${queued})` : ""}
                </Button>
                <Button onClick={jobs.retryFailed} disabled={!retryable} title="用当前候选密码和各自补充的密码，批量重跑所有失败/缺密码项">
                  <RotateCcw size={14} /> 重试失败项{retryable ? ` (${retryable})` : ""}
                </Button>
              </>
            )}
            <Button onClick={() => onOpenInBrowser(outputs)} disabled={!outputs.length} title="把本次所有解压结果一起加载到「筛选与预览」">
              <Eye size={14} /> 全部结果去预览{outputs.length ? ` (${outputs.length})` : ""}
            </Button>
            <Button variant="ghost" onClick={jobs.clearDone} disabled={!done}>
              清空已完成
            </Button>
            <Button variant="ghost" onClick={jobs.clearAll} disabled={jobs.running} title="清空队列（不会删除任何文件）">
              <Trash2 size={14} />
            </Button>
          </div>
          {list.map((j) => (
            <JobRow key={j.id} job={j} jobs={jobs} onOpenInBrowser={onOpenInBrowser} />
          ))}
        </div>
      )}
    </div>
  );
}

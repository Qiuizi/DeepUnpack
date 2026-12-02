import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, ProgressBarStatus, UserAttentionType } from "@tauri-apps/api/window";
import { api, errText, EXPAND_PROGRESS_EVENT } from "./api";
import { uid } from "./format";
import { isDemo, isTauri } from "./env";
import { demoJobs, onDemoEvent } from "./demo";
import type { ExpandResult, ExtractEvent, ExtractOptions, ExtractReport, Job, ScanProgress } from "./types";
import { t } from "./i18n";

const MAX_LOGS = 400;

type Toast = (t: { kind: "info" | "success" | "error"; text: string; action?: { label: string; run: () => void } }) => void;

/** 正在扫描的文件夹（大目录扫描可能要几秒） */
export interface ScanState {
  folder: string;
  files: number;
  found: number;
}

export const baseName = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;

/** 多个输出目录 → 要打开的那个：只有一个就打开它；都在同一个父目录下就打开父目录 */
export function pickOutputToOpen(outputs: string[]): string | null {
  if (!outputs.length) return null;
  if (outputs.length === 1) return outputs[0];
  const parent = (p: string) => p.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "");
  const ps = new Set(outputs.map((o) => parent(o).toLowerCase()));
  return ps.size === 1 ? parent(outputs[0]) : outputs[0];
}

/** 任务栏进度条（Windows），失败静默 */
function taskbar(progress: number | null) {
  if (!isTauri) return;
  const w = getCurrentWindow();
  const p = progress == null ? w.setProgressBar({ status: ProgressBarStatus.None }) : w.setProgressBar({ status: ProgressBarStatus.Normal, progress: Math.max(1, Math.min(100, Math.round(progress))) });
  p.catch(() => {});
}

export function useJobs(options: ExtractOptions, sessionPasswords: string[], toast: Toast, onOpenFolder?: (folders: string[]) => void) {
  const [jobs, setJobs] = useState<Job[]>(() => (isDemo ? demoJobs() : []));
  const [running, setRunning] = useState(false);
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;
  const stopRef = useRef(false);
  const optsRef = useRef(options);
  optsRef.current = options;
  const pwRef = useRef(sessionPasswords);
  pwRef.current = sessionPasswords;
  const openRef = useRef(onOpenFolder);
  openRef.current = onOpenFolder;
  const [scan, setScan] = useState<ScanState | null>(null);
  const chainRef = useRef<Promise<unknown>>(Promise.resolve());
  const batchRef = useRef<string[]>([]);

  const patch = useCallback((id: string, f: (j: Job) => Partial<Job>) => {
    setJobs((xs) => xs.map((j) => (j.id === id ? { ...j, ...f(j) } : j)));
  }, []);

  useEffect(() => {
    const onEvent = (e: ExtractEvent) => {
      if (e.kind === "progress") {
        patch(e.jobId, () => ({ percent: e.percent ?? 0, depth: e.depth, current: e.current }));
      } else {
        patch(e.jobId, (j) => ({
          depth: Math.max(j.depth, e.depth),
          current: e.current ?? j.current,
          logs: [...j.logs, { t: Date.now(), level: e.level, depth: e.depth, message: e.message }].slice(-MAX_LOGS),
        }));
      }
    };
    if (isDemo) return onDemoEvent(onEvent);
    if (!isTauri) return;
    const un = listen<ExtractEvent>("extract://event", ({ payload }) => onEvent(payload));
    return () => {
      un.then((f) => f());
    };
  }, [patch]);

  // 文件夹扫描进度
  useEffect(() => {
    if (!isTauri) return;
    const un = listen<ScanProgress>(EXPAND_PROGRESS_EVENT, ({ payload }) =>
      setScan((s) => (s ? { folder: payload.folder, files: payload.files, found: payload.found } : s)),
    );
    return () => {
      un.then((f) => f());
    };
  }, []);

  const report = useCallback(
    (res: ExpandResult, added: number) => {
      const folders = res.folders;
      const found = folders.reduce((n, f) => n + f.found, 0);
      const already = res.items.length - added;
      const dupNote = already > 0 ? t("（{0} 个已在队列中）", already) : "";
      if (res.cancelled) {
        toast({ kind: "info", text: t("已取消扫描，已加入 {0} 个压缩包", added) });
      } else if (folders.length === 1 && found > 0 && res.items.length === found) {
        toast({ kind: "success", text: t("在文件夹「{0}」中找到 {1} 个压缩包", folders[0].name, found) + dupNote });
      } else if (folders.length > 1 && found > 0 && res.items.length === found) {
        toast({ kind: "success", text: t("在 {0} 个文件夹中找到 {1} 个压缩包", folders.length, found) + dupNote });
      } else if (added > 0) {
        toast({ kind: "success", text: t("已加入 {0} 个压缩包", added) + dupNote });
      } else if (res.items.length > 0) {
        toast({ kind: "info", text: t("这些压缩包已经在队列中了") });
      }
      const empty = folders.filter((f) => f.found === 0 && !res.cancelled);
      if (empty.length) {
        const open = () => openRef.current?.(empty.map((f) => f.path));
        toast({
          kind: "info",
          text: empty.length === 1 ? t("文件夹「{0}」里没有找到压缩包", empty[0].name) : t("{0} 个文件夹里没有找到压缩包", empty.length),
          action: openRef.current ? { label: t("在筛选预览中打开"), run: open } : undefined,
        });
      } else if (!folders.length && !res.items.length && !res.skipped.length) {
        toast({ kind: "info", text: t("没有发现压缩包") });
      }
      const denied = folders.reduce((n, f) => n + f.denied, 0);
      if (denied) toast({ kind: "info", text: t("已跳过 {0} 个无权限访问的文件夹或文件", denied) });
      if (res.skipped.length) toast({ kind: "info", text: t("{0} 个文件不是压缩包，已跳过", res.skipped.length) });
    },
    [toast],
  );

  const doAdd = useCallback(
    async (paths: string[]) => {
      // 单个文件瞬间完成，不闪“扫描中”；大文件夹 250ms 后显示进度条
      const timer = setTimeout(() => setScan({ folder: paths.length === 1 ? paths[0] : "", files: 0, found: 0 }), 250);
      try {
        const res = await api.expandInputs(paths, optsRef.current.scanSubfolders ?? true);
        const existing = new Set(jobsRef.current.map((j) => j.source.toLowerCase()));
        const fresh: Job[] = res.items
          .filter((it) => !existing.has(it.path.toLowerCase()))
          .map((it) => ({
            id: uid(),
            source: it.path,
            name: it.name,
            size: it.size,
            volumes: it.volumes,
            origin: it.origin ?? null,
            status: "queued",
            percent: 0,
            depth: 0,
            current: null,
            logs: [],
            extraPasswords: [],
          }));
        // 立即更新引用：紧接着的下一次入队（右键多选会连续推送）也能正确去重
        jobsRef.current = [...jobsRef.current, ...fresh];
        setJobs((xs) => {
          const have = new Set(xs.map((j) => j.source.toLowerCase()));
          return [...xs, ...fresh.filter((j) => !have.has(j.source.toLowerCase()))];
        });
        report(res, fresh.length);
        return fresh.length;
      } catch (e) {
        toast({ kind: "error", text: errText(e) });
        return 0;
      } finally {
        clearTimeout(timer);
        setScan(null);
      }
    },
    [report, toast],
  );

  /** 入队（串行执行，保证多次快速拖入 / 右键多选时顺序稳定、不重复） */
  const addPaths = useCallback(
    (paths: string[]): Promise<number> => {
      if (!paths.length) return Promise.resolve(0);
      const next = chainRef.current.then(() => doAdd(paths));
      chainRef.current = next.catch(() => 0);
      return next;
    },
    [doAdd],
  );

  const cancelScan = useCallback(() => {
    api.cancelExpand().catch(() => {});
  }, []);

  const runOne = useCallback(
    async (job: Job, mode: "fresh" | "retry") => {
      patch(job.id, () => ({ status: "running", percent: 0, current: null }));
      const passwords = [...job.extraPasswords, ...pwRef.current];
      let report: ExtractReport;
      try {
        const prev = job.report;
        // 失败项补密码重试；或中途取消后从输出目录里剩下的中间层继续（不会从头再解一遍）
        if (mode === "retry" && prev?.outputDir && (prev.failed.length || prev.status === "cancelled")) {
          const r = await api.retryJob(job.id, job.source, prev.outputDir, prev.failed, optsRef.current, passwords);
          report = {
            ...r,
            layers: Math.max(prev.layers, r.layers),
            archivesExtracted: prev.archivesExtracted + r.archivesExtracted,
            usedPasswords: Array.from(new Set([...prev.usedPasswords, ...r.usedPasswords])),
            elapsedMs: prev.elapsedMs + r.elapsedMs,
          };
        } else {
          report = await api.extractJob(job.id, job.source, optsRef.current, passwords);
        }
      } catch (e) {
        report = {
          source: job.source,
          outputDir: null,
          status: "failed",
          layers: 0,
          archivesExtracted: 0,
          filesCount: 0,
          totalBytes: 0,
          usedPasswords: [],
          failed: [{ path: job.source, reason: errText(e), needPassword: false, depth: 1 }],
          message: errText(e),
          elapsedMs: 0,
        };
      }
      patch(job.id, () => ({ status: report.status, report, percent: report.status === "success" ? 100 : 0, current: null }));
      return report;
    },
    [patch],
  );

  const runMany = useCallback(
    async (pick: (j: Job) => boolean, mode: "fresh" | "retry") => {
      if (running) return;
      setRunning(true);
      stopRef.current = false;
      let ok = 0;
      let bad = 0;
      const outputs: string[] = [];
      const ids = jobsRef.current.filter(pick).map((j) => j.id);
      batchRef.current = ids;
      taskbar(ids.length ? 0 : null);
      try {
        for (const id of ids) {
          if (stopRef.current) break;
          const job = jobsRef.current.find((j) => j.id === id);
          if (!job) continue;
          const r = await runOne(job, mode);
          if (r.status === "success") ok++;
          else if (r.status !== "cancelled") bad++;
          if ((r.status === "success" || r.status === "partial") && r.outputDir) outputs.push(r.outputDir);
          if (r.status === "cancelled") break;
        }
      } finally {
        setRunning(false);
        batchRef.current = [];
        taskbar(null);
      }
      if (ok + bad > 0) {
        toast({ kind: bad ? "info" : "success", text: t("批量完成：成功 {0} 个", ok) + (bad ? t("，待处理 {0} 个", bad) : "") });
        // 窗口不在前台时闪烁任务栏提醒
        if (isTauri && !document.hasFocus()) getCurrentWindow().requestUserAttention(UserAttentionType.Informational).catch(() => {});
        const target = !stopRef.current && optsRef.current.openOutputWhenDone ? pickOutputToOpen(outputs) : null;
        if (target) api.reveal(target).catch(() => {});
      }
    },
    [running, runOne, toast],
  );

  // 任务栏进度：已完成的项 + 当前项的百分比
  useEffect(() => {
    const ids = batchRef.current;
    if (!running || !ids.length) return;
    const inBatch = jobs.filter((j) => ids.includes(j.id));
    const done = inBatch.filter((j) => j.status !== "queued" && j.status !== "running" && j.report).length;
    const cur = inBatch.find((j) => j.status === "running");
    taskbar(((done + (cur ? cur.percent / 100 : 0)) / ids.length) * 100);
  }, [jobs, running]);

  const runAll = useCallback(() => runMany((j) => j.status === "queued", "fresh"), [runMany]);
  const retryFailed = useCallback(
    () => runMany((j) => j.status === "needPassword" || j.status === "failed" || j.status === "partial" || j.status === "cancelled", "retry"),
    [runMany],
  );
  const runSingle = useCallback(
    (id: string) => {
      const j = jobsRef.current.find((x) => x.id === id);
      if (!j) return;
      return runMany((x) => x.id === id, j.report ? "retry" : "fresh");
    },
    [runMany],
  );

  const stop = useCallback(() => {
    stopRef.current = true;
    api.cancelExtract();
  }, []);

  const keep = useCallback((f: (j: Job) => boolean) => {
    jobsRef.current = jobsRef.current.filter(f);
    setJobs((xs) => xs.filter(f));
  }, []);
  const remove = useCallback((id: string) => keep((j) => j.id !== id || j.status === "running"), [keep]);
  const clearDone = useCallback(() => keep((j) => j.status !== "success"), [keep]);
  const clearAll = useCallback(() => keep((j) => j.status === "running"), [keep]);
  const setExtraPasswords = useCallback((id: string, pws: string[]) => patch(id, () => ({ extraPasswords: pws })), [patch]);

  return { jobs, running, scan, cancelScan, addPaths, runAll, retryFailed, runSingle, stop, remove, clearDone, clearAll, setExtraPasswords };
}

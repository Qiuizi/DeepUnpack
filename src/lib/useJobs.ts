import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, errText } from "./api";
import { uid } from "./format";
import { isDemo, isTauri } from "./env";
import { demoJobs, onDemoEvent } from "./demo";
import type { ExtractEvent, ExtractOptions, ExtractReport, Job } from "./types";
import { t } from "./i18n";

const MAX_LOGS = 400;

export function useJobs(options: ExtractOptions, sessionPasswords: string[], toast: (t: { kind: "info" | "success" | "error"; text: string }) => void) {
  const [jobs, setJobs] = useState<Job[]>(() => (isDemo ? demoJobs() : []));
  const [running, setRunning] = useState(false);
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;
  const stopRef = useRef(false);
  const optsRef = useRef(options);
  optsRef.current = options;
  const pwRef = useRef(sessionPasswords);
  pwRef.current = sessionPasswords;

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

  const addPaths = useCallback(
    async (paths: string[]) => {
      if (!paths.length) return 0;
      try {
        const res = await api.expandInputs(paths);
        const existing = new Set(jobsRef.current.map((j) => j.source.toLowerCase()));
        const fresh: Job[] = res.items
          .filter((it) => !existing.has(it.path.toLowerCase()))
          .map((it) => ({
            id: uid(),
            source: it.path,
            name: it.name,
            size: it.size,
            volumes: it.volumes,
            status: "queued",
            percent: 0,
            depth: 0,
            current: null,
            logs: [],
            extraPasswords: [],
          }));
        setJobs((xs) => [...xs, ...fresh]);
        if (fresh.length) toast({ kind: "success", text: t("已加入 {0} 个压缩包", fresh.length) + (res.items.length > fresh.length ? t("（{0} 个已在队列中）", res.items.length - fresh.length) : "") });
        else if (!res.items.length) toast({ kind: "info", text: t("没有发现压缩包") });
        if (res.skipped.length) toast({ kind: "info", text: t("{0} 个文件不是压缩包，已跳过", res.skipped.length) });
        return fresh.length;
      } catch (e) {
        toast({ kind: "error", text: errText(e) });
        return 0;
      }
    },
    [toast],
  );

  const runOne = useCallback(
    async (job: Job, mode: "fresh" | "retry") => {
      patch(job.id, () => ({ status: "running", percent: 0, current: null }));
      const passwords = [...job.extraPasswords, ...pwRef.current];
      let report: ExtractReport;
      try {
        const prev = job.report;
        if (mode === "retry" && prev?.outputDir && prev.failed.length) {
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
      try {
        const ids = jobsRef.current.filter(pick).map((j) => j.id);
        for (const id of ids) {
          if (stopRef.current) break;
          const job = jobsRef.current.find((j) => j.id === id);
          if (!job) continue;
          const r = await runOne(job, mode);
          if (r.status === "success") ok++;
          else if (r.status !== "cancelled") bad++;
          if (r.status === "cancelled") break;
        }
      } finally {
        setRunning(false);
      }
      if (ok + bad > 0) toast({ kind: bad ? "info" : "success", text: t("批量完成：成功 {0} 个", ok) + (bad ? t("，待处理 {0} 个", bad) : "") });
    },
    [running, runOne, toast],
  );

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

  const remove = useCallback((id: string) => setJobs((xs) => xs.filter((j) => j.id !== id || j.status === "running")), []);
  const clearDone = useCallback(() => setJobs((xs) => xs.filter((j) => j.status !== "success")), []);
  const clearAll = useCallback(() => setJobs((xs) => xs.filter((j) => j.status === "running")), []);
  const setExtraPasswords = useCallback((id: string, pws: string[]) => patch(id, () => ({ extraPasswords: pws })), [patch]);

  return { jobs, running, addPaths, runAll, retryFailed, runSingle, stop, remove, clearDone, clearAll, setExtraPasswords };
}

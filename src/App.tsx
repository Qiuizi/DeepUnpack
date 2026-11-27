import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { KeyRound, PackageOpen, Settings2 } from "lucide-react";
import { api, errText } from "./lib/api";
import { cx } from "./lib/format";
import { useJobs } from "./lib/useJobs";
import { DEFAULT_OPTIONS, type ExtractOptions, type Tools } from "./lib/types";
import { useToast } from "./components/ui";
import { PasswordDialog } from "./components/PasswordDialog";
import { SettingsDialog } from "./components/SettingsDialog";
import UnpackPage from "./pages/UnpackPage";
import BrowsePage from "./pages/BrowsePage";
import RenamePage from "./pages/RenamePage";

export type Tab = "unpack" | "browse" | "rename";

const TABS: { id: Tab; n: number; label: string }[] = [
  { id: "unpack", n: 1, label: "一键解到底" },
  { id: "browse", n: 2, label: "筛选与预览" },
  { id: "rename", n: 3, label: "批量重命名" },
];

export default function App() {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("unpack");
  const [options, setOptions] = useState<ExtractOptions>(DEFAULT_OPTIONS);
  const [sessionPasswords, setSessionPasswords] = useState<string[]>([]);
  const [browseRoots, setBrowseRoots] = useState<string[]>([]);
  const [renamePaths, setRenamePaths] = useState<string[]>([]);
  const [showPw, setShowPw] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [tools, setTools] = useState<Tools | null>(null);
  const [dragging, setDragging] = useState(false);
  const jobs = useJobs(options, sessionPasswords, toast);

  const refreshTools = useCallback(() => {
    api.detectTools().then(setTools).catch((e) => toast({ kind: "error", text: errText(e) }));
  }, [toast]);

  useEffect(() => {
    api
      .getSettings()
      .then((s) => s.options && setOptions({ ...DEFAULT_OPTIONS, ...s.options }))
      .catch(() => {});
    refreshTools();
  }, [refreshTools]);

  const updateOptions = useCallback((o: ExtractOptions) => {
    setOptions(o);
    api
      .getSettings()
      .then((s) => api.saveSettings({ ...s, options: o }))
      .catch(() => {});
  }, []);

  // 全局拖放：按当前页面分发
  const tabRef = useRef(tab);
  tabRef.current = tab;
  useEffect(() => {
    const un = getCurrentWebview().onDragDropEvent((ev) => {
      const p = ev.payload;
      if (p.type === "enter" || p.type === "over") setDragging(true);
      else if (p.type === "leave") setDragging(false);
      else if (p.type === "drop") {
        setDragging(false);
        const paths = p.paths;
        if (!paths.length) return;
        if (tabRef.current === "unpack") jobs.addPaths(paths);
        else if (tabRef.current === "browse") setBrowseRoots(paths);
        else setRenamePaths((xs) => Array.from(new Set([...xs, ...paths])));
      }
    });
    return () => {
      un.then((f) => f());
    };
  }, [jobs.addPaths]);

  const openInBrowser = useCallback((roots: string[]) => {
    setBrowseRoots(roots);
    setTab("browse");
  }, []);

  const sendToRename = useCallback((paths: string[]) => {
    setRenamePaths(paths);
    setTab("rename");
  }, []);

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-14 shrink-0 items-center gap-4 border-b border-zinc-200/80 bg-white/80 px-5 backdrop-blur">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900 text-white">
            <PackageOpen size={16} strokeWidth={2.2} />
          </div>
          <div className="text-[15px] font-semibold tracking-tight">
            DeepUnpack <span className="font-normal text-zinc-400">·</span> <span className="text-zinc-600">解到底</span>
          </div>
        </div>
        <nav className="mx-auto flex items-center gap-1 rounded-xl bg-zinc-100 p-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cx(
                "flex h-8 items-center gap-2 rounded-lg px-3.5 text-[13px] font-medium transition-all",
                tab === t.id ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-800",
              )}
            >
              <span
                className={cx(
                  "flex h-4.5 w-4.5 items-center justify-center rounded-full text-[11px]",
                  tab === t.id ? "bg-zinc-900 text-white" : "bg-zinc-300/70 text-zinc-600",
                )}
              >
                {t.n}
              </span>
              {t.label}
              {t.id === "unpack" && jobs.running && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />}
              {t.id === "rename" && renamePaths.length > 0 && <span className="text-xs text-zinc-400">{renamePaths.length}</span>}
            </button>
          ))}
        </nav>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setShowPw(true)}
            className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
          >
            <KeyRound size={15} /> 密码本
          </button>
          <button
            onClick={() => setShowSettings(true)}
            title="设置"
            className={cx(
              "relative flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900",
            )}
          >
            <Settings2 size={16} />
            {tools && !tools.sevenZip && <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-red-500" />}
          </button>
        </div>
      </header>

      <main className="min-h-0 flex-1">
        <div className={cx("h-full", tab !== "unpack" && "hidden")}>
          <UnpackPage
            jobs={jobs}
            options={options}
            setOptions={updateOptions}
            sessionPasswords={sessionPasswords}
            setSessionPasswords={setSessionPasswords}
            dragging={dragging && tab === "unpack"}
            tools={tools}
            onOpenSettings={() => setShowSettings(true)}
            onOpenInBrowser={openInBrowser}
          />
        </div>
        <div className={cx("h-full", tab !== "browse" && "hidden")}>
          <BrowsePage roots={browseRoots} setRoots={setBrowseRoots} onSendToRename={sendToRename} active={tab === "browse"} dragging={dragging && tab === "browse"} />
        </div>
        <div className={cx("h-full", tab !== "rename" && "hidden")}>
          <RenamePage paths={renamePaths} setPaths={setRenamePaths} active={tab === "rename"} dragging={dragging && tab === "rename"} />
        </div>
      </main>

      <PasswordDialog open={showPw} onClose={() => setShowPw(false)} />
      <SettingsDialog open={showSettings} onClose={() => setShowSettings(false)} tools={tools} onChanged={refreshTools} />
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { Copy, KeyRound, Minus, Monitor, Moon, Settings, Square, Sun, WandSparkles, X } from "lucide-react";
import { AppLogo } from "./components/AppLogo";
import { api, errText, OPEN_PATHS_EVENT } from "./lib/api";
import { cx } from "./lib/format";
import { useJobs } from "./lib/useJobs";
import { demoRenamePaths, demoSessionPasswords, DEMO_ROOT } from "./lib/demo";
import { demoPage, demoTour, isDemo, isTauri } from "./lib/env";
import { useTheme, type ThemeMode } from "./lib/theme";
import { DEFAULT_OPTIONS, type ExtractOptions, type Tools } from "./lib/types";
import { Segmented, useToast } from "./components/ui";
import { PasswordDialog } from "./components/PasswordDialog";
import { GuessDialog } from "./components/GuessDialog";
import { SettingsDialog } from "./components/SettingsDialog";
import UnpackPage from "./pages/UnpackPage";
import BrowsePage from "./pages/BrowsePage";
import RenamePage from "./pages/RenamePage";
import { t, useI18n } from "./lib/i18n";
import pkg from "../package.json";
import { checkForUpdate, getAutoCheck } from "./lib/updater";

export type Tab = "unpack" | "browse" | "rename";

const LEGACY_MAX_TOTAL_BYTES = 20 * 1024 ** 3;

const THEME_NEXT: Record<ThemeMode, ThemeMode> = { system: "light", light: "dark", dark: "system" };
const THEME_META: Record<ThemeMode, { icon: typeof Sun; label: string }> = {
  system: { icon: Monitor, label: "外观：跟随系统" },
  light: { icon: Sun, label: "外观：浅色" },
  dark: { icon: Moon, label: "外观：深色" },
};

function Count({ n, active }: { n: number; active?: boolean }) {
  if (!n) return null;
  return (
    <span className={cx("tnum min-w-[16px] rounded-full px-1 text-center text-[10.5px] leading-[16px] font-semibold", active ? "bg-accent text-white" : "bg-hover text-ink-2")}>
      {n > 999 ? "999+" : n}
    </span>
  );
}

function WindowControls() {
  const [max, setMax] = useState(false);
  useEffect(() => {
    if (!isTauri) return;
    const w = getCurrentWindow();
    w.isMaximized().then(setMax).catch(() => {});
    const un = w.onResized(() => w.isMaximized().then(setMax).catch(() => {}));
    return () => {
      un.then((f) => f());
    };
  }, []);
  if (!isTauri) return null;
  const w = getCurrentWindow();
  const base = "du-ease flex h-8 w-10 items-center justify-center rounded-[8px] text-ink-2 hover:bg-hover hover:text-ink";
  return (
    <div className="ml-1 flex items-center gap-0.5 border-l border-hairline pl-2">
      <button className={base} onClick={() => w.minimize()} title={t("最小化")} aria-label={t("最小化")}>
        <Minus size={15} strokeWidth={1.6} />
      </button>
      <button className={base} onClick={() => w.toggleMaximize()} title={max ? t("还原") : t("最大化")} aria-label={max ? t("还原") : t("最大化")}>
        {max ? <Copy size={12.5} strokeWidth={1.6} className="-scale-x-100" /> : <Square size={12} strokeWidth={1.6} />}
      </button>
      <button className="du-ease flex h-8 w-10 items-center justify-center rounded-[8px] text-ink-2 hover:bg-danger hover:text-white" onClick={() => w.close()} title={t("关闭")} aria-label={t("关闭")}>
        <X size={16} strokeWidth={1.6} />
      </button>
    </div>
  );
}

export default function App() {
  const toast = useToast();
  useI18n(); // 订阅语言切换：语言变化时整棵界面重新渲染
  const [theme, setTheme] = useTheme();
  const [tab, setTab] = useState<Tab>(demoPage ?? "unpack");
  const [options, setOptions] = useState<ExtractOptions>(DEFAULT_OPTIONS);
  const [sessionPasswords, setSessionPasswords] = useState<string[]>(isDemo ? demoSessionPasswords : []);
  const [browseRoots, setBrowseRoots] = useState<string[]>(isDemo ? [DEMO_ROOT] : []);
  const [renamePaths, setRenamePaths] = useState<string[]>(isDemo ? demoRenamePaths : []);
  const [browseSel, setBrowseSel] = useState(0);
  const [showPw, setShowPw] = useState(false);
  const [showGuess, setShowGuess] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [tools, setTools] = useState<Tools | null>(null);
  const [dragging, setDragging] = useState(false);
  const [renameDrop, setRenameDrop] = useState<{ paths: string[]; n: number } | null>(null);
  const [checkUpdateOnOpen, setCheckUpdateOnOpen] = useState(false);
  const openFoldersRef = useRef<(folders: string[]) => void>(() => {});
  const jobs = useJobs(options, sessionPasswords, toast, (folders) => openFoldersRef.current(folders));

  const refreshTools = useCallback(() => {
    api.detectTools().then(setTools).catch((e) => toast({ kind: "error", text: errText(e) }));
  }, [toast]);

  useEffect(() => {
    api
      .getSettings()
      .then((s) => {
        if (!s.options) return;
        const o = { ...DEFAULT_OPTIONS, ...s.options };
        // 旧版默认上限 20 GB 太小（大包里套大包就会误判超限），自动迁移到新默认值
        if (o.maxTotalBytes === LEGACY_MAX_TOTAL_BYTES) o.maxTotalBytes = DEFAULT_OPTIONS.maxTotalBytes;
        setOptions(o);
      })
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

  // 启动后静默检查一次更新（失败 / 离线时不打扰）
  useEffect(() => {
    if (!isTauri || !getAutoCheck()) return;
    const id = setTimeout(() => {
      checkForUpdate(pkg.version)
        .then((u) => {
          if (u.hasUpdate)
            toast({
              kind: "info",
              text: t("发现新版本 v{0}", u.latest),
              action: {
                label: t("查看"),
                run: () => {
                  setCheckUpdateOnOpen(true);
                  setShowSettings(true);
                },
              },
            });
        })
        .catch(() => {});
    }, 4000);
    return () => clearTimeout(id);
  }, [toast]);

  // 全局拖放：按当前页面分发
  const tabRef = useRef(tab);
  tabRef.current = tab;
  useEffect(() => {
    if (!isTauri) return;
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
        // 重命名页：文件夹会按页面上的选项展开成其中的文件（可含子文件夹 / 文件夹本身）
        else setRenameDrop((d) => ({ paths, n: (d?.n ?? 0) + 1 }));
      }
    });
    return () => {
      un.then((f) => f());
    };
  }, [jobs.addPaths]);

  // 右键菜单 / 命令行传入的路径：后端先把路径放进待处理队列，再发通知；前端在监听就绪后
  // 主动取一次（冷启动时多选右键会同时拉起多个进程，通知可能早于页面加载），之后每次收到通知再取。
  // 连续的通知合并 200ms 再入队，多选 N 项只弹一次结果提示。
  useEffect(() => {
    if (!isTauri) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const drain = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        api
          .takeStartupPaths()
          .then((paths) => {
            if (!paths.length) return;
            setTab("unpack");
            jobs.addPaths(paths);
          })
          .catch(() => {});
      }, 200);
    };
    const un = listen(OPEN_PATHS_EVENT, drain);
    un.then(drain);
    return () => {
      clearTimeout(timer);
      un.then((f) => f());
    };
  }, [jobs.addPaths]);

  // 实操动图录制：由 Playwright 脚本模拟「拖入」（仅 ?demo=tour）
  useEffect(() => {
    if (!demoTour) return;
    const w = window as unknown as { __demoDrop?: (paths: string[]) => Promise<void> };
    w.__demoDrop = async (paths: string[]) => {
      setDragging(true);
      await new Promise((r) => setTimeout(r, 650));
      setDragging(false);
      await jobs.addPaths(paths);
    };
    return () => {
      delete w.__demoDrop;
    };
  }, [jobs.addPaths]);

  const openInBrowser = useCallback((roots: string[]) => {
    setBrowseRoots(roots);
    setTab("browse");
  }, []);
  openFoldersRef.current = openInBrowser;

  const sendToRename = useCallback((paths: string[]) => {
    setRenamePaths(paths);
    setTab("rename");
  }, []);

  const activeJobs = jobs.jobs.filter((j) => j.status === "queued" || j.status === "running").length;
  const ThemeIcon = THEME_META[theme].icon;
  const iconBtn = "du-ease relative flex h-8 w-8 items-center justify-center rounded-[8px] text-ink-2 hover:bg-hover hover:text-ink";

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header
        data-tauri-drag-region
        className="du-glass relative z-30 grid h-[52px] shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-hairline pr-2 pl-4"
      >
        <div data-tauri-drag-region className="flex min-w-0 items-center gap-2.5">
          <AppLogo size={22} className="pointer-events-none shrink-0" />
          <span data-tauri-drag-region className="truncate text-[14px] font-semibold tracking-[-0.01em] text-ink">
            DeepUnpack
          </span>
        </div>

        <Segmented<Tab>
          size="lg"
          value={tab}
          onChange={setTab}
          options={[
            { value: "unpack", label: t("解到底"), badge: <Count n={activeJobs} active={jobs.running} /> },
            { value: "browse", label: t("筛选预览"), badge: <Count n={browseSel} /> },
            { value: "rename", label: t("批量重命名"), badge: <Count n={renamePaths.length} /> },
          ]}
        />

        <div data-tauri-drag-region className="flex items-center justify-end gap-0.5">
          <button className={iconBtn} onClick={() => setTheme(THEME_NEXT[theme])} title={t("{0}（点击切换）", t(THEME_META[theme].label))} aria-label={t(THEME_META[theme].label)}>
            <ThemeIcon size={16} strokeWidth={1.75} />
          </button>
          <button className={iconBtn} onClick={() => setShowPw(true)} title={t("密码本")} aria-label={t("密码本")}>
            <KeyRound size={16} strokeWidth={1.75} />
          </button>
          <button className={iconBtn} onClick={() => setShowGuess(true)} title={t("密码猜测")} aria-label={t("密码猜测")}>
            <WandSparkles size={16} strokeWidth={1.75} />
          </button>
          <button className={iconBtn} onClick={() => setShowSettings(true)} title={t("设置")} aria-label={t("设置")}>
            <Settings size={16} strokeWidth={1.75} />
            {tools && !tools.sevenZip && <span className="absolute top-1.5 right-1.5 h-[7px] w-[7px] rounded-full bg-danger ring-2 ring-surface" />}
          </button>
          <WindowControls />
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
          <BrowsePage
            roots={browseRoots}
            setRoots={setBrowseRoots}
            onSendToRename={sendToRename}
            onSelectionChange={setBrowseSel}
            active={tab === "browse"}
            dragging={dragging && tab === "browse"}
          />
        </div>
        <div className={cx("h-full", tab !== "rename" && "hidden")}>
          <RenamePage paths={renamePaths} setPaths={setRenamePaths} active={tab === "rename"} dragging={dragging && tab === "rename"} dropped={renameDrop} />
        </div>
      </main>

      <PasswordDialog open={showPw} onClose={() => setShowPw(false)} />
      <GuessDialog open={showGuess} onClose={() => setShowGuess(false)} options={options} />
      <SettingsDialog
        open={showSettings}
        onClose={() => {
          setShowSettings(false);
          setCheckUpdateOnOpen(false);
        }}
        checkUpdateOnOpen={checkUpdateOnOpen}
        tools={tools}
        onChanged={refreshTools}
        theme={theme}
        setTheme={setTheme}
        options={options}
        setOptions={updateOptions}
      />
    </div>
  );
}

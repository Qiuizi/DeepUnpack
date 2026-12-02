import { useEffect, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { ArrowUpCircle, CheckCircle2, ClipboardPaste, Download, ExternalLink, FolderOpen, Loader2, PackageCheck, RefreshCw, WifiOff, XCircle } from "lucide-react";
import pkg from "../../package.json";
import { api, errText, LATEST_RELEASE_URL, REPO_URL, WEBSITE_URL } from "../lib/api";
import type { ThemeMode } from "../lib/theme";
import { CODE_PAGES, type CodePage, type ContextMenuStatus, type EngineSource, type ExtractOptions, type Settings, type Tools } from "../lib/types";
import { checkForUpdate, getAutoCheck, installUpdate, setAutoCheck, type UpdateInfo } from "../lib/updater";
import { Button, Dialog, Group, Kbd, Row, Segmented, Switch, useToast } from "./ui";
import { t, tIn, useI18n, type Lang } from "../lib/i18n";
import { isTauri } from "../lib/env";

const SOURCE_LABEL: Record<EngineSource, string> = {
  bundled: "内置 7-Zip 引擎（开箱即用）",
  custom: "自定义路径",
  env: "环境变量 DEEPUNPACK_7Z",
  system: "系统已安装的 7-Zip / NanaZip",
};

const SHORTCUTS: [string[], string][] = [
  [["Space"], "快速预览"],
  [["Ctrl", "A"], "全选"],
  [["Ctrl", "F"], "搜索文件名"],
  [["F2"], "改名"],
  [["← →"], "预览中切换"],
  [["Del"], "移至回收站"],
];

export function SettingsDialog({
  open,
  onClose,
  tools,
  onChanged,
  theme,
  setTheme,
  options,
  setOptions,
  checkUpdateOnOpen = false,
}: {
  checkUpdateOnOpen?: boolean;
  open: boolean;
  onClose: () => void;
  tools: Tools | null;
  onChanged: () => void;
  theme: ThemeMode;
  setTheme: (m: ThemeMode) => void;
  options: ExtractOptions;
  setOptions: (o: ExtractOptions) => void;
}) {
  const toast = useToast();
  const { lang, setLang } = useI18n();
  const [s, setS] = useState<Settings>({ sevenZipPath: "", ffmpegPath: "", options: null });
  const [menu, setMenu] = useState<ContextMenuStatus | null>(null);
  const [menuBusy, setMenuBusy] = useState(false);
  const [upd, setUpd] = useState<{ state: "idle" | "checking" | "done" | "offline" | "installing"; info?: UpdateInfo; percent?: number | null }>({ state: "idle" });
  const [autoCheck, setAutoCheckState] = useState(getAutoCheck);

  const runCheck = async () => {
    setUpd({ state: "checking" });
    try {
      const info = await checkForUpdate(pkg.version);
      setUpd({ state: "done", info });
    } catch {
      setUpd({ state: "offline" });
    }
  };

  const install = async () => {
    setUpd((u) => ({ ...u, state: "installing", percent: null }));
    try {
      await installUpdate((percent) => setUpd((u) => ({ ...u, state: "installing", percent })));
    } catch (e) {
      toast({ kind: "error", text: t("应用内更新失败，已为你打开下载页：{0}", errText(e)) });
      api.open(upd.info?.url ?? LATEST_RELEASE_URL).catch(() => {});
      setUpd((u) => ({ ...u, state: "done" }));
    }
  };
  // 从“发现新版本”提示点进来时直接检查一次，免得再点一下才看到更新内容
  useEffect(() => {
    if (open && checkUpdateOnOpen && (upd.state === "idle" || upd.state === "offline")) runCheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, checkUpdateOnOpen]);

  useEffect(() => {
    if (!open) return;
    api.getSettings().then(setS).catch(() => {});
    api.contextMenuStatus().then(setMenu).catch(() => setMenu(null));
  }, [open]);

  const toggleMenu = async (enabled: boolean) => {
    setMenuBusy(true);
    try {
      const st = await api.setContextMenu(enabled, t("用 DeepUnpack 解到底"));
      setMenu(st);
      toast({ kind: "success", text: enabled ? t("已添加到资源管理器右键菜单") : t("已从右键菜单移除") });
    } catch (e) {
      toast({ kind: "error", text: errText(e) });
    } finally {
      setMenuBusy(false);
    }
  };

  const changeLang = async (l: Lang) => {
    setLang(l);
    // 右键菜单文案跟随界面语言
    // 只更新指向本程序的菜单，不去改另一份安装版 / 便携版注册的菜单
    if (menu?.enabled && menu.upToDate) {
      api.setContextMenu(true, tIn(l, "用 DeepUnpack 解到底")).then(setMenu).catch(() => {});
    }
  };

  const menuDesc = !menu
    ? t("正在读取注册状态…")
    : !menu.supported
      ? t("仅 Windows 可用")
      : menu.enabled
        ? menu.upToDate
          ? t("已注册：在文件、文件夹或文件夹空白处右键 →「用 DeepUnpack 解到底」")
          : menu.complete
            ? t("已注册，但指向其他位置的程序：{0}", menu.command ?? "")
            : t("已注册，但缺少「文件夹空白处」菜单，点「修复」补齐")
        : t("未注册。开启后可在文件、文件夹或文件夹空白处右键直接解到底（仅当前用户，无需管理员）");

  const pick = async (key: "sevenZipPath" | "ffmpegPath") => {
    const p = await openDialog({ multiple: false, directory: false, filters: [{ name: t("可执行文件"), extensions: ["exe"] }] }).catch(() => null);
    if (typeof p === "string") setS({ ...s, [key]: p });
  };

  const save = async () => {
    try {
      const cur = await api.getSettings();
      await api.saveSettings({ ...cur, sevenZipPath: s.sevenZipPath, ffmpegPath: s.ffmpegPath });
      onChanged();
      toast({ kind: "success", text: t("设置已保存") });
      onClose();
    } catch (e) {
      toast({ kind: "error", text: errText(e) });
    }
  };

  const Status = ({ ok, text }: { ok: boolean; text: string }) => (
    <span className="flex min-w-0 items-center gap-1">
      {ok ? <CheckCircle2 size={12} strokeWidth={2} className="shrink-0 text-ok" /> : <XCircle size={12} strokeWidth={2} className="shrink-0 text-danger" />}
      <span className="selectable truncate">{text}</span>
    </span>
  );

  const pathInput = (k: "sevenZipPath" | "ffmpegPath", placeholder: string) => (
    <div className="flex gap-1.5 px-3.5 pb-3">
      <input
        value={s[k]}
        onChange={(e) => setS({ ...s, [k]: e.target.value })}
        placeholder={placeholder}
        className="du-ease h-8 min-w-0 flex-1 rounded-[8px] border border-hairline bg-surface px-2.5 font-mono text-[12px] text-ink outline-none placeholder:font-sans placeholder:text-ink-3 focus:border-accent focus:ring-3 focus:ring-accent-soft"
      />
      <Button size="icon" onClick={() => pick(k)} title={t("浏览…")}>
        <FolderOpen size={14} strokeWidth={1.75} />
      </Button>
    </div>
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("设置")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("取消")}
          </Button>
          <Button variant="primary" onClick={save}>
            {t("保存")}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Group title={t("外观")}>
          <Row label={t("语言")} desc="Language">
            <Segmented<Lang>
              size="sm"
              value={lang}
              onChange={changeLang}
              options={[
                { value: "zh", label: "简体中文" },
                { value: "en", label: "English" },
              ]}
            />
          </Row>
          <Row label={t("主题")}>
            <Segmented<ThemeMode>
              size="sm"
              value={theme}
              onChange={setTheme}
              options={[
                { value: "system", label: t("跟随系统") },
                { value: "light", label: t("浅色") },
                { value: "dark", label: t("深色") },
              ]}
            />
          </Row>
        </Group>

        <Group title={t("引擎")} footer={t("路径留空时自动选择：自定义路径 → 内置 7-Zip → 系统安装的 7-Zip / NanaZip。FFmpeg 只用于生成视频缩略图，没有也能正常播放。")}>
          <div>
            <Row
              label={
                <span className="flex items-center gap-2 whitespace-nowrap">
                  {t("解压引擎（7-Zip）")}
                  {tools?.sevenZipBundled && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2 py-px text-[11px] font-medium text-ok">
                      <PackageCheck size={11} strokeWidth={2} /> {t("内置 · 开箱即用")}
                    </span>
                  )}
                </span>
              }
              desc={
                <Status
                  ok={!!tools?.sevenZip}
                  text={
                    tools?.sevenZip
                      ? `${tools.sevenZipSource ? t(SOURCE_LABEL[tools.sevenZipSource]) + " · " : ""}${tools.sevenZipVersion ?? ""} · ${tools.sevenZip}`
                      : t("未检测到 7-Zip 引擎，请重新安装 DeepUnpack 或指定 7z.exe")
                  }
                />
              }
            />
            {pathInput("sevenZipPath", t("留空使用内置引擎，例如 C:\\Program Files\\7-Zip\\7z.exe"))}
          </div>
          <div>
            <Row label={t("视频缩略图（FFmpeg，可选）")} desc={<Status ok={!!tools?.ffmpeg} text={tools?.ffmpeg ?? t("未检测到：视频仍可播放，只是没有缩略图")} />} />
            {pathInput("ffmpegPath", t("自动从 PATH 探测 ffmpeg.exe"))}
          </div>
        </Group>

        <Group title={t("系统集成")} footer={t("右键菜单写入当前用户注册表 HKCU\\Software\\Classes，随时可关闭；多选文件 / 文件夹时会一起加入队列，文件夹会扫描出其中全部压缩包。")}>
          <Row label={t("Windows 资源管理器右键菜单")} desc={<span title={menu?.command ?? undefined}>{menuDesc}</span>}>
            {menuBusy ? (
              <Loader2 size={16} strokeWidth={1.9} className="animate-spin text-ink-3" />
            ) : (
              <Switch checked={!!menu?.enabled} onChange={toggleMenu} label={t("Windows 资源管理器右键菜单")} />
            )}
          </Row>
          {menu?.enabled && !menu.upToDate && (
            <Row label={t("指向当前程序")} desc={menu.exePath}>
              <Button size="sm" onClick={() => toggleMenu(true)} disabled={!isTauri || menuBusy}>
                {t("修复")}
              </Button>
            </Row>
          )}
        </Group>

        <Group title={t("解压")} footer={t("代码页只对 ZIP 生效（7z / RAR 自带 Unicode 文件名，不受影响）；已经解出的乱码文件名可在「批量重命名 → 修复文件名乱码」里一键还原。")}>
          <Row
            label={
              <span className="flex items-center gap-1.5">
                <ClipboardPaste size={13} strokeWidth={1.9} className="text-ink-3" /> {t("解压时自动尝试剪贴板密码")}
              </span>
            }
            desc={t("兼容「提取码: xxxx」「解压密码：xxxx」与纯密码；只在本机内存中使用")}
          >
            <Switch checked={options.useClipboard} onChange={(v) => setOptions({ ...options, useClipboard: v })} label={t("解压时自动尝试剪贴板密码")} />
          </Row>
          <Row label={t("ZIP 文件名编码")} desc={t(CODE_PAGES.find((c) => c.value === options.codePage)?.hint ?? "")}>
            <select
              value={options.codePage}
              onChange={(e) => setOptions({ ...options, codePage: e.target.value as CodePage })}
              className="du-ease h-7 rounded-[7px] border border-hairline bg-surface px-2 text-[12.5px] text-ink outline-none focus:border-accent"
              aria-label={t("ZIP 文件名编码")}
            >
              {CODE_PAGES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.value === "auto" ? t("自动（推荐）") : `${c.label} · ${c.hint}`}
                </option>
              ))}
            </select>
          </Row>
        </Group>

        <Group title={t("更新")} footer={t("有签名更新清单时可在应用内一键下载安装；否则会查询 GitHub Releases 并引导你前往下载页。")}>
          <Row
            label={
              <span className="flex items-center gap-2">
                {t("当前版本 v{0}", pkg.version)}
                {upd.state === "done" && upd.info && !upd.info.hasUpdate && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2 py-px text-[11px] font-medium text-ok">
                    <CheckCircle2 size={11} strokeWidth={2} /> {t("已是最新")}
                  </span>
                )}
                {upd.state === "done" && upd.info?.hasUpdate && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-px text-[11px] font-medium text-accent">
                    <ArrowUpCircle size={11} strokeWidth={2} /> {t("发现新版本 v{0}", upd.info.latest)}
                  </span>
                )}
              </span>
            }
            desc={
              upd.state === "checking"
                ? t("正在检查更新…")
                : upd.state === "offline"
                  ? (
                      <span className="inline-flex items-center gap-1 text-warn">
                        <WifiOff size={11} strokeWidth={2} /> {t("暂时无法连接 GitHub，请稍后重试或手动前往下载页")}
                      </span>
                    )
                  : upd.state === "installing"
                    ? upd.percent != null
                      ? t("正在下载更新 {0}%…完成后自动重启", upd.percent)
                      : t("正在下载更新…完成后自动重启")
                    : upd.info?.date
                      ? t("最新发布于 {0}", upd.info.date.slice(0, 10))
                      : t("从 GitHub Releases 获取更新")
            }
          >
            <Button size="sm" onClick={runCheck} disabled={upd.state === "checking" || upd.state === "installing"}>
              {upd.state === "checking" ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} strokeWidth={2} />} {t("检查更新")}
            </Button>
          </Row>
          {upd.state === "done" && upd.info?.hasUpdate && (
            <div className="space-y-2 px-3.5 py-3">
              {upd.info.notes && (
                <div className="selectable max-h-36 overflow-auto rounded-[8px] bg-surface px-3 py-2 text-[12px] leading-relaxed whitespace-pre-wrap text-ink-2">
                  {upd.info.notes.slice(0, 2400)}
                </div>
              )}
              <div className="flex justify-end gap-1.5">
                <Button size="sm" onClick={() => api.open(upd.info!.url)}>
                  {t("前往下载页")} <ExternalLink size={12} strokeWidth={2} />
                </Button>
                {upd.info.canInstall && (
                  <Button size="sm" variant="primary" onClick={install}>
                    <Download size={12} strokeWidth={2} /> {t("立即更新并重启")}
                  </Button>
                )}
              </div>
            </div>
          )}
          {upd.state === "offline" && (
            <div className="flex justify-end px-3.5 py-2.5">
              <Button size="sm" onClick={() => api.open(LATEST_RELEASE_URL)}>
                {t("前往下载页")} <ExternalLink size={12} strokeWidth={2} />
              </Button>
            </div>
          )}
          <Row label={t("启动时自动检查更新")}>
            <Switch
              checked={autoCheck}
              onChange={(v) => {
                setAutoCheck(v);
                setAutoCheckState(v);
              }}
              label={t("启动时自动检查更新")}
            />
          </Row>
        </Group>

        <Group title={t("快捷键")}>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 px-3.5 py-3">
            {SHORTCUTS.map(([keys, label]) => (
              <div key={label} className="flex items-center justify-between gap-2 text-[12.5px] text-ink-2">
                <span>{t(label)}</span>
                <span className="flex gap-0.5">
                  {keys.map((k) => (
                    <Kbd key={k}>{k}</Kbd>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </Group>

        <Group title={t("关于")}>
          <Row label={t("DeepUnpack · 解到底")} desc={t("版本 {0} · MIT 开源 · 全部本地离线处理", pkg.version)}>
            <div className="flex gap-1.5">
              <Button size="sm" onClick={() => api.open(WEBSITE_URL)}>
                {t("官网")} <ExternalLink size={12} strokeWidth={2} />
              </Button>
              <Button size="sm" onClick={() => api.open(REPO_URL)}>
                GitHub <ExternalLink size={12} strokeWidth={2} />
              </Button>
            </div>
          </Row>
        </Group>
      </div>
    </Dialog>
  );
}

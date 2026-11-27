import { useEffect, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { CheckCircle2, ExternalLink, FolderOpen, Loader2, PackageCheck, XCircle } from "lucide-react";
import pkg from "../../package.json";
import { api, errText, REPO_URL, WEBSITE_URL } from "../lib/api";
import type { ThemeMode } from "../lib/theme";
import type { ContextMenuStatus, EngineSource, Settings, Tools } from "../lib/types";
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
}: {
  open: boolean;
  onClose: () => void;
  tools: Tools | null;
  onChanged: () => void;
  theme: ThemeMode;
  setTheme: (m: ThemeMode) => void;
}) {
  const toast = useToast();
  const { lang, setLang } = useI18n();
  const [s, setS] = useState<Settings>({ sevenZipPath: "", ffmpegPath: "", options: null });
  const [menu, setMenu] = useState<ContextMenuStatus | null>(null);
  const [menuBusy, setMenuBusy] = useState(false);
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
    if (menu?.enabled) {
      api.setContextMenu(true, tIn(l, "用 DeepUnpack 解到底")).then(setMenu).catch(() => {});
    }
  };

  const menuDesc = !menu
    ? t("正在读取注册状态…")
    : !menu.supported
      ? t("仅 Windows 可用")
      : menu.enabled
        ? menu.upToDate
          ? t("已注册：在文件或文件夹上右键 →「用 DeepUnpack 解到底」")
          : t("已注册，但指向其他位置的程序：{0}", menu.command ?? "")
        : t("未注册。开启后可在文件 / 文件夹上右键直接解到底（仅当前用户，无需管理员）");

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

        <Group title={t("系统集成")} footer={t("右键菜单写入当前用户注册表 HKCU\\Software\\Classes，随时可关闭；多选文件时会一起加入队列。")}>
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

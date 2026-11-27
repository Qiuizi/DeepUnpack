import { useEffect, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { CheckCircle2, ExternalLink, FolderOpen, XCircle } from "lucide-react";
import pkg from "../../package.json";
import { api, errText, REPO_URL } from "../lib/api";
import type { ThemeMode } from "../lib/theme";
import type { Settings, Tools } from "../lib/types";
import { Button, Dialog, Group, Kbd, Row, Segmented, useToast } from "./ui";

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
  const [s, setS] = useState<Settings>({ sevenZipPath: "", ffmpegPath: "", options: null });
  useEffect(() => {
    if (open) api.getSettings().then(setS).catch(() => {});
  }, [open]);

  const pick = async (key: "sevenZipPath" | "ffmpegPath") => {
    const p = await openDialog({ multiple: false, directory: false, filters: [{ name: "可执行文件", extensions: ["exe"] }] }).catch(() => null);
    if (typeof p === "string") setS({ ...s, [key]: p });
  };

  const save = async () => {
    try {
      const cur = await api.getSettings();
      await api.saveSettings({ ...cur, sevenZipPath: s.sevenZipPath, ffmpegPath: s.ffmpegPath });
      onChanged();
      toast({ kind: "success", text: "设置已保存" });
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
      <Button size="icon" onClick={() => pick(k)} title="浏览…">
        <FolderOpen size={14} strokeWidth={1.75} />
      </Button>
    </div>
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="设置"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" onClick={save}>
            保存
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Group title="外观">
          <Row label="主题">
            <Segmented<ThemeMode>
              size="sm"
              value={theme}
              onChange={setTheme}
              options={[
                { value: "system", label: "跟随系统" },
                { value: "light", label: "浅色" },
                { value: "dark", label: "深色" },
              ]}
            />
          </Row>
        </Group>

        <Group title="引擎" footer="路径留空时自动探测。FFmpeg 只用于生成视频缩略图，没有也能正常播放。">
          <div>
            <Row
              label="解压引擎（7-Zip / NanaZip）"
              desc={<Status ok={!!tools?.sevenZip} text={tools?.sevenZip ? `${tools.sevenZipVersion ?? ""} · ${tools.sevenZip}` : "未检测到，请安装 7-Zip 或 NanaZip"} />}
            />
            {pathInput("sevenZipPath", "自动探测，例如 C:\\Program Files\\7-Zip\\7z.exe")}
          </div>
          <div>
            <Row label="视频缩略图（FFmpeg，可选）" desc={<Status ok={!!tools?.ffmpeg} text={tools?.ffmpeg ?? "未检测到：视频仍可播放，只是没有缩略图"} />} />
            {pathInput("ffmpegPath", "自动从 PATH 探测 ffmpeg.exe")}
          </div>
        </Group>

        <Group title="快捷键">
          <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 px-3.5 py-3">
            {SHORTCUTS.map(([keys, label]) => (
              <div key={label} className="flex items-center justify-between gap-2 text-[12.5px] text-ink-2">
                <span>{label}</span>
                <span className="flex gap-0.5">
                  {keys.map((k) => (
                    <Kbd key={k}>{k}</Kbd>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </Group>

        <Group title="关于">
          <Row label="DeepUnpack · 解到底" desc={`版本 ${pkg.version} · MIT 开源 · 全部本地离线处理`}>
            <Button size="sm" onClick={() => api.open(REPO_URL)}>
              GitHub <ExternalLink size={12} strokeWidth={2} />
            </Button>
          </Row>
        </Group>
      </div>
    </Dialog>
  );
}

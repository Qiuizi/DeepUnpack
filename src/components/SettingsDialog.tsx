import { useEffect, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { CheckCircle2, FolderOpen, XCircle } from "lucide-react";
import { api, errText } from "../lib/api";
import type { Settings, Tools } from "../lib/types";
import { Button, Dialog, Input, useToast } from "./ui";

export function SettingsDialog({ open, onClose, tools, onChanged }: { open: boolean; onClose: () => void; tools: Tools | null; onChanged: () => void }) {
  const toast = useToast();
  const [s, setS] = useState<Settings>({ sevenZipPath: "", ffmpegPath: "", options: null });
  useEffect(() => {
    if (open) api.getSettings().then(setS).catch(() => {});
  }, [open]);

  const pick = async (key: "sevenZipPath" | "ffmpegPath") => {
    const p = await openDialog({ multiple: false, directory: false, filters: [{ name: "可执行文件", extensions: ["exe"] }] });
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
    <div className="mt-1.5 flex items-center gap-1.5 text-xs">
      {ok ? <CheckCircle2 size={13} className="text-emerald-600" /> : <XCircle size={13} className="text-red-500" />}
      <span className="selectable truncate text-zinc-500">{text}</span>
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
        <div>
          <div className="mb-1.5 text-[13px] font-medium text-zinc-800">解压引擎（7-Zip / NanaZip）</div>
          <div className="flex gap-2">
            <Input value={s.sevenZipPath} onChange={(e) => setS({ ...s, sevenZipPath: e.target.value })} placeholder="留空自动探测，例如 C:\Program Files\7-Zip\7z.exe" />
            <Button onClick={() => pick("sevenZipPath")}>
              <FolderOpen size={14} />
            </Button>
          </div>
          <Status ok={!!tools?.sevenZip} text={tools?.sevenZip ? `${tools.sevenZipVersion ?? ""}  ${tools.sevenZip}` : "未检测到 7z，请安装 7-Zip 或 NanaZip"} />
        </div>
        <div>
          <div className="mb-1.5 text-[13px] font-medium text-zinc-800">视频缩略图（FFmpeg，可选）</div>
          <div className="flex gap-2">
            <Input value={s.ffmpegPath} onChange={(e) => setS({ ...s, ffmpegPath: e.target.value })} placeholder="留空自动从 PATH 探测 ffmpeg.exe" />
            <Button onClick={() => pick("ffmpegPath")}>
              <FolderOpen size={14} />
            </Button>
          </div>
          <Status ok={!!tools?.ffmpeg} text={tools?.ffmpeg ?? "未检测到 ffmpeg：视频仍可播放，只是没有缩略图"} />
        </div>
      </div>
    </Dialog>
  );
}

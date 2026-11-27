import { useEffect, useState } from "react";
import { Eye, EyeOff, Plus, Trash2 } from "lucide-react";
import { api, errText } from "../lib/api";
import { formatTime } from "../lib/format";
import type { PasswordEntry } from "../lib/types";
import { Button, Dialog, useToast } from "./ui";

export function PasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [list, setList] = useState<PasswordEntry[]>([]);
  const [text, setText] = useState("");
  const [reveal, setReveal] = useState(false);

  const load = () => api.listPasswords().then(setList).catch(() => {});
  useEffect(() => {
    if (open) load();
  }, [open]);

  const add = async () => {
    if (!text.trim()) return;
    try {
      const n = await api.addPasswords(text);
      setText("");
      toast({ kind: "success", text: n ? `已添加 ${n} 个密码` : "这些密码已经在密码本里了" });
      load();
    } catch (e) {
      toast({ kind: "error", text: errText(e) });
    }
  };

  const mask = (p: string) => (reveal ? p : "•".repeat(Math.min(12, Math.max(4, p.length))));

  return (
    <Dialog open={open} onClose={onClose} title="密码本" width={520}>
      <p className="mb-3 text-[13px] text-zinc-500">
        解压时依次尝试：<b className="font-medium text-zinc-700">无密码 → 本次候选 → 旁路密码文件 → 密码本</b>。命中后自动记住并提升优先级。仅保存在本机。
      </p>
      <div className="flex gap-2">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) add();
          }}
          rows={3}
          placeholder={"每行一个密码，可一次粘贴多个\nCtrl + Enter 添加"}
          className="min-h-[72px] flex-1 resize-none rounded-lg border border-zinc-200 px-2.5 py-2 font-mono text-[13px] outline-none focus:border-zinc-400"
        />
        <Button variant="primary" onClick={add} className="self-start">
          <Plus size={14} /> 添加
        </Button>
      </div>
      <div className="mt-4 mb-2 flex items-center justify-between text-xs text-zinc-500">
        <span>{list.length} 个密码（按命中次数排序）</span>
        <button className="flex items-center gap-1 hover:text-zinc-800" onClick={() => setReveal(!reveal)}>
          {reveal ? <EyeOff size={13} /> : <Eye size={13} />} {reveal ? "隐藏" : "显示"}
        </button>
      </div>
      <div className="max-h-[300px] divide-y divide-zinc-100 overflow-auto rounded-lg border border-zinc-200">
        {list.length === 0 && <div className="p-6 text-center text-[13px] text-zinc-400">还没有密码。常用的解压密码放这里，以后全自动。</div>}
        {list.map((e) => (
          <div key={e.password} className="group flex items-center gap-3 px-3 py-2">
            <span className="selectable min-w-0 flex-1 truncate font-mono text-[13px] text-zinc-800">{mask(e.password)}</span>
            <span className="text-xs text-zinc-400">
              {e.uses ? `命中 ${e.uses} 次` : "未命中"}
              {e.lastUsed ? ` · ${formatTime(e.lastUsed)}` : ""}
            </span>
            <button
              className="rounded p-1 text-zinc-300 opacity-0 group-hover:opacity-100 hover:bg-red-50 hover:text-red-600"
              onClick={async () => {
                await api.removePassword(e.password);
                load();
              }}
            >
              <Trash2 size={14} />
            </button>
          </div>
        ))}
      </div>
    </Dialog>
  );
}

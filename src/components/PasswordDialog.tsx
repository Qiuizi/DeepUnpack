import { useEffect, useMemo, useState } from "react";
import { Copy, Eye, EyeOff, Plus, Search, Trash2 } from "lucide-react";
import { api, errText } from "../lib/api";
import { formatTime } from "../lib/format";
import type { PasswordEntry } from "../lib/types";
import { Button, Dialog, useToast } from "./ui";
import { t } from "../lib/i18n";

export function PasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [list, setList] = useState<PasswordEntry[]>([]);
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [revealed, setRevealed] = useState<Set<string>>(new Set());

  const load = () => api.listPasswords().then(setList).catch(() => {});
  useEffect(() => {
    if (open) {
      load();
      setRevealed(new Set());
      setQ("");
    }
  }, [open]);

  const add = async (raw = text) => {
    if (!raw.trim()) return;
    try {
      const n = await api.addPasswords(raw);
      setText("");
      toast({ kind: "success", text: n ? t("已添加 {0} 个密码", n) : t("这些密码已经在密码本里了") });
      load();
    } catch (e) {
      toast({ kind: "error", text: errText(e) });
    }
  };

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? list.filter((e) => e.password.toLowerCase().includes(s)) : list;
  }, [list, q]);

  const toggleReveal = (p: string) =>
    setRevealed((r) => {
      const n = new Set(r);
      n.has(p) ? n.delete(p) : n.add(p);
      return n;
    });

  const iconBtn = "du-ease flex h-7 w-7 items-center justify-center rounded-[6px] text-ink-3 hover:bg-hover hover:text-ink";

  return (
    <Dialog open={open} onClose={onClose} title={t("密码本")}>
      <p className="mb-3 text-[12.5px] leading-relaxed text-ink-2">
        {t("解压时依次尝试")} <span className="font-medium text-ink">{t("无密码 → 本次候选 → 剪贴板 → 文件名提示 → 旁路密码文件 → 密码本")}</span>{t("，命中后自动提升优先级。密码只保存在本机，并用 Windows DPAPI 加密。")}
      </p>
      <div className="relative mb-2">
        <Search size={14} strokeWidth={1.75} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("搜索 {0} 个密码", list.length)}
          className="du-ease h-8 w-full rounded-[8px] border border-transparent bg-subtle pr-2.5 pl-8 text-[13px] text-ink outline-none placeholder:text-ink-3 focus:border-accent focus:bg-surface focus:ring-3 focus:ring-accent-soft"
        />
      </div>
      <div className="max-h-[300px] divide-y divide-hairline overflow-auto rounded-[10px] border border-hairline bg-canvas">
        {shown.length === 0 && <div className="p-6 text-center text-[13px] text-ink-3">{list.length ? t("没有匹配的密码") : t("还没有密码。常用的解压密码放这里，以后全自动。")}</div>}
        {shown.map((e) => {
          const vis = revealed.has(e.password);
          return (
            <div key={e.password} className="group flex h-11 items-center gap-2 pr-1.5 pl-3.5">
              <span className="selectable min-w-0 flex-1 truncate font-mono text-[13px] text-ink">{vis ? e.password : "••••••••"}</span>
              <span className="tnum shrink-0 text-[11.5px] text-ink-3 group-hover:hidden">
                {e.uses ? t("命中 {0} 次", e.uses) : t("未命中")}
                {e.lastUsed ? ` · ${formatTime(e.lastUsed).slice(0, 10)}` : ""}
              </span>
              <div className="hidden shrink-0 items-center group-hover:flex">
                <button className={iconBtn} onClick={() => toggleReveal(e.password)} title={vis ? t("隐藏") : t("查看")}>
                  {vis ? <EyeOff size={14} strokeWidth={1.75} /> : <Eye size={14} strokeWidth={1.75} />}
                </button>
                <button
                  className={iconBtn}
                  title={t("复制")}
                  onClick={() => {
                    navigator.clipboard.writeText(e.password);
                    toast({ kind: "success", text: t("已复制密码") });
                  }}
                >
                  <Copy size={14} strokeWidth={1.75} />
                </button>
                <button
                  className="du-ease flex h-7 w-7 items-center justify-center rounded-[6px] text-ink-3 hover:bg-danger-soft hover:text-danger"
                  title={t("删除")}
                  onClick={async () => {
                    await api.removePassword(e.password);
                    load();
                  }}
                >
                  <Trash2 size={14} strokeWidth={1.75} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          onPaste={(e) => {
            const t = e.clipboardData.getData("text");
            if (t.includes("\n")) {
              e.preventDefault();
              add(t);
            }
          }}
          placeholder={t("新增密码，回车添加；可一次粘贴多行")}
          className="du-ease h-[34px] min-w-0 flex-1 rounded-[8px] border border-hairline bg-surface px-3 font-mono text-[13px] text-ink outline-none placeholder:font-sans placeholder:text-ink-3 focus:border-accent focus:ring-3 focus:ring-accent-soft"
        />
        <Button variant="primary" onClick={() => add()} disabled={!text.trim()}>
          <Plus size={14} strokeWidth={2} /> {t("添加")}
        </Button>
      </div>
    </Dialog>
  );
}

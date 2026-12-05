import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { FolderOpen } from "lucide-react";
import { api, errText, GUESS_EVENT } from "../lib/api";
import { formatDuration, uid } from "../lib/format";
import type { ExtractOptions, GuessHints, GuessProgress, GuessReport } from "../lib/types";
import { Button, Dialog, Group, Input, Segmented, Toggle, useToast } from "./ui";
import { t } from "../lib/i18n";

const MAX_CHOICES = [
  { value: "10000", label: "10k" },
  { value: "100000", label: "100k" },
  { value: "500000", label: "500k" },
];

export function GuessDialog({ open, onClose, options }: { open: boolean; onClose: () => void; options: ExtractOptions }) {
  const toast = useToast();
  const [archive, setArchive] = useState("");
  const [tokensText, setTokensText] = useState("");
  const [minLen, setMinLen] = useState("");
  const [maxLen, setMaxLen] = useState("");
  const [mask, setMask] = useState("");
  const [prefix, setPrefix] = useState("");
  const [suffix, setSuffix] = useState("");
  const [capitalize, setCapitalize] = useState(true);
  const [appendDigits, setAppendDigits] = useState(true);
  const [appendYears, setAppendYears] = useState(false);
  const [leet, setLeet] = useState(false);
  const [separators, setSeparators] = useState(true);
  const [maxCandidates, setMaxCandidates] = useState("100000");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<GuessProgress | null>(null);
  const [result, setResult] = useState<GuessReport | null>(null);
  const jobRef = useRef<string | null>(null);
  const runningRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    setResult(null);
    setProgress(null);
    let disposed = false;
    let un: (() => void) | null = null;
    listen<GuessProgress>(GUESS_EVENT, (e) => {
      if (e.payload.jobId === jobRef.current) setProgress(e.payload);
    }).then((f) => {
      if (disposed) f();
      else un = f;
    });
    return () => {
      disposed = true;
      un?.();
    };
  }, [open]);

  const close = () => {
    if (runningRef.current) api.cancelGuess().catch(() => {});
    onClose();
  };

  const pick = async () => {
    const p = await openDialog({ multiple: false, directory: false, title: t("选择要找回密码的压缩包") }).catch(() => null);
    if (typeof p === "string") {
      setArchive(p);
      setResult(null);
    }
  };

  const tokens = tokensText
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const positive = (s: string) => {
    const n = parseInt(s, 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const canStart = archive.length > 0 && (tokens.length > 0 || mask.trim().length > 0);

  const start = async () => {
    if (!canStart || runningRef.current) return;
    const hints: GuessHints = {
      tokens,
      minLen: positive(minLen),
      maxLen: positive(maxLen),
      mask: mask.trim(),
      prefix,
      suffix,
      capitalize,
      appendDigits,
      appendYears,
      leet,
      separators,
      maxCandidates: parseInt(maxCandidates, 10) || 100000,
    };
    const jobId = uid();
    jobRef.current = jobId;
    runningRef.current = true;
    setRunning(true);
    setResult(null);
    setProgress({ jobId, tried: 0, total: 0, percent: 0 });
    try {
      const r = await api.guessPassword(jobId, archive, hints, options);
      setResult(r);
      if (r.found) toast({ kind: "success", text: t("已找到密码：{0}", r.found) });
    } catch (e) {
      toast({ kind: "error", text: errText(e) });
    } finally {
      runningRef.current = false;
      jobRef.current = null;
      setRunning(false);
    }
  };

  const percent = progress?.percent ?? 0;

  return (
    <Dialog
      open={open}
      onClose={close}
      title={t("密码猜测")}
      width={520}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t("关闭")}
          </Button>
          {running ? (
            <Button variant="danger" onClick={() => api.cancelGuess().catch(() => {})}>
              {t("取消")}
            </Button>
          ) : (
            <Button variant="primary" onClick={start} disabled={!canStart}>
              {t("开始猜测")}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <p className="rounded-[10px] border border-hairline bg-subtle px-3 py-2.5 text-[12px] leading-relaxed text-ink-2">
          {t("仅用于找回你自己忘记密码的压缩包。根据你记得的线索生成候选并尝试，不是盲目暴力破解。")}
        </p>

        <div>
          <div className="mb-1.5 px-1 text-[12px] font-medium text-ink-2">{t("目标压缩包")}</div>
          <div className="flex gap-1.5">
            <Input readOnly value={archive} placeholder={t("选择一个压缩包")} title={archive} className="min-w-0 flex-1 font-mono text-[12px]" />
            <Button size="icon" onClick={pick} title={t("浏览…")} disabled={running}>
              <FolderOpen size={14} strokeWidth={1.75} />
            </Button>
          </div>
        </div>

        <div>
          <div className="mb-1.5 px-1 text-[12px] font-medium text-ink-2">{t("记得的词 / 名字 / 生日片段（每行一个）")}</div>
          <textarea
            value={tokensText}
            onChange={(e) => setTokensText(e.target.value)}
            disabled={running}
            placeholder={t("例如：\nxiaoming\n1998")}
            className="du-ease h-[70px] w-full resize-none rounded-[8px] border border-hairline bg-surface px-2.5 py-2 text-[13px] text-ink outline-none placeholder:text-ink-3 focus:border-accent focus:ring-3 focus:ring-accent-soft disabled:opacity-60"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <div className="mb-1.5 px-1 text-[12px] font-medium text-ink-2">{t("最小长度")}</div>
            <Input inputMode="numeric" value={minLen} onChange={(e) => setMinLen(e.target.value)} placeholder={t("不限")} disabled={running} />
          </label>
          <label className="block">
            <div className="mb-1.5 px-1 text-[12px] font-medium text-ink-2">{t("最大长度")}</div>
            <Input inputMode="numeric" value={maxLen} onChange={(e) => setMaxLen(e.target.value)} placeholder={t("不限")} disabled={running} />
          </label>
        </div>

        <div>
          <div className="mb-1.5 px-1 text-[12px] font-medium text-ink-2">{t("掩码（可选，hashcat 风格）")}</div>
          <Input value={mask} onChange={(e) => setMask(e.target.value)} placeholder="?l?l?d?d" className="font-mono" disabled={running} />
          <div className="mt-1 px-1 text-[11.5px] leading-relaxed text-ink-3">
            {t("?l 小写字母 · ?u 大写字母 · ?d 数字 · ?s 符号 · ?a 以上全部 · ?? 表示字面 ?")}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <div className="mb-1.5 px-1 text-[12px] font-medium text-ink-2">{t("前缀")}</div>
            <Input value={prefix} onChange={(e) => setPrefix(e.target.value)} disabled={running} />
          </label>
          <label className="block">
            <div className="mb-1.5 px-1 text-[12px] font-medium text-ink-2">{t("后缀")}</div>
            <Input value={suffix} onChange={(e) => setSuffix(e.target.value)} disabled={running} />
          </label>
        </div>

        <Group title={t("组合方式")}>
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 px-3.5 py-3">
            <Toggle checked={capitalize} onChange={setCapitalize} label={t("首字母大写 / 全大写")} />
            <Toggle checked={appendDigits} onChange={setAppendDigits} label={t("追加数字 0–99")} />
            <Toggle checked={appendYears} onChange={setAppendYears} label={t("追加年份 1950–2030")} />
            <Toggle checked={leet} onChange={setLeet} label={t("leet 替换")} />
            <Toggle checked={separators} onChange={setSeparators} label={t("分隔符 . _ -")} />
          </div>
        </Group>

        <div className="flex items-center justify-between gap-3 px-1">
          <span className="text-[12px] font-medium text-ink-2">{t("最多尝试候选数")}</span>
          <Segmented value={maxCandidates} onChange={setMaxCandidates} options={MAX_CHOICES} />
        </div>

        {running && (
          <div>
            <div className="h-1.5 overflow-hidden rounded-full bg-subtle">
              <div className="du-ease h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
            </div>
            <div className="tnum mt-1 flex justify-between text-[11.5px] text-ink-3">
              <span>{t("已尝试 {0} / {1}", progress?.tried ?? 0, progress?.total ?? 0)}</span>
              <span>{percent}%</span>
            </div>
          </div>
        )}

        {result && !running && (
          <div className="rounded-[10px] border border-hairline bg-canvas px-3 py-2.5 text-[13px] leading-relaxed">
            {result.found ? (
              <>
                <div className="font-medium text-ok">{t("已找到密码：{0}", result.found)}</div>
                <div className="mt-1 text-[12px] text-ink-3">
                  {t("已尝试 {0} 个候选，用时 {1}", result.tried, formatDuration(result.elapsedMs))}
                  {options.rememberPasswords ? ` · ${t("已存入密码本")}` : ""}
                </div>
              </>
            ) : result.noPassword ? (
              <div className="text-ink-2">{t("这个压缩包并不需要密码")}</div>
            ) : result.cancelled ? (
              <div className="text-ink-2">{t("已取消，未继续尝试")}</div>
            ) : (
              <div className="text-ink-2">
                {t("没有在候选里找到密码，换些线索再试")}
                {result.truncated ? ` · ${t("候选已达上限 {0} 个，可收紧线索后再试", result.total)}` : ""}
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

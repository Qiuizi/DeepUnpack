import { useCallback, useEffect, useMemo, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { AlertCircle, ArrowRight, ArrowDownAZ, FilePlus2, FolderPlus, Hash, RotateCcw, Undo2, Wand2, X } from "lucide-react";
import { api, errText } from "../lib/api";
import { baseName, cx, naturalCompare } from "../lib/format";
import { DEFAULT_RULES, type JournalEntry, type PreviewItem, type RenameRules } from "../lib/types";
import { Button, Checkbox, EmptyState, Input, Segmented, Toggle, useToast } from "../components/ui";

function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="border-b border-zinc-100 px-4 py-3.5 last:border-0">
      <div className="mb-2.5 flex items-center justify-between">
        <div className="text-xs font-semibold tracking-wide text-zinc-500">{title}</div>
        {right}
      </div>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function Num({ label, value, onChange, min }: { label: string; value: number; onChange: (v: number) => void; min?: number }) {
  return (
    <label className="flex flex-1 flex-col gap-1">
      <span className="text-[11px] text-zinc-500">{label}</span>
      <Input type="number" min={min} value={value} onChange={(e) => onChange(Number(e.target.value) || 0)} />
    </label>
  );
}

export default function RenamePage({
  paths,
  setPaths,
  active,
  dragging,
}: {
  paths: string[];
  setPaths: (p: string[] | ((x: string[]) => string[])) => void;
  active: boolean;
  dragging: boolean;
}) {
  const toast = useToast();
  const [rules, setRules] = useState<RenameRules>(DEFAULT_RULES);
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<Map<string, PreviewItem>>(new Map());
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<JournalEntry | null>(null);

  const targets = useMemo(() => paths.filter((p) => !unchecked.has(p)), [paths, unchecked]);
  const refreshLast = useCallback(() => api.lastUndo().then(setLast).catch(() => setLast(null)), []);
  useEffect(() => {
    if (active) refreshLast();
  }, [active, refreshLast]);

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      if (!targets.length) return setPreview(new Map());
      api
        .previewRename(targets, rules)
        .then((items) => alive && setPreview(new Map(items.map((i) => [i.path, i]))))
        .catch((e) => toast({ kind: "error", text: errText(e) }));
    }, 120);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [targets, rules, toast]);

  const items = [...preview.values()];
  const changed = items.filter((i) => i.changed && !i.error).length;
  const errors = items.filter((i) => i.error);
  const set = <K extends keyof RenameRules>(k: K, v: RenameRules[K]) => setRules((r) => ({ ...r, [k]: v }));
  const setNum = (patch: Partial<RenameRules["numbering"]>) => setRules((r) => ({ ...r, numbering: { ...r.numbering, ...patch } }));

  const addFiles = async () => {
    const p = await openDialog({ multiple: true, directory: false, title: "选择要重命名的文件" });
    if (p) setPaths((xs) => Array.from(new Set([...xs, ...(Array.isArray(p) ? p : [p])])));
  };
  const addFolder = async () => {
    const p = await openDialog({ multiple: false, directory: true, title: "选择文件夹（添加其中的文件，不含子文件夹）" });
    if (typeof p !== "string") return;
    const res = await api.scanDir(p, false);
    const fs = res.files.map((f) => f.path).sort((a, b) => naturalCompare(baseName(a), baseName(b)));
    setPaths((xs) => Array.from(new Set([...xs, ...fs])));
  };

  const execute = async () => {
    setBusy(true);
    try {
      const r = await api.executeRename(targets, rules);
      const map = new Map(r.ops.map((o) => [o.from, o.to]));
      setPaths((xs) => xs.map((p) => map.get(p) ?? p));
      setUnchecked((s) => new Set([...s].map((p) => map.get(p) ?? p)));
      toast({ kind: "success", text: `已重命名 ${r.renamed} 个文件`, action: { label: "撤销", run: undo } });
      refreshLast();
    } catch (e) {
      toast({ kind: "error", text: errText(e) });
    } finally {
      setBusy(false);
    }
  };

  const undo = async () => {
    try {
      const entry = await api.lastUndo();
      const r = await api.undoLast();
      if (entry) {
        const back = new Map(entry.ops.map((o) => [o.to.toLowerCase(), o.from]));
        setPaths((xs) => xs.map((p) => back.get(p.toLowerCase()) ?? p));
      }
      toast({ kind: r.failed.length ? "error" : "success", text: `已撤销「${r.label}」：恢复 ${r.restored} 个${r.failed.length ? `，${r.failed.length} 个失败` : ""}` });
      refreshLast();
    } catch (e) {
      toast({ kind: "error", text: errText(e) });
    }
  };

  const allChecked = paths.length > 0 && unchecked.size === 0;

  return (
    <div className={cx("flex h-full", dragging && "bg-zinc-100")}>
      {/* 规则 */}
      <aside className="flex w-[330px] shrink-0 flex-col border-r border-zinc-200/80 bg-white">
        <div className="flex items-center justify-between px-4 pt-4 pb-1">
          <div className="flex items-center gap-2 text-[14px] font-semibold">
            <Wand2 size={15} /> 规则（可叠加）
          </div>
          <Button size="sm" variant="ghost" onClick={() => setRules(DEFAULT_RULES)}>
            <RotateCcw size={12} /> 重置
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <Section
            title="查找与替换"
            right={
              <div className="flex items-center gap-3">
                <Toggle checked={rules.useRegex} onChange={(v) => set("useRegex", v)} label="正则" />
                <Toggle checked={rules.caseSensitive} onChange={(v) => set("caseSensitive", v)} label="区分大小写" />
              </div>
            }
          >
            <Input value={rules.find} onChange={(e) => set("find", e.target.value)} placeholder={rules.useRegex ? "正则，例如 IMG_(\\d+)" : "查找"} className="font-mono" />
            <Input value={rules.replace} onChange={(e) => set("replace", e.target.value)} placeholder={rules.useRegex ? "替换为，可用 $1 引用分组" : "替换为（留空即删除）"} className="font-mono" />
          </Section>
          <Section title="添加前缀 / 后缀">
            <div className="flex gap-2">
              <Input value={rules.prefix} onChange={(e) => set("prefix", e.target.value)} placeholder="前缀" />
              <Input value={rules.suffix} onChange={(e) => set("suffix", e.target.value)} placeholder="后缀（扩展名前）" />
            </div>
          </Section>
          <Section title="自动编号" right={<Toggle checked={rules.numbering.enabled} onChange={(v) => setNum({ enabled: v })} label="" />}>
            <div className={cx("space-y-2", !rules.numbering.enabled && "pointer-events-none opacity-40")}>
              <div className="flex gap-2">
                <Num label="起始" value={rules.numbering.start} onChange={(v) => setNum({ start: v })} />
                <Num label="步长" value={rules.numbering.step} onChange={(v) => setNum({ step: v })} />
                <Num label="补零位数" min={0} value={rules.numbering.pad} onChange={(v) => setNum({ pad: Math.max(0, Math.min(10, v)) })} />
              </div>
              <div className="flex items-center gap-2">
                <Segmented
                  size="sm"
                  value={rules.numbering.position}
                  onChange={(v) => setNum({ position: v })}
                  options={[
                    { value: "prefix", label: "前面" },
                    { value: "suffix", label: "后面" },
                    { value: "replace", label: "替换主名" },
                  ]}
                />
                <Input value={rules.numbering.separator} onChange={(e) => setNum({ separator: e.target.value })} placeholder="分隔符" className="w-16" />
              </div>
            </div>
          </Section>
          <Section title="大小写">
            <Segmented
              size="sm"
              value={rules.caseMode}
              onChange={(v) => set("caseMode", v)}
              options={[
                { value: "keep", label: "保持" },
                { value: "lower", label: "小写" },
                { value: "upper", label: "大写" },
                { value: "title", label: "首字母大写" },
              ]}
            />
          </Section>
          <Section title="扩展名">
            <div className="flex items-center gap-2">
              <Segmented
                size="sm"
                value={rules.extMode}
                onChange={(v) => set("extMode", v)}
                options={[
                  { value: "keep", label: "保持" },
                  { value: "lower", label: "小写" },
                  { value: "upper", label: "大写" },
                  { value: "custom", label: "自定义" },
                ]}
              />
              {rules.extMode === "custom" && <Input value={rules.customExt} onChange={(e) => set("customExt", e.target.value)} placeholder="jpg" className="w-20" />}
            </div>
          </Section>
        </div>
      </aside>

      {/* 对照表 */}
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center gap-2 border-b border-zinc-200/80 bg-white px-5 py-3">
          <div className="mr-auto text-[13px] text-zinc-500">
            <span className="font-semibold text-zinc-900">{paths.length} 个文件</span>
            {paths.length > 0 && (
              <>
                <span> · 选中 {targets.length}</span>
                <span className="text-zinc-900"> · 将改名 {changed}</span>
                {errors.length > 0 && <span className="text-red-600"> · 冲突 {errors.length}</span>}
              </>
            )}
          </div>
          <Button size="sm" variant="ghost" onClick={addFiles}>
            <FilePlus2 size={14} /> 添加文件
          </Button>
          <Button size="sm" variant="ghost" onClick={addFolder}>
            <FolderPlus size={14} /> 添加文件夹
          </Button>
          <Button size="sm" variant="ghost" disabled={!paths.length} onClick={() => setPaths((xs) => [...xs].sort((a, b) => naturalCompare(baseName(a), baseName(b))))} title="按文件名自然排序（影响编号顺序）">
            <ArrowDownAZ size={14} /> 排序
          </Button>
          <Button size="sm" variant="ghost" disabled={!paths.length} onClick={() => (setPaths([]), setUnchecked(new Set()))}>
            清空
          </Button>
          <div className="mx-1 h-5 w-px bg-zinc-200" />
          <Button onClick={undo} disabled={!last} title={last ? `撤销：${last.label}` : "没有可撤销的操作"}>
            <Undo2 size={14} /> 撤销上次
          </Button>
          <Button variant="primary" disabled={busy || !changed || errors.length > 0} onClick={execute} title={errors.length ? "存在冲突，请先修正标红项" : ""}>
            <Hash size={14} /> 执行重命名{changed ? ` (${changed})` : ""}
          </Button>
        </div>
        {errors.length > 0 && (
          <div className="flex items-center gap-2 border-b border-red-100 bg-red-50 px-5 py-2 text-xs text-red-700">
            <AlertCircle size={14} /> {errors.length} 个冲突，已禁止执行：{errors[0].oldName} → {errors[0].newName}（{errors[0].error}）
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          {paths.length === 0 ? (
            <EmptyState icon={<Wand2 size={22} />} title="添加要重命名的文件" desc="在「筛选与预览」里勾选后点「送去批量重命名」，或拖入文件 / 点上方添加。左边调规则，右边实时看效果。">
              <div className="flex gap-2">
                <Button onClick={addFiles}>
                  <FilePlus2 size={14} /> 添加文件
                </Button>
                <Button onClick={addFolder}>
                  <FolderPlus size={14} /> 添加文件夹
                </Button>
              </div>
            </EmptyState>
          ) : (
            <table className="w-full table-fixed text-[13px]">
              <thead className="sticky top-0 z-10 bg-zinc-50 text-left text-xs text-zinc-500">
                <tr>
                  <th className="w-10 py-2 pl-5">
                    <Checkbox checked={allChecked} indeterminate={!allChecked && unchecked.size < paths.length} onChange={(v) => setUnchecked(v ? new Set() : new Set(paths))} />
                  </th>
                  <th className="w-10 py-2 font-medium">#</th>
                  <th className="py-2 font-medium">原文件名</th>
                  <th className="w-8" />
                  <th className="py-2 font-medium">新文件名</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {paths.map((p, i) => {
                  const on = !unchecked.has(p);
                  const it = on ? preview.get(p) : undefined;
                  const err = it?.error;
                  return (
                    <tr key={p} className={cx("group border-b border-zinc-100", err ? "bg-red-50/70" : !on && "opacity-45")}>
                      <td className="py-2 pl-5">
                        <Checkbox
                          checked={on}
                          onChange={(v) =>
                            setUnchecked((s) => {
                              const n = new Set(s);
                              v ? n.delete(p) : n.add(p);
                              return n;
                            })
                          }
                        />
                      </td>
                      <td className="text-xs text-zinc-400 tabular-nums">{i + 1}</td>
                      <td className="truncate py-2 pr-2 text-zinc-600" title={p}>
                        {baseName(p)}
                      </td>
                      <td className="text-zinc-300">
                        <ArrowRight size={13} />
                      </td>
                      <td className="py-2 pr-2">
                        {it ? (
                          <div className="min-w-0">
                            <div className={cx("truncate font-medium", err ? "text-red-700" : it.changed ? "text-zinc-900" : "text-zinc-400")} title={it.newName}>
                              {it.newName}
                            </div>
                            {err && <div className="text-[11px] text-red-600">{err}</div>}
                          </div>
                        ) : (
                          <span className="text-zinc-300">—</span>
                        )}
                      </td>
                      <td>
                        <button
                          className="rounded p-1 text-zinc-300 opacity-0 group-hover:opacity-100 hover:bg-zinc-100 hover:text-zinc-700"
                          onClick={() => setPaths((xs) => xs.filter((x) => x !== p))}
                          title="从列表移除"
                        >
                          <X size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}

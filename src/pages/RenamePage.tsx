import { useCallback, useEffect, useMemo, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { AlertCircle, ArrowDownAZ, ArrowRight, FilePlus2, FolderPlus, RotateCcw, Undo2, Wand2, X } from "lucide-react";
import { api, errText } from "../lib/api";
import { baseName, cx, naturalCompare } from "../lib/format";
import { diffChars } from "../lib/diff";
import { isDemo } from "../lib/env";
import { demoRenameRules } from "../lib/demo";
import { DEFAULT_RULES, type JournalEntry, type PreviewItem, type RenameRules } from "../lib/types";
import { Button, Checkbox, EmptyState, Input, Segmented, Switch, useToast } from "../components/ui";

type GroupKey = "find" | "affix" | "number" | "case" | "ext";
const DEFAULT_ON: Record<GroupKey, boolean> = { find: true, affix: false, number: false, case: false, ext: false };

/** 规则分组：抬头「规则名 + iOS 小开关」，关闭时折叠为一行 */
function RuleGroup({ title, desc, on, onToggle, children }: { title: string; desc?: string; on: boolean; onToggle: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <div className="border-b border-hairline px-4 py-3">
      <div className="flex cursor-pointer items-center gap-2" onClick={() => onToggle(!on)}>
        <div className="min-w-0 flex-1">
          <div className={cx("du-ease text-[13px] font-semibold", on ? "text-ink" : "text-ink-2")}>{title}</div>
          {!on && desc && <div className="truncate text-[11.5px] text-ink-3">{desc}</div>}
        </div>
        <Switch checked={on} onChange={onToggle} size="sm" label={title} />
      </div>
      {on && <div className="du-fade-in mt-2.5 space-y-2">{children}</div>}
    </div>
  );
}

function Num({ label, value, onChange, min }: { label: string; value: number; onChange: (v: number) => void; min?: number }) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="text-[11.5px] text-ink-3">{label}</span>
      <Input className="tnum" type="number" step={1} min={min} value={value} onChange={(e) => onChange(Math.trunc(Number(e.target.value)) || 0)} />
    </label>
  );
}

function Chip({ on, onClick, children, title }: { on: boolean; onClick: () => void; children: React.ReactNode; title: string }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cx("du-ease h-6 rounded-[6px] px-1.5 font-mono text-[11.5px] font-semibold", on ? "bg-accent-soft text-accent" : "text-ink-3 hover:bg-hover hover:text-ink-2")}
    >
      {children}
    </button>
  );
}

function DiffName({ a, b, side, error }: { a: string; b: string; side: "old" | "new"; error?: boolean }) {
  const parts = useMemo(() => diffChars(a, b), [a, b]);
  return (
    <span className={cx("block truncate font-mono text-[12.5px]", error && side === "new" ? "text-danger" : "text-ink")} title={side === "old" ? a : b}>
      {parts.map((p, i) =>
        p.t === "eq" ? (
          <span key={i}>{p.s}</span>
        ) : p.t === "del" && side === "old" ? (
          <span key={i} className="rounded-[3px] bg-danger-soft text-danger line-through decoration-[1.5px]">
            {p.s}
          </span>
        ) : p.t === "ins" && side === "new" ? (
          <span key={i} className={cx("rounded-[3px]", error ? "bg-danger-soft" : "bg-accent-soft text-accent")}>
            {p.s}
          </span>
        ) : null,
      )}
    </span>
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
  const [rules, setRules] = useState<RenameRules>(() => (isDemo ? { ...DEFAULT_RULES, ...demoRenameRules } : DEFAULT_RULES));
  const [on, setOn] = useState<Record<GroupKey, boolean>>(() => (isDemo ? { ...DEFAULT_ON, ext: true } : DEFAULT_ON));
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<Map<string, PreviewItem>>(new Map());
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<JournalEntry | null>(null);

  // 关闭的规则组不参与计算
  const effective = useMemo<RenameRules>(
    () => ({
      ...rules,
      find: on.find ? rules.find : "",
      replace: on.find ? rules.replace : "",
      prefix: on.affix ? rules.prefix : "",
      suffix: on.affix ? rules.suffix : "",
      numbering: { ...rules.numbering, enabled: on.number },
      caseMode: on.case ? rules.caseMode : "keep",
      extMode: on.ext ? rules.extMode : "keep",
    }),
    [rules, on],
  );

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
        .previewRename(targets, effective)
        .then((items) => alive && setPreview(new Map(items.map((i) => [i.path, i]))))
        .catch((e) => toast({ kind: "error", text: errText(e) }));
    }, 120);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [targets, effective, toast]);

  const items = [...preview.values()];
  const changed = items.filter((i) => i.changed && !i.error).length;
  const errors = items.filter((i) => i.error);
  const set = <K extends keyof RenameRules>(k: K, v: RenameRules[K]) => setRules((r) => ({ ...r, [k]: v }));
  const setNum = (patch: Partial<RenameRules["numbering"]>) => setRules((r) => ({ ...r, numbering: { ...r.numbering, ...patch } }));
  const toggleGroup = (k: GroupKey) => (v: boolean) => setOn((o) => ({ ...o, [k]: v }));

  const addFiles = async () => {
    const p = await openDialog({ multiple: true, directory: false, title: "选择要重命名的文件" }).catch(() => null);
    if (p) setPaths((xs) => Array.from(new Set([...xs, ...(Array.isArray(p) ? p : [p])])));
  };
  const addFolder = async () => {
    const p = await openDialog({ multiple: false, directory: true, title: "选择文件夹（添加其中的文件，不含子文件夹）" }).catch(() => null);
    if (typeof p !== "string") return;
    const res = await api.scanDir(p, false);
    const fs = res.files.map((f) => f.path).sort((a, b) => naturalCompare(baseName(a), baseName(b)));
    setPaths((xs) => Array.from(new Set([...xs, ...fs])));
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

  const execute = async () => {
    setBusy(true);
    try {
      const r = await api.executeRename(targets, effective);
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

  // 用实际勾选数判断，避免已移出列表的文件残留在 unchecked 里导致表头复选框永远是半选
  const allChecked = paths.length > 0 && targets.length === paths.length;
  const n = rules.numbering;
  const numSample = `${String(n.start).padStart(n.pad, "0")}`;

  return (
    <div className={cx("du-ease flex h-full", dragging && "bg-accent-soft")}>
      {/* 左：规则检视器 */}
      <aside className="flex w-[320px] shrink-0 flex-col border-r border-hairline bg-canvas">
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-hairline pr-2 pl-4">
          <div className="flex items-center gap-2 text-[13.5px] font-semibold text-ink">
            <Wand2 size={15} strokeWidth={1.75} className="text-accent" /> 重命名规则
          </div>
          <Button size="sm" variant="ghost" onClick={() => (setRules(DEFAULT_RULES), setOn(DEFAULT_ON))}>
            <RotateCcw size={12} strokeWidth={2} /> 重置
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <RuleGroup title="查找与替换" desc="支持正则与 $1 分组引用" on={on.find} onToggle={toggleGroup("find")}>
            <div className="relative">
              <Input value={rules.find} onChange={(e) => set("find", e.target.value)} placeholder={rules.useRegex ? "正则，例如 IMG_(\\d+)" : "查找"} className="pr-[68px] font-mono" />
              <div className="absolute top-1/2 right-1 flex -translate-y-1/2 gap-0.5">
                <Chip on={rules.useRegex} onClick={() => set("useRegex", !rules.useRegex)} title="正则表达式">
                  .*
                </Chip>
                <Chip on={rules.caseSensitive} onClick={() => set("caseSensitive", !rules.caseSensitive)} title="区分大小写">
                  Aa
                </Chip>
              </div>
            </div>
            <Input value={rules.replace} onChange={(e) => set("replace", e.target.value)} placeholder={rules.useRegex ? "替换为，可用 $1 引用分组" : "替换为（留空即删除）"} className="font-mono" />
          </RuleGroup>
          <RuleGroup title="前缀与后缀" desc="在文件名前后追加文字" on={on.affix} onToggle={toggleGroup("affix")}>
            <div className="flex gap-2">
              <Input value={rules.prefix} onChange={(e) => set("prefix", e.target.value)} placeholder="前缀" />
              <Input value={rules.suffix} onChange={(e) => set("suffix", e.target.value)} placeholder="后缀（扩展名前）" />
            </div>
          </RuleGroup>
          <RuleGroup title="自动编号" desc={`${numSample}${n.separator}文件名，可调起始、步长与补零`} on={on.number} onToggle={toggleGroup("number")}>
            <div className="flex gap-2">
              <Num label="起始" value={n.start} onChange={(v) => setNum({ start: v })} />
              <Num label="步长" value={n.step} onChange={(v) => setNum({ step: v })} />
              <Num label="补零位数" min={0} value={n.pad} onChange={(v) => setNum({ pad: Math.max(0, Math.min(10, v)) })} />
            </div>
            <div className="flex items-center gap-2">
              <Segmented
                size="sm"
                value={n.position}
                onChange={(v) => setNum({ position: v })}
                options={[
                  { value: "prefix", label: "放前面" },
                  { value: "suffix", label: "放后面" },
                  { value: "replace", label: "替换主名" },
                ]}
              />
              <Input value={n.separator} onChange={(e) => setNum({ separator: e.target.value })} placeholder="分隔" className="w-14 text-center font-mono" />
            </div>
          </RuleGroup>
          <RuleGroup title="大小写" desc="小写 / 大写 / 首字母大写" on={on.case} onToggle={toggleGroup("case")}>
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
          </RuleGroup>
          <RuleGroup title="扩展名" desc="统一大小写或改成指定后缀" on={on.ext} onToggle={toggleGroup("ext")}>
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
              {rules.extMode === "custom" && <Input value={rules.customExt} onChange={(e) => set("customExt", e.target.value)} placeholder="jpg" className="w-20 font-mono" />}
            </div>
          </RuleGroup>
        </div>
        <div className="shrink-0 space-y-2 border-t border-hairline p-4">
          <Button variant="primary" className="w-full" disabled={busy || !changed || errors.length > 0} onClick={execute} title={errors.length ? "存在冲突，请先修正标红项" : ""}>
            <span className="tnum">应用重命名（{changed} 项）</span>
          </Button>
          <Button className="w-full" onClick={undo} disabled={!last} title={last ? `撤销：${last.label}` : "没有可撤销的操作"}>
            <Undo2 size={14} strokeWidth={1.75} /> 撤销上次
          </Button>
          <div className="truncate text-center text-[11.5px] text-ink-3">{last ? `上次：${last.label}` : "所有改名都可一键撤销"}</div>
        </div>
      </aside>

      {/* 右：实时对照表 */}
      <section className="flex min-w-0 flex-1 flex-col bg-surface">
        <div className="flex h-12 shrink-0 items-center gap-1 border-b border-hairline pr-3 pl-5">
          <div className="tnum mr-auto flex items-baseline gap-2 text-[12.5px] text-ink-3">
            <span className="text-[13.5px] font-semibold text-ink">{paths.length} 个文件</span>
            {paths.length > 0 && (
              <>
                <span>· 选中 {targets.length}</span>
                <span className="text-accent">· 将改名 {changed}</span>
                {errors.length > 0 && <span className="text-danger">· 冲突 {errors.length}</span>}
              </>
            )}
          </div>
          <Button size="sm" variant="ghost" onClick={addFiles}>
            <FilePlus2 size={14} strokeWidth={1.75} /> 添加文件
          </Button>
          <Button size="sm" variant="ghost" onClick={addFolder}>
            <FolderPlus size={14} strokeWidth={1.75} /> 添加文件夹
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!paths.length}
            onClick={() => setPaths((xs) => [...xs].sort((a, b) => naturalCompare(baseName(a), baseName(b))))}
            title="按文件名自然排序（影响编号顺序）"
          >
            <ArrowDownAZ size={14} strokeWidth={1.75} /> 排序
          </Button>
          <Button size="sm" variant="ghost" disabled={!paths.length} onClick={() => (setPaths([]), setUnchecked(new Set()))}>
            清空
          </Button>
        </div>
        {errors.length > 0 && (
          <div className="flex items-center gap-2 border-b border-hairline bg-danger-soft px-5 py-2 text-[12.5px] text-danger">
            <AlertCircle size={14} strokeWidth={1.9} /> {errors.length} 个冲突，已禁止执行：{errors[0].oldName} → {errors[0].newName}（{errors[0].error}）
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          {paths.length === 0 ? (
            <EmptyState icon={<Wand2 size={22} strokeWidth={1.6} />} title="添加要重命名的文件" desc="在「筛选预览」里勾选后点「送去重命名」，或直接拖入文件。左边调规则，右边实时看效果。">
              <div className="flex gap-2">
                <Button variant="primary" onClick={addFiles}>
                  <FilePlus2 size={14} strokeWidth={1.75} /> 添加文件
                </Button>
                <Button onClick={addFolder}>
                  <FolderPlus size={14} strokeWidth={1.75} /> 添加文件夹
                </Button>
              </div>
            </EmptyState>
          ) : (
            <table className="w-full table-fixed border-collapse text-[13px]">
              <thead className="sticky top-0 z-10 bg-surface text-left text-[11.5px] text-ink-3 shadow-[0_1px_0_var(--border-hairline)]">
                <tr className="h-9">
                  <th className="w-11 pl-5 font-normal">
                    <Checkbox checked={allChecked} indeterminate={!allChecked && targets.length > 0} onChange={(v) => setUnchecked(v ? new Set() : new Set(paths))} />
                  </th>
                  <th className="w-10 font-medium">#</th>
                  <th className="font-medium">原文件名</th>
                  <th className="w-8" />
                  <th className="font-medium">新文件名</th>
                  <th className="w-[92px] font-medium">状态</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {paths.map((p, i) => {
                  const included = !unchecked.has(p);
                  const it = included ? preview.get(p) : undefined;
                  const err = it?.error;
                  const dim = !included || (it && !it.changed && !err);
                  const oldName = baseName(p);
                  return (
                    <tr key={p} className={cx("du-ease group h-[38px] border-b border-hairline", err ? "bg-danger-soft" : "hover:bg-canvas", dim && "opacity-45")}>
                      <td className="pl-5">
                        <Checkbox
                          checked={included}
                          onChange={(v) =>
                            setUnchecked((s) => {
                              const nx = new Set(s);
                              v ? nx.delete(p) : nx.add(p);
                              return nx;
                            })
                          }
                        />
                      </td>
                      <td className="tnum text-[11.5px] text-ink-3">{i + 1}</td>
                      <td className="pr-2">
                        <DiffName a={oldName} b={it?.newName ?? oldName} side="old" />
                      </td>
                      <td className="text-ink-3">
                        <ArrowRight size={13} strokeWidth={1.75} />
                      </td>
                      <td className="pr-2">{it ? <DiffName a={oldName} b={it.newName} side="new" error={!!err} /> : <span className="text-ink-3">—</span>}</td>
                      <td>
                        {!included ? (
                          <span className="text-[12px] text-ink-3">已排除</span>
                        ) : err ? (
                          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-danger-soft py-0.5 pr-2 pl-1.5 text-[11.5px] font-medium text-danger" title={err}>
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-danger" />
                            <span className="truncate">{/重名|同名/.test(err) ? "重名冲突" : err}</span>
                          </span>
                        ) : it?.changed ? (
                          <span className="inline-flex items-center rounded-full bg-accent-soft px-2 py-0.5 text-[11.5px] font-medium text-accent">将改名</span>
                        ) : (
                          <span className="text-[12px] text-ink-3">不变</span>
                        )}
                      </td>
                      <td>
                        <button
                          className="du-ease rounded-[6px] p-1 text-ink-3 opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-ink"
                          onClick={() => setPaths((xs) => xs.filter((x) => x !== p))}
                          title="从列表移除"
                          aria-label="从列表移除"
                        >
                          <X size={13} strokeWidth={1.75} />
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

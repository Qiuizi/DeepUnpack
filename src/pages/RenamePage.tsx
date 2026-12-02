import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { AlertCircle, ArrowDownAZ, ArrowRight, Bookmark, FilePlus2, Folder, FolderPlus, Languages, Plus, RotateCcw, Undo2, Wand2, X } from "lucide-react";
import { api, errText } from "../lib/api";
import { baseName, cx, naturalCompare } from "../lib/format";
import { diffChars } from "../lib/diff";
import { isDemo } from "../lib/env";
import { demoRenameRules } from "../lib/demo";
import { DEFAULT_RULES, type JournalEntry, type PreviewItem, type RenameRules } from "../lib/types";
import { Button, Checkbox, EmptyState, Input, Segmented, Switch, Toggle, useToast } from "../components/ui";
import { getLang, t } from "../lib/i18n";
import { tb } from "../lib/backendText";

type GroupKey = "encoding" | "find" | "affix" | "number" | "case" | "ext";
const DEFAULT_ON: Record<GroupKey, boolean> = { encoding: false, find: true, affix: false, number: false, case: false, ext: false };
type FixEnc = Exclude<RenameRules["fixEncoding"], "">;
const FIX_ENCODINGS: { value: FixEnc; label: string }[] = [
  { value: "gbk", label: "GBK" },
  { value: "shift_jis", label: "Shift-JIS" },
  { value: "big5", label: "Big5" },
  { value: "utf8", label: "UTF-8" },
];

/** 加入文件夹时的选项（持久化） */
const FOLDER_OPTS_KEY = "deepunpack-rename-folder-opts";
interface FolderOpts {
  /** 连同子文件夹里的文件 */
  recursive: boolean;
  /** 把文件夹本身也加入列表（可一起改名） */
  includeFolders: boolean;
}
function readFolderOpts(): FolderOpts {
  try {
    return { recursive: false, includeFolders: false, ...JSON.parse(localStorage.getItem(FOLDER_OPTS_KEY) ?? "{}") };
  } catch {
    return { recursive: false, includeFolders: false };
  }
}

/** 改名后更新列表里的路径：精确匹配的直接替换；被改名文件夹里的项替换前缀（按执行顺序依次套用） */
export function remapPaths(paths: string[], ops: { from: string; to: string }[]): string[] {
  return paths.map((p) => {
    let cur = p;
    for (const o of ops) {
      const f = o.from.toLowerCase();
      const c = cur.toLowerCase();
      if (c === f) cur = o.to;
      else if (c.startsWith(f + "\\") || c.startsWith(f + "/")) cur = o.to + cur.slice(o.from.length);
    }
    return cur;
  });
}

/** 规则预设：当前组合规则（含各分组开关）的命名快照，持久化在 localStorage */
interface RulePreset {
  name: string;
  rules: RenameRules;
  on: Record<GroupKey, boolean>;
  savedAt: number;
}
const PRESET_KEY = "deepunpack-rename-presets";

function readPresets(): RulePreset[] {
  if (isDemo) {
    const en = getLang() === "en";
    return [
      { name: en ? "Trip photos by date" : "旅行照片按日期", rules: { ...DEFAULT_RULES, ...demoRenameRules }, on: { ...DEFAULT_ON, ext: true }, savedAt: 0 },
      { name: en ? "Lowercase extensions" : "扩展名统一小写", rules: { ...DEFAULT_RULES, extMode: "lower" }, on: { ...DEFAULT_ON, find: false, ext: true }, savedAt: 0 },
      { name: en ? "Number 001_" : "编号 001_", rules: { ...DEFAULT_RULES, numbering: { ...DEFAULT_RULES.numbering, enabled: true } }, on: { ...DEFAULT_ON, find: false, number: true }, savedAt: 0 },
    ];
  }
  try {
    const v = JSON.parse(localStorage.getItem(PRESET_KEY) ?? "[]");
    if (!Array.isArray(v)) return [];
    return v
      .filter((p) => p && typeof p.name === "string" && p.rules && p.on)
      .map((p) => ({
        name: p.name,
        rules: { ...DEFAULT_RULES, ...p.rules, numbering: { ...DEFAULT_RULES.numbering, ...p.rules.numbering } },
        on: { ...DEFAULT_ON, ...p.on },
        savedAt: Number(p.savedAt) || 0,
      }));
  } catch {
    return [];
  }
}

function writePresets(list: RulePreset[]) {
  if (isDemo) return;
  try {
    localStorage.setItem(PRESET_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

const sameSetup = (a: { rules: RenameRules; on: Record<GroupKey, boolean> }, b: { rules: RenameRules; on: Record<GroupKey, boolean> }) =>
  JSON.stringify([a.rules, a.on]) === JSON.stringify([b.rules, b.on]);

function PresetBar({
  rules,
  on,
  onApply,
}: {
  rules: RenameRules;
  on: Record<GroupKey, boolean>;
  onApply: (p: RulePreset) => void;
}) {
  const toast = useToast();
  const [presets, setPresets] = useState<RulePreset[]>(readPresets);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const update = (list: RulePreset[]) => {
    setPresets(list);
    writePresets(list);
  };
  const save = () => {
    const n = name.trim();
    if (!n) return;
    const exists = presets.some((p) => p.name === n);
    const next: RulePreset = { name: n, rules, on, savedAt: Date.now() };
    update(exists ? presets.map((p) => (p.name === n ? next : p)) : [...presets, next]);
    toast({ kind: "success", text: exists ? t("已更新预设「{0}」", n) : t("已保存预设「{0}」", n) });
    setName("");
    setNaming(false);
  };
  const remove = (n: string) => {
    const removed = presets.find((p) => p.name === n);
    update(presets.filter((p) => p.name !== n));
    toast({
      kind: "info",
      text: t("已删除预设「{0}」", n),
      action: removed ? { label: t("撤销"), run: () => update([...readPresets().filter((p) => p.name !== n), removed]) } : undefined,
    });
  };
  return (
    <div className="space-y-2 border-b border-hairline px-4 py-2.5">
      <div className="flex items-center gap-1.5">
        <Bookmark size={13} strokeWidth={1.9} className="text-ink-3" />
        <span className="flex-1 text-[12px] font-semibold text-ink-2">{t("规则预设")}</span>
        <Button size="sm" variant="ghost" onClick={() => setNaming((v) => !v)} title={t("把当前规则组合保存为预设")}>
          <Plus size={12} strokeWidth={2} /> {t("保存当前")}
        </Button>
      </div>
      {naming && (
        <div className="du-fade-in flex gap-1.5">
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") save();
              else if (e.key === "Escape") setNaming(false);
            }}
            placeholder={t("预设名称，回车保存")}
            className="h-7 text-[12.5px]"
          />
          <Button size="sm" variant="primary" disabled={!name.trim()} onClick={save}>
            {t("保存")}
          </Button>
        </div>
      )}
      {presets.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => {
            const cur = sameSetup(p, { rules, on });
            return (
              <span
                key={p.name}
                className={cx(
                  "du-ease group flex h-6 max-w-full items-center rounded-full border pr-1 pl-2.5 text-[12px] font-medium",
                  cur ? "border-accent bg-accent-soft text-accent" : "border-hairline bg-surface text-ink-2 hover:text-ink",
                )}
              >
                <button className="truncate" onClick={() => onApply(p)} title={t("套用预设「{0}」", p.name)}>
                  {p.name}
                </button>
                <button
                  className="du-ease ml-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-ink-3 opacity-60 group-hover:opacity-100 hover:bg-danger-soft hover:text-danger"
                  onClick={() => remove(p.name)}
                  title={t("删除预设")}
                  aria-label={t("删除预设")}
                >
                  <X size={10} strokeWidth={2.4} />
                </button>
              </span>
            );
          })}
        </div>
      ) : (
        !naming && <div className="text-[11.5px] text-ink-3">{t("把常用的规则组合存起来，下次一键套用")}</div>
      )}
    </div>
  );
}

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
  dropped,
}: {
  paths: string[];
  setPaths: (p: string[] | ((x: string[]) => string[])) => void;
  active: boolean;
  dragging: boolean;
  /** 拖入到本页的文件 / 文件夹（n 每次拖入递增） */
  dropped?: { paths: string[]; n: number } | null;
}) {
  const toast = useToast();
  const [rules, setRules] = useState<RenameRules>(() => (isDemo ? { ...DEFAULT_RULES, ...demoRenameRules } : DEFAULT_RULES));
  const [on, setOn] = useState<Record<GroupKey, boolean>>(() => (isDemo ? { ...DEFAULT_ON, ext: true } : DEFAULT_ON));
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<Map<string, PreviewItem>>(new Map());
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<JournalEntry | null>(null);
  const [folderOpts, setFolderOptsState] = useState<FolderOpts>(readFolderOpts);
  const [dirs, setDirs] = useState<Set<string>>(new Set());
  const setFolderOpts = (patch: Partial<FolderOpts>) =>
    setFolderOptsState((o) => {
      const nx = { ...o, ...patch };
      try {
        localStorage.setItem(FOLDER_OPTS_KEY, JSON.stringify(nx));
      } catch {
        /* ignore */
      }
      return nx;
    });

  // 关闭的规则组不参与计算
  const effective = useMemo<RenameRules>(
    () => ({
      ...rules,
      fixEncoding: on.encoding ? rules.fixEncoding || "gbk" : "",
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
    const p = await openDialog({ multiple: true, directory: false, title: t("选择要重命名的文件") }).catch(() => null);
    if (p) setPaths((xs) => Array.from(new Set([...xs, ...(Array.isArray(p) ? p : [p])])));
  };
  /** 加入任意文件 / 文件夹：文件夹按选项展开成其中的文件（可含子文件夹），可选把文件夹本身也加入 */
  const addMixed = useCallback(
    async (input: string[], opts: FolderOpts) => {
      if (!input.length) return;
      try {
        const res = await api.expandRenameInputs(input, opts.recursive, opts.includeFolders);
        setPaths((xs) => {
          const have = new Set(xs.map((x) => x.toLowerCase()));
          return [...xs, ...res.paths.filter((p) => !have.has(p.toLowerCase()))];
        });
        if (res.folders.length) setDirs((d) => new Set([...d, ...res.folders]));
        if (res.truncated) toast({ kind: "info", text: t("文件太多，只加入了前 {0} 个", res.paths.length) });
        else if (!res.paths.length) toast({ kind: "info", text: t("文件夹里没有文件") });
      } catch (e) {
        toast({ kind: "error", text: errText(e) });
      }
    },
    [setPaths, toast],
  );
  const addFolder = async () => {
    const p = await openDialog({ multiple: true, directory: true, title: t("选择文件夹") }).catch(() => null);
    if (!p) return;
    addMixed(Array.isArray(p) ? p : [p], folderOpts);
  };
  // 拖入本页
  const optsRef = useRef(folderOpts);
  optsRef.current = folderOpts;
  useEffect(() => {
    if (dropped?.paths.length) addMixed(dropped.paths, optsRef.current);
  }, [dropped, addMixed]);

  const undo = async () => {
    try {
      const entry = await api.lastUndo();
      const r = await api.undoLast();
      if (entry) {
        const back = [...entry.ops].reverse().map((o) => ({ from: o.to, to: o.from }));
        setPaths((xs) => remapPaths(xs, back));
        setDirs((d) => new Set(remapPaths([...d], back)));
      }
      toast({ kind: r.failed.length ? "error" : "success", text: t("已撤销「{0}」：恢复 {1} 个", tb(r.label), r.restored) + (r.failed.length ? t("，{0} 个失败", r.failed.length) : "") });
      refreshLast();
    } catch (e) {
      toast({ kind: "error", text: errText(e) });
    }
  };

  const execute = async () => {
    setBusy(true);
    try {
      const r = await api.executeRename(targets, effective);
      setPaths((xs) => remapPaths(xs, r.ops));
      setUnchecked((s) => new Set(remapPaths([...s], r.ops)));
      setDirs((d) => new Set(remapPaths([...d], r.ops)));
      toast({ kind: "success", text: t("已重命名 {0} 个文件", r.renamed), action: { label: t("撤销"), run: undo } });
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
            <Wand2 size={15} strokeWidth={1.75} className="text-accent" /> {t("重命名规则")}
          </div>
          <Button size="sm" variant="ghost" onClick={() => (setRules(DEFAULT_RULES), setOn(DEFAULT_ON))}>
            <RotateCcw size={12} strokeWidth={2} /> {t("重置")}
          </Button>
        </div>
        <PresetBar
          rules={rules}
          on={on}
          onApply={(p) => {
            setRules(p.rules);
            setOn(p.on);
            toast({ kind: "success", text: t("已套用预设「{0}」", p.name) });
          }}
        />
        <div className="min-h-0 flex-1 overflow-auto">
          <RuleGroup title={t("修复文件名乱码")} desc={t("把 ╓╨╬─ / ÖÐÎÄ 这类乱码还原成中文 / 日文")} on={on.encoding} onToggle={toggleGroup("encoding")}>
            <div className="flex items-center gap-2">
              <Languages size={14} strokeWidth={1.75} className="shrink-0 text-ink-3" />
              <Segmented<FixEnc> size="sm" value={(rules.fixEncoding || "gbk") as FixEnc} onChange={(v) => set("fixEncoding", v)} options={FIX_ENCODINGS} />
            </div>
            <div className="text-[11.5px] leading-relaxed text-ink-3">{t("按原始编码还原被错误解码的文件名（老 ZIP / 日文资源包常见），右侧红蓝 Diff 实时预览，执行后可一键撤销；正常文件名不受影响。")}</div>
          </RuleGroup>
          <RuleGroup title={t("查找与替换")} desc={t("支持正则与 $1 分组引用")} on={on.find} onToggle={toggleGroup("find")}>
            <div className="relative">
              <Input value={rules.find} onChange={(e) => set("find", e.target.value)} placeholder={rules.useRegex ? t("正则，例如 IMG_(\\d+)") : t("查找")} className="pr-[68px] font-mono" />
              <div className="absolute top-1/2 right-1 flex -translate-y-1/2 gap-0.5">
                <Chip on={rules.useRegex} onClick={() => set("useRegex", !rules.useRegex)} title={t("正则表达式")}>
                  .*
                </Chip>
                <Chip on={rules.caseSensitive} onClick={() => set("caseSensitive", !rules.caseSensitive)} title={t("区分大小写")}>
                  Aa
                </Chip>
              </div>
            </div>
            <Input value={rules.replace} onChange={(e) => set("replace", e.target.value)} placeholder={rules.useRegex ? t("替换为，可用 $1 引用分组") : t("替换为（留空即删除）")} className="font-mono" />
          </RuleGroup>
          <RuleGroup title={t("前缀与后缀")} desc={t("在文件名前后追加文字")} on={on.affix} onToggle={toggleGroup("affix")}>
            <div className="flex gap-2">
              <Input value={rules.prefix} onChange={(e) => set("prefix", e.target.value)} placeholder={t("前缀")} />
              <Input value={rules.suffix} onChange={(e) => set("suffix", e.target.value)} placeholder={t("后缀（扩展名前）")} />
            </div>
          </RuleGroup>
          <RuleGroup title={t("自动编号")} desc={t("{0}{1}文件名，可调起始、步长与补零", numSample, n.separator)} on={on.number} onToggle={toggleGroup("number")}>
            <div className="flex gap-2">
              <Num label={t("起始")} value={n.start} onChange={(v) => setNum({ start: v })} />
              <Num label={t("步长")} value={n.step} onChange={(v) => setNum({ step: v })} />
              <Num label={t("补零位数")} min={0} value={n.pad} onChange={(v) => setNum({ pad: Math.max(0, Math.min(10, v)) })} />
            </div>
            <div className="flex items-center gap-2">
              <Segmented
                size="sm"
                value={n.position}
                onChange={(v) => setNum({ position: v })}
                options={[
                  { value: "prefix", label: t("放前面") },
                  { value: "suffix", label: t("放后面") },
                  { value: "replace", label: t("替换主名") },
                ]}
              />
              <Input value={n.separator} onChange={(e) => setNum({ separator: e.target.value })} placeholder={t("分隔")} className="w-14 text-center font-mono" />
            </div>
          </RuleGroup>
          <RuleGroup title={t("大小写")} desc={t("小写 / 大写 / 首字母大写")} on={on.case} onToggle={toggleGroup("case")}>
            <Segmented
              size="sm"
              value={rules.caseMode}
              onChange={(v) => set("caseMode", v)}
              options={[
                { value: "keep", label: t("保持") },
                { value: "lower", label: t("小写") },
                { value: "upper", label: t("大写") },
                { value: "title", label: t("首字母大写") },
              ]}
            />
          </RuleGroup>
          <RuleGroup title={t("扩展名")} desc={t("统一大小写或改成指定后缀")} on={on.ext} onToggle={toggleGroup("ext")}>
            <div className="flex items-center gap-2">
              <Segmented
                size="sm"
                value={rules.extMode}
                onChange={(v) => set("extMode", v)}
                options={[
                  { value: "keep", label: t("保持") },
                  { value: "lower", label: t("小写") },
                  { value: "upper", label: t("大写") },
                  { value: "custom", label: t("自定义") },
                ]}
              />
              {rules.extMode === "custom" && <Input value={rules.customExt} onChange={(e) => set("customExt", e.target.value)} placeholder="jpg" className="w-20 font-mono" />}
            </div>
          </RuleGroup>
        </div>
        <div className="shrink-0 space-y-2 border-t border-hairline p-4">
          <Button variant="primary" className="w-full" disabled={busy || !changed || errors.length > 0} onClick={execute} title={errors.length ? t("存在冲突，请先修正标红项") : ""}>
            <span className="tnum">{t("应用重命名（{0} 项）", changed)}</span>
          </Button>
          <Button className="w-full" onClick={undo} disabled={!last} title={last ? t("撤销：{0}", tb(last.label)) : t("没有可撤销的操作")}>
            <Undo2 size={14} strokeWidth={1.75} /> {t("撤销上次")}
          </Button>
          <div className="truncate text-center text-[11.5px] text-ink-3">{last ? t("上次：{0}", tb(last.label)) : t("所有改名都可一键撤销")}</div>
        </div>
      </aside>

      {/* 右：实时对照表 */}
      <section className="flex min-w-0 flex-1 flex-col bg-surface">
        <div className="flex h-12 shrink-0 items-center gap-1 border-b border-hairline pr-3 pl-5">
          <div className="tnum mr-auto flex items-baseline gap-2 text-[12.5px] text-ink-3">
            <span className="text-[13.5px] font-semibold text-ink">{t("{0} 项", paths.length)}</span>
            {paths.length > 0 && (
              <>
                <span>{t("· 选中 {0}", targets.length)}</span>
                <span className="text-accent">{t("· 将改名 {0}", changed)}</span>
                {errors.length > 0 && <span className="text-danger">{t("· 冲突 {0}", errors.length)}</span>}
              </>
            )}
          </div>
          <Button size="sm" variant="ghost" onClick={addFiles}>
            <FilePlus2 size={14} strokeWidth={1.75} /> {t("添加文件")}
          </Button>
          <Button size="sm" variant="ghost" onClick={addFolder} title={t("文件夹会展开为其中的文件；含子文件夹、包含文件夹本身可在下方设置")}>
            <FolderPlus size={14} strokeWidth={1.75} /> {t("添加文件夹")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!paths.length}
            onClick={() => setPaths((xs) => [...xs].sort((a, b) => naturalCompare(baseName(a), baseName(b))))}
            title={t("按文件名自然排序（影响编号顺序）")}
          >
            <ArrowDownAZ size={14} strokeWidth={1.75} /> {t("排序")}
          </Button>
          <Button size="sm" variant="ghost" disabled={!paths.length} onClick={() => (setPaths([]), setUnchecked(new Set()))}>
            {t("清空")}
          </Button>
        </div>
        <div className="flex h-10 shrink-0 flex-wrap items-center gap-x-4 border-b border-hairline bg-canvas px-5">
          <span className="text-[12px] text-ink-3">{t("加入文件夹时")}</span>
          <Toggle checked={folderOpts.recursive} onChange={(v) => setFolderOpts({ recursive: v })} label={t("包含子文件夹")} hint={t("把子文件夹里的文件也一起加入")} />
          <Toggle
            checked={folderOpts.includeFolders}
            onChange={(v) => setFolderOpts({ includeFolders: v })}
            label={t("重命名文件夹本身")}
            hint={t("把拖入 / 选择的文件夹也加入列表，和里面的文件一起改名（文件夹没有扩展名）")}
          />
        </div>
        {errors.length > 0 && (
          <div className="flex items-center gap-2 border-b border-hairline bg-danger-soft px-5 py-2 text-[12.5px] text-danger">
            <AlertCircle size={14} strokeWidth={1.9} /> {t("{0} 个冲突，已禁止执行：{1} → {2}（{3}）", errors.length, errors[0].oldName, errors[0].newName, tb(errors[0].error ?? ""))}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          {paths.length === 0 ? (
            <EmptyState icon={<Wand2 size={22} strokeWidth={1.6} />} title={t("添加要重命名的文件")} desc={t("在「筛选预览」里勾选后点「送去重命名」，或直接拖入文件 / 文件夹。左边调规则，右边实时看效果。")}>
              <div className="flex gap-2">
                <Button variant="primary" onClick={addFiles}>
                  <FilePlus2 size={14} strokeWidth={1.75} /> {t("添加文件")}
                </Button>
                <Button onClick={addFolder}>
                  <FolderPlus size={14} strokeWidth={1.75} /> {t("添加文件夹")}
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
                  <th className="font-medium">{t("原文件名")}</th>
                  <th className="w-8" />
                  <th className="font-medium">{t("新文件名")}</th>
                  <th className="w-[92px] font-medium">{t("状态")}</th>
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
                        <span className="flex min-w-0 items-center gap-1.5">
                          {dirs.has(p) && <Folder size={13} strokeWidth={1.9} className="shrink-0 text-accent" aria-label={t("文件夹")} />}
                          <DiffName a={oldName} b={it?.newName ?? oldName} side="old" />
                        </span>
                      </td>
                      <td className="text-ink-3">
                        <ArrowRight size={13} strokeWidth={1.75} />
                      </td>
                      <td className="pr-2">{it ? <DiffName a={oldName} b={it.newName} side="new" error={!!err} /> : <span className="text-ink-3">—</span>}</td>
                      <td>
                        {!included ? (
                          <span className="text-[12px] text-ink-3">{t("已排除")}</span>
                        ) : err ? (
                          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-danger-soft py-0.5 pr-2 pl-1.5 text-[11.5px] font-medium text-danger" title={tb(err)}>
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-danger" />
                            <span className="truncate">{/重名|同名|conflict/i.test(err) ? t("重名冲突") : tb(err)}</span>
                          </span>
                        ) : it?.changed ? (
                          <span className="inline-flex items-center rounded-full bg-accent-soft px-2 py-0.5 text-[11.5px] font-medium text-accent">{t("将改名")}</span>
                        ) : (
                          <span className="text-[12px] text-ink-3">{t("不变")}</span>
                        )}
                      </td>
                      <td>
                        <button
                          className="du-ease rounded-[6px] p-1 text-ink-3 opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-ink"
                          onClick={() => setPaths((xs) => xs.filter((x) => x !== p))}
                          title={t("从列表移除")}
                          aria-label={t("从列表移除")}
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

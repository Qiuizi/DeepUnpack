import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, Info, X, XCircle } from "lucide-react";
import { cx } from "../lib/format";
import { t } from "../lib/i18n";

export const ICON = { size: 16, strokeWidth: 1.75 } as const;

type Variant = "primary" | "secondary" | "ghost" | "danger" | "plain";

export function Button({
  variant = "secondary",
  size = "md",
  className,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" | "icon" | "icon-sm" }) {
  const v: Record<Variant, string> = {
    primary: "bg-accent text-white hover:bg-accent-hover disabled:opacity-45 shadow-[0_1px_1px_oklch(0_0_0/0.08)]",
    secondary: "bg-surface text-ink border border-hairline hover:bg-hover disabled:text-ink-3 shadow-[0_1px_1px_oklch(0_0_0/0.03)]",
    ghost: "text-ink-2 hover:bg-hover hover:text-ink disabled:text-ink-3 disabled:hover:bg-transparent",
    danger: "bg-danger text-white hover:opacity-90 disabled:opacity-45",
    plain: "text-accent hover:text-accent-hover disabled:text-ink-3",
  };
  const s = {
    sm: "h-7 px-2.5 text-[12.5px] rounded-[7px] gap-1.5",
    md: "h-[34px] px-3.5 text-[13.5px] rounded-[8px] gap-1.5",
    icon: "h-8 w-8 rounded-[8px]",
    "icon-sm": "h-7 w-7 rounded-[7px]",
  }[size];
  return (
    <button
      className={cx(
        "du-ease inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap select-none active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100",
        s,
        v[variant],
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

/** iOS / macOS 风格开关 */
export function Switch({ checked, onChange, size = "md", label }: { checked: boolean; onChange: (v: boolean) => void; size?: "sm" | "md"; label?: string }) {
  const w = size === "sm" ? "h-[16px] w-[28px]" : "h-[20px] w-[34px]";
  const k = size === "sm" ? "h-[12px] w-[12px]" : "h-[16px] w-[16px]";
  const t = size === "sm" ? "translate-x-[12px]" : "translate-x-[14px]";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={cx("du-ease relative shrink-0 rounded-full", w, checked ? "bg-accent" : "bg-strong")}
    >
      <span className={cx("du-ease absolute top-[2px] left-[2px] rounded-full bg-white shadow-[0_1px_2px_oklch(0_0_0/0.25)]", k, checked && t)} />
    </button>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <div className="flex cursor-pointer items-center gap-2 select-none" title={hint} onClick={() => onChange(!checked)}>
      <Switch checked={checked} onChange={onChange} size="sm" label={label} />
      <span className="text-[13px] whitespace-nowrap text-ink-2">{label}</span>
    </div>
  );
}

/** macOS Segmented Control，选中滑块平滑移动 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "md",
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; title?: string; badge?: ReactNode }[];
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  const idx = options.findIndex((o) => o.value === value);

  useLayoutEffect(() => {
    const el = wrap.current?.children[idx + 1] as HTMLElement | undefined;
    if (!el) return;
    const measure = () => setPill({ left: el.offsetLeft, width: el.offsetWidth });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [idx, options.length]);

  const h = { sm: "h-[26px]", md: "h-[30px]", lg: "h-[32px]" }[size];
  const item = { sm: "h-[22px] px-2 text-[12px]", md: "h-[26px] px-3 text-[13px]", lg: "h-[28px] px-4 text-[13px]" }[size];
  return (
    <div ref={wrap} className={cx("relative inline-flex items-center rounded-[8px] bg-subtle p-[2px]", h, className)}>
      <span
        aria-hidden
        className={cx("du-seg-shadow absolute top-[2px] bottom-[2px] rounded-[6px] bg-seg", pill ? "opacity-100" : "opacity-0")}
        style={pill ? { left: pill.left, width: pill.width, transition: "left 220ms var(--ease), width 220ms var(--ease)" } : undefined}
      />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cx(
            "du-ease relative z-[1] inline-flex items-center justify-center gap-1.5 rounded-[6px] font-medium whitespace-nowrap",
            item,
            value === o.value ? "text-ink" : "text-ink-2 hover:text-ink",
          )}
        >
          {o.label}
          {o.badge}
        </button>
      ))}
    </div>
  );
}

export function Input({ className, ...rest }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cx(
        "du-ease h-8 w-full rounded-[8px] border border-hairline bg-surface px-2.5 text-[13px] text-ink outline-none placeholder:text-ink-3 focus:border-accent focus:ring-3 focus:ring-accent-soft",
        className,
      )}
      {...rest}
    />
  );
}

export function Checkbox({
  checked,
  indeterminate,
  onChange,
  className,
  round,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (v: boolean, e: React.MouseEvent) => void;
  className?: string;
  round?: boolean;
}) {
  const on = checked || indeterminate;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? "mixed" : checked}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked, e);
      }}
      className={cx(
        "du-ease flex shrink-0 items-center justify-center border",
        round ? "h-5 w-5 rounded-full" : "h-4 w-4 rounded-[5px]",
        on ? "border-accent bg-accent text-white" : round ? "border-white/90 bg-black/15 backdrop-blur-sm hover:bg-black/25" : "border-strong bg-surface hover:border-ink-3",
        className,
      )}
    >
      {checked && !indeterminate && (
        <svg viewBox="0 0 12 12" className={round ? "h-3 w-3" : "h-2.5 w-2.5"}>
          <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
      {indeterminate && <span className="h-[1.5px] w-2 rounded bg-white" />}
    </button>
  );
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd className={cx("inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] border border-hairline bg-subtle px-1 font-sans text-[10.5px] font-medium text-ink-3", className)}>
      {children}
    </kbd>
  );
}

/** macOS Sheet 风格弹窗 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  width = 460,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      className="du-fade-in fixed inset-0 z-50 flex items-center justify-center bg-[oklch(0.2_0.01_255/0.22)] p-6 backdrop-blur-[6px] dark:bg-[oklch(0_0_0/0.45)]"
      onMouseDown={onClose}
    >
      <div
        className="du-sheet-in du-pop flex max-h-full w-full flex-col overflow-hidden rounded-[16px] border border-hairline bg-surface"
        style={{ maxWidth: width }}
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex h-[52px] shrink-0 items-center justify-between px-5">
          <div className="text-[15px] font-semibold text-ink">{title}</div>
          <button onClick={onClose} className="du-ease -mr-1.5 flex h-7 w-7 items-center justify-center rounded-full text-ink-3 hover:bg-hover hover:text-ink" aria-label={t("关闭")}>
            <X size={15} strokeWidth={1.9} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-5 pb-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-hairline px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/** Apple 设置风格分组 */
export function Group({ title, children, footer }: { title?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <section>
      {title && <div className="mb-1.5 px-1 text-[12px] font-medium text-ink-2">{title}</div>}
      <div className="divide-y divide-hairline overflow-hidden rounded-[10px] border border-hairline bg-canvas">{children}</div>
      {footer && <div className="mt-1.5 px-1 text-[11.5px] leading-relaxed text-ink-3">{footer}</div>}
    </section>
  );
}

export function Row({ label, desc, children, className }: { label: ReactNode; desc?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cx("flex min-h-[44px] items-center gap-3 px-3.5 py-2", className)}>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] text-ink">{label}</div>
        {desc && <div className="mt-0.5 truncate text-[11.5px] text-ink-3">{desc}</div>}
      </div>
      {children}
    </div>
  );
}

// ---------------- Toast ----------------

interface Toast {
  id: number;
  kind: "info" | "success" | "error";
  text: string;
  action?: { label: string; run: () => void };
}

const ToastCtx = createContext<(t: Omit<Toast, "id">) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const idRef = useRef(0);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = ++idRef.current;
    setToasts((xs) => [...xs.slice(-3), { ...t, id }]);
    setTimeout(() => setToasts((xs) => xs.filter((x) => x.id !== id)), t.action ? 8000 : 4200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed top-[64px] right-4 z-[60] flex w-[340px] flex-col gap-2">
        {toasts.map((t) => {
          const I = t.kind === "error" ? XCircle : t.kind === "success" ? CheckCircle2 : Info;
          return (
            <div key={t.id} className="du-glass du-pop du-fade-in pointer-events-auto flex items-start gap-2.5 rounded-[12px] border border-glass px-3.5 py-3 text-[13px]">
              <I size={16} strokeWidth={1.9} className={cx("mt-px shrink-0", t.kind === "error" ? "text-danger" : t.kind === "success" ? "text-ok" : "text-ink-3")} />
              <div className="selectable min-w-0 flex-1 leading-snug break-words text-ink">{t.text}</div>
              {t.action && (
                <button
                  className="shrink-0 font-medium text-accent hover:text-accent-hover"
                  onClick={() => {
                    t.action!.run();
                    setToasts((xs) => xs.filter((x) => x.id !== t.id));
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

export function EmptyState({ icon, title, desc, children }: { icon: ReactNode; title: string; desc?: string; children?: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2.5 p-10 text-center">
      <div className="mb-1 flex h-12 w-12 items-center justify-center rounded-[12px] border border-hairline bg-surface text-ink-3">{icon}</div>
      <div className="text-[15px] font-semibold text-ink">{title}</div>
      {desc && <div className="max-w-sm text-[13px] leading-relaxed text-ink-2">{desc}</div>}
      {children && <div className="mt-2">{children}</div>}
    </div>
  );
}

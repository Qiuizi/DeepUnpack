/** 运行环境判定：桌面端（Tauri）还是纯浏览器预览。 */
export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const qs = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();

/**
 * 演示模式：仅在「非 Tauri 浏览器 + 显式带 ?demo= 参数」时启用，用于生成 README 截图。
 * 桌面端正常运行时永远为 false，不会加载任何演示数据。
 */
export const isDemo = !isTauri && qs.has("demo");

export type DemoPage = "unpack" | "browse" | "rename";
export const demoPage: DemoPage | null = isDemo
  ? ((["unpack", "browse", "rename"] as const).find((p) => p === qs.get("demo")) ?? "unpack")
  : null;

export const demoTheme = isDemo ? (qs.get("theme") as "light" | "dark" | null) : null;

/** 演示「实操动图」模式（?demo=tour）：空队列开场，由录制脚本驱动拖入 → 解到底 → 包内预览 → 重命名。 */
export const demoTour = isDemo && qs.get("demo") === "tour";

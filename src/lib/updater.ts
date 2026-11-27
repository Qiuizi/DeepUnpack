/**
 * 应用内检查更新。
 *
 * 1. 首选 `tauri-plugin-updater`：读取 GitHub Releases 上的签名清单 `latest.json`，
 *    验证 minisign 签名后可在应用内静默下载安装（NSIS passive 模式）并重启；
 * 2. 没有 `latest.json` / 签名校验失败 / 插件不可用时，平滑降级为查询 GitHub Releases API 的最新版本，
 *    展示更新日志并提供「前往下载」；
 * 3. 离线或 GitHub 不可达时返回 `offline`，界面给出友好提示，绝不抛错打断使用。
 */
import { isDemo, isTauri } from "./env";
import { LATEST_RELEASE_URL } from "./api";

const GITHUB_API = "https://api.github.com/repos/Qiuizi/DeepUnpack/releases/latest";

export type UpdateSource = "updater" | "github";

export interface UpdateInfo {
  current: string;
  latest: string;
  hasUpdate: boolean;
  /** 更新日志（Markdown 原文） */
  notes: string;
  date: string | null;
  url: string;
  source: UpdateSource;
  /** 可在应用内直接安装（有签名 latest.json） */
  canInstall: boolean;
}

/** 语义化版本比较：a > b 返回正数 */
export function compareVersions(a: string, b: string): number {
  const norm = (v: string) =>
    v
      .trim()
      .replace(/^v/i, "")
      .split(/[-+]/)[0]
      .split(".")
      .map((x) => parseInt(x, 10) || 0);
  const pa = norm(a);
  const pb = norm(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error("timeout")), ms);
    p.then(
      (v) => {
        clearTimeout(id);
        resolve(v);
      },
      (e) => {
        clearTimeout(id);
        reject(e);
      },
    );
  });
}

// 插件返回的 Update 对象（保留引用以便随后下载安装）
type PluginUpdate = Awaited<ReturnType<typeof import("@tauri-apps/plugin-updater").check>>;
let pending: PluginUpdate = null;

async function viaGitHub(current: string): Promise<UpdateInfo> {
  const res = await withTimeout(fetch(GITHUB_API, { headers: { Accept: "application/vnd.github+json" } }), 10_000);
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  const j = (await res.json()) as { tag_name?: string; body?: string; html_url?: string; published_at?: string };
  const latest = (j.tag_name ?? "").replace(/^v/i, "") || current;
  return {
    current,
    latest,
    hasUpdate: compareVersions(latest, current) > 0,
    notes: j.body ?? "",
    date: j.published_at ?? null,
    url: j.html_url ?? LATEST_RELEASE_URL,
    source: "github",
    canInstall: false,
  };
}

/** 检查更新。离线时抛出 `Error("offline")`，由界面友好提示。 */
export async function checkForUpdate(current: string): Promise<UpdateInfo> {
  if (isDemo) {
    return { current, latest: current, hasUpdate: false, notes: "", date: null, url: LATEST_RELEASE_URL, source: "github", canInstall: false };
  }
  if (isTauri) {
    try {
      const { check } = await import("@tauri-apps/plugin-updater");
      const u = await withTimeout(check(), 12_000);
      if (u) {
        pending = u;
        return {
          current,
          latest: u.version,
          hasUpdate: compareVersions(u.version, current) > 0,
          notes: u.body ?? "",
          date: u.date ?? null,
          url: LATEST_RELEASE_URL,
          source: "updater",
          canInstall: true,
        };
      }
      // 签名清单表明已是最新；再查一次 Releases 以拿到更新日志（失败也无妨）
      try {
        const g = await viaGitHub(current);
        return { ...g, hasUpdate: false, latest: compareVersions(g.latest, current) > 0 ? g.latest : current };
      } catch {
        return { current, latest: current, hasUpdate: false, notes: "", date: null, url: LATEST_RELEASE_URL, source: "updater", canInstall: false };
      }
    } catch {
      // 没有 latest.json / 签名不匹配 / 网络问题 → 降级
    }
  }
  try {
    return await viaGitHub(current);
  } catch {
    throw new Error("offline");
  }
}

/** 应用内下载并安装（仅 `canInstall` 时可用），完成后自动重启。 */
export async function installUpdate(onProgress: (percent: number | null) => void): Promise<void> {
  if (!pending) throw new Error("no-update");
  let total = 0;
  let got = 0;
  await pending.downloadAndInstall((ev) => {
    if (ev.event === "Started") {
      total = ev.data.contentLength ?? 0;
      onProgress(total ? 0 : null);
    } else if (ev.event === "Progress") {
      got += ev.data.chunkLength;
      onProgress(total ? Math.min(100, Math.round((got / total) * 100)) : null);
    } else if (ev.event === "Finished") {
      onProgress(100);
    }
  });
  const { relaunch } = await import("@tauri-apps/plugin-process");
  await relaunch();
}

const AUTO_KEY = "deepunpack-auto-update-check";
export function getAutoCheck(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== "0";
  } catch {
    return true;
  }
}
export function setAutoCheck(v: boolean) {
  try {
    localStorage.setItem(AUTO_KEY, v ? "1" : "0");
  } catch {
    /* ignore */
  }
}

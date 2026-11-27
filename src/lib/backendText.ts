/**
 * Rust 后端返回的中文错误 / 状态文案 → 当前界面语言。
 *
 * 后端为了日志可读性统一输出简体中文；切到 English 时，这里按 `backend-i18n.json` 的正则表逐条匹配翻译，
 * 捕获组（如嵌套的失败原因）会递归翻译。未收录的文案原样返回，保证不会出现空白。
 * `cargo test` 会用真实的后端文案校验这张表（见 src-tauri/tests/i18n.rs）。
 */
import table from "./backend-i18n.json";
import { getLang, type Lang } from "./i18n";

const RULES: { re: RegExp; en: string }[] = table.patterns.map((p) => ({ re: new RegExp(p.re), en: p.en }));

export function translateBackend(msg: string, lang: Lang = getLang(), depth = 0): string {
  if (lang !== "en" || !msg || depth > 3 || !/[\u4e00-\u9fff]/.test(msg)) return msg;
  for (const { re, en } of RULES) {
    const m = msg.match(re);
    if (!m) continue;
    return en.replace(/\$(\d)/g, (_, i: string) => translateBackend(m[Number(i)] ?? "", lang, depth + 1));
  }
  return msg;
}

/** 简写：按当前界面语言翻译后端文案 */
export const tb = (msg: string) => translateBackend(msg);

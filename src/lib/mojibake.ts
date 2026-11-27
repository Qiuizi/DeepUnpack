/**
 * 浏览器演示用的乱码还原（与 Rust 端 mojibake.rs 同一算法）：乱码字符按 CP437 / Latin-1 逆向成字节，
 * 再按原始编码严格解码。桌面端由后端 preview_rename 计算，不走这里。
 */
const CP437_HIGH =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0";

const LABEL: Record<string, string> = { gbk: "gbk", shift_jis: "shift_jis", big5: "big5", utf8: "utf-8" };

function toBytes(s: string, mode: "cp437" | "latin1"): Uint8Array | null {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (mode === "cp437") {
      const i = CP437_HIGH.indexOf(ch);
      if (i < 0) return null;
      out.push(0x80 + i);
    } else if (c <= 0xff) out.push(c);
    else return null;
  }
  return new Uint8Array(out);
}

export function fixMojibake(name: string, target: string): string | null {
  if (/^[\x00-\x7f]*$/.test(name) || !LABEL[target]) return null;
  for (const mode of ["cp437", "latin1"] as const) {
    const bytes = toBytes(name, mode);
    if (!bytes) continue;
    try {
      const fixed = new TextDecoder(LABEL[target], { fatal: true }).decode(bytes);
      if (fixed !== name) return fixed;
    } catch {
      /* 不是合法的目标编码 */
    }
  }
  return null;
}

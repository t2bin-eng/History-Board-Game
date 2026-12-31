import type { TextRun } from "./types";

const ENTITY: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" };

/** SVG에는 글자가 하나씩 놓여 있다: 같은 줄에 이어진 것을 한 묶음으로 (사이가 벌어지면 빈칸) */
export function svgRuns(svg: string): TextRun[] {
  const out: TextRun[] = [];
  let cur: TextRun | null = null;
  for (const m of svg.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)) {
    const a = m[1];
    const text = m[2].replace(/&(?:amp|lt|gt|quot|apos);/g, (s) => ENTITY[s]).replace(/&#(x?)([\da-f]+);/gi, (_, x: string, d: string) => String.fromCodePoint(parseInt(d, x ? 16 : 10)));
    if (!text.trim()) continue;
    const t = a.match(/translate\(\s*([-\d.]+)[ ,]+([-\d.]+)\s*\)(?:\s*scale\(\s*([-\d.]+))?/);
    const x = t ? +t[1] : +(a.match(/\bx="([-\d.]+)/)?.[1] ?? NaN);
    const y = t ? +t[2] : +(a.match(/\by="([-\d.]+)/)?.[1] ?? NaN);
    const size = +(a.match(/font-size="([\d.]+)/)?.[1] ?? 0);
    if (!(size > 0) || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    const w = [...text].reduce((sum, c) => sum + (c.charCodeAt(0) < 0x2000 ? 0.55 : 0.95), 0) * size * (t?.[3] ? Math.abs(+t[3]) : 1);
    const gap: number = cur ? x - (cur.x + cur.w) : 0;
    if (cur && Math.abs(cur.y - y) < size * 0.2 && gap > -size * 0.6 && gap < size * 1.6) {
      cur.text += (gap > size * 0.22 ? " " : "") + text;
      cur.w = x + w - cur.x;
    } else {
      cur = { text, x, y, w, size };
      out.push(cur);
    }
  }
  return out;
}

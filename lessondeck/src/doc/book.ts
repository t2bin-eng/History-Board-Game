import { strokesBounds } from "../ink/selection";
import type { Stroke } from "../ink/types";
import { areaInPage, type Area } from "./stickerFn";
import type { Page } from "./types";

// 단권화 노트 (v1.5, SPEC 5장 "단권화 노트"): 여러 문서에서 형광펜으로 칠한 자리를 색별로 모은다.
// 모은 내용은 저장하지 않고 볼 때마다 획에서 만든다. 저장하는 것은 이름·모을 문서·순서·뺀 자리·색 이름뿐

export type Hue = "yellow" | "red" | "blue" | "green" | "purple" | "orange";

export interface HueMeta {
  id: Hue;
  /** 색 이름 */
  color: string;
  /** 처음 뜻 */
  label: string;
  hex: string;
}

export const HUES: HueMeta[] = [
  { id: "yellow", color: "노랑", label: "핵심 개념", hex: "#f2c500" },
  { id: "red", color: "빨강·분홍", label: "시험 출제 포인트", hex: "#e64980" },
  { id: "blue", color: "파랑", label: "보충 설명", hex: "#1c9be0" },
  { id: "green", color: "초록", label: "사료 및 사례", hex: "#37b24d" },
  { id: "purple", color: "보라", label: "추가 탐구", hex: "#8a5cf0" },
  { id: "orange", color: "주황", label: "자주 틀리는 내용", hex: "#f08c00" },
];
const HUE_IDS = new Set<string>(HUES.map((h) => h.id));
export const hueMeta = (h: Hue) => HUES.find((x) => x.id === h)!;

/** 형광펜 색 → 갈래. 색이 거의 없으면(회색) null */
export function hueOf(color: string): Hue | null {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(color);
  if (!m) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map((v) => parseInt(v, 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d < 0.14) return null;
  const h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  if (h < 20 || h >= 300) return "red";
  if (h < 44) return "orange";
  if (h < 78) return "yellow";
  if (h < 180) return "green";
  return h < 236 ? "blue" : "purple";
}

export interface Book {
  id: string;
  name: string;
  docs: string[];
  order?: string[];
  out?: string[];
  labels?: Partial<Record<Hue, string>>;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
}

export const BOOK_NAME_MAX = 40;
export const BOOK_DOCS_MAX = 60;
export const LABEL_MAX = 20;
/** 순서·뺀 자리를 이보다 많이 적지 않는다 */
const KEYS_MAX = 4000;

const cut = (v: string, n: number) => [...v.replace(/\s+/g, " ").trim()].slice(0, n).join("").trim();
export const cleanBookName = (v: string) => cut(v, BOOK_NAME_MAX);
export const cleanLabel = (v: string) => cut(v, LABEL_MAX);
const ids = (v: unknown, max: number) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && !!x))].slice(0, max) : []);

/** 저장된 값을 믿을 수 있는 모양으로 */
export function parseBook(id: string, raw: unknown): Book | null {
  if (!id || !raw || typeof raw !== "object") return null;
  const r = raw as Partial<Record<keyof Book, unknown>>;
  const updatedAt = Number(r.updatedAt) || 0;
  const createdAt = Number(r.createdAt) || 0;
  if (r.deleted) return { id, name: "", docs: [], createdAt, updatedAt, deleted: true };
  const labels: Book["labels"] = {};
  for (const [k, v] of Object.entries((r.labels ?? {}) as Record<string, unknown>)) {
    const label = typeof v === "string" ? cleanLabel(v) : "";
    if (HUE_IDS.has(k) && label) labels[k as Hue] = label;
  }
  const order = ids(r.order, KEYS_MAX);
  const out = ids(r.out, KEYS_MAX);
  return {
    id,
    name: (typeof r.name === "string" && cleanBookName(r.name)) || "단권화 노트",
    docs: ids(r.docs, BOOK_DOCS_MAX),
    ...(order.length ? { order } : {}),
    ...(out.length ? { out } : {}),
    ...(Object.keys(labels).length ? { labels } : {}),
    createdAt,
    updatedAt,
  };
}

export const labelOf = (book: Pick<Book, "labels"> | null | undefined, h: Hue) => book?.labels?.[h] ?? hueMeta(h).label;

// ── 형광펜 자리 ──

/** 형광펜 한 줄이 덮은 곳 ("페이지 가로 = 1000" 단위) */
export interface MarkLine {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Mark {
  /** 이 자리를 이루는 첫 획의 id */
  key: string;
  ids: string[];
  hue: Hue;
  lines: MarkLine[];
  /** 보일 자리 (페이지 0~1, 여유 포함) */
  area: Area;
}

/** 이어 칠한 것인지: 같은 줄에서 가까이, 또는 다음 줄로 이어서 (b가 a보다 아래) */
function joined(a: MarkLine, b: MarkLine, w: number, drawnNext: boolean): boolean {
  const over = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (over >= 0.5 * Math.min(a.y1 - a.y0, b.y1 - b.y0)) return Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1) <= 1.5 * w;
  if (b.y0 < a.y0) return false;
  const gap = b.y0 - a.y1;
  const wide = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  if (gap <= 0.9 * w && wide >= 0.5 * Math.min(a.x1 - a.x0, b.x1 - b.x0)) return true;
  // 줄 끝까지 칠하고 다음 줄 처음부터 바로 이어 칠함
  return drawnNext && gap <= 2.5 * w && a.x1 >= 780 && b.x0 <= 220;
}

/** 한 쪽의 형광펜 획 → 칠한 자리들 (위에서 아래로, 같은 줄이면 왼쪽부터) */
export function marksOf(strokes: readonly Stroke[], aspect: number): Mark[] {
  const size = { width: 1000, height: 1000 / aspect };
  const list: { s: Stroke; hue: Hue; box: MarkLine }[] = [];
  for (const s of strokes) {
    if (s.tool !== "highlighter") continue;
    const hue = hueOf(s.color);
    const box = hue && strokesBounds([s], size, 0);
    if (hue && box) list.push({ s, hue, box });
  }
  const root = list.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const [a, b] = [list[i], list[j]];
      if (a.hue !== b.hue || find(i) === find(j)) continue;
      const w = Math.max(a.s.width, b.s.width);
      const next = j === i + 1;
      if (a.box.y0 <= b.box.y0 ? joined(a.box, b.box, w, next) : joined(b.box, a.box, w, false)) root[find(j)] = find(i);
    }
  const groups = new Map<number, typeof list>();
  list.forEach((m, i) => {
    const g = groups.get(find(i));
    if (g) g.push(m);
    else groups.set(find(i), [m]);
  });
  const out: Mark[] = [];
  for (const g of groups.values()) {
    const x0 = Math.min(...g.map((m) => m.box.x0));
    const x1 = Math.max(...g.map((m) => m.box.x1));
    const y0 = Math.min(...g.map((m) => m.box.y0));
    const y1 = Math.max(...g.map((m) => m.box.y1));
    const padY = 5 + 0.25 * Math.max(...g.map((m) => m.s.width));
    const area = areaInPage({ x: (x0 - 4) / size.width, y: (y0 - padY) / size.height, w: (x1 - x0 + 8) / size.width, h: (y1 - y0 + 2 * padY) / size.height });
    if (area) out.push({ key: g[0].s.id, ids: g.map((m) => m.s.id), hue: g[0].hue, lines: g.map((m) => m.box).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0), area });
  }
  return inReadingOrder(out);
}

function inReadingOrder(marks: Mark[]): Mark[] {
  const mid = (m: Mark) => (m.lines[0].y0 + m.lines[0].y1) / 2;
  const left = [...marks].sort((a, b) => mid(a) - mid(b));
  const out: Mark[] = [];
  while (left.length) {
    const top = left[0];
    const tall = Math.max(6, (top.lines[0].y1 - top.lines[0].y0) * 0.6);
    let n = 1;
    while (n < left.length && mid(left[n]) - mid(top) < tall) n++;
    out.push(...left.splice(0, n).sort((a, b) => a.area.x - b.area.x));
  }
  return out;
}

// ── 여러 문서에서 모으기 ──

export interface BookSource {
  id: string;
  title: string;
  pages: Page[];
  hidden?: string[];
  aspectOf: (page: Page) => number;
  inkOf: (pageId: string) => readonly Stroke[];
}

export interface BookItem extends Mark {
  docId: string;
  title: string;
  page: Page;
  /** 보이는 쪽 번호. 숨긴 쪽이면 null */
  pageNo: number | null;
}

/** 문서 순서대로 모은 자리들. 획 id가 같은 자리(복제한 문서·쪽)는 앞의 것 하나 */
export function gatherMarks(sources: readonly BookSource[]): BookItem[] {
  const seen = new Set<string>();
  const out: BookItem[] = [];
  for (const src of sources) {
    const hidden = new Set(src.hidden);
    let no = 0;
    for (const page of src.pages) {
      const pageNo = hidden.has(page.id) ? null : ++no;
      const strokes = src.inkOf(page.id);
      if (!strokes.some((s) => s.tool === "highlighter")) continue;
      for (const m of marksOf(strokes, src.aspectOf(page))) {
        if (m.ids.some((id) => seen.has(id))) continue;
        for (const id of m.ids) seen.add(id);
        out.push({ ...m, docId: src.id, title: src.title, page, pageNo });
      }
    }
  }
  return out;
}

/** 줄 전체를 보일 때: 쪽 폭 그대로 */
export const wideArea = (a: Area): Area => ({ x: 0.02, y: a.y, w: 0.96, h: a.h });

// ── 순서 · 빼기 ──

/** 적어 둔 순서로. 순서에 없는 것(나중에 칠한 것)은 문서 순서에서 바로 앞의 자리 뒤에 */
export function inOrder<T extends Pick<Mark, "key" | "ids">>(items: readonly T[], order: readonly string[] | undefined): T[] {
  if (!order?.length) return [...items];
  const at = new Map(order.map((id, i) => [id, i]));
  const place = new Map<T, number>();
  for (const it of items) {
    const n = Math.min(...it.ids.map((id) => at.get(id) ?? Infinity));
    if (n < Infinity) place.set(it, n);
  }
  const out = [...place.keys()].sort((a, b) => place.get(a)! - place.get(b)!);
  items.forEach((it, i) => {
    if (!place.has(it)) out.splice(i ? out.indexOf(items[i - 1]) + 1 : 0, 0, it);
  });
  return out;
}

/** key를 (보이는 것들 가운데) before 앞으로, before가 없으면 맨 뒤로 옮긴 전체 순서 */
export function movedOrder(all: readonly Pick<Mark, "key">[], shown: readonly Pick<Mark, "key">[], key: string, before: string | null): string[] {
  const keys = all.map((i) => i.key).filter((k) => k !== key);
  const others = shown.map((i) => i.key).filter((k) => k !== key);
  let at: number;
  if (before && before !== key) at = keys.indexOf(before);
  else {
    const last = others.at(-1);
    at = last ? keys.indexOf(last) + 1 : keys.length;
  }
  keys.splice(at < 0 ? keys.length : at, 0, key);
  return keys;
}

export const isOut = (it: Pick<Mark, "ids">, out: readonly string[] | undefined) => !!out?.length && it.ids.some((id) => out.includes(id));

// ── 중복 확인 ──

/** 견줄 글: 띄어쓰기·문장 부호·대소문자를 뺀 것 */
export const plainText = (v: string) =>
  v
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .toLowerCase();

const alike = (a: string, b: string) => {
  if (a === b) return true;
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return s.length >= 4 && s.length >= l.length * 0.75 && l.includes(s);
};

/** 같은 말을 칠한 자리들 (둘 이상인 묶음만, 먼저 나온 순서대로) */
export function sameGroups<T extends Pick<Mark, "key">>(items: readonly T[], textOf: ReadonlyMap<string, string>): T[][] {
  const groups: { text: string; list: T[] }[] = [];
  for (const it of items) {
    const text = plainText(textOf.get(it.key) ?? "");
    if (text.length < 2) continue;
    const g = groups.find((x) => alike(x.text, text));
    if (g) g.list.push(it);
    else groups.push({ text, list: [it] });
  }
  return groups.filter((g) => g.list.length > 1).map((g) => g.list);
}

// ── 덮은 글자 (PDF) ──

/** 글자 토막: 한 줄로 이어진 글과 그 상자 (줄 자리와 같은 단위) */
export interface TextRun extends MarkLine {
  text: string;
}

const charWidth = (ch: string) => (ch === " " ? 0.3 : ch.charCodeAt(0) < 0x2000 ? 0.55 : 1);

/** 이 점에 있는 영어 낱말 (v1.12 사전). 점과 토막은 같은 단위면 된다. 없으면 "" */
export function wordUnder(runs: readonly TextRun[], x: number, y: number): string {
  for (const r of runs) {
    if (y < r.y0 || y > r.y1 || x < r.x0 || x > r.x1) continue;
    const chars = [...r.text];
    const total = chars.reduce((n, c) => n + charWidth(c), 0) || 1;
    const unit = (r.x1 - r.x0) / total;
    // 글자마다 폭이 달라(i·m) 어림한 자리가 조금 어긋난다 — 빈칸·부호를 짚었으면 가장 가까운 낱말
    let at = r.x0;
    const mids = chars.map((c) => {
      const w = charWidth(c) * unit;
      at += w;
      return at - w / 2;
    });
    const isLetter = (c: string | undefined) => !!c && /[A-Za-z'’-]/.test(c);
    let best = -1;
    mids.forEach((m, i) => {
      if (/[A-Za-z]/.test(chars[i]) && (best < 0 || Math.abs(m - x) < Math.abs(mids[best] - x))) best = i;
    });
    if (best < 0 || Math.abs(mids[best] - x) > 1.6 * unit) continue;
    let a = best;
    let b = best;
    while (isLetter(chars[a - 1])) a--;
    while (isLetter(chars[b + 1])) b++;
    const word = chars.slice(a, b + 1).join("").replace(/^['’-]+|['’-]+$/g, "");
    if (word.length > 1) return word;
  }
  return "";
}

/** 칠한 줄들이 덮은 글자. 글자 가운데가 칠한 곳 안에 드는 것만 (영어는 낱말째로: 절반 넘게 칠했으면 온 낱말, 아니면 뺀다 — v1.12) */
export function textUnder(lines: readonly MarkLine[], runs: readonly TextRun[]): string {
  const parts: string[] = [];
  for (const l of lines) {
    const here: { x: number; text: string }[] = [];
    for (const r of runs) {
      const mid = (r.y0 + r.y1) / 2;
      if (mid < l.y0 || mid > l.y1 || r.x1 < l.x0 || r.x0 > l.x1) continue;
      const chars = [...r.text];
      const total = chars.reduce((n, c) => n + charWidth(c), 0) || 1;
      const unit = (r.x1 - r.x0) / total;
      let x = r.x0;
      const hit = chars.map((c) => {
        const w = charWidth(c) * unit;
        const cx = x + w / 2;
        x += w;
        return cx >= l.x0 && cx <= l.x1;
      });
      for (let i = 0; i < chars.length; ) {
        let j = i;
        while (j < chars.length && /[A-Za-z'’-]/.test(chars[j])) j++;
        if (j > i) hit.fill(hit.slice(i, j).filter(Boolean).length * 2 >= j - i, i, j);
        i = Math.max(j, i + 1);
      }
      const text = chars.filter((_, i) => hit[i]).join("");
      if (text.trim()) here.push({ x: Math.max(r.x0, l.x0), text });
    }
    const line = here
      .sort((a, b) => a.x - b.x)
      .map((h) => h.text)
      .join(" ")
      .trim();
    if (line && !parts.includes(line)) parts.push(line);
  }
  return parts.join(" ").replace(/[\p{C}\s]+/gu, " ").trim();
}

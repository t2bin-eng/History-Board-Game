import type { TextRun } from "./book";
import { visibleAt } from "./pageCut";
import type { PageCut } from "./types";

// 쪽에서 고를 수 있는 영어 낱말과 그 자리 (v1.14, SPEC 6장 "본문에서 낱말 고르기"). 자리는 쪽 가로·세로 0~1

export interface Spot {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
export interface PageWord {
  text: string;
  /** 줄 끝에서 나뉜 낱말이면 자리가 둘 */
  at: Spot[];
}

/** 영어 낱말 (café 같은 글자도). 사이의 따옴표·붙임표는 낱말의 일부 */
const WORD = /[A-Za-z\u00c0-\u024f][A-Za-z\u00c0-\u024f'’\u00ad-]*/g;

/** 글 속의 낱말들과 자리 [start, end). cut: 바로 뒤에 붙임표가 있고 거기서 글이 끝남 (줄 끝에서 나뉜 낱말) */
export function wordsIn(text: string): { text: string; start: number; end: number; cut: boolean }[] {
  return [...text.matchAll(WORD)].flatMap((m) => {
    const word = m[0].replace(/['’\u00ad-]+$/, "");
    const end = m.index + word.length;
    const tail = text.slice(end).trimEnd();
    return word ? [{ text: word, start: m.index, end, cut: /^[\u00ad\u2010-]$/.test(tail) }] : [];
  });
}

/** 글자 폭 (같은 글꼴 안의 비율만 쓴다) */
export type Measure = (text: string, font: string) => number;

/** 글자 토막과 글꼴: font = 갈래(serif 등, 폭을 재는 데), face = 그 PDF 안의 글꼴 하나 */
export type FontRun = TextRun & { font?: string; face?: string };

/**
 * 글꼴마다 "잰 폭 → 실제 폭"의 비. 양쪽 맞춤한 줄은 띄어쓰기가 벌어져 길어지므로, 가장 덜 늘어난 줄들(15%째)이 그 글꼴의 본디 폭이다.
 * 토막의 높이가 글자 크기에 비례하므로 크기가 달라도 함께 견준다
 */
function faceScales(runs: readonly FontRun[], measure: Measure): Map<string, number> {
  const all = new Map<string, number[]>();
  for (const r of runs) {
    const wide = measure(r.text, r.font ?? "sans-serif") * (r.y1 - r.y0);
    if (r.text.trim().length < 6 || !(wide > 0)) continue;
    const key = r.face ?? "";
    all.set(key, [...(all.get(key) ?? []), (r.x1 - r.x0) / wide]);
  }
  return new Map([...all].map(([k, v]) => [k, v.sort((a, b) => a - b)[Math.floor(v.length * 0.15)]]));
}

/** 토막의 i번째 글자가 시작하는 자리. 본디 폭보다 늘어난 만큼은 띄어쓰기에 나눈다 */
function placeIn(r: FontRun, measure: Measure, scale: number | undefined): (i: number) => number {
  const font = r.font ?? "sans-serif";
  const gaps = (t: string) => t.split(" ").length - 1;
  const own = (r.x1 - r.x0) / (measure(r.text, font) || 1);
  const unit = scale ? scale * (r.y1 - r.y0) : own;
  const count = gaps(r.text.trim());
  const extra = r.x1 - r.x0 - measure(r.text, font) * unit;
  // 줄어든 토막, 띄어쓰기가 없는 토막은 고르게
  if (!count || extra <= 0) return (i) => r.x0 + measure(r.text.slice(0, i), font) * own;
  return (i) => r.x0 + measure(r.text.slice(0, i), font) * unit + (gaps(r.text.slice(0, i)) / gaps(r.text)) * extra;
}

/**
 * PDF의 글자 토막들 → 낱말들.
 * aspect: 쪽 가로 ÷ 세로 (토막 사이의 틈을 글자 높이와 견주려고)
 * known: 사전에 있는 말인지 (줄 끝에서 나뉜 낱말을 이을지)
 */
export function wordsInRuns(runs: readonly FontRun[], aspect: number, measure: Measure, known?: (w: string) => boolean): PageWord[] {
  interface Piece {
    text: string;
    at: Spot[];
    run: number;
    /** 토막의 맨 앞·맨 뒤에 닿은 낱말 */
    first: boolean;
    last: boolean;
    cut: boolean;
  }
  const list: Piece[] = [];
  const scales = faceScales(runs, measure);
  runs.forEach((r, run) => {
    const place = placeIn(r, measure, scales.get(r.face ?? ""));
    for (const w of wordsIn(r.text)) {
      const x0 = place(w.start);
      const x1 = place(w.end);
      const piece: Piece = { text: w.text, at: [{ x0, x1, y0: r.y0, y1: r.y1 }], run, first: !r.text.slice(0, w.start).trim(), last: w.end === r.text.length, cut: w.cut };
      const prev = list[list.length - 1];
      // 한 낱말이 두 토막으로 (글자 사이를 좁힌 곳, 글꼴이 바뀐 곳)
      if (prev && prev.last && piece.first && w.start === 0 && prev.run === run - 1) {
        const a = prev.at[prev.at.length - 1];
        const b = piece.at[0];
        const tall = Math.min(a.y1 - a.y0, b.y1 - b.y0);
        const sameLine = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > tall * 0.6;
        if (sameLine && Math.abs(b.x0 - a.x1) * aspect < tall * 0.1) {
          prev.text += piece.text;
          prev.at[prev.at.length - 1] = { x0: a.x0, x1: b.x1, y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) };
          Object.assign(prev, { run, last: piece.last, cut: piece.cut });
          continue;
        }
      }
      list.push(piece);
    }
  });
  const out: PageWord[] = [];
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    const b = list[i + 1];
    // 줄 끝에서 나뉜 낱말: inde- / pendence
    if (known && a.cut && b?.first && b.run === a.run + 1 && /^[a-z]/.test(b.text) && b.at[0].y0 > (a.at[0].y0 + a.at[0].y1) / 2) {
      const whole = a.text + b.text;
      const dashed = `${a.text}-${b.text}`;
      const text = known(whole) ? whole : known(dashed) ? dashed : !known(a.text) || !known(b.text) ? whole : "";
      if (text) {
        out.push({ text, at: [...a.at, ...b.at] });
        i++;
        continue;
      }
    }
    out.push({ text: a.text, at: a.at });
  }
  return out.filter((w) => w.text.length > 1);
}

/** 자르거나 늘린 쪽이면 그 틀의 자리로. 잘려 나간 곳(틀 밖·오려 낸 구멍)의 낱말은 뺀다 */
export function inCut(words: readonly PageWord[], cut: PageCut | undefined): PageWord[] {
  if (!cut) return [...words];
  const { frame: f, sheet } = cut;
  const shown = (s: Spot) => !sheet || inside({ x0: sheet.x, y0: sheet.y, x1: sheet.x + sheet.w, y1: sheet.y + sheet.h }, mid(s));
  const move = (s: Spot): Spot => ({ x0: (s.x0 - f.x) / f.w, x1: (s.x1 - f.x) / f.w, y0: (s.y0 - f.y) / f.h, y1: (s.y1 - f.y) / f.h });
  return words.map((w) => ({ ...w, at: w.at.filter(shown).map(move).filter((s) => visibleAt(cut, mid(s).x, mid(s).y)) })).filter((w) => w.at.length);
}

const mid = (s: Spot) => ({ x: (s.x0 + s.x1) / 2, y: (s.y0 + s.y1) / 2 });
const inside = (s: Spot, p: { x: number; y: number }) => p.x >= s.x0 && p.x <= s.x1 && p.y >= s.y0 && p.y <= s.y1;

/** 덮은 것(베일·글상자) 아래의 낱말을 뺀다 */
export const uncovered = (words: readonly PageWord[], covers: readonly Spot[]): PageWord[] => words.filter((w) => !w.at.some((s) => covers.some((c) => inside(c, mid(s)))));

/** 이 점의 낱말: 들어 있는 것, 없으면 near 안에서 가장 가까운 것. 없으면 -1 */
export function wordAtPoint(words: readonly PageWord[], x: number, y: number, near: { x: number; y: number }): number {
  let best = -1;
  let least = 1;
  words.forEach((w, i) => {
    for (const s of w.at) {
      const d = Math.hypot(Math.max(s.x0 - x, 0, x - s.x1) / near.x, Math.max(s.y0 - y, 0, y - s.y1) / near.y);
      if (d < least) {
        best = i;
        least = d;
      }
    }
  });
  return best;
}

/** 줄 사이를 쓸 때 옆줄이 함께 잡히지 않게 위아래를 조금 좁혀 본다 */
const SLIM = 0.16;

/** a에서 b로 쓸 때 지나간 낱말들 */
export function wordsAcross(words: readonly PageWord[], a: { x: number; y: number }, b: { x: number; y: number }): number[] {
  return words.flatMap((w, i) =>
    w.at.some((s) => {
      const slim = (s.y1 - s.y0) * SLIM;
      return crosses(a, b, { ...s, y0: s.y0 + slim, y1: s.y1 - slim });
    })
      ? [i]
      : [],
  );
}

function crosses(a: { x: number; y: number }, b: { x: number; y: number }, s: Spot): boolean {
  let t0 = 0;
  let t1 = 1;
  for (const [p, d, lo, hi] of [
    [a.x, b.x - a.x, s.x0, s.x1],
    [a.y, b.y - a.y, s.y0, s.y1],
  ]) {
    if (d === 0) {
      if (p < lo || p > hi) return false;
      continue;
    }
    const u = (lo - p) / d;
    const v = (hi - p) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t0 <= t1;
}

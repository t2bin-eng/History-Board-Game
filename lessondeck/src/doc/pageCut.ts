import type { PageSize } from "../ink/geometry";
import { hasRings } from "../ink/rings";
import { pointInPolygon, strokesBounds, transformStrokes, type Affine, type Pt } from "../ink/selection";
import type { Stroke } from "../ink/types";
import { newId, newPageId, type BoxArrow, type CutRing, type Fold, type Page, type PageCut, type Sticker, type TextBox } from "./types";

// 가위 (v0.77, SPEC 5장 "자른 페이지" · 6장 "가위"): 올가미처럼 두른 고리로 페이지를 조각과 나머지로 나눈다.
// 고리와 틀은 늘 자르기 전 원래 페이지의 0~1. 화면·저장소와 무관한 순수 함수만 둔다.

export type Frame = PageCut["frame"];

export const FULL_FRAME: Frame = { x: 0, y: 0, w: 1, h: 1 };

/** 페이지 가장자리에서 이만큼 안의 점은 바깥으로 민다 (가장자리에 실 같은 조각이 남지 않게) */
const EDGE_IN = 0.012;
/** 여기까지는 조금씩 덜 민다 (자른 선이 갑자기 꺾이지 않게) */
const EDGE_EASE = 0.035;
/** 고리 점 수 상한 */
const MAX_RING = 200;
/** 이보다 작은 조각(페이지 가로 대비)은 자르지 않는다 */
const MIN_PIECE = 0.015;
/** 획 굵기 상한: 작은 조각은 페이지 가로가 작아져 같은 굵기의 숫자가 커진다 */
const MAX_WIDTH = 5000;

export function frameOf(page: Pick<Page, "cut"> | undefined): Frame {
  return page?.cut?.frame ?? FULL_FRAME;
}

/** a와 b가 겹친 네모 (없으면 null) */
export function overlap(a: Frame, b: Frame): Frame | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x;
  const h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 1e-6 && h > 1e-6 ? { x, y, w, h } : null;
}

/** 둘을 모두 감싸는 네모 */
export function union(a: Frame, b: Frame): Frame {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** a가 b 안에 드는가 */
export function within(a: Frame, b: Frame, e = 1e-5): boolean {
  return a.x >= b.x - e && a.y >= b.y - e && a.x + a.w <= b.x + b.w + e && a.y + a.h <= b.y + b.h + e;
}

/** 늘린 페이지인가 (v1.1): 틀이 바탕 밖으로 나가 있다 */
export function isGrown(page: Pick<Page, "cut"> | undefined): boolean {
  const cut = page?.cut;
  return !!cut && !within(cut.frame, cut.sheet ?? FULL_FRAME);
}

/** 바탕(PDF 쪽·그림)이 보이는 곳, 원래 페이지의 0~1. 새로 늘린 종이만 잘라 낸 페이지면 null */
export function baseRect(cut: PageCut | undefined): Frame | null {
  if (!cut) return FULL_FRAME;
  const f = overlap(cut.frame, FULL_FRAME);
  return f && cut.sheet ? overlap(f, cut.sheet) : f;
}

/** 자른 모양이 있는가 (자르기 전 모양으로 돌릴 것이 있는가). 늘리기만 한 페이지는 아님 */
export function hasShape(cut: PageCut | undefined): boolean {
  if (!cut) return false;
  if (cut.keep?.length || cut.holes?.length) return true;
  const b = baseRect(cut);
  return !b || !within(FULL_FRAME, b);
}

/** 자를 수 있는 페이지인가 (웹앱·동영상은 못 자름) */
export function canCut(page: Page | undefined): boolean {
  return page?.kind === "pdf" || page?.kind === "image" || page?.kind === "blank";
}

const round5 = (n: number) => Math.round(n * 1e5) / 1e5;
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** 페이지의 0~1 → 원래 페이지의 0~1 */
export function toBase(f: Frame, [x, y]: readonly [number, number]): Pt {
  return [f.x + x * f.w, f.y + y * f.h];
}

/** 원래 페이지의 0~1 → 페이지의 0~1 */
export function fromBase(f: Frame, [x, y]: readonly [number, number]): Pt {
  return [(x - f.x) / f.w, (y - f.y) / f.h];
}

// ── 고리 다듬기 ──

function signedArea(ring: readonly Pt[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return a / 2;
}

/** 꺾은선 줄이기 (RDP): 선에서 tol 안의 점은 뺀다. 두 끝은 남긴다 */
function simplify(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = pts[a];
    const dx = pts[b][0] - ax;
    const dy = pts[b][1] - ay;
    const len2 = dx * dx + dy * dy;
    let far = -1;
    let best = tol;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] - ax;
      const py = pts[i][1] - ay;
      const t = len2 ? Math.min(1, Math.max(0, (px * dx + py * dy) / len2)) : 0;
      const d = Math.hypot(px - t * dx, py - t * dy);
      if (d > best) {
        best = d;
        far = i;
      }
    }
    if (far > 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** 두 선분이 서로를 가로지르는 점 (끝이 닿기만 한 것은 아님) */
function crossing(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const rx = b[0] - a[0];
  const ry = b[1] - a[1];
  const sx = d[0] - c[0];
  const sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const qx = c[0] - a[0];
  const qy = c[1] - a[1];
  const t = (qx * sy - qy * sx) / den;
  const u = (qx * ry - qy * rx) / den;
  const e = 1e-9;
  return t > e && t < 1 - e && u > e && u < 1 - e ? [a[0] + rx * t, a[1] + ry * t] : null;
}

/** 제 몸을 가로지르는 고리를 홑고리로: 가로지른 자리마다 작은 쪽 고리를 버린다 (시작·끝이 엇갈린 꼬리, 8자) */
export function untangle(ring: Pt[]): Pt[] {
  let r = ring;
  for (let guard = 0; guard < 500; guard++) {
    let next: Pt[] | null = null;
    for (let i = 0; i < r.length && !next; i++) {
      for (let j = i + 2; j < r.length; j++) {
        if (i === 0 && j === r.length - 1) continue;
        const x = crossing(r[i], r[i + 1], r[j], r[(j + 1) % r.length]);
        if (!x) continue;
        const a: Pt[] = [x, ...r.slice(i + 1, j + 1)];
        const b: Pt[] = [x, ...r.slice(j + 1), ...r.slice(0, i + 1)];
        next = Math.abs(signedArea(a)) >= Math.abs(signedArea(b)) ? a : b;
        break;
      }
    }
    if (!next) return r;
    r = next;
    if (r.length < 3) return r;
  }
  return r;
}

/** 가장자리 가까이를 바깥으로 미는 1차원 함수 (늘 커지는 순서 그대로) */
function pushEdge(v: number): number {
  const low = (d: number) => (d <= -EDGE_IN ? d : d <= EDGE_IN ? -EDGE_IN : d < EDGE_EASE ? -EDGE_IN + ((d - EDGE_IN) / (EDGE_EASE - EDGE_IN)) * (EDGE_EASE + EDGE_IN) : d);
  return v < 0.5 ? low(v) : 1 - low(1 - v);
}

/**
 * 두른 자국(페이지 px) → 자를 고리(페이지 0~1). 너무 작거나 페이지 밖이면 null.
 * 줄이기 → 홑고리 → 가장자리 밀기
 */
export function ringFromLasso(poly: readonly Pt[], size: PageSize): Pt[] | null {
  if (poly.length < 3 || !(size.width > 0) || !(size.height > 0)) return null;
  const k = 1000 / size.width;
  const pts: Pt[] = [];
  for (const [x, y] of poly) {
    const p: Pt = [x * k, y * k];
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.3) pts.push(p);
  }
  if (pts.length < 3) return null;
  let tol = 0.7;
  let r = simplify(pts, tol);
  while (r.length > MAX_RING) r = simplify(pts, (tol *= 1.5));
  r = untangle(r);
  if (r.length < 3) return null;
  const h = (size.height / size.width) * 1000;
  r = untangle(r.map(([x, y]): Pt => [pushEdge(x / 1000), pushEdge(y / h)])).map(([x, y]): Pt => [round5(x), round5(y)]);
  const b = ringBox(r);
  if (!b) return null;
  if (b.w < MIN_PIECE || (b.h * size.height) / size.width < MIN_PIECE) return null;
  return r;
}

/** 고리를 감싸는 네모, 페이지(0~1) 안으로 자른 것. 페이지 밖이면 null */
export function ringBox(ring: readonly Pt[]): Frame | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of ring) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  x0 = Math.max(0, x0);
  y0 = Math.max(0, y0);
  x1 = Math.min(1, x1);
  y1 = Math.min(1, y1);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

// ── 보이는 곳 (가로줄마다 구간으로) ──

type Span = [number, number];

function ringSpans(ring: CutRing, y: number): Span[] {
  const xs: number[] = [];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y) xs.push(((xj - xi) * (y - yi)) / (yj - yi) + xi);
  }
  xs.sort((a, b) => a - b);
  const out: Span[] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] > xs[i]) out.push([xs[i], xs[i + 1]]);
  return out;
}

function intersect(a: Span[], b: Span[]): Span[] {
  const out: Span[] = [];
  for (const [a0, a1] of a)
    for (const [b0, b1] of b) {
      const lo = Math.max(a0, b0);
      const hi = Math.min(a1, b1);
      if (hi > lo) out.push([lo, hi]);
    }
  return out;
}

function subtract(a: Span[], b: Span[]): Span[] {
  let out = a;
  for (const [b0, b1] of b) {
    out = out.flatMap(([a0, a1]): Span[] => {
      if (b1 <= a0 || b0 >= a1) return [[a0, a1]];
      const parts: Span[] = [];
      if (b0 > a0) parts.push([a0, b0]);
      if (b1 < a1) parts.push([b1, a1]);
      return parts;
    });
  }
  return out;
}

/** 원래 페이지의 가로줄 y에서 보이는 구간들 */
export function visibleSpans(cut: PageCut, y: number): Span[] {
  const f = cut.frame;
  if (y < f.y || y > f.y + f.h) return [];
  let s: Span[] = [[f.x, f.x + f.w]];
  for (const r of cut.keep ?? []) s = intersect(s, ringSpans(r, y));
  for (const r of cut.holes ?? []) s = subtract(s, ringSpans(r, y));
  return s;
}

/** 페이지의 이 자리(0~1)가 종이인가 */
export function visibleAt(cut: PageCut | undefined, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x > 1 || y > 1) return false;
  if (!cut) return true;
  const [bx, by] = toBase(cut.frame, [x, y]);
  return (cut.keep ?? []).every((r) => pointInPolygon(bx, by, r)) && !(cut.holes ?? []).some((r) => pointInPolygon(bx, by, r));
}

/** 보이는 곳을 꼭 감싸는 틀 (고리 꼭짓점 높이와 촘촘한 가로줄에서) */
function tightFrame(cut: PageCut): Frame | null {
  const f = cut.frame;
  const ys: number[] = [];
  const N = 480;
  for (let i = 0; i < N; i++) ys.push(f.y + (f.h * (i + 0.5)) / N);
  ys.push(f.y + 1e-9, f.y + f.h - 1e-9);
  for (const r of [...(cut.keep ?? []), ...(cut.holes ?? [])]) for (const [, y] of r) for (const d of [-1e-8, 1e-8]) if (y + d > f.y && y + d < f.y + f.h) ys.push(y + d);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const y of ys) {
    for (const [a, b] of visibleSpans(cut, y)) {
      if (b - a < 1e-7) continue;
      x0 = Math.min(x0, a);
      x1 = Math.max(x1, b);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** 실 같은 조각(틀 폭의 약 1.2%보다 가는 곳)은 없는 셈 치고 감싸는 틀. 남는 것이 거의 없으면 null */
function sturdyFrame(cut: PageCut, baseAspect: number): Frame | null {
  const f = cut.frame;
  const cols = 256;
  const rows = Math.max(3, Math.min(1400, Math.round((cols * f.h) / (f.w * baseAspect))));
  const mask = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (const [a, b] of visibleSpans(cut, f.y + (f.h * (r + 0.5)) / rows)) {
      const c0 = Math.max(0, Math.ceil(((a - f.x) / f.w) * cols - 0.5));
      const c1 = Math.min(cols - 1, Math.floor(((b - f.x) / f.w) * cols - 0.5));
      for (let c = c0; c <= c1; c++) mask[r * cols + c] = 1;
    }
  }
  let r0 = rows;
  let r1 = -1;
  let c0 = cols;
  let c1 = -1;
  let count = 0;
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      let all = 1;
      for (let dr = -1; dr <= 1 && all; dr++) for (let dc = -1; dc <= 1; dc++) all &= mask[(r + dr) * cols + c + dc];
      if (!all) continue;
      count++;
      r0 = Math.min(r0, r);
      r1 = Math.max(r1, r);
      c0 = Math.min(c0, c);
      c1 = Math.max(c1, c);
    }
  }
  if (count < cols * rows * 0.004) return null;
  return { x: f.x + (f.w * (c0 - 1)) / cols, y: f.y + (f.h * (r0 - 1)) / rows, w: (f.w * (c1 - c0 + 3)) / cols, h: (f.h * (r1 - r0 + 3)) / rows };
}

/** 나머지의 틀: 꼭 감싸는 틀에서, 실 같은 조각 때문에만 넓은 쪽은 줄인다 */
function restFrame(cut: PageCut, baseAspect: number): Frame | null {
  const t = tightFrame(cut);
  const s = sturdyFrame(cut, baseAspect);
  if (!t || !s) return null;
  const slack = 0.03;
  const pick = (exact: number, sturdy: number, span: number) => (Math.abs(sturdy - exact) > slack * span ? sturdy : exact);
  const x0 = pick(t.x, s.x, cut.frame.w);
  const y0 = pick(t.y, s.y, cut.frame.h);
  const x1 = pick(t.x + t.w, s.x + s.w, cut.frame.w);
  const y1 = pick(t.y + t.h, s.y + s.h, cut.frame.h);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export const roundFrame = (f: Frame): Frame => {
  const x = round6(f.x);
  const y = round6(f.y);
  return { x, y, w: round6(f.x + f.w - x), h: round6(f.y + f.h - y) };
};

/** 틀과 겹치지 않는 구멍은 적지 않는다 */
function holesIn(holes: CutRing[] | undefined, f: Frame): CutRing[] | undefined {
  const out = holes?.filter((r) => {
    const b = ringBox(r.map((p) => fromBase(f, p)));
    return !!b && b.w > 1e-4 && b.h > 1e-4;
  });
  return out?.length ? out : undefined;
}

export function tidyCut(frame: Frame, keep: CutRing[] | undefined, holes: CutRing[] | undefined, sheet?: Frame): PageCut {
  const h = holesIn(holes, frame);
  // 틀이 바탕 네모 안이면 바탕은 틀로 정해진다
  const s = sheet && !within(frame, sheet) ? sheet : undefined;
  return { frame: roundFrame(frame), ...(keep?.length ? { keep } : {}), ...(h ? { holes: h } : {}), ...(s ? { sheet: s } : {}) };
}

// ── 나누기 ──

export interface CutContext {
  /** 자르기 전 원래 페이지의 가로÷세로 */
  baseAspect: number;
  /** 글상자가 차지하는 크기 (페이지 가로·세로 대비) */
  boxSize: (b: TextBox) => { w: number; h: number };
  /** 스티커가 차지하는 크기 (팝업 그림이면 아이콘) */
  stickerSize: (s: Sticker) => { w: number; h: number };
}

export interface PagePart {
  page: Page;
  strokes: Stroke[];
}

export interface CutResult {
  piece: PagePart;
  /** 남는 부분이 (거의) 없으면 null */
  rest: PagePart | null;
}

type Side = "in" | "out" | "both";

function distToRing(x: number, y: number, ring: readonly Pt[]): number {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j];
    const dx = ring[i][0] - ax;
    const dy = ring[i][1] - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
}

/** 획이 고리 안·밖 어디에 있는가 (굵기까지: 형광펜이 선에 걸치면 두 쪽 다) */
export function strokeSide(s: Stroke, ring: readonly Pt[], size: PageSize): Side {
  const r = hasRings(s) ? 0 : (s.width * size.width) / 1000 / 2;
  const pts = hasRings(s)
    ? s.rings.flatMap((ring) => ring.flatMap((v, i): Pt[] => (i % 2 ? [] : [[v * size.width, ring[i + 1] * size.height]])))
    : s.points.map(([x, y]): Pt => [x * size.width, y * size.height]);
  if (!pts.length) return "out";
  let inside = false;
  let outside = false;
  const see = (x: number, y: number) => {
    if (pointInPolygon(x, y, ring as Pt[])) inside = true;
    else outside = true;
    if (inside !== outside && distToRing(x, y, ring) < r * 0.7) inside = outside = true;
    return inside && outside;
  };
  if (see(pts[0][0], pts[0][1])) return "both";
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 4));
    for (let k = 1; k <= n; k++) if (see(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n)) return "both";
  }
  return inside ? "in" : "out";
}

/** 스티커가 고리 안에 든 비율 (돌린 틀의 9×9 점) */
function stickerInside(s: Sticker, box: { w: number; h: number }, ring: readonly Pt[], size: PageSize): number {
  const w = box.w * size.width;
  const h = box.h * size.height;
  const cx = s.x * size.width + w / 2;
  const cy = s.y * size.height + h / 2;
  const rad = ((s.rotation ?? 0) * Math.PI) / 180;
  const n = 9;
  let hit = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const x = ((i + 0.5) / n - 0.5) * w;
      const y = ((j + 0.5) / n - 0.5) * h;
      if (pointInPolygon(cx + x * Math.cos(rad) - y * Math.sin(rad), cy + x * Math.sin(rad) + y * Math.cos(rad), ring as Pt[])) hit++;
    }
  return hit / (n * n);
}

/** 획만 틀 F의 페이지에서 틀 G의 페이지로 (v1.3 타임머신의 옛 획) */
export function moveStrokes(list: Stroke[], F: Frame, G: Frame, baseAspect: number): Stroke[] {
  return mover(F, G, baseAspect, NO_CONTEXT).strokes(list);
}
const NO_CONTEXT: CutContext = { baseAspect: 1, boxSize: () => ({ w: 0, h: 0 }), stickerSize: () => ({ w: 0, h: 0 }) };

/** 틀 F의 페이지에 있던 것을 틀 G의 페이지로 옮겨 적는다 (원래 페이지의 같은 자리·같은 크기) */
export function mover(F: Frame, G: Frame, baseAspect: number, ctx: CutContext) {
  const same = Math.abs(F.x - G.x) < 1e-7 && Math.abs(F.y - G.y) < 1e-7 && Math.abs(F.w - G.w) < 1e-7 && Math.abs(F.h - G.h) < 1e-7;
  /** 페이지 가로 대비 길이·"페이지 가로 = 1000" 단위가 커지는 배율 */
  const k = F.w / G.w;
  const x = (v: number) => (F.x + v * F.w - G.x) / G.w;
  const y = (v: number) => (F.y + v * F.h - G.y) / G.h;
  const px = (f: Frame): PageSize => ({ width: 1000 * f.w, height: (1000 * f.h) / baseAspect });
  const from = px(F);
  const to = px(G);
  const m: Affine = [1, 0, 0, 1, from.width * ((F.x - G.x) / F.w), from.height * ((F.y - G.y) / F.h)];
  return {
    strokes: (list: Stroke[]) => (same ? list : transformStrokes(list, m, from, to, MAX_WIDTH)),
    box: (b: TextBox): TextBox => {
      if (same) return b;
      const out: TextBox = { ...b, x: round5(x(b.x)), y: round5(y(b.y)), size: Math.round(b.size * k * 100) / 100 };
      if (b.w != null) out.w = round5(b.w * k);
      if (b.h != null) out.h = round5((b.h * F.h) / G.h);
      if (b.anim?.note?.w != null) out.anim = { ...b.anim, note: { ...b.anim.note, w: b.anim.note.w * k } };
      // 크기를 정하지 않은 상자는 페이지 오른쪽 끝에서 줄을 바꾼다: 새 페이지에서 끝에 닿으면 지금 크기로 굳힌다
      if (b.w == null || b.h == null) {
        const s = ctx.boxSize(b);
        const w = s.w * k * 1.01;
        // 페이지 끝에서 줄이 바뀌던 상자는 페이지가 넓어져도 그 폭 그대로 (v1.1)
        if (out.x + w > 1 || (b.w == null && k < 1 && b.x + s.w > 0.97)) {
          out.w = round5(w);
          out.h = round5((s.h * F.h) / G.h);
        }
      }
      return out;
    },
    sticker: (s: Sticker): Sticker =>
      same
        ? s
        : {
            ...s,
            x: round5(x(s.x)),
            y: round5(y(s.y)),
            w: round5(s.w * k),
            ...(s.popup ? { popup: { ...s.popup, w: round5(s.popup.w * k) } } : {}),
            ...(s.border ? { border: { ...s.border, width: Math.round(s.border.width * k * 100) / 100 } } : {}),
            // 모을 자리도 함께 (v1.4 기능 스티커)
            ...(s.fn?.area ? { fn: { ...s.fn, area: { x: round5(x(s.fn.area.x)), y: round5(y(s.fn.area.y)), w: round5(s.fn.area.w * k), h: round5((s.fn.area.h * F.h) / G.h) } } } : {}),
          },
    arrow: (a: BoxArrow): BoxArrow => (same || !a.at ? a : { ...a, at: [round5(x(a.at[0])), round5(y(a.at[1]))] }),
    // 접힌 필기 아이콘 (v1.8): 필기와 함께, 종이 밖으로 나가지 않게
    fold: (f: Fold): Fold => (same ? f : { ...f, x: Math.min(0.95, Math.max(0, round5(x(f.x)))), y: Math.min(0.97, Math.max(0, round5(y(f.y)))) }),
  };
}

/**
 * 고리(페이지 0~1)로 페이지를 조각과 나머지로 나눈다. 자를 수 없으면(조각이 없음) null.
 * 획은 안·밖으로 나누고 걸친 것은 두 쪽에(조각 쪽이 새 id — 넘치는 곳은 그릴 때 가린다), 스티커도 걸치면 두 쪽에.
 * 글상자·팝업 그림은 가운데가 있는 쪽에만, 화살표는 양 끝이 같은 쪽에 있을 때만 남는다.
 */
export function cutPage(page: Page, strokes: Stroke[], ring: readonly Pt[], ctx: CutContext): CutResult | null {
  if (!canCut(page) || ring.length < 3) return null;
  const F = frameOf(page);
  const baseRing = ring.map((p): [number, number] => {
    const [x, y] = toBase(F, p);
    return [round5(x), round5(y)];
  });
  const pieceRaw: PageCut = { frame: F, keep: [...(page.cut?.keep ?? []), baseRing], holes: page.cut?.holes };
  const pf = ringBox(ring) && tightFrame(pieceRaw);
  if (!pf || pf.w < 1e-3 || pf.h < 1e-3) return null;
  const restRaw: PageCut = { frame: F, keep: page.cut?.keep, holes: [...(page.cut?.holes ?? []), baseRing] };
  const rf = restFrame(restRaw, ctx.baseAspect);

  const size: PageSize = { width: 1000, height: (1000 * F.h) / (F.w * ctx.baseAspect) };
  const poly = ring.map(([x, y]): Pt => [x * size.width, y * size.height]);
  const within = (cx: number, cy: number) => pointInPolygon(cx * size.width, cy * size.height, poly);

  // 필기
  const rb = ringBox(ring)!;
  const box = { x0: rb.x * size.width, y0: rb.y * size.height, x1: (rb.x + rb.w) * size.width, y1: (rb.y + rb.h) * size.height };
  const pieceInk: Stroke[] = [];
  const restInk: Stroke[] = [];
  for (const s of strokes) {
    // 고리를 감싼 네모와 겹치지 않는 획은 볼 것 없이 밖
    const b = strokesBounds([s], size, 0);
    const near = !!b && b.x1 > box.x0 && b.x0 < box.x1 && b.y1 > box.y0 && b.y0 < box.y1;
    const side: Side = near ? strokeSide(s, poly, size) : "out";
    if (side !== "out") pieceInk.push(side === "both" ? { ...s, id: newId("s") } : s);
    if (side !== "in") restInk.push(s);
  }

  // 글상자·스티커: 어느 쪽에
  const where = new Map<string, Side>();
  for (const b of page.boxes ?? []) {
    const s = ctx.boxSize(b);
    where.set(b.id, within(b.x + s.w / 2, b.y + s.h / 2) ? "in" : "out");
  }
  for (const s of page.stickers ?? []) {
    const r = ctx.stickerSize(s);
    if (s.popup) where.set(s.id, within(s.x + r.w / 2, s.y + r.h / 2) ? "in" : "out");
    else {
      const part = stickerInside(s, r, poly, size);
      where.set(s.id, part >= 0.9 ? "in" : part <= 0.1 ? "out" : "both");
    }
  }
  const arrowSide = (a: BoxArrow): Side | null => {
    const from = where.get(a.from);
    const end = a.to ? where.get(a.to) : a.at ? (within(a.at[0], a.at[1]) ? "in" : "out") : undefined;
    return from && from === end ? from : null;
  };

  const part = (side: "in" | "out", cut: PageCut, id: string, ink: Stroke[]): PagePart => {
    const move = mover(F, cut.frame, ctx.baseAspect, ctx);
    const next = { ...page, id, cut } as Page;
    if (page.boxes) next.boxes = page.boxes.filter((b) => where.get(b.id) === side).map(move.box);
    if (page.arrows) next.arrows = page.arrows.filter((a) => arrowSide(a) === side).map(move.arrow);
    if (page.stickers)
      next.stickers = page.stickers
        .filter((s) => where.get(s.id) === side || where.get(s.id) === "both")
        .map((s) => move.sticker(side === "in" && where.get(s.id) === "both" ? { ...s, id: newId("s") } : s));
    if (page.folds) {
      const here = new Set(ink.map((s) => s.fold));
      next.folds = page.folds.filter((f) => here.has(f.id)).map(move.fold);
      if (!next.folds.length) delete next.folds;
    }
    return { page: next, strokes: move.strokes(ink) };
  };

  return {
    piece: part("in", tidyCut(pf, pieceRaw.keep, pieceRaw.holes, page.cut?.sheet), newPageId(), pieceInk),
    rest: rf ? part("out", tidyCut(rf, restRaw.keep, restRaw.holes, page.cut?.sheet), page.id, restInk) : null,
  };
}

/**
 * 나눈 결과를 페이지 목록에: 나머지가 원래 자리(같은 id), withPiece면 조각이 바로 뒤에.
 * 조각으로 간 링크 상자의 돌아가기 링크는 조각 페이지로, 조각을 버리면 그 돌아가기 링크도 지운다
 */
export function placeCut(pages: Page[], pageId: string, res: CutResult, withPiece: boolean): Page[] {
  const rest = res.rest;
  if (!rest) return pages;
  const moved = new Set((res.piece.page.boxes ?? []).map((b) => b.id));
  const fixBack = (p: Page): Page => {
    if (!moved.size || !p.boxes?.some((b) => b.backOf && moved.has(b.backOf))) return p;
    return withPiece
      ? { ...p, boxes: p.boxes.map((b) => (b.backOf && moved.has(b.backOf) && b.link?.type === "page" && b.link.pageId === pageId ? { ...b, link: { type: "page", pageId: res.piece.page.id } } : b)) }
      : { ...p, boxes: p.boxes.filter((b) => !b.backOf || !moved.has(b.backOf)) };
  };
  return pages.flatMap((p) => (p.id !== pageId ? [fixBack(p)] : withPiece ? [fixBack(rest.page), fixBack(res.piece.page)] : [fixBack(rest.page)]));
}

/** 자르기 전 모양으로: 가려진 바탕을 다시 보이고, 지금 페이지에 있는 것은 원래 자리·크기로. 자르지 않은 페이지면 null. 늘린 종이(v1.1)는 남긴다 */
export function uncutPage(page: Page, strokes: Stroke[], ctx: CutContext): PagePart | null {
  if (!page.cut || !hasShape(page.cut)) return null;
  return reframe(page, strokes, isGrown(page) ? { frame: roundFrame(union(FULL_FRAME, page.cut.frame)) } : undefined, ctx);
}

/** 페이지를 새 틀로 (바탕은 그대로, 위에 있는 것은 원래 페이지의 같은 자리·크기로). cut이 원래 페이지 그대로면 적지 않는다 */
export function reframe(page: Page, strokes: Stroke[], cut: PageCut | undefined, ctx: CutContext): PagePart {
  const plain = !cut || (!hasShape(cut) && within(cut.frame, FULL_FRAME));
  const move = mover(frameOf(page), plain ? FULL_FRAME : cut.frame, ctx.baseAspect, ctx);
  const { cut: _cut, ...rest } = page;
  const next = (plain ? { ...rest } : { ...rest, cut }) as Page;
  if (page.boxes) next.boxes = page.boxes.map(move.box);
  if (page.arrows) next.arrows = page.arrows.map(move.arrow);
  if (page.stickers) next.stickers = page.stickers.map(move.sticker);
  if (page.folds) next.folds = page.folds.map(move.fold);
  return { page: next, strokes: move.strokes(strokes) };
}

/** 이미 틀만큼 잘라 그린 그림을 바탕으로 쓸 때(AI로 보내기)의 모양: 고리만 그 페이지의 0~1로 */
export function cutOverImage(cut: PageCut | undefined): PageCut | undefined {
  if (!cut || (!cut.keep && !cut.holes)) return undefined;
  const move = (rings: CutRing[] | undefined) => rings?.map((r) => r.map((p) => fromBase(cut.frame, p).map(round5) as [number, number]));
  const keep = move(cut.keep);
  const holes = move(cut.holes);
  return { frame: FULL_FRAME, ...(keep ? { keep } : {}), ...(holes ? { holes } : {}) };
}

// ── 그리기용 길 ──

/** 고리들을 페이지 px로 */
export function cutRingsPx(cut: PageCut, size: PageSize): { keep: Pt[][]; holes: Pt[][] } {
  const px = (r: CutRing) =>
    r.map((p): Pt => {
      const [x, y] = fromBase(cut.frame, p);
      return [x * size.width, y * size.height];
    });
  return { keep: (cut.keep ?? []).map(px), holes: (cut.holes ?? []).map(px) };
}

const num = (n: number) => String(Math.round(n * 100) / 100);

export function ringPath(ring: readonly Pt[]): string {
  return ring.length ? `M${ring.map(([x, y]) => `${num(x)} ${num(y)}`).join("L")}Z` : "";
}

/** 종이가 아닌 곳을 칠하는 길들 (저마다 따로 칠한다. 도는 방향을 맞춰 두어 채우기 규칙과 상관없이 같다) */
export function voidPaths(cut: PageCut, size: PageSize): string[] {
  const { keep, holes } = cutRingsPx(cut, size);
  // 네모는 조금 넉넉히: 가장자리 1px 틈이 비치지 않게
  const o = 2;
  const outer: Pt[] = [
    [-o, -o],
    [size.width + o, -o],
    [size.width + o, size.height + o],
    [-o, size.height + o],
  ];
  const outerSign = Math.sign(signedArea(outer));
  return [...keep.map((r) => ringPath(outer) + ringPath(Math.sign(signedArea(r)) === outerSign ? [...r].reverse() : r)), ...holes.map(ringPath)];
}

/** 가장자리는 온전한 네모이고 안쪽에 구멍만 난 페이지인가 (여느 페이지처럼 그림자를 둔다) */
export function wholeSheet(cut: PageCut): boolean {
  if (cut.keep?.length) return false;
  return (cut.holes ?? []).every((r) =>
    r.every((p) => {
      const [x, y] = fromBase(cut.frame, p);
      return x > 0 && y > 0 && x < 1 && y < 1;
    }),
  );
}

/** 자른 고리들의 가장자리 (얇은 선) */
export function edgePaths(cut: PageCut, size: PageSize): string[] {
  const { keep, holes } = cutRingsPx(cut, size);
  if (!isGrown({ cut })) return [...keep, ...holes].map(ringPath);
  // 늘린 페이지 (v1.1): 자른 자리와 새 종이가 맞닿은 곳에는 선을 긋지 않는다 — 양쪽이 다 종이면 가장자리가 아니다
  const paper = (x: number, y: number) => visibleAt(cut, x / size.width, y / size.height);
  const out: string[] = [];
  for (const r of [...keep, ...holes]) {
    let run: Pt[] = [];
    const flush = () => {
      if (run.length > 1) out.push(`M${run.map(([x, y]) => `${num(x)} ${num(y)}`).join("L")}`);
      run = [];
    };
    for (let i = 0; i < r.length; i++) {
      const a = r[i];
      const b = r[(i + 1) % r.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-3) continue;
      const nx = (-(b[1] - a[1]) / len) * 0.6;
      const ny = ((b[0] - a[0]) / len) * 0.6;
      // 긴 변은 일부만 가장자리일 수 있다 (잘린 네모의 옆변)
      const n = Math.max(1, Math.ceil(len / 6));
      for (let k = 0; k < n; k++) {
        const p: Pt = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
        const q: Pt = [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n];
        const mx = (p[0] + q[0]) / 2;
        const my = (p[1] + q[1]) / 2;
        if (paper(mx + nx, my + ny) !== paper(mx - nx, my - ny)) {
          if (!run.length) run.push(p);
          run.push(q);
        } else flush();
      }
    }
    flush();
  }
  return out;
}

import { strokesBounds, type Pt } from "../ink/selection";
import type { Stroke } from "../ink/types";
import { baseRect, canCut, frameOf, FULL_FRAME, isGrown, overlap, reframe, roundFrame, tidyCut, union, within, type CutContext, type Frame, type PagePart } from "./pageCut";
import type { CutRing, Page, PageCut } from "./types";

// 페이지 늘리기 (v1.1, SPEC 5장 "늘린 페이지" · 6장 "페이지 늘리기"): 칸이 부족할 때 위·아래·왼쪽·오른쪽에 종이를 붙인다.
// 자른 페이지와 같은 틀(cut.frame)을 원래 페이지 밖으로 넓힌다. 화면·저장소와 무관한 순수 함수만 둔다.

export type GrowSide = "top" | "right" | "bottom" | "left";

/** 원래 페이지의 이 배까지 (가로·세로 각각) */
export const GROW_MAX = 5;
/** 남는 곳을 줄일 때 필기 둘레에 두는 여백 (원래 페이지 가로 대비) */
const TRIM_MARGIN = 0.025;

/** 늘릴 수 있는 페이지인가 (PDF·그림·빈 페이지) */
export const canGrow = canCut;

const area = (ring: readonly Pt[]): number => {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return a / 2;
};

const round5 = (n: number) => Math.round(n * 1e5) / 1e5;
const roundRing = (r: readonly Pt[]): CutRing => r.map(([x, y]) => [round5(x), round5(y)]);

/** 고리를 네모 안으로 자른다 (Sutherland–Hodgman). 남는 것이 없으면 null */
export function clipRing(ring: readonly Pt[], f: Frame): Pt[] | null {
  let out: Pt[] = [...ring];
  const edges: { axis: 0 | 1; at: number; keep: (v: number) => boolean }[] = [
    { axis: 0, at: f.x, keep: (v) => v >= f.x },
    { axis: 0, at: f.x + f.w, keep: (v) => v <= f.x + f.w },
    { axis: 1, at: f.y, keep: (v) => v >= f.y },
    { axis: 1, at: f.y + f.h, keep: (v) => v <= f.y + f.h },
  ];
  for (const { axis, at, keep } of edges) {
    const src = out;
    out = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[i];
      const b = src[(i + 1) % src.length];
      const ina = keep(a[axis]);
      const inb = keep(b[axis]);
      if (ina) out.push(a);
      if (ina !== inb) {
        const t = (at - a[axis]) / (b[axis] - a[axis]);
        out.push(axis === 0 ? [at, a[1] + (b[1] - a[1]) * t] : [a[0] + (b[0] - a[0]) * t, at]);
      }
    }
    if (out.length < 3) return null;
  }
  return Math.abs(area(out)) > 1e-7 ? out : null;
}

/** 네모에서 고리를 뺀 곳을 한 고리로: 네모를 돌고, 실 같은 길로 고리에 들어가 거꾸로 돌고 나온다 (홀짝·도는 방향 규칙 모두에서 고리 안이 빈다) */
function outside(ring: readonly Pt[], f: Frame): CutRing | null {
  const box: Pt[] = [
    [f.x, f.y],
    [f.x + f.w, f.y],
    [f.x + f.w, f.y + f.h],
    [f.x, f.y + f.h],
  ];
  const inner = clipRing(ring, f);
  if (!inner) return roundRing(box);
  const a = Math.abs(area(inner));
  if (Math.abs(area(box)) - a < 1e-6) return null;
  const back = Math.sign(area(inner)) === Math.sign(area(box)) ? [...inner].reverse() : inner;
  return roundRing([...box, box[0], ...back, back[0]]);
}

/** 지금 틀이 원래 페이지의 몇 배인가 등: 늘리는 양의 기준이 되는 네모 (늘리기 전 크기) */
export function growUnit(page: Page): Frame {
  if (!page.cut) return FULL_FRAME;
  return isGrown(page) ? (page.cut.sheet && page.cut.sheet.w > 0 ? page.cut.sheet : FULL_FRAME) : page.cut.frame;
}

/** 틀을 이 쪽으로 넓힌 것 (상한까지). 더 넓힐 수 없으면 null */
function grown(f: Frame, side: GrowSide, by: number): Frame | null {
  const flat = side === "left" || side === "right";
  const room = Math.max(0, GROW_MAX - (flat ? f.w : f.h));
  const d = Math.min(by, room);
  if (d < 0.01) return null;
  if (side === "bottom") return { ...f, h: f.h + d };
  if (side === "top") return { ...f, y: f.y - d, h: f.h + d };
  if (side === "right") return { ...f, w: f.w + d };
  return { ...f, x: f.x - d, w: f.w + d };
}

/** 페이지의 한쪽에 종이를 붙인다. amount: 늘리기 전 크기의 몇 배 (0.5 = 반 쪽). 못 늘리면 null */
export function growPage(page: Page, strokes: Stroke[], side: GrowSide, amount: number, ctx: CutContext): PagePart | null {
  if (!canGrow(page) || !(amount > 0)) return null;
  const F = frameOf(page);
  const unit = growUnit(page);
  const G = grown(F, side, amount * (side === "left" || side === "right" ? unit.w : unit.h));
  if (!G) return null;
  const cut = page.cut;
  let next: PageCut = { frame: roundFrame(G) };
  if (cut) {
    // 자른 고리는 지금 틀 안에만: 새 종이까지 자르지 않게
    const holes: CutRing[] = [];
    for (const r of cut.holes ?? []) {
      const c = clipRing(r, F);
      if (c) holes.push(roundRing(c));
    }
    for (const r of cut.keep ?? []) {
      const c = outside(r, F);
      if (c) holes.push(c);
    }
    // 잘라 낸 둘레의 바탕이 다시 나타나지 않게 바탕이 보이는 네모를 적는다
    const sheet = cut.sheet ?? (within(FULL_FRAME, F) ? undefined : (overlap(F, FULL_FRAME) ?? { x: 0, y: 0, w: 0, h: 0 }));
    next = tidyCut(G, undefined, holes, sheet && roundFrame(sheet));
  }
  return reframe(page, strokes, next, ctx);
}

/** 페이지 위에 놓인 것(필기·글상자·스티커)을 감싸는 네모, 원래 페이지의 0~1. 아무것도 없으면 null */
function contentRect(page: Page, strokes: Stroke[], ctx: CutContext): Frame | null {
  const F = frameOf(page);
  const size = { width: 1000 * F.w, height: (1000 * F.h) / ctx.baseAspect };
  let r: Frame | null = null;
  const add = (x: number, y: number, w: number, h: number) => {
    const f = { x: F.x + x * F.w, y: F.y + y * F.h, w: w * F.w, h: h * F.h };
    r = r ? union(r, f) : f;
  };
  for (const s of strokes) {
    const b = strokesBounds([s], size, 0);
    if (b) add(b.x0 / size.width, b.y0 / size.height, (b.x1 - b.x0) / size.width, (b.y1 - b.y0) / size.height);
  }
  for (const b of page.boxes ?? []) {
    const s = ctx.boxSize(b);
    add(b.x, b.y, s.w, s.h);
  }
  for (const s of page.stickers ?? []) {
    const d = ctx.stickerSize(s);
    add(s.x, s.y, d.w, d.h);
  }
  return r;
}

/** 늘린 곳에서 아무것도 없는 쪽을 줄인다 (원래 페이지는 줄이지 않는다). 줄일 것이 없으면 null */
export function trimPage(page: Page, strokes: Stroke[], ctx: CutContext): PagePart | null {
  const cut = page.cut;
  if (!cut || !isGrown(page)) return null;
  const F = cut.frame;
  const base = baseRect(cut);
  const c = contentRect(page, strokes, ctx);
  const m = TRIM_MARGIN;
  const padded = c && { x: c.x - m, y: c.y - m * ctx.baseAspect, w: c.w + 2 * m, h: c.h + 2 * m * ctx.baseAspect };
  const want = base && padded ? union(base, padded) : (base ?? padded);
  const G = want && overlap(want, F);
  if (!G || (F.w - G.w < 0.01 && F.h - G.h < 0.01)) return null;
  return reframe(page, strokes, tidyCut(G, cut.keep, cut.holes, cut.sheet), ctx);
}

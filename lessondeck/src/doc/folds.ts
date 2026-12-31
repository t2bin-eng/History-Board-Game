import type { PageSize } from "../ink/geometry";
import { strokesBounds } from "../ink/selection";
import type { Stroke } from "../ink/types";
import { visibleStrokes, withFolds, type LayerMask } from "./layers";
import { newId, type Fold, type Page } from "./types";

// 접히는 필기 (v1.8, SPEC 5장 "접히는 필기"): 고른 필기를 작은 아이콘 하나로 접었다가 누르면 제자리에 펼친다.
// 획은 페이지 필기에 그대로 두고 묶음 표시(Stroke.fold)만 붙인다 — 옛 앱에서는 보통 필기로 보이고, 접힌 것은 감춘 레이어처럼 다룬다.

export const foldsOf = (page: Page | undefined): Fold[] => page?.folds ?? [];

/** 아이콘 색 (첫 색이 기본) */
export const FOLD_COLORS = ["#e8804a", "#1c7ed6", "#2f9e58", "#d6336c", "#7048c6", "#5b6b7b"];
export const FOLD_NAME_MAX = 20;

/** 아이콘 크기 (페이지 px): 페이지 가로의 4%, 손가락으로 누를 만큼 */
export const foldIconPx = (size: PageSize): number => Math.min(44, Math.max(28, size.width * 0.04));

/** 펼친 묶음의 둘레 여유 (페이지 px): 이 안에 새로 쓴 획도 함께 접힌다 */
const PAD = 10;
/** 새 획이 묶음에 들 때: 점의 이만큼이 둘레 안 */
const JOIN_SHARE = 0.6;

/** 펼치고 접은 것을 잠깐 바꾼 것 (강의 모드): id → 펼침 */
export type FoldFlips = Readonly<Record<string, boolean>>;
const NO_FLIPS: FoldFlips = {};

export const isOpen = (f: Fold, flips: FoldFlips = NO_FLIPS): boolean => flips[f.id] ?? !!f.open;

/** 접혀 있는 묶음의 id */
export const closedFolds = (page: Page | undefined, flips: FoldFlips = NO_FLIPS): string[] => foldsOf(page).flatMap((f) => (isOpen(f, flips) ? [] : [f.id]));

/** 이 쪽의 감춤 값에 접힌 묶음까지 */
export const foldedMask = (hidden: LayerMask, page: Page | undefined, flips?: FoldFlips): LayerMask => (page?.folds?.length ? withFolds(hidden, closedFolds(page, flips)) : hidden);

/** 접어 둔 것을 뺀 획 (축소 그림·그림으로 내보내기) */
export const foldedInk = (page: Page | undefined, strokes: Stroke[]): Stroke[] => (page?.folds?.length ? visibleStrokes(strokes, foldedMask(0, page)) : strokes);

/** 묶음마다의 획 (획이 없는 묶음은 없는 것) */
export function foldInk(strokes: readonly Stroke[]): Map<string, Stroke[]> {
  const out = new Map<string, Stroke[]>();
  for (const s of strokes) {
    if (s.fold === undefined) continue;
    const list = out.get(s.fold);
    if (list) list.push(s);
    else out.set(s.fold, [s]);
  }
  return out;
}

export interface FoldArea {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 묶음이 차지한 자리 (페이지 0~1, 여유 포함) */
export function foldArea(strokes: Stroke[], size: PageSize): FoldArea | null {
  const b = strokesBounds(strokes, size, PAD);
  return b && { x: b.x0 / size.width, y: b.y0 / size.height, w: (b.x1 - b.x0) / size.width, h: (b.y1 - b.y0) / size.height };
}

const inPage = (v: number, len: number) => Math.min(Math.max(0, 1 - len), Math.max(0, v));

/** 아이콘 자리: 필기의 왼쪽 위 바깥. 자리가 없으면 위, 그것도 없으면 필기의 왼쪽 위. 다른 아이콘과 겹치면 아래로 */
export function iconSpot(area: FoldArea, size: PageSize, others: readonly Fold[] = []): { x: number; y: number } {
  const w = foldIconPx(size) / size.width;
  const h = foldIconPx(size) / size.height;
  const left = area.x - w * 1.05;
  const above = area.y - h * 1.05;
  const x = left >= 0 ? left : area.x;
  let y = left >= 0 ? area.y : above >= 0 ? above : area.y;
  for (let i = 0; i < 30 && others.some((o) => Math.abs(o.x - x) < w * 0.9 && Math.abs(o.y - y) < h * 0.9); i++) y += h * 1.1;
  return { x: inPage(x, w), y: inPage(y, h) };
}

/**
 * 고른 획을 접는다: 획에 묶음 표시를 붙인 온 필기와 바뀐 folds. 고른 획 가운데 이미 묶인 것이 있으면 그 묶음에 넣고 접는다
 * (펼쳐서 더 쓴 뒤 함께 골라 접는 것)
 */
export function foldStrokes(page: Page, all: Stroke[], ids: ReadonlySet<string>, size: PageSize): { strokes: Stroke[]; folds: Fold[]; id: string } | null {
  const picked = all.filter((s) => ids.has(s.id));
  if (!picked.length) return null;
  const folds = foldsOf(page);
  const known = picked.map((s) => s.fold).find((f) => f !== undefined && folds.some((x) => x.id === f));
  const id = known ?? newId("fd");
  const area = foldArea(picked, size)!;
  const strokes = all.map((s) => (ids.has(s.id) && s.fold !== id ? { ...s, fold: id } : s));
  if (known) return { strokes, folds: folds.map((f) => (f.id === id ? closed(f) : f)), id };
  const live = new Set(strokes.map((s) => s.fold));
  return { strokes, folds: [...folds, { id, ...iconSpot(area, size, folds.filter((f) => live.has(f.id))) }], id };
}

const closed = ({ open: _open, ...f }: Fold): Fold => f;

/** 묶음을 푼다: 필기는 제자리에 그대로 */
export const unfold = (all: Stroke[], id: string): Stroke[] => all.map((s) => (s.fold === id ? plain(s) : s));

/** 묶음 표시를 뗀 획 (붙여 넣은 사본 · 다른 쪽으로 간 획) */
export function plain(s: Stroke): Stroke {
  if (s.fold === undefined) return s;
  const { fold: _fold, ...rest } = s;
  return rest;
}

export const patchFold = (pages: Page[], pageId: string, id: string, patch: Partial<Fold>): Page[] =>
  pages.map((p) => {
    if (p.id !== pageId || !p.folds?.some((f) => f.id === id)) return p;
    return {
      ...p,
      folds: p.folds.map((f) => {
        if (f.id !== id) return f;
        const next = { ...f, ...patch };
        if (!next.open) delete next.open;
        if (!next.name) delete next.name;
        if (!next.color || next.color === FOLD_COLORS[0]) delete next.color;
        return next;
      }),
    };
  });

/** 새로 쓴 획이 펼쳐 둔 묶음의 둘레 안이면 그 묶음에 (다시 접을 때 함께 접히게). 바뀔 것이 없으면 next 그대로 */
export function joinFolds(prev: readonly Stroke[], next: Stroke[], open: ReadonlySet<string>, size: PageSize): Stroke[] {
  if (!open.size || next.length <= prev.length) return next;
  const had = new Set(prev.map((s) => s.id));
  if (!next.some((s) => s.fold === undefined && !had.has(s.id))) return next;
  const areas = [...foldInk(prev)].flatMap(([id, list]) => (open.has(id) ? [{ id, a: foldArea(list, size)! }] : []));
  if (!areas.length) return next;
  let changed = false;
  const out = next.map((s) => {
    if (s.fold !== undefined || had.has(s.id)) return s;
    const home = areas.find(({ a }) => s.points.filter(([x, y]) => x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h).length >= s.points.length * JOIN_SHARE);
    if (!home) return s;
    changed = true;
    return { ...s, fold: home.id };
  });
  return changed ? out : next;
}

const bare = new WeakMap<Page, Page>();
/** 접은 묶음의 이름·자리를 뺀 쪽 (교실 화면에는 접은 것이 있다는 것도 보내지 않는다) */
export function withoutFolds(page: Page): Page {
  if (!page.folds) return page;
  let out = bare.get(page);
  if (!out) {
    const { folds: _folds, ...rest } = page;
    bare.set(page, (out = rest as Page));
  }
  return out;
}

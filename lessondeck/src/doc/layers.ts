import type { InkAction } from "../ink/history";
import type { Stroke } from "../ink/types";
import type { Page, Sticker, TextBox } from "./types";

// 필기 레이어 (v1.6, SPEC 5장 "필기 레이어"): 획·글상자·스티커가 다섯 겹 가운데 어디에 있는지.
// 1(기본 판서)은 적지 않는다 — 1.5까지의 필기는 모두 기본 판서다.
// 어느 레이어를 감출지는 비트로 든다(LayerMask): 획 목록마다 거른 결과를 외워 두려고 (같은 목록이면 같은 배열)

export type LayerId = 1 | 2 | 3 | 4 | 5;
export const LAYER_IDS: readonly LayerId[] = [1, 2, 3, 4, 5];

export interface LayerInfo {
  id: LayerId;
  name: string;
  /** 무엇을 쓰는 곳인지 (패널) */
  hint: string;
  /** 번호 동그라미 색 */
  color: string;
}

export const LAYERS: readonly LayerInfo[] = [
  { id: 1, name: "기본 판서", hint: "수업에서 함께 보는 필기", color: "#5b6b7b" },
  { id: 2, name: "심화 설명", hint: "더 깊은 내용", color: "#1c7ed6" },
  { id: 3, name: "정답 및 해설", hint: "공개할 때까지 가려 둘 답", color: "#d6336c" },
  { id: 4, name: "시험 출제 포인트", hint: "시험에 낼 곳", color: "#e8590c" },
  { id: 5, name: "교사 개인 메모", hint: "나만 보는 메모", color: "#7048c6" },
];

/** 정답 공개로 여는 레이어 */
export const ANSWER_LAYER: LayerId = 3;

export const layerInfo = (id: LayerId): LayerInfo => LAYERS[id - 1];

type Layered = { layer?: number };

/** 이것이 든 레이어 (모르는 값은 기본 판서) */
export function layerOf(x: Layered): LayerId {
  const n = x.layer;
  return n === 2 || n === 3 || n === 4 || n === 5 ? n : 1;
}

/** 그 레이어로 옮긴 것 (이미 거기면 그대로) */
export function toLayer<T extends Layered>(x: T, layer: LayerId): T {
  if (layerOf(x) === layer) return x;
  if (layer !== 1) return { ...x, layer };
  const { layer: _drop, ...rest } = x;
  return rest as T;
}

// ── 감출 레이어 ──

/** 감출 레이어들: 레이어 n이면 1 << n. 64부터의 자리는 접어 둔 필기(v1.8, withFolds) */
export type LayerMask = number;
export const ALL_LAYERS: LayerMask = LAYER_IDS.reduce((m, id) => m | (1 << id), 0);

export const maskOf = (ids: Iterable<LayerId>): LayerMask => {
  let m = 0;
  for (const id of ids) m |= 1 << id;
  return m;
};
export const isHiddenIn = (hidden: LayerMask, x: Layered & { fold?: string }): boolean => (hidden & (1 << layerOf(x))) !== 0 || (x.fold !== undefined && hidden >= FOLD_BIT && foldSets[hidden >> FOLD_SHIFT].has(x.fold));
export const hidesLayer = (hidden: LayerMask, id: LayerId): boolean => (hidden & (1 << id)) !== 0;
export const withLayer = (hidden: LayerMask, id: LayerId, hide: boolean): LayerMask => (hide ? hidden | (1 << id) : hidden & ~(1 << id));

// 접어 둔 필기 (v1.8, doc/folds): 접힌 묶음의 id들을 번호로 바꿔 감춤 값의 윗자리에 싣는다.
// 감춘 레이어와 똑같이 다뤄진다 — 화면·지우개·올가미·교실 화면에서 빠지고, 어떤 고치기로도 사라지지 않는다
const FOLD_SHIFT = 6;
const FOLD_BIT = 1 << FOLD_SHIFT;
const foldSets: ReadonlySet<string>[] = [new Set()];
const foldNos = new Map<string, number>([["", 0]]);

/** 접힌 묶음들도 감추는 값. 같은 묶음들이면 늘 같은 값 */
export function withFolds(hidden: LayerMask, closed: readonly string[]): LayerMask {
  const key = [...closed].sort().join("|");
  let no = foldNos.get(key);
  if (no === undefined) {
    foldNos.set(key, (no = foldSets.length));
    foldSets.push(new Set(closed));
  }
  return (hidden & (FOLD_BIT - 1)) | (no << FOLD_SHIFT);
}

/** 저장된 "교실 화면에 보일 레이어" → 목록 (없거나 틀리면 기본 판서만) */
export function readClassLayers(v: unknown): LayerId[] {
  if (!Array.isArray(v)) return [1];
  return LAYER_IDS.filter((id) => v.includes(id));
}

/** 교실 화면에서 감출 레이어. answer: 이 쪽의 정답을 공개했다 */
export function classHidden(shown: readonly LayerId[], answer: boolean): LayerMask {
  const hidden = ALL_LAYERS & ~maskOf(shown);
  return answer ? withLayer(hidden, ANSWER_LAYER, false) : hidden;
}

/** 쓸 레이어: 고른 레이어가 감춰져 있으면 보이는 첫 레이어 (모두 감췄으면 고른 그대로) */
export function writingLayer(chosen: LayerId, hidden: LayerMask): LayerId {
  if (!hidesLayer(hidden, chosen)) return chosen;
  return LAYER_IDS.find((id) => !hidesLayer(hidden, id)) ?? chosen;
}

// ── 거르기 ──

const shownStrokes = new WeakMap<readonly Stroke[], Map<LayerMask, Stroke[]>>();

/** 감춘 레이어를 뺀 획. 뺄 것이 없으면 그 배열 그대로, 같은 배열·같은 감춤이면 늘 같은 결과 배열 */
export function visibleStrokes(strokes: Stroke[], hidden: LayerMask): Stroke[] {
  if (!hidden) return strokes;
  let memo = shownStrokes.get(strokes);
  if (!memo) shownStrokes.set(strokes, (memo = new Map()));
  let out = memo.get(hidden);
  if (!out) {
    out = strokes.some((s) => isHiddenIn(hidden, s)) ? strokes.filter((s) => !isHiddenIn(hidden, s)) : strokes;
    memo.set(hidden, out);
  }
  return out;
}

/**
 * 보이는 획만 놓고 고친 결과(next)에 감춰 둔 획을 제자리에 돌려놓는다: 감춘 획은 원래 바로 앞에 있던 획 뒤로.
 * 감춘 획은 어떤 고치기(지우개·올가미·모두 지우기)로도 사라지지 않는다.
 */
export function joinHidden(prev: readonly Stroke[], next: Stroke[], hidden: LayerMask): Stroke[] {
  if (!hidden) return next;
  const have = new Set(next.map((s) => s.id));
  /** 앞 획 id → 그 뒤에 넣을 감춘 획들 ("" = 맨 앞) */
  const after = new Map<string, Stroke[]>();
  let anchor = "";
  let any = false;
  for (const s of prev) {
    if (have.has(s.id)) {
      anchor = s.id;
    } else if (isHiddenIn(hidden, s)) {
      const list = after.get(anchor);
      if (list) list.push(s);
      else after.set(anchor, [s]);
      any = true;
    }
  }
  if (!any) return next;
  const out: Stroke[] = [...(after.get("") ?? [])];
  for (const s of next) {
    out.push(s);
    const list = after.get(s.id);
    if (list) out.push(...list);
  }
  return out;
}

/**
 * 보이는 필기로 만든 고치기를 페이지의 온 필기로: 감춘 획을 돌려놓고, "모두 지우기"는 보이는 것만(only면 그 레이어만) 지운다.
 * 실행 취소·다시 실행은 그대로 (기록은 온 필기로 남아 있다)
 */
export function fullAction(prev: Stroke[], action: InkAction, hidden: LayerMask, only?: LayerId): InkAction {
  if (action.type === "commit" || action.type === "retract") {
    const strokes = joinHidden(prev, action.strokes, hidden);
    return strokes === action.strokes ? action : { ...action, strokes };
  }
  if (action.type !== "clear" || (!hidden && only === undefined)) return action;
  const left = prev.filter((s) => isHiddenIn(hidden, s) || (only !== undefined && layerOf(s) !== only));
  return { type: "commit", strokes: left.length === prev.length ? prev : left };
}

/** 붙여 넣는 것의 레이어: 기본 판서와 감춘 레이어의 것은 지금 레이어로, 나머지는 있던 레이어 그대로 (가려 둔 답이 붙이면서 드러나지 않게) */
export function pastedLayer<T extends Layered>(x: T, layer: LayerId, hidden: LayerMask): T {
  return layerOf(x) === 1 || isHiddenIn(hidden, x) ? toLayer(x, layer) : x;
}

const shownPages = new WeakMap<Page, Map<LayerMask, Page>>();

/**
 * 감춘 레이어의 글상자·스티커를 뺀 페이지 (화면에 그릴 때만 — 고치기는 원래 페이지에 id로).
 * 베일은 가리는 것이라 레이어가 없다(늘 보임). 화살표는 두 끝이 다 보일 때만.
 */
export function shownPage(page: Page, hidden: LayerMask): Page {
  if (!hidden) return page;
  let memo = shownPages.get(page);
  if (!memo) shownPages.set(page, (memo = new Map()));
  let out = memo.get(hidden);
  if (!out) {
    const gone = new Set<string>();
    for (const b of page.boxes ?? []) if (hidesItem(b, hidden)) gone.add(b.id);
    for (const s of page.stickers ?? []) if (hidesItem(s, hidden)) gone.add(s.id);
    out = !gone.size
      ? page
      : ({
          ...page,
          ...(page.boxes ? { boxes: page.boxes.filter((b) => !gone.has(b.id)) } : {}),
          ...(page.stickers ? { stickers: page.stickers.filter((s) => !gone.has(s.id)) } : {}),
          ...(page.arrows ? { arrows: page.arrows.filter((a) => !gone.has(a.from) && !(a.to && gone.has(a.to))) } : {}),
        } as Page);
    memo.set(hidden, out);
  }
  return out;
}

const hidesItem = (x: TextBox | Sticker, hidden: LayerMask): boolean => !("veil" in x && x.veil) && isHiddenIn(hidden, x);

// ── 세기·옮기기 ──

/** 이 쪽의 레이어마다 든 것의 수 (획 + 글상자 + 스티커, 베일 빼고) */
export function layerCounts(page: Page | undefined, strokes: readonly Stroke[]): Record<LayerId, number> {
  const n: Record<LayerId, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const s of strokes) n[layerOf(s)]++;
  for (const b of page?.boxes ?? []) if (!b.veil) n[layerOf(b)]++;
  for (const s of page?.stickers ?? []) n[layerOf(s)]++;
  return n;
}

/** 문서가 기본 판서 말고 다른 레이어나 접히는 필기(v1.8)를 쓰는지: 학생용 PDF가 모두 넣은 것과 다르다 */
export function usesLayers(pages: readonly Page[], inkOf: (pageId: string) => readonly Stroke[]): boolean {
  const upper = (x: Layered) => layerOf(x) !== 1;
  return pages.some((p) => p.boxes?.some((b) => !b.veil && upper(b)) || p.stickers?.some(upper) || inkOf(p.id).some((s) => upper(s) || (s.fold !== undefined && !!p.folds)));
}

/** 글상자 하나를 그 레이어로 (베일은 그대로) */
export function boxToLayer(pages: Page[], pageId: string, id: string, layer: LayerId): Page[] {
  return pages.map((p) => (p.id === pageId && p.boxes?.some((b) => b.id === id && !b.veil) ? { ...p, boxes: p.boxes.map((b) => (b.id === id ? toLayer(b, layer) : b)) } : p));
}

/** 스티커 하나를 그 레이어로 */
export function stickerToLayer(pages: Page[], pageId: string, id: string, layer: LayerId): Page[] {
  return pages.map((p) => (p.id === pageId && p.stickers?.some((s) => s.id === id) ? { ...p, stickers: p.stickers.map((s) => (s.id === id ? toLayer(s, layer) : s)) } : p));
}

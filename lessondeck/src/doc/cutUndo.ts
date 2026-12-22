import type { InkBook, InkHistory } from "../ink/history";
import type { Stroke } from "../ink/types";
import type { Page } from "./types";

// 가위 되돌리기 (v0.77, SPEC 6장 "가위"): 자르면 남은 페이지의 필기 기록이 새로 시작하므로, 자르기 전 페이지와 필기 기록을 따로 들고 있다가
// 실행 취소로 더 돌아갈 것이 없을 때 그대로 되살린다. 문서를 열어 둔 동안만 (저장하지 않는다).

export interface CutUndo {
  /** 자른 페이지 (남은 페이지도 같은 id) */
  pageId: string;
  /** 새 페이지로 나온 조각 */
  pieceId?: string;
  /** 자르면서 바뀐 페이지들의 앞·뒤 */
  before: Page[];
  after: Page[];
  inkBefore: InkHistory | undefined;
  /** 자른 뒤의 필기 (남은 페이지·조각 페이지) */
  inkAfter: Record<string, Stroke[]>;
}

const NONE: Stroke[] = [];
const sameList = (a: readonly Stroke[], b: readonly Stroke[]) => a === b || (a.length === b.length && a.every((s, i) => s === b[i]));

export function makeCutUndo(before: Page[], after: Page[], pageId: string, pieceId: string | undefined, inkBefore: InkHistory | undefined, inkAfter: Record<string, Stroke[]>): CutUndo {
  const was = new Map(before.map((p) => [p.id, p]));
  const changed = after.filter((p) => was.get(p.id) !== p);
  return {
    pageId,
    ...(pieceId ? { pieceId } : {}),
    before: changed.flatMap((p) => was.get(p.id) ?? []),
    after: changed,
    inkBefore,
    inkAfter,
  };
}

/** 이 페이지에서 되돌릴 수 있는 마지막 자르기. 자른 뒤 그 페이지(조각도)를 고쳤으면 없음 — 고친 것을 잃지 않게 */
export function findCutUndo(log: readonly CutUndo[], pageId: string, pages: readonly Page[], ink: InkBook): CutUndo | null {
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (e.pageId !== pageId && e.pieceId !== pageId) continue;
    return canUndoCut(e, pages, ink) ? e : null;
  }
  return null;
}

export function canUndoCut(e: CutUndo, pages: readonly Page[], ink: InkBook): boolean {
  return [e.pageId, ...(e.pieceId ? [e.pieceId] : [])].every((id) => {
    const now = pages.find((p) => p.id === id);
    return !!now && e.after.includes(now) && sameList(ink[id]?.present ?? NONE, e.inkAfter[id] ?? NONE);
  });
}

/** 자르기 전으로: 조각 페이지는 없애고, 함께 바뀐 다른 페이지(돌아가기 링크)는 그 뒤에 고치지 않았으면 그대로 되살린다 */
export function undoCutPages(e: CutUndo, pages: Page[]): Page[] {
  return pages.flatMap((p) => {
    if (e.pieceId && p.id === e.pieceId) return [];
    const was = e.before.find((x) => x.id === p.id);
    if (was && e.after.includes(p)) return [was];
    if (e.pieceId && p.boxes?.some((b) => b.link?.type === "page" && b.link.pageId === e.pieceId))
      return [{ ...p, boxes: p.boxes.map((b) => (b.link?.type === "page" && b.link.pageId === e.pieceId ? { ...b, link: { type: "page" as const, pageId: e.pageId } } : b)) }];
    return [p];
  });
}

export function undoCutInk(e: CutUndo, ink: InkBook): InkBook {
  const next = { ...ink };
  if (e.pieceId) delete next[e.pieceId];
  if (e.inkBefore) next[e.pageId] = e.inkBefore;
  else delete next[e.pageId];
  return next;
}

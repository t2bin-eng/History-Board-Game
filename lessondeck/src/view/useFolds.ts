import { useEffect, useMemo, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { closedFolds, foldedMask, foldsOf, foldStrokes, isOpen, joinFolds, patchFold, unfold, type FoldFlips } from "../doc/folds";
import type { LayerMask } from "../doc/layers";
import { pageAspect, type DocState, type Fold, type Page } from "../doc/types";
import type { PageSize } from "../ink/geometry";
import { applyInk, type InkBook } from "../ink/history";
import type { Stroke } from "../ink/types";

// 접히는 필기 (v1.8, SPEC 6장): 펼침 상태와 접기·풀기. 편집 화면에서는 문서에 적고, 강의·읽기 모드에서는 그동안만 바꾼다

interface Deps {
  doc: DocState;
  docRef: RefObject<DocState>;
  inkRef: RefObject<InkBook>;
  setDoc: Dispatch<SetStateAction<DocState>>;
  setInk: Dispatch<SetStateAction<InkBook>>;
  /** 강의 모드·읽기 모드 */
  passing: boolean;
}

const NONE: Stroke[] = [];
const NO_FLIPS: FoldFlips = {};

export function useFolds({ doc, docRef, inkRef, setDoc, setInk, passing }: Deps) {
  const [flips, setFlips] = useState<FoldFlips>(NO_FLIPS);
  const [card, setCard] = useState<{ pageId: string; id: string } | null>(null);
  // 강의·읽기 모드에서 펼친 것은 나오면 원래대로
  useEffect(() => {
    setFlips(NO_FLIPS);
    setCard(null);
  }, [passing]);
  /** 접는 묶음이 있는 쪽만 */
  const pages = useMemo(() => new Map(doc.pages.flatMap((p): [string, Page][] => (p.folds?.length ? [[p.id, p]] : []))), [doc.pages]);

  const pageOf = (id: string) => docRef.current.pages.find((p) => p.id === id);
  const inkOf = (id: string) => inkRef.current[id]?.present ?? NONE;
  const commit = (pageId: string, strokes: Stroke[]) => setInk((b) => applyInk(b, pageId, { type: "commit", strokes }));
  const patch = (pageId: string, id: string, p: Partial<Fold>) => setDoc((d) => ({ ...d, pages: patchFold(d.pages, pageId, id, p) }));

  return {
    flips,
    card,
    closeCard: () => setCard(null),
    openCard: (pageId: string, id: string) => setCard({ pageId, id }),
    /** 감춘 레이어에 접은 필기까지 */
    mask: (hidden: LayerMask, pageId: string): LayerMask => foldedMask(hidden, pages.get(pageId), flips),
    toggle: (pageId: string, id: string) => {
      const f = foldsOf(pageOf(pageId)).find((x) => x.id === id);
      if (!f) return;
      const open = !isOpen(f, flips);
      if (passing) setFlips((s) => ({ ...s, [id]: open }));
      else patch(pageId, id, { open: open ? true : undefined });
    },
    patch,
    /** 고른 획을 접는다 */
    fold: (pageId: string, ids: readonly string[], size: PageSize): boolean => {
      const page = pageOf(pageId);
      const res = page && foldStrokes(page, inkOf(pageId), new Set(ids), size);
      if (!res) return false;
      setDoc((d) => ({ ...d, pages: d.pages.map((p) => (p.id === pageId ? { ...p, folds: res.folds } : p)) }));
      commit(pageId, res.strokes);
      return true;
    },
    release: (pageId: string, id: string) => {
      setCard(null);
      commit(pageId, unfold(inkOf(pageId), id));
    },
    remove: (pageId: string, id: string): number => {
      setCard(null);
      const all = inkOf(pageId);
      const rest = all.filter((s) => s.fold !== id);
      commit(pageId, rest);
      return all.length - rest.length;
    },
    /** 새로 쓴 획이 펼쳐 둔 묶음 안이면 함께 (prev: 쓰기 전 보이던 획) */
    join: (pageId: string, prev: readonly Stroke[], next: Stroke[]): Stroke[] => {
      const page = pages.get(pageId);
      if (!page) return next;
      const shut = new Set(closedFolds(page, flips));
      const open = new Set(foldsOf(page).flatMap((f) => (shut.has(f.id) ? [] : [f.id])));
      return joinFolds(prev, next, open, { width: 1000, height: 1000 / pageAspect(page, docRef.current.assets) });
    },
  };
}

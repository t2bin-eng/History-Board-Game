import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { joinTwins, liveTwins, markPlan, remark, settleTwins, twinCopy, twinPlaces, twinTransform, untwin, type TwinSpot } from "../doc/twins";
import { basePageAspect, isInteractivePage, newPageId, pageAspect, type DocState, type Page } from "../doc/types";
import { insertPages } from "../doc/pages";
import type { PageSize } from "../ink/geometry";
import { applyInk, emptyHistory, type InkBook } from "../ink/history";
import type { Stroke } from "../ink/types";
import { clearSpot } from "../lib/scratchPad";
import { usedAreas } from "./usedAreas";

// 필기 분신 (v1.9, SPEC 6장): 두기 · 풀기 · 지우기, 그리고 한 곳을 고칠 때마다 다른 자리에 옮겨 적기

interface Deps {
  doc: DocState;
  ink: InkBook;
  docRef: RefObject<DocState>;
  inkRef: RefObject<InkBook>;
  setDoc: Dispatch<SetStateAction<DocState>>;
  setInk: Dispatch<SetStateAction<InkBook>>;
  /** 하지 않는 화면 (AI 나란히 보기) */
  off: boolean;
  /** 다른 쪽까지 고쳤을 때 */
  onSpread: (pageIds: string[]) => void;
}

/** 새 쪽에 두기 */
export const NEW_PAGE = "new";
const NONE: Stroke[] = [];
const sizeIn = (doc: DocState) => (id: string): PageSize => {
  const page = doc.pages.find((p) => p.id === id);
  return { width: 1000, height: 1000 / (page ? pageAspect(page, doc.assets) : 1) };
};
/** 분신을 둘 수 있는 쪽 (웹앱·동영상은 화면이 움직여서 두지 않는다) */
export const canHoldTwin = (page: Page | undefined): boolean => !!page && !isInteractivePage(page);

export function useTwins({ doc, ink, docRef, inkRef, setDoc, setInk, off, onSpread }: Deps) {
  const [card, setCard] = useState<TwinSpot | null>(null);
  /** 둘 쪽을 고르는 중: 고른 획 */
  const [placing, setPlacing] = useState<{ pageId: string; ids: string[] } | null>(null);
  /** 방금 옮겨 적은 묶음의 표시를 한 번 반짝이게 */
  const [pulse, setPulse] = useState(0);
  const live = useMemo(() => (off ? new Map<string, TwinSpot[]>() : liveTwins(doc.pages, ink)), [off, doc.pages, ink]);
  const liveRef = useRef(live);
  liveRef.current = live;

  // 어떤 길로 필기가 바뀌든(쓰기·지우개·올가미·실행 취소·가위) 앞뒤를 견주어 다른 자리에 적는다.
  // 쪽 크기도 함께 바뀔 수 있어(늘리기·가위) 문서와 필기가 다 바뀐 뒤에 본다
  const seen = useRef({ doc, ink });
  const written = useRef<InkBook | null>(null);
  const spreadRef = useRef(onSpread);
  spreadRef.current = onSpread;
  useLayoutEffect(() => {
    const prev = seen.current;
    if (off || prev.ink === ink || written.current === ink) {
      seen.current = { doc, ink };
      return;
    }
    const res = settleTwins({ pages: prev.doc.pages, ink: prev.ink, size: sizeIn(prev.doc) }, { pages: doc.pages, ink, size: sizeIn(doc) });
    if (res.ink === ink) {
      seen.current = { doc, ink };
      return;
    }
    written.current = res.ink;
    setInk((b) => (b === ink ? res.ink : b));
    if (res.pages.length) {
      setPulse((n) => n + 1);
      spreadRef.current(res.pages);
    }
  }, [doc, ink, off, setInk]);

  // 자리가 없어지면(실행 취소) 창도 닫는다
  const alive = !card || twinPlaces(ink[card.pageId]?.present).has(card.at);
  useEffect(() => {
    if (!alive) setCard(null);
  }, [alive]);

  const inkOf = (id: string) => inkRef.current[id]?.present ?? NONE;

  return {
    live,
    pulse,
    card,
    placing,
    openCard: setCard,
    closeCard: () => setCard(null),
    /** 쪽 고르기를 연다: 고른 획(ids) 또는 이미 있는 자리(at) */
    ask: (pageId: string, pick: { ids: string[] } | { at: string }) => {
      setCard(null);
      const ids = "ids" in pick ? pick.ids : (twinPlaces(inkOf(pageId)).get(pick.at)?.strokes ?? NONE).map((s) => s.id);
      if (ids.length) setPlacing({ pageId, ids });
    },
    cancel: () => setPlacing(null),
    /** 이 획들이 이미 있는 쪽 (고를 때 표시) */
    placedOn: (pageId: string, ids: readonly string[]): Set<string> => {
      const plan = markPlan(inkOf(pageId), new Set(ids), liveRef.current);
      return new Set((plan && liveRef.current.get(plan.g))?.map((s) => s.pageId) ?? []);
    },
    /** 고른 쪽들에 둔다. 둔 쪽 id들과 되돌리는 함수 */
    place: (targets: readonly string[]): { pages: string[]; undo: () => void } | null => {
      if (!placing) return null;
      setPlacing(null);
      const { pageId, ids } = placing;
      const d = docRef.current;
      const book = inkRef.current;
      const home = d.pages.findIndex((p) => p.id === pageId);
      const plan = home >= 0 ? markPlan(inkOf(pageId), new Set(ids), liveRef.current) : null;
      if (!plan) return null;
      const from = sizeIn(d)(pageId);
      const mark = (s: Stroke): Stroke => (plan.marks.has(s.id) ? { ...s, twin: plan.marks.get(s.id)! } : s);
      const marked = remark(book[pageId], mark);
      const source = twinPlaces(marked.present).get(plan.at)!.strokes;
      // 새 쪽은 지금 쪽 바로 뒤에 같은 비율로
      const fresh: Page | null = targets.includes(NEW_PAGE) ? { id: newPageId(), kind: "blank", background: "plain", aspect: basePageAspect(d.pages[home], d.assets) } : null;
      const next: DocState = fresh ? { ...d, pages: insertPages(d.pages, home + 1, [fresh]) } : d;
      const sizeOf = sizeIn(next);
      const width = (p: Page) => p.cut?.frame.w ?? 1;
      const added = new Map<string, Stroke[]>();
      for (const t of targets) {
        const page = t === NEW_PAGE ? fresh : next.pages.find((p) => p.id === t);
        if (!page || !canHoldTwin(page)) continue;
        const size = sizeOf(page.id);
        const here = page.id === pageId ? marked.present : (book[page.id]?.present ?? NONE);
        // 늘린 쪽에서도 종이 위 크기가 같게
        const m = twinTransform(source, from, size, usedAreas(page, next, here, size), clearSpot, width(d.pages[home]) / width(page));
        added.set(page.id, twinCopy(source, m, from, size));
      }
      if (!added.size) return null;
      if (fresh) setDoc((x) => ({ ...x, pages: insertPages(x.pages, x.pages.findIndex((p) => p.id === pageId) + 1, [fresh]) }));
      setInk((b) => {
        let out: InkBook = { ...b, [pageId]: remark(b[pageId], mark) };
        for (const [id, list] of added) out = id === fresh?.id ? { ...out, [id]: { ...emptyHistory, present: list } } : applyInk(out, id, { type: "commit", strokes: [...(out[id]?.present ?? NONE), ...list] });
        return out;
      });
      return {
        pages: [...added.keys()],
        undo: () => {
          const drop = new Set([...added.values()].flatMap((l) => l.map((s) => s.id)));
          if (fresh) setDoc((x) => ({ ...x, pages: x.pages.filter((p) => p.id !== fresh.id) }));
          setInk((b) => {
            let out = b;
            for (const id of added.keys()) {
              if (id === fresh?.id || !out[id]) continue;
              const rest = out[id].present.filter((s) => !drop.has(s.id));
              // 그 뒤로 더 쓰지 않았으면 기록도 두기 전으로
              const last = out[id].past[out[id].past.length - 1];
              const clean = !!last && last.length === rest.length && last.every((s, i) => s.id === rest[i].id);
              out = applyInk(out, id, clean ? { type: "undo" } : { type: "commit", strokes: rest });
            }
            return out;
          });
        },
      };
    },
    /** 이 자리만 보통 필기로 (실행 취소 단계 없이 표시만 뗀다) */
    release: (spot: TwinSpot) => {
      setCard(null);
      setInk((b) => (b[spot.pageId] ? { ...b, [spot.pageId]: remark(b[spot.pageId], (s) => (s.twin?.at === spot.at ? untwin(s) : s)) } : b));
    },
    /** 이 자리의 필기를 지운다. 다른 자리는 그대로 */
    remove: (spot: TwinSpot) => {
      setCard(null);
      setInk((b) => applyInk(b, spot.pageId, { type: "commit", strokes: (b[spot.pageId]?.present ?? NONE).filter((s) => s.twin?.at !== spot.at) }));
    },
    /** 새로 쓴 획이 분신 둘레 안이면 함께 (prev: 쓰기 전 보이던 획) */
    join: (pageId: string, prev: Stroke[], next: Stroke[]): Stroke[] => (off || !twinPlaces(prev).size ? next : joinTwins(prev, next, sizeIn(docRef.current)(pageId), liveRef.current)),
  };
}

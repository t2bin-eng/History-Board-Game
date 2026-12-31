import { useCallback, useRef, type Dispatch, type RefObject, type SetStateAction } from "react";
import { hidesLayer, isHiddenIn, visibleStrokes, type LayerMask } from "../doc/layers";
import type { Placed } from "../doc/mapLayout";
import { maybeLink, pageMap, type ConceptMap } from "../doc/mindmap";
import { insertPages } from "../doc/pages";
import type { DocState, MapPrefs, Page } from "../doc/types";
import { emptyHistory, type InkBook } from "../ink/history";
import type { Stroke } from "../ink/types";
import { buildMapPage, mapItems, mapSize } from "./mapPage";

// 선 연결 마인드맵 (v1.9, SPEC 6장 "개념 관계도"): 쪽 훑기 · 처음 이었을 때 알림 · 새 쪽으로 옮기기

interface Deps {
  docRef: RefObject<DocState>;
  inkRef: RefObject<InkBook>;
  setDoc: Dispatch<SetStateAction<DocState>>;
  setInk: Dispatch<SetStateAction<InkBook>>;
  /** 지금 감춘 레이어·접은 필기 */
  hiddenRef: RefObject<(pageId: string) => LayerMask>;
  /** 알리지 않는 화면 (강의 모드 등) */
  quiet: boolean;
  onLinked: () => void;
}

const TOLD = "lessondeck.mapTold";
const NONE: Stroke[] = [];

export function useMindMap({ docRef, inkRef, setDoc, setInk, hiddenRef, quiet, onLinked }: Deps) {
  const scan = useCallback(
    (page: Page): ConceptMap => {
      const doc = docRef.current;
      const hidden = hiddenRef.current(page.id);
      const size = mapSize(page, doc);
      const strokes = visibleStrokes(inkRef.current[page.id]?.present ?? NONE, hidden);
      return pageMap({ page: { ...page, arrows: page.arrows }, strokes, size, items: mapItems(page, doc, size, (n) => (n === undefined ? hidesLayer(hidden, 1) : isHiddenIn(hidden, { layer: n }))) });
    },
    [docRef, inkRef, hiddenRef],
  );

  // 처음으로 두 필기를 선으로 이으면 한 번 알린다. 쓰는 흐름을 막지 않게 잠깐 뒤에
  const told = useRef<boolean | null>(null);
  const wait = useRef(0);
  const live = useRef({ quiet, onLinked });
  live.current = { quiet, onLinked };
  const watch = useCallback(
    (pageId: string, s: Stroke | undefined) => {
      told.current ??= localStorage.getItem(TOLD) === "1";
      const page = docRef.current.pages.find((p) => p.id === pageId);
      if (told.current || live.current.quiet || !page || !s || !maybeLink(s, mapSize(page, docRef.current))) return;
      window.clearTimeout(wait.current);
      wait.current = window.setTimeout(() => {
        const now = docRef.current.pages.find((p) => p.id === pageId);
        // 멈춰서 화살표로 바뀌면 획이 달라진다: 마지막 몇 획 가운데 있으면 된다
        const last = new Set((inkRef.current[pageId]?.present ?? NONE).slice(-4).map((x) => x.id));
        if (told.current || live.current.quiet || !now || !scan(now).edges.some((e) => e.ids.some((id) => last.has(id)))) return;
        told.current = true;
        try {
          localStorage.setItem(TOLD, "1");
        } catch {
          // 다음에 한 번 더 알릴 뿐이다
        }
        live.current.onLinked();
      }, 900);
    },
    [docRef, inkRef, scan],
  );

  const patch = useCallback(
    (f: (m: MapPrefs) => MapPrefs) =>
      setDoc((d) => {
        const { at, cut } = f(d.map ?? {});
        const next: MapPrefs = { ...(at && Object.keys(at).length ? { at } : {}), ...(cut?.length ? { cut } : {}) };
        const { map: _m, ...rest } = d;
        return Object.keys(next).length ? { ...rest, map: next } : rest;
      }),
    [setDoc],
  );

  /** 지금 관계도를 새 쪽으로 (after 뒤에). 만든 쪽 id와 되돌리는 함수 */
  const toPage = useCallback(
    (map: ConceptMap, at: ReadonlyMap<string, Placed>, after: string): { id: string; undo: () => void } | null => {
      const made = buildMapPage(docRef.current, inkRef.current, map, at);
      if (!made) return null;
      const { page, strokes, ink, renamed } = made;
      const before = docRef.current.map;
      setDoc((d) => ({ ...d, pages: insertPages(d.pages, d.pages.findIndex((p) => p.id === after) + 1, [page]) }));
      setInk(() => ({ ...ink, [page.id]: { ...emptyHistory, present: strokes } }));
      // 분신이 된 덩어리는 이름이 바뀐다: 옮겨 둔 자리도 따라가게
      if (before?.at && renamed.size) patch((m) => ({ ...m, at: Object.fromEntries(Object.entries(m.at ?? {}).map(([k, v]) => [renamed.get(k) ?? k, v])) }));
      return {
        id: page.id,
        undo: () => {
          setDoc((d) => ({ ...d, pages: d.pages.filter((p) => p.id !== page.id) }));
          if (before?.at && renamed.size) patch((m) => ({ ...m, at: before.at }));
        },
      };
    },
    [docRef, inkRef, setDoc, setInk, patch],
  );

  return { scan, watch, patch, toPage };
}

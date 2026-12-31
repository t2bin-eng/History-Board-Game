import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { boxLabel } from "../doc/boxes";
import type { AppClip } from "../doc/clipboard";
import { canUndoCut, findCutUndo, makeCutUndo, undoCutInk, undoCutPages, type CutUndo } from "../doc/cutUndo";
import { canCut, cutPage, placeCut, ringBox, ringFromLasso, uncutPage, type CutContext, type PagePart } from "../doc/pageCut";
import { growPage, trimPage, type GrowSide } from "../doc/pageGrow";
import { addStickers, shownSticker, stickerHeight, togglePopup } from "../doc/stickers";
import { basePageAspect, mediaAsset, newId, pageAspect, type DocState, type MediaAsset, type Page, type Sticker } from "../doc/types";
import type { PageSize } from "../ink/geometry";
import type { InkBook } from "../ink/history";
import type { Pt } from "../ink/selection";
import type { Stroke } from "../ink/types";
import { hideToast, showToast } from "../lib/platform";
import { assetMeta } from "../store/docStore";
import { boxRectPx } from "./boxGeometry";
import type { ClientBox, CutAction } from "./CutFloat";
import { pieceImage } from "./pageSnapshot";

/** 떠 있는 조각 */
export interface CutPiece {
  id: string;
  pageId: string;
  /** 자른 고리 (페이지 0~1) */
  ring: Pt[];
  /** 고리를 감싼 네모 (페이지 0~1) */
  frame: { x: number; y: number; w: number; h: number };
  /** 그 네모 안에서의 고리 (화면에 두를 테두리) */
  outline: Pt[];
  /** 자른 자리 (화면 좌표) */
  start: ClientBox;
  url: string | null;
}

type PieceAsset = { asset: MediaAsset; blob: Blob };

interface Deps {
  docRef: RefObject<DocState>;
  inkRef: RefObject<InkBook>;
  currentIdRef: RefObject<string>;
  setDoc: Dispatch<SetStateAction<DocState>>;
  setInk: Dispatch<SetStateAction<InkBook>>;
  setCurrentId: (id: string) => void;
  storeAsset: (docId: string, id: string, blob: Blob) => Promise<unknown>;
  putClip: (clip: AppClip) => void;
  /** 붙인 스티커를 고른다 (지금 페이지일 때) */
  onPasted: (stickerId: string) => void;
  /** 지금 화면에 보이는 것 (감춘 레이어를 뺀 페이지·필기, v1.6): 자른 그림에 가려 둔 답이 찍히지 않게 */
  seen: (page: Page) => { page: Page; strokes: Stroke[] };
  /** 새 스티커를 지금 레이어에 */
  onLayer: (s: Sticker) => Sticker;
  /** 페이지가 바뀌기 전에 고른 것들을 놓는다 */
  onBeforeCut: () => void;
}

const NONE: Stroke[] = [];
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// 가위 (v0.77, SPEC 6장 "가위"): 두른 자리를 그림으로 떠서 화면 위에 띄우고, 고른 단추대로 붙이기·새 페이지로·복사·잘라내기
export function useScissors(deps: Deps) {
  const d = useRef(deps);
  d.current = deps;
  const [piece, setPiece] = useState<CutPiece | null>(null);
  const image = useRef<{ id: string; ready: Promise<PieceAsset | null>; made: PieceAsset | null; used: boolean } | null>(null);
  const log = useRef<CutUndo[]>([]);

  /** 조각을 거둔다: 문서에 붙이지 않은 그림 주소는 돌려준다 */
  const drop = () => {
    const im = image.current;
    image.current = null;
    if (im && !im.used) void im.ready.then((r) => r && !im.used && URL.revokeObjectURL(r.asset.url));
    setPiece(null);
  };
  const dropRef = useRef(drop);
  dropRef.current = drop;
  useEffect(() => () => dropRef.current(), []);

  const context = (page: Page): CutContext => {
    const doc = d.current.docRef.current;
    const aspect = pageAspect(page, doc.assets);
    const size: PageSize = { width: 1000, height: 1000 / aspect };
    return {
      baseAspect: basePageAspect(page, doc.assets),
      boxSize: (b) => {
        const r = boxRectPx(b, boxLabel(b, doc.pages, doc.hidden), size);
        return { w: r.w / size.width, h: r.h / size.height };
      },
      stickerSize: (s) => {
        const a = mediaAsset(doc.assets, s.asset);
        const iw = a?.width || 4;
        const ih = a?.height || 3;
        const shown = shownSticker(s, iw, ih);
        return { w: shown.w, h: stickerHeight(shown, iw, ih, aspect) };
      },
    };
  };

  /** 가위로 둘렀다 (poly는 페이지 px) */
  const start = (poly: Pt[], g: { rect: DOMRect; size: PageSize }) => {
    drop();
    const { docRef, currentIdRef } = d.current;
    const page = docRef.current.pages.find((p) => p.id === currentIdRef.current);
    if (!page) return;
    if (!canCut(page)) {
      showToast("웹앱·동영상 페이지는 자를 수 없습니다 (PDF·그림·빈 페이지만)");
      return;
    }
    const ring = ringFromLasso(poly, g.size);
    const frame = ring && ringBox(ring);
    if (!ring || !frame) {
      showToast("자를 곳을 조금 더 크게 둘러싸세요");
      return;
    }
    const id = newId("img");
    const next: CutPiece = {
      id,
      pageId: page.id,
      ring,
      frame,
      outline: ring.map(([x, y]): Pt => [clamp((x - frame.x) / frame.w, 0, 1), clamp((y - frame.y) / frame.h, 0, 1)]),
      start: {
        left: g.rect.left + frame.x * g.rect.width,
        top: g.rect.top + frame.y * g.rect.height,
        width: frame.w * g.rect.width,
        height: frame.h * g.rect.height,
      },
      url: null,
    };
    const made = { id, made: null as PieceAsset | null, used: false } as NonNullable<typeof image.current>;
    const seen = d.current.seen(page);
    made.ready = pieceImage(seen.page, docRef.current, seen.strokes, ring)
      .then((im): PieceAsset | null => {
        if (!im) return null;
        const asset = { kind: "image" as const, id, name: "자른 그림", mime: im.blob.type || "image/png", width: im.width, height: im.height, url: URL.createObjectURL(im.blob) };
        made.made = { asset, blob: im.blob };
        setPiece((p) => (p?.id === id ? { ...p, url: asset.url } : p));
        return made.made;
      })
      .catch((err) => {
        console.error(err);
        return null;
      });
    image.current = made;
    // 아래 막대가 알림에 가리지 않게
    hideToast();
    setPiece(next);
  };

  /** 화면의 이 점 아래 페이지 (없으면 가장 가까운 페이지) */
  const pageAtPoint = (x: number, y: number): HTMLElement | null => {
    for (const el of document.elementsFromPoint(x, y)) {
      const p = el.closest<HTMLElement>(".page[data-page-id]");
      if (p) return p;
    }
    let best: HTMLElement | null = null;
    let near = Infinity;
    for (const el of document.querySelectorAll<HTMLElement>(".page-area .page[data-page-id]")) {
      const r = el.getBoundingClientRect();
      const dist = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (r.width && dist < near) {
        near = dist;
        best = el;
      }
    }
    return best;
  };

  /** 떠 있는 자리 그대로 그 아래 페이지에 그림으로 붙인다. popup이면 작은 아이콘(팝업 그림)으로 */
  const paste = async (at: ClientBox, popup: boolean, select: boolean) => {
    const im = image.current;
    const el = pageAtPoint(at.left + at.width / 2, at.top + at.height / 2);
    const pageId = el?.dataset.pageId;
    if (!im || !el || !pageId) return drop();
    const r = el.getBoundingClientRect();
    im.used = true;
    drop();
    const made = await im.ready;
    const { docRef, setDoc, storeAsset, currentIdRef, onPasted } = d.current;
    const page = docRef.current.pages.find((p) => p.id === pageId);
    if (!made || !page) {
      showToast("자른 그림을 붙이지 못했습니다");
      return;
    }
    const { asset, blob } = made;
    try {
      await storeAsset(docRef.current.id, asset.id, blob);
    } catch (err) {
      console.error(err);
      showToast("자른 그림을 저장하지 못했습니다");
      return;
    }
    const w = at.width / r.width;
    const x = clamp((at.left + at.width / 2 - r.left) / r.width, 0, 1) - w / 2;
    const y = clamp((at.top + at.height / 2 - r.top) / r.height, 0, 1) - at.height / r.height / 2;
    let sticker: Sticker = { id: newId("s"), asset: asset.id, x, y, w };
    if (popup) sticker = togglePopup(sticker, true, asset.width, asset.height, pageAspect(page, docRef.current.assets));
    sticker = d.current.onLayer(sticker);
    setDoc((doc) => ({ ...doc, assets: { ...doc.assets, [asset.id]: asset }, pages: addStickers(doc.pages, pageId, [sticker]) }));
    if (select && pageId === currentIdRef.current) onPasted(sticker.id);
    showToast(popup ? "팝업 그림으로 붙였습니다. 작은 아이콘을 누르면 크게 보입니다" : "자른 그림을 붙였습니다. 끌어서 옮기고, 모서리로 크기");
  };

  /** 앱 안 클립보드에 그림(스티커)으로 담는다 */
  const toClip = async (p: CutPiece, im: NonNullable<typeof image.current>): Promise<boolean> => {
    const made = await im.ready;
    if (!made) {
      showToast("자른 그림을 만들지 못했습니다");
      return false;
    }
    const { docRef, putClip } = d.current;
    putClip({
      kind: "stickers",
      clip: {
        docId: docRef.current.id,
        stickers: [{ id: newId("s"), asset: made.asset.id, x: p.frame.x, y: p.frame.y, w: p.frame.w }],
        assets: { [made.asset.id]: { meta: assetMeta(made.asset), blob: made.blob } },
        heights: [p.frame.h],
      },
    });
    return true;
  };

  /** 페이지를 고리대로 나눈다. withPiece면 조각이 바로 뒤 새 페이지로. 나눴으면 되돌리기 */
  const split = (p: CutPiece, withPiece: boolean): (() => void) | null => {
    const { docRef, inkRef, setDoc, setInk, setCurrentId, onBeforeCut } = d.current;
    const before = docRef.current.pages;
    const page = before.find((x) => x.id === p.pageId);
    const res = page && cutPage(page, inkRef.current[page.id]?.present ?? NONE, p.ring, context(page));
    if (!page || !res) {
      showToast("이 자리는 자를 수 없습니다");
      return null;
    }
    if (!res.rest) {
      showToast("자르고 나면 남는 부분이 거의 없습니다. 조금 작게 둘러싸거나 '복사하기'를 쓰세요");
      return null;
    }
    onBeforeCut();
    const after = placeCut(before, page.id, res, withPiece);
    const pieceId = withPiece ? res.piece.page.id : undefined;
    const inkAfter: Record<string, Stroke[]> = { [page.id]: res.rest.strokes, ...(pieceId ? { [pieceId]: res.piece.strokes } : {}) };
    const entry = makeCutUndo(before, after, page.id, pieceId, inkRef.current[page.id], inkAfter);
    log.current = [...log.current.slice(-19), entry];
    setDoc((doc) => ({ ...doc, pages: placeCut(doc.pages, page.id, res, withPiece) }));
    setInk((b) => ({ ...b, ...Object.fromEntries(Object.entries(inkAfter).map(([id, strokes]) => [id, { past: [], present: strokes, future: [] }])) }));
    if (pieceId) setCurrentId(pieceId);
    return () => {
      if (!undoEntry(entry)) showToast("자른 뒤에 고친 것이 있어 되돌리지 않았습니다");
    };
  };

  const undoEntry = (e: CutUndo): boolean => {
    const { docRef, inkRef, currentIdRef, setDoc, setInk, setCurrentId, onBeforeCut } = d.current;
    if (!canUndoCut(e, docRef.current.pages, inkRef.current)) return false;
    onBeforeCut();
    log.current = log.current.filter((x) => x !== e);
    setDoc((doc) => ({ ...doc, pages: undoCutPages(e, doc.pages) }));
    setInk((b) => undoCutInk(e, b));
    if (currentIdRef.current === e.pieceId) setCurrentId(e.pageId);
    return true;
  };

  /** 이 페이지에서 실행 취소로 되돌릴 자르기가 있는가 */
  const canUndo = (pageId: string | undefined): boolean => !!pageId && !!findCutUndo(log.current, pageId, d.current.docRef.current.pages, d.current.inkRef.current);
  const undo = (pageId: string) => {
    const e = findCutUndo(log.current, pageId, d.current.docRef.current.pages, d.current.inkRef.current);
    if (e && undoEntry(e)) showToast(e.pieceId ? "자르기를 되돌렸습니다 (새 페이지는 없앴습니다)" : "되돌렸습니다");
  };

  /** 페이지 하나를 새 모양으로 바꾼다 (자르기 전 모양·늘리기·줄이기). 바꿨으면 되돌리기 */
  const reshape = (pageId: string, make: (page: Page, strokes: Stroke[], ctx: CutContext) => PagePart | null): (() => void) | null => {
    const { docRef, inkRef, setDoc, setInk, onBeforeCut } = d.current;
    const before = docRef.current.pages;
    const page = before.find((x) => x.id === pageId);
    const res = page && make(page, inkRef.current[pageId]?.present ?? NONE, context(page));
    if (!res) return null;
    onBeforeCut();
    const put = (pages: Page[]) => pages.map((x) => (x.id === pageId ? res.page : x));
    const entry = makeCutUndo(before, put(before), pageId, undefined, inkRef.current[pageId], { [pageId]: res.strokes });
    log.current = [...log.current.slice(-19), entry];
    setDoc((doc) => ({ ...doc, pages: put(doc.pages) }));
    setInk((b) => ({ ...b, [pageId]: { past: [], present: res.strokes, future: [] } }));
    return () => {
      if (!undoEntry(entry)) showToast("그 뒤에 고친 것이 있어 되돌리지 않았습니다");
    };
  };

  /** 자른 페이지를 자르기 전 모양으로 (다른 곳으로 간 조각은 그대로) */
  const uncut = (pageId: string) => {
    const undoIt = reshape(pageId, uncutPage);
    if (undoIt) showToast("자르기 전 모양으로 바꿨습니다", { label: "되돌리기", run: undoIt });
  };

  /** 페이지 늘리기 (v1.1): 한쪽에 종이를 붙인다 */
  const grow = (pageId: string, side: GrowSide, amount: number): boolean => {
    const undoIt = reshape(pageId, (p, s, ctx) => growPage(p, s, side, amount, ctx));
    if (!undoIt) showToast("더 늘릴 수 없습니다 (가로·세로 원래의 5배까지). 새 페이지를 쓰세요");
    return !!undoIt;
  };

  /** 늘린 곳에서 비어 있는 쪽을 줄인다 */
  const trim = (pageId: string): boolean => {
    const undoIt = reshape(pageId, trimPage);
    if (!undoIt) showToast("줄일 빈 곳이 없습니다");
    return !!undoIt;
  };

  const act = async (action: CutAction, at: ClientBox, select = true) => {
    const p = piece;
    const im = image.current;
    if (!p || !im) return;
    if (action === "close") return drop();
    if (action === "paste" || action === "popup") return paste(at, action === "popup", select);
    if (action === "copy") {
      drop();
      if (await toClip(p, im)) showToast("조각을 복사했습니다. 붙일 곳(다른 페이지·문서도)을 길게 눌러 붙여넣기");
      return;
    }
    if (action === "page") {
      const undoIt = split(p, true);
      if (!undoIt) return;
      drop();
      showToast("자른 모양 그대로 새 페이지로 옮겼습니다", { label: "되돌리기", run: undoIt });
      return;
    }
    // 잘라내기: 먼저 담고(담지 못하면 자르지 않는다) 페이지에서 뺀다
    if (!(await toClip(p, im))) return drop();
    const undoIt = split(p, false);
    if (!undoIt) return;
    drop();
    showToast("조각을 잘라냈습니다. 붙일 곳(다른 페이지·문서도)을 길게 눌러 붙여넣기", { label: "되돌리기", run: undoIt });
  };

  return { piece, start, act, drop, canUndo, undo, uncut, grow, trim };
}

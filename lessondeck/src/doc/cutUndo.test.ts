import { describe, expect, it } from "vitest";
import type { InkBook } from "../ink/history";
import type { Stroke } from "../ink/types";
import { canUndoCut, findCutUndo, makeCutUndo, undoCutInk, undoCutPages } from "./cutUndo";
import { cutPage, placeCut, uncutPage, type CutContext } from "./pageCut";
import type { Page } from "./types";

const ctx: CutContext = { baseAspect: 0.7, boxSize: () => ({ w: 0.1, h: 0.05 }), stickerSize: (s) => ({ w: s.w, h: s.w }) };
const blank = (id: string, extra: Partial<Page> = {}): Page => ({ id, kind: "blank", background: "plain", aspect: 0.7, ...extra }) as Page;
const stroke = (id: string, x: number, y: number): Stroke => ({ id, tool: "pen", color: "#000", width: 3, points: [[x, y, 0.5], [x + 0.02, y, 0.5]] }) as unknown as Stroke;
const RING: [number, number][] = [
  [0.1, 0.1],
  [0.5, 0.1],
  [0.5, 0.4],
  [0.1, 0.4],
];

function setup(withPiece = true) {
  const link = { id: "back", x: 0.1, y: 0.9, text: "돌아가기", size: 20, color: "#000", backOf: "go", link: { type: "page", pageId: "p1" } };
  const pages = [
    blank("p1", { boxes: [{ id: "go", x: 0.2, y: 0.2, text: "링크", size: 20, color: "#000", link: { type: "page", pageId: "p2" } }] } as Partial<Page>),
    blank("p2", { boxes: [link] } as unknown as Partial<Page>),
    blank("p3"),
  ];
  const a = stroke("a", 0.2, 0.2);
  const b = stroke("b", 0.7, 0.8);
  const ink: InkBook = { p1: { past: [[a]], present: [a, b], future: [] } };
  const res = cutPage(pages[0], ink.p1.present, RING, ctx)!;
  const after = placeCut(pages, "p1", res, withPiece);
  const pieceId = withPiece ? res.piece.page.id : undefined;
  const inkAfter: Record<string, Stroke[]> = { p1: res.rest!.strokes, ...(pieceId ? { [pieceId]: res.piece.strokes } : {}) };
  const entry = makeCutUndo(pages, after, "p1", pieceId, ink.p1, inkAfter);
  const book: InkBook = { ...ink, ...Object.fromEntries(Object.entries(inkAfter).map(([id, present]) => [id, { past: [], present, future: [] }])) };
  return { pages, ink, res, after, pieceId, entry, book };
}

describe("cutUndo", () => {
  it("나눈 페이지를 되돌리면 앞의 페이지·필기 기록 그대로 (돌아가기 링크도)", () => {
    const { pages, ink, after, pieceId, entry, book } = setup();
    expect(after).toHaveLength(4);
    expect(findCutUndo([entry], "p1", after, book)).toBe(entry);
    expect(findCutUndo([entry], pieceId!, after, book)).toBe(entry);
    expect(findCutUndo([entry], "p3", after, book)).toBeNull();
    const back = undoCutPages(entry, after);
    expect(back).toHaveLength(3);
    back.forEach((p, i) => expect(p).toBe(pages[i]));
    expect(undoCutInk(entry, book)).toEqual(ink);
  });

  it("잘라내기(조각 없음)도 되돌린다", () => {
    const { pages, after, entry, book } = setup(false);
    expect(after).toHaveLength(3);
    expect(canUndoCut(entry, after, book)).toBe(true);
    undoCutPages(entry, after).forEach((p, i) => expect(p).toBe(pages[i]));
  });

  it("자른 뒤 필기나 페이지를 고쳤으면 되돌리지 않는다", () => {
    const { after, pieceId, entry, book } = setup();
    const wrote: InkBook = { ...book, [pieceId!]: { past: [], present: [...book[pieceId!].present, stroke("n", 0.5, 0.5)], future: [] } };
    expect(canUndoCut(entry, after, wrote)).toBe(false);
    expect(canUndoCut(entry, after.map((p) => (p.id === "p1" ? { ...p } : p)), book)).toBe(false);
    expect(canUndoCut(entry, after.filter((p) => p.id !== pieceId), book)).toBe(false);
    // 획을 새 배열에 그대로 담은 것은 고친 것이 아니다
    expect(canUndoCut(entry, after, { ...book, p1: { ...book.p1, present: [...book.p1.present] } })).toBe(true);
  });

  it("그 뒤 다른 페이지를 고쳤어도 조각 페이지로 가던 돌아가기 링크는 원래 페이지로", () => {
    const { after, pieceId, entry } = setup();
    const edited = after.map((p) => (p.id === "p2" ? ({ ...p, hiddenNote: 1 } as unknown as Page) : p));
    expect(edited.find((p) => p.id === "p2")!.boxes![0].link).toEqual({ type: "page", pageId: pieceId });
    expect(undoCutPages(entry, edited).find((p) => p.id === "p2")!.boxes![0].link).toEqual({ type: "page", pageId: "p1" });
  });

  it("두 번 자른 것은 나중 것부터 차례로 되돌린다", () => {
    const { pages, after, entry, book, res } = setup();
    const rest = res.rest!;
    const again = cutPage(rest.page, rest.strokes, [[0.6, 0.6], [0.95, 0.6], [0.95, 0.95], [0.6, 0.95]], ctx)!;
    const after2 = placeCut(after, "p1", again, false);
    const e2 = makeCutUndo(after, after2, "p1", undefined, book.p1, { p1: again.rest!.strokes });
    const book2: InkBook = { ...book, p1: { past: [], present: again.rest!.strokes, future: [] } };
    expect(findCutUndo([entry, e2], "p1", after2, book2)).toBe(e2);
    const p1 = undoCutPages(e2, after2);
    const i1 = undoCutInk(e2, book2);
    expect(findCutUndo([entry], "p1", p1, i1)).toBe(entry);
    undoCutPages(entry, p1).forEach((p, i) => expect(p).toBe(pages[i]));
  });

  it("자르기 전 모양으로: 남은 필기는 원래 자리·굵기로", () => {
    const page = blank("p");
    const s = stroke("k", 0.2, 0.2);
    const { piece } = cutPage(page, [s], RING, ctx)!;
    expect(piece.page.cut).toBeTruthy();
    const back = uncutPage(piece.page, piece.strokes, ctx)!;
    expect(back.page.cut).toBeUndefined();
    expect(back.strokes[0].width).toBeCloseTo(3, 1);
    expect(back.strokes[0].points[0][0]).toBeCloseTo(0.2, 3);
    expect(back.strokes[0].points[0][1]).toBeCloseTo(0.2, 3);
    expect(uncutPage(page, [s], ctx)).toBeNull();
  });
});

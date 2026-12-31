import { describe, expect, it } from "vitest";
import type { Pt } from "../ink/selection";
import type { InkPoint, Stroke } from "../ink/types";
import { baseRect, cutPage, edgePaths, frameOf, hasShape, isGrown, toBase, uncutPage, visibleAt, wholeSheet, type CutContext } from "./pageCut";
import { clipRing, growPage, trimPage } from "./pageGrow";
import { templateShapes, templateSvg } from "./templates";
import { pageAspect, type Page } from "./types";

const A = 1000 / 1400;
const ctx: CutContext = { baseAspect: A, boxSize: (b) => ({ w: b.w ?? 0.2, h: b.h ?? 0.04 }), stickerSize: (s) => ({ w: s.w, h: s.w * A }) };
const pdf = (over: Partial<Page> = {}): Page => ({ id: "p1", kind: "pdf", asset: "a", pageIndex: 0, ...over }) as Page;
const assets = { a: { kind: "pdf", id: "a", aspects: [A] } } as never;
const line = (id: string, x0: number, y0: number, x1: number, y1: number, width = 3): Stroke => ({
  id,
  tool: "pen",
  color: "#111111",
  width,
  points: Array.from({ length: 11 }, (_, i): InkPoint => [x0 + ((x1 - x0) * i) / 10, y0 + ((y1 - y0) * i) / 10, 0.5]),
});
const rect = (x: number, y: number, w: number, h: number): Pt[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
/** 획 점의 원래 페이지 자리 */
const at = (page: Page, s: Stroke, i = 0) => toBase(frameOf(page), [s.points[i][0], s.points[i][1]]);

describe("페이지 늘리기", () => {
  it("아래로 반 쪽: 필기는 원래 자리·굵기 그대로, 새 종이가 아래에", () => {
    const s = line("s", 0.2, 0.9, 0.4, 0.95);
    const r = growPage(pdf(), [s], "bottom", 0.5, ctx)!;
    expect(r.page.cut).toEqual({ frame: { x: 0, y: 0, w: 1, h: 1.5 } });
    expect(isGrown(r.page)).toBe(true);
    expect(hasShape(r.page.cut)).toBe(false);
    expect(pageAspect(r.page, assets)).toBeCloseTo(A / 1.5, 5);
    expect(r.strokes[0].points[0][1]).toBeCloseTo(0.6, 4);
    expect(r.strokes[0].width).toBeCloseTo(3, 3);
    expect(wholeSheet(r.page.cut!)).toBe(true);
    expect(baseRect(r.page.cut)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
  it("왼쪽·위로: 필기가 원래 페이지의 같은 자리에 남고 굵기 단위가 맞는다", () => {
    const s = line("s", 0.2, 0.3, 0.4, 0.35, 4);
    const a = growPage(pdf(), [s], "left", 0.25, ctx)!;
    expect(a.page.cut!.frame).toEqual({ x: -0.25, y: 0, w: 1.25, h: 1 });
    const b = growPage(a.page, a.strokes, "top", 1, ctx)!;
    expect(b.page.cut!.frame).toEqual({ x: -0.25, y: -1, w: 1.25, h: 2 });
    const [x, y] = at(b.page, b.strokes[0]);
    expect(x).toBeCloseTo(0.2, 4);
    expect(y).toBeCloseTo(0.3, 4);
    // 페이지 가로가 1.25배가 되었으니 "가로 = 1000" 굵기는 1/1.25
    expect(b.strokes[0].width).toBeCloseTo(4 / 1.25, 3);
  });
  it("원래의 5배까지", () => {
    let page = pdf();
    let n = 0;
    for (; n < 20; n++) {
      const r = growPage(page, [], "bottom", 1, ctx);
      if (!r) break;
      page = r.page;
    }
    expect(n).toBe(4);
    expect(page.cut!.frame.h).toBeCloseTo(5, 5);
  });
  it("웹앱·동영상은 못 늘린다", () => {
    expect(growPage({ id: "h", kind: "html", asset: "x", aspect: "16:9" } as Page, [], "bottom", 0.5, ctx)).toBeNull();
  });
  it("오른쪽 끝에서 줄이 바뀌던 글상자는 넓어져도 그 폭 그대로", () => {
    const page = pdf({ boxes: [{ id: "b", x: 0.8, y: 0.1, text: "가", size: 24, color: "#000" }] });
    const r = growPage(page, [], "right", 1, ctx)!;
    expect(r.page.boxes![0].w).toBeCloseTo(0.101, 3);
    const free = growPage(pdf({ boxes: [{ id: "b", x: 0.1, y: 0.1, text: "가", size: 24, color: "#000" }] }), [], "right", 1, ctx)!;
    expect(free.page.boxes![0].w).toBeUndefined();
  });
});

describe("자른 페이지 늘리기", () => {
  const cut = cutPage(pdf(), [line("s", 0.3, 0.3, 0.5, 0.35)], [[0.2, 0.2], [0.6, 0.2], [0.4, 0.5]], ctx)!;

  it("조각을 아래로: 잘라 낸 둘레는 그대로 비고 새 종이만 붙는다", () => {
    const piece = cut.piece.page;
    const r = growPage(piece, cut.piece.strokes, "bottom", 1, ctx)!;
    const c = r.page.cut!;
    expect(c.keep).toBeUndefined();
    expect(c.sheet).toEqual(piece.cut!.frame);
    const see = (x: number, y: number) => visibleAt(c, (x - c.frame.x) / c.frame.w, (y - c.frame.y) / c.frame.h);
    expect(see(0.4, 0.3)).toBe(true); // 조각
    expect(see(0.23, 0.45)).toBe(false); // 세모 바깥
    expect(see(0.57, 0.45)).toBe(false);
    expect(see(0.23, 0.6)).toBe(true); // 새 종이
    expect(see(0.4, 0.6)).toBe(true);
    // 바탕은 조각의 네모까지만
    expect(baseRect(c)!.h).toBeCloseTo(piece.cut!.frame.h, 5);
    // 필기는 제자리
    expect(at(r.page, r.strokes[0])[1]).toBeCloseTo(0.3, 3);
    // 한 번 더 늘려도 같다
    const again = growPage(r.page, r.strokes, "right", 0.5, ctx)!.page.cut!;
    expect(again.sheet).toEqual(piece.cut!.frame);
    expect(again.frame.w).toBeCloseTo(c.frame.w + piece.cut!.frame.w * 0.5, 4);
    expect(visibleAt(again, 0.05, (0.45 - again.frame.y) / again.frame.h)).toBe(false);
    expect(visibleAt(again, 0.95, (0.45 - again.frame.y) / again.frame.h)).toBe(true);
  });
  it("나머지(구멍 난 페이지)를 늘려도 구멍은 원래 자리에만", () => {
    const hole = cutPage(pdf(), [], [[-0.01, 0.8], [0.5, 0.8], [0.5, 1.01], [-0.01, 1.01]], ctx)!.rest!.page;
    const c = growPage(hole, [], "bottom", 0.5, ctx)!.page.cut!;
    expect(visibleAt(c, 0.2, 0.9 / 1.5)).toBe(false);
    expect(visibleAt(c, 0.2, 1.005 / 1.5)).toBe(true);
    expect(c.sheet).toBeUndefined();
    // 새 종이와 맞닿은 줄에는 구멍의 가장자리만 (페이지를 가로지르지 않게)
    const size = { width: 1000, height: 1400 * 1.5 };
    const xs = edgePaths(c, size).flatMap((d) => [...d.matchAll(/[ML]([\d.-]+) /g)].map((m) => Number(m[1])));
    expect(Math.max(...xs)).toBeLessThan(505);
  });
  it("자르기 전 모양으로: 늘린 종이는 남는다", () => {
    const r = growPage(cut.piece.page, cut.piece.strokes, "bottom", 4, ctx)!;
    const bottom = r.page.cut!.frame.y + r.page.cut!.frame.h;
    const u = uncutPage(r.page, r.strokes, ctx)!;
    expect(u.page.cut).toEqual({ frame: { x: 0, y: 0, w: 1, h: Math.round(bottom * 1e6) / 1e6 } });
    expect(at(u.page, u.strokes[0])[0]).toBeCloseTo(0.3, 3);
    expect(uncutPage(growPage(pdf(), [], "bottom", 1, ctx)!.page, [], ctx)).toBeNull();
  });
  it("늘린 새 종이만 잘라 내면 바탕이 없다. 다시 늘려도 바탕이 나타나지 않는다", () => {
    const tall = growPage(pdf(), [], "bottom", 1, ctx)!;
    const p = cutPage(tall.page, [], rect(0.2, 0.6, 0.4, 0.2), ctx)!.piece.page;
    expect(baseRect(p.cut)).toBeNull();
    const up = growPage(p, [], "top", 3, ctx)!.page.cut!;
    expect(up.frame.y).toBeLessThan(0.5);
    expect(baseRect(up)).toBeNull();
  });
});

describe("남는 곳 줄이기", () => {
  it("필기 아래 빈 종이만 줄이고, 원래 페이지는 줄이지 않는다", () => {
    const tall = growPage(pdf(), [], "bottom", 2, ctx)!;
    const s = line("s", 0.2, 0.4, 0.4, 0.45);
    const r = trimPage(tall.page, [s], ctx)!;
    const bottom = r.page.cut!.frame.h;
    expect(bottom).toBeGreaterThan(0.45 * 3);
    expect(bottom).toBeLessThan(0.45 * 3 + 0.03);
    expect(at(r.page, r.strokes[0])[1]).toBeCloseTo(1.2, 3);
    // 아무것도 없으면 원래 페이지로 (cut이 사라진다)
    expect(trimPage(tall.page, [], ctx)!.page.cut).toBeUndefined();
    expect(trimPage(r.page, r.strokes, ctx)).toBeNull();
    expect(trimPage(pdf(), [], ctx)).toBeNull();
  });
});

describe("고리 자르기", () => {
  it("네모 안으로", () => {
    const r = clipRing(rect(-1, 0.25, 1.5, 0.5), { x: 0, y: 0, w: 1, h: 1 })!;
    expect(Math.min(...r.map((p) => p[0]))).toBe(0);
    expect(Math.max(...r.map((p) => p[0]))).toBe(0.5);
    expect(clipRing(rect(2, 2, 1, 1), { x: 0, y: 0, w: 1, h: 1 })).toBeNull();
  });
});

describe("늘린 빈 페이지의 무늬", () => {
  it("줄·모눈이 원래 자리에서 그대로 이어진다", () => {
    for (const bg of ["lined", "grid"] as const) {
      const base = templateShapes(bg, A).lines.filter((l) => l[1] === l[3]).map((l) => l[1]);
      const more = templateShapes(bg, A, 1, { x: 0, y: 0, w: 1, h: 1.5 }).lines.filter((l) => l[1] === l[3]).map((l) => l[1]);
      expect(more.slice(0, base.length)).toEqual(base);
      expect(more.length).toBeGreaterThan(base.length * 1.4);
      const up = templateShapes(bg, A, 1, { x: 0, y: -0.5, w: 1, h: 1.5 }).lines.filter((l) => l[1] === l[3]).map((l) => l[1]);
      for (const y of base) expect(up.some((v) => Math.abs(v - y) < 1e-6)).toBe(true);
      expect(Math.min(...up)).toBeLessThan(-500);
    }
    expect(templateSvg("grid", A, undefined, { x: -0.5, y: 0, w: 1.5, h: 1 })).toContain('viewBox="-500 0 1500 1400"');
  });
});

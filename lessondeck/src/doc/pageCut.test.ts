import { describe, expect, it } from "vitest";
import type { Pt } from "../ink/selection";
import type { InkPoint, Stroke } from "../ink/types";
import { canCut, cutOverImage, cutPage, edgePaths, frameOf, placeCut, ringFromLasso, untangle, visibleAt, visibleSpans, voidPaths, type CutContext } from "./pageCut";
import { basePageAspect, pageAspect, type Page, type PageCut } from "./types";

const SIZE = { width: 1000, height: 1400 };
const ctx: CutContext = { baseAspect: 1000 / 1400, boxSize: (b) => ({ w: b.w ?? 0.2, h: b.h ?? 0.04 }), stickerSize: (s) => ({ w: s.popup?.w ?? s.w, h: (s.popup?.w ?? s.w) * (1000 / 1400) }) };
const blank = (over: Partial<Page> = {}): Page => ({ id: "p1", kind: "blank", background: "plain", aspect: 1000 / 1400, ...over }) as Page;
const rect = (x: number, y: number, w: number, h: number): Pt[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
const line = (id: string, x0: number, y0: number, x1: number, y1: number, width = 3): Stroke => ({
  id,
  tool: "pen",
  color: "#111111",
  width,
  points: Array.from({ length: 21 }, (_, i): InkPoint => [x0 + ((x1 - x0) * i) / 20, y0 + ((y1 - y0) * i) / 20, 0.5]),
});
/** 네모를 따라 촘촘히 그은 올가미 (페이지 px) */
const lasso = (x: number, y: number, w: number, h: number, n = 60): Pt[] => {
  const c = rect(x, y, w, h);
  return c.flatMap(([ax, ay], i) => {
    const [bx, by] = c[(i + 1) % 4];
    return Array.from({ length: n }, (_, k): Pt => [ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  });
};

describe("자를 고리", () => {
  it("올가미 자국을 적은 점의 고리로", () => {
    const r = ringFromLasso(lasso(200, 300, 400, 300), SIZE)!;
    expect(r.length).toBeLessThan(8);
    expect(Math.min(...r.map((p) => p[0]))).toBeCloseTo(0.2, 3);
    expect(Math.max(...r.map((p) => p[1]))).toBeCloseTo(600 / 1400, 3);
  });
  it("둥근 자국도 200점 안으로", () => {
    const circle = Array.from({ length: 900 }, (_, i): Pt => [500 + 300 * Math.cos((i / 900) * 2 * Math.PI), 700 + 300 * Math.sin((i / 900) * 2 * Math.PI)]);
    const r = ringFromLasso(circle, SIZE)!;
    expect(r.length).toBeLessThanOrEqual(200);
    expect(r.length).toBeGreaterThan(20);
  });
  it("시작과 끝이 엇갈린 꼬리는 버린다", () => {
    const r = untangle([
      [0, -20],
      [0, 100],
      [100, 100],
      [100, 0],
      [-20, 0],
    ]);
    expect(Math.min(...r.map((p) => p[0]))).toBe(0);
    expect(Math.min(...r.map((p) => p[1]))).toBe(0);
  });
  it("8자는 큰 쪽만", () => {
    const r = untangle([
      [0, 0],
      [300, 300],
      [300, 0],
      [0, 300],
      [-200, 150],
    ]);
    expect(Math.max(...r.map((p) => p[0]))).toBeLessThanOrEqual(151);
  });
  it("가장자리 가까이는 바깥으로 민다", () => {
    const r = ringFromLasso(lasso(8, 700, 984, 695), SIZE)!;
    expect(Math.min(...r.map((p) => p[0]))).toBeLessThan(0);
    expect(Math.max(...r.map((p) => p[0]))).toBeGreaterThan(1);
    expect(Math.max(...r.map((p) => p[1]))).toBeGreaterThan(1);
    expect(Math.min(...r.map((p) => p[1]))).toBeCloseTo(0.5, 3);
  });
  it("너무 작거나 점이 모자라거나 페이지 밖이면 없음", () => {
    expect(ringFromLasso(lasso(200, 300, 8, 200), SIZE)).toBeNull();
    expect(ringFromLasso([[0, 0], [5, 5]], SIZE)).toBeNull();
    expect(ringFromLasso(lasso(1200, 300, 300, 200), SIZE)).toBeNull();
  });
});

describe("보이는 곳", () => {
  const cut: PageCut = { frame: { x: 0, y: 0, w: 1, h: 1 }, keep: [rect(0.1, 0.1, 0.6, 0.6)], holes: [rect(0.2, 0.2, 0.1, 0.1)] };
  it("남길 고리에서 뺀 고리를 뺀다", () => {
    expect(visibleSpans(cut, 0.25).map((s) => s.map((v) => Math.round(v * 100) / 100))).toEqual([
      [0.1, 0.2],
      [0.3, 0.7],
    ]);
    expect(visibleSpans(cut, 0.8)).toEqual([]);
    expect(visibleAt(cut, 0.15, 0.25)).toBe(true);
    expect(visibleAt(cut, 0.25, 0.25)).toBe(false);
    expect(visibleAt(cut, 0.9, 0.25)).toBe(false);
    expect(visibleAt(undefined, 0.9, 0.25)).toBe(true);
    expect(visibleAt(undefined, 1.1, 0.25)).toBe(false);
  });
});

describe("페이지 나누기", () => {
  it("가운데를 자르면 조각은 자른 모양, 나머지는 구멍 난 원래 틀", () => {
    const strokes = [line("in", 0.3, 0.3, 0.5, 0.3), line("out", 0.1, 0.9, 0.5, 0.9), line("cross", 0.1, 0.4, 0.5, 0.4)];
    const r = cutPage(blank(), strokes, rect(0.2, 0.2, 0.4, 0.4), ctx)!;
    expect(frameOf(r.piece.page)).toEqual({ x: 0.2, y: 0.2, w: 0.4, h: 0.4 });
    expect(r.piece.page.id).not.toBe("p1");
    expect(r.rest!.page.id).toBe("p1");
    expect(frameOf(r.rest!.page)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(r.rest!.page.cut!.holes).toHaveLength(1);
    // 획: 안은 조각, 밖은 나머지, 걸친 것은 둘 다(조각이 새 id)
    expect(r.rest!.strokes.map((s) => s.id)).toEqual(["out", "cross"]);
    expect(r.piece.strokes).toHaveLength(2);
    expect(r.piece.strokes[0].id).toBe("in");
    expect(r.piece.strokes[1].id).not.toBe("cross");
    // 나머지 틀이 그대로면 획도 그대로 (같은 객체)
    expect(r.rest!.strokes[0]).toBe(strokes[1]);
    // 조각 좌표: (0.3, 0.3) → (0.25, 0.25), 굵기는 1/0.4배
    expect(r.piece.strokes[0].points[0].slice(0, 2)).toEqual([0.25, 0.25]);
    expect(r.piece.strokes[0].width).toBeCloseTo(7.5, 3);
  });
  it("비율: 조각 페이지는 자른 네모의 비율, 옆에 넣을 빈 페이지는 원래 비율", () => {
    const r = cutPage(blank(), [], rect(0.1, 0.5, 0.8, 0.1), ctx)!;
    expect(pageAspect(r.piece.page, {})).toBeCloseTo(((1000 / 1400) * 0.8) / 0.1, 3);
    expect(basePageAspect(r.piece.page, {})).toBeCloseTo(1000 / 1400, 6);
  });
  it("아래 절반을 자르면 나머지는 위 절반만", () => {
    const ring = ringFromLasso(lasso(5, 700, 990, 694), SIZE)!;
    const r = cutPage(blank(), [line("top", 0.2, 0.25, 0.6, 0.25)], ring, ctx)!;
    expect(frameOf(r.rest!.page).h).toBeCloseTo(0.5, 2);
    expect(frameOf(r.piece.page).y).toBeCloseTo(0.5, 2);
    expect(r.rest!.strokes[0].points[0][1]).toBeCloseTo(0.5, 2);
    // 폭은 그대로라 굵기도 그대로
    expect(r.rest!.strokes[0].width).toBeCloseTo(3, 2);
    expect(r.piece.strokes).toHaveLength(0);
  });
  it("가장자리에 실 같은 조각이 남아도 틀은 큰 쪽만", () => {
    const r = cutPage(blank(), [], rect(0.006, 0.5, 1.2, 0.6), ctx)!;
    expect(frameOf(r.rest!.page).h).toBeLessThan(0.52);
  });
  it("거의 다 자르면 나머지 없음", () => {
    expect(cutPage(blank(), [], rect(-0.01, -0.01, 1.02, 1.02), ctx)!.rest).toBeNull();
    expect(cutPage(blank(), [], rect(0.005, 0.005, 0.99, 0.99), ctx)!.rest).toBeNull();
  });
  it("자른 조각을 또 자른다: 좌표는 원래 페이지 그대로", () => {
    const a = cutPage(blank(), [line("s", 0.45, 0.45, 0.55, 0.45)], rect(0.2, 0.2, 0.4, 0.4), ctx)!.piece;
    const b = cutPage(a.page, a.strokes, rect(0.5, 0.5, 0.5, 0.5), ctx)!;
    const f = frameOf(b.piece.page);
    expect([f.x, f.y, f.w, f.h].map((v) => Math.round(v * 1000) / 1000)).toEqual([0.4, 0.4, 0.2, 0.2]);
    expect(b.piece.page.cut!.keep).toHaveLength(2);
    // 원래 페이지에서의 자리 (0.45, 0.45) = 새 조각의 (0.25, 0.25)
    expect(b.piece.strokes[0].points[0][0]).toBeCloseTo(0.25, 3);
    expect(b.piece.strokes[0].width).toBeCloseTo(3 / 0.2, 2);
    // 나머지는 ㄱ자 — 틀은 그대로
    expect(frameOf(b.rest!.page)).toEqual(frameOf(a.page));
    expect(b.rest!.page.cut!.holes).toHaveLength(1);
  });
  it("글상자·팝업은 가운데가 있는 쪽에만, 크기 단위도 옮긴다", () => {
    const page = blank({
      boxes: [
        { id: "b1", x: 0.25, y: 0.25, w: 0.2, h: 0.1, text: "안", size: 24, color: "#111111" },
        { id: "b2", x: 0.7, y: 0.7, text: "밖", size: 24, color: "#111111" },
        { id: "b3", x: 0.45, y: 0.5, text: "끝에 닿음", size: 24, color: "#111111" },
      ],
      arrows: [
        { id: "a1", from: "b1", at: [0.5, 0.5], color: "#111111" },
        { id: "a2", from: "b1", to: "b2", color: "#111111" },
      ],
    });
    const r = cutPage(page, [], rect(0.2, 0.2, 0.4, 0.4), ctx)!;
    expect(r.piece.page.boxes!.map((b) => b.id)).toEqual(["b1", "b3"]);
    expect(r.rest!.page.boxes!.map((b) => b.id)).toEqual(["b2"]);
    const b1 = r.piece.page.boxes![0];
    expect([b1.x, b1.y, b1.w, b1.h, b1.size]).toEqual([0.125, 0.125, 0.5, 0.25, 60]);
    // 크기를 정하지 않은 상자가 새 페이지 오른쪽 끝을 넘으면 지금 크기로 굳힌다
    expect(r.piece.page.boxes![1].w).toBeCloseTo(0.505, 3);
    // 두 쪽에 걸친 화살표는 버리고, 안에 든 것은 옮긴다
    expect(r.piece.page.arrows).toHaveLength(1);
    expect(r.piece.page.arrows![0].at).toEqual([0.75, 0.75]);
    expect(r.rest!.page.arrows).toEqual([]);
  });
  it("스티커는 걸치면 두 쪽에", () => {
    const page = blank({
      stickers: [
        { id: "s1", asset: "a", x: 0.25, y: 0.25, w: 0.1 },
        { id: "s2", asset: "a", x: 0.5, y: 0.3, w: 0.2, border: { color: "#ffffff", width: 4 } },
        { id: "s3", asset: "a", x: 0.7, y: 0.7, w: 0.1 },
      ],
    });
    const r = cutPage(page, [], rect(0.2, 0.2, 0.4, 0.4), ctx)!;
    expect(r.rest!.page.stickers!.map((s) => s.id)).toEqual(["s2", "s3"]);
    expect(r.piece.page.stickers).toHaveLength(2);
    expect(r.piece.page.stickers![0].id).toBe("s1");
    expect(r.piece.page.stickers![1].id).not.toBe("s2");
    expect(r.piece.page.stickers![1].w).toBeCloseTo(0.5, 5);
    expect(r.piece.page.stickers![1].border!.width).toBeCloseTo(10, 3);
  });
  it("웹 페이지는 자르지 않는다", () => {
    const web: Page = { id: "w", kind: "url", url: "https://example.com", aspect: "16:9" };
    expect(canCut(web)).toBe(false);
    expect(cutPage(web, [], rect(0.2, 0.2, 0.4, 0.4), ctx)).toBeNull();
  });
});

describe("페이지 목록에 넣기", () => {
  const pages: Page[] = [
    blank({ boxes: [{ id: "L", x: 0.3, y: 0.3, w: 0.1, h: 0.05, text: "", size: 20, color: "#1565c0", link: { type: "page", pageId: "p2" } }] }),
    blank({ id: "p2", boxes: [{ id: "B", x: 0, y: 0, text: "", size: 20, color: "#1565c0", role: "back", backOf: "L", link: { type: "page", pageId: "p1" } }] }),
  ];
  const res = cutPage(pages[0], [], rect(0.2, 0.2, 0.4, 0.4), ctx)!;
  it("조각은 바로 뒤에, 돌아가기 링크는 조각으로", () => {
    const next = placeCut(pages, "p1", res, true);
    expect(next.map((p) => p.id)).toEqual(["p1", res.piece.page.id, "p2"]);
    expect(next[2].boxes![0].link).toEqual({ type: "page", pageId: res.piece.page.id });
  });
  it("조각을 버리면 그 상자의 돌아가기 링크도 지운다", () => {
    const next = placeCut(pages, "p1", res, false);
    expect(next.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(next[1].boxes).toEqual([]);
  });
});

describe("그리기 길", () => {
  it("남길 고리마다 바깥 네모와 반대로 도는 고리, 구멍은 고리만", () => {
    const cut: PageCut = { frame: { x: 0.2, y: 0.2, w: 0.4, h: 0.4 }, keep: [rect(0.2, 0.2, 0.4, 0.4)], holes: [rect(0.3, 0.3, 0.1, 0.1)] };
    const v = voidPaths(cut, { width: 400, height: 560 });
    expect(v).toHaveLength(2);
    expect(v[0].match(/M/g)).toHaveLength(2);
    expect(v[1]).toBe("M100 140L200 140L200 280L100 280Z");
    expect(edgePaths(cut, { width: 400, height: 560 })).toHaveLength(2);
  });
  it("AI로 보낼 때는 고리만 페이지의 0~1로", () => {
    expect(cutOverImage({ frame: { x: 0, y: 0, w: 1, h: 0.5 } })).toBeUndefined();
    expect(cutOverImage({ frame: { x: 0.2, y: 0.2, w: 0.4, h: 0.4 }, holes: [rect(0.3, 0.3, 0.1, 0.1)] })!.holes![0][0]).toEqual([0.25, 0.25]);
  });
});

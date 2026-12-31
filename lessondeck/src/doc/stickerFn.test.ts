import { describe, expect, it } from "vitest";
import type { Stroke } from "../ink/types";
import { moveStrokes, reframe } from "./pageCut";
import { addDays, areaAround, areaInPage, collectFns, dayLabel, dayStart, FN_KINDS, fnOf, fnSpot, fnSvg, hash31, nextReview, pageRanges, planAlarms, progressOf, reviewDue, reviewed, timeLabel, WHOLE } from "./stickerFn";
import type { FnKind, Page, Sticker, StickerFn } from "./types";

const at = (m: number, d: number, h = 10, min = 0) => new Date(2027, m - 1, d, h, min).getTime();
const fn = (kind: FnKind, over: Partial<StickerFn> = {}): StickerFn => ({ kind, at: at(3, 1), ...over });
const st = (id: string, f?: StickerFn, over: Partial<Sticker> = {}): Sticker => ({ id, asset: "a", x: 0.1, y: 0.1, w: 0.06, ...(f ? { fn: f } : {}), ...over });
const page = (id: string, stickers: Sticker[] = []): Page => ({ id, kind: "blank", bg: "white", aspect: "a4", stickers }) as unknown as Page;
const line = (id: string, x0: number, y0: number, x1: number, y1: number): Stroke => ({ id, tool: "pen", color: "#111", width: 2, points: [[x0, y0, 0.5], [x1, y1, 0.5]] });

describe("기능 스티커 (v1.4)", () => {
  it("열두 가지, 그림마다 다른 색과 모양", () => {
    expect(new Set(FN_KINDS.map((m) => m.kind)).size).toBe(12);
    expect(new Set(FN_KINDS.map((m) => fnSvg(m.kind))).size).toBe(12);
    for (const m of FN_KINDS) expect(fnSvg(m.kind)).toContain(m.color);
  });
  it("모르는 기능은 보통 스티커로", () => {
    expect(fnOf(st("a", { ...fn("star"), kind: "future" as FnKind }))).toBeNull();
    expect(fnOf(st("a"))).toBeNull();
    expect(fnOf(st("a", fn("star")))?.kind).toBe("star");
  });
  it("모을 자리: 페이지 안으로, 스티커는 왼쪽 위에 걸치게", () => {
    expect(areaInPage({ x: -0.1, y: 0.9, w: 0.3, h: 0.3 })).toEqual({ x: 0, y: 0.9, w: 0.2, h: 0.1 });
    expect(areaInPage({ x: 1.2, y: 0, w: 0.3, h: 0.3 })).toBeNull();
    const s = fnSpot({ x: 0.5, y: 0.5, w: 0.2, h: 0.1 }, 0.7);
    expect(s.x).toBeLessThan(0.5);
    expect(s.x + s.w).toBeGreaterThan(0.5);
    expect(fnSpot(WHOLE, 0.7)).toMatchObject({ x: 0, y: 0 });
    // 같은 자리에 또 붙이면 겹치지 않게 옆으로
    const t = fnSpot({ x: 0.5, y: 0.5, w: 0.2, h: 0.1 }, 0.7, [s]);
    expect(t.y).toBe(s.y);
    expect(t.x - s.x).toBeGreaterThan(s.w * 0.75);
  });
  it("톡 누르면 가까이 모인 필기 무리", () => {
    const ink = [line("a", 0.2, 0.2, 0.3, 0.2), line("b", 0.32, 0.2, 0.4, 0.21), line("c", 0.2, 0.7, 0.3, 0.7)];
    const a = areaAround({ x: 0.25, y: 0.22 }, ink, 0.7);
    expect(a.x).toBeCloseTo(0.188, 2);
    expect(a.x + a.w).toBeCloseTo(0.412, 2);
    expect(a.y + a.h).toBeLessThan(0.3);
    // 필기가 없는 곳은 그 줄
    const band = areaAround({ x: 0.5, y: 0.45 }, ink, 0.7);
    expect(band.w).toBeCloseTo(0.92);
    expect(band.y).toBeLessThan(0.45);
    expect(band.y + band.h).toBeGreaterThan(0.45);
  });
  it("페이지를 늘려도 모을 자리가 내용에 붙어 있다", () => {
    const p = page("p", [st("a", fn("star", { area: { x: 0.2, y: 0.4, w: 0.3, h: 0.2 } }))]);
    const ctx = { baseAspect: 0.7, boxSize: () => ({ w: 0, h: 0 }), stickerSize: () => ({ w: 0, h: 0 }) };
    const next = reframe(p, [], { frame: { x: 0, y: 0, w: 1, h: 2 } }, ctx).page;
    expect(next.stickers![0].fn!.area).toEqual({ x: 0.2, y: 0.2, w: 0.3, h: 0.1 });
    expect(moveStrokes([line("s", 0.2, 0.4, 0.5, 0.6)], { x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 1, h: 2 }, 0.7)[0].points[1][1]).toBeCloseTo(0.3);
  });
});

describe("복습 날짜", () => {
  it("1·3·7·14일 뒤, 밀리면 마지막 복습 다음 날부터", () => {
    let f = fn("review");
    expect(nextReview(f)).toBe(at(3, 2, 0));
    expect(reviewDue(f, at(3, 1, 23))).toBe(false);
    expect(reviewDue(f, at(3, 2, 0))).toBe(true);
    f = reviewed(f, at(3, 2));
    expect(nextReview(f)).toBe(at(3, 4, 0));
    // 열흘 밀려서 했다
    f = reviewed(f, at(3, 14));
    expect(nextReview(f)).toBe(at(3, 15, 0));
    f = reviewed(f, at(3, 15));
    expect(nextReview(f)).toBe(at(3, 16, 0));
    f = reviewed(f, at(3, 16));
    expect(nextReview(f)).toBeNull();
    expect(nextReview(fn("star"))).toBeNull();
  });
  it("날 이름", () => {
    const now = at(3, 1, 15);
    expect([0, 1, 3, 9].map((n) => dayLabel(addDays(now, n), now))).toEqual(["오늘", "내일", "3일 뒤", "3월 10일"]);
    expect(timeLabel(at(3, 2, 8), now)).toBe("내일 오전 8:00");
  });
});

describe("모아 보기", () => {
  const a = { id: "d1", title: "가", hidden: ["p2"], pages: [page("p1", [st("low", fn("star"), { y: 0.8 }), st("top", fn("question"))]), page("p2", [st("h", fn("exam"))]), page("p3", [st("plain"), st("ok", fn("done"))]), page("p4"), page("p5"), page("p6")] };
  it("쪽 순서로, 숨긴 쪽은 번호 없이, 복제한 문서의 같은 스티커는 한 번", () => {
    const copy = { ...a, id: "d2", title: "가 사본", pages: [...a.pages, page("n", [st("new", fn("idea"))])] };
    const items = collectFns([a, copy]);
    expect(items.map((i) => [i.docId, i.sticker.id, i.pageNo])).toEqual([["d1", "top", 1], ["d1", "low", 1], ["d1", "h", null], ["d1", "ok", 2], ["d2", "new", 6]]);
  });
  it("진도율은 보이는 쪽만", () => {
    expect(progressOf(a)).toEqual({ done: 1, total: 5, left: [1, 3, 4, 5] });
    expect(progressOf({ pages: [page("x")] })).toBeNull();
    expect(pageRanges([1, 3, 4, 5, 8, 9])).toBe("1, 3–5, 8, 9");
  });
});

describe("알림 계획", () => {
  const now = at(3, 1, 9);
  const src = (stickers: Sticker[]) => collectFns([{ id: "d", title: "한국사", pages: [page("p", stickers)] }]);
  it("정한 시각의 알림: 지난 것은 빼고, 번호는 늘 같게", () => {
    const list = planAlarms(src([st("a", fn("clock", { alarm: at(3, 1, 10), note: "모둠 발표" })), st("b", fn("clock", { alarm: at(3, 1, 8) })), st("c", fn("clock"))]), now);
    expect(list).toEqual([{ id: hash31("a"), at: at(3, 1, 10), title: "모둠 발표", body: "한국사 · 1쪽", docId: "d", pageId: "p" }]);
    expect(hash31("a")).toBeGreaterThan(0);
    expect(hash31("s-12345-abc")).toBeLessThan(2 ** 31);
  });
  it("복습은 날마다 아침에 한 번, 밀린 것까지 세어", () => {
    const list = planAlarms(src([st("a", fn("review", { at: at(2, 20) })), st("b", fn("review", { at: at(2, 28) })), st("c", fn("review", { at: at(3, 1) })), st("d", fn("review", { at: at(2, 1), review: { start: at(2, 1), n: 4 } }))]), now);
    // 아홉 시가 지났으니 밀린 둘과 내일 것은 내일 아침에
    expect(list.map((p) => [p.at, p.body.slice(0, 2)])).toEqual([[at(3, 2, 8), "3곳"]]);
    expect(planAlarms(src([st("a", fn("review"))]), at(3, 2, 7))[0].at).toBe(at(3, 2, 8));
  });
  it("하루의 시작", () => expect(dayStart(at(3, 1, 23, 59))).toBe(at(3, 1, 0)));
});

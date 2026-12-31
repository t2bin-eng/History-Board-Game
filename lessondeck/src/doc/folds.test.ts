import { describe, expect, it } from "vitest";
import type { InkPoint, Stroke } from "../ink/types";
import { applyInk } from "../ink/history";
import { closedFolds, FOLD_COLORS, foldedInk, foldedMask, foldInk, foldStrokes, iconSpot, joinFolds, patchFold, plain, unfold, withoutFolds } from "./folds";
import { classHidden, fullAction, isHiddenIn, visibleStrokes, withLayer } from "./layers";
import { cutPage, reframe } from "./pageCut";
import type { Page } from "./types";

const size = { width: 1000, height: 1400 };
/** x·y(px)에서 가로 w 획 */
const line = (id: string, x: number, y: number, w = 60, more: Partial<Stroke> = {}): Stroke => ({
  id,
  tool: "pen",
  color: "#111111",
  width: 3,
  points: Array.from({ length: 13 }, (_, i): InkPoint => [(x + (w * i) / 12) / 1000, y / 1400, 0.5]),
  ...more,
});
const blank = (more: Partial<Page> = {}): Page => ({ id: "p1", kind: "blank", background: "plain", aspect: 1000 / 1400, ...more }) as Page;
const ctx = { baseAspect: 1000 / 1400, boxSize: () => ({ w: 0.1, h: 0.05 }), stickerSize: () => ({ w: 0.1, h: 0.05 }) };
const ids = (list: Stroke[]) => list.map((s) => s.id);

describe("접히는 필기 (v1.8)", () => {
  const all = [line("a", 200, 300), line("b", 200, 330), line("c", 600, 900)];
  const made = foldStrokes(blank(), all, new Set(["a", "b"]), size)!;
  const page = blank({ folds: made.folds });

  it("고른 획만 접고, 접힌 획은 화면·축소 그림에서 빠진다", () => {
    expect(made.strokes.map((s) => s.fold === made.id)).toEqual([true, true, false]);
    expect(made.strokes[2]).toBe(all[2]);
    expect(closedFolds(page)).toEqual([made.id]);
    const mask = foldedMask(0, page);
    expect(ids(visibleStrokes(made.strokes, mask))).toEqual(["c"]);
    expect(ids(foldedInk(page, made.strokes))).toEqual(["c"]);
    // 같은 필기·같은 접힘이면 같은 배열 (캔버스를 다시 그리지 않게)
    expect(visibleStrokes(made.strokes, foldedMask(0, page))).toBe(visibleStrokes(made.strokes, mask));
    expect(foldedInk(blank(), made.strokes)).toBe(made.strokes);
  });

  it("펼치면 모두 보이고, 강의 모드에서는 문서를 바꾸지 않고 잠깐 펼친다", () => {
    const open = patchFold([page], "p1", made.id, { open: true })[0];
    expect(closedFolds(open)).toEqual([]);
    expect(visibleStrokes(made.strokes, foldedMask(0, open))).toBe(made.strokes);
    expect(closedFolds(page, { [made.id]: true })).toEqual([]);
    expect(closedFolds(open, { [made.id]: false })).toEqual([made.id]);
    expect(patchFold([open], "p1", made.id, { open: undefined })[0].folds).toEqual(made.folds);
  });

  it("감춘 레이어와 함께: 어느 쪽이든 감추면 안 보인다", () => {
    const mixed = [line("a", 1, 1, 9, { fold: made.id }), line("b", 1, 1, 9, { layer: 3 }), line("c", 1, 1)];
    const mask = foldedMask(classHidden([1], false), page);
    expect(ids(visibleStrokes(mixed, mask))).toEqual(["c"]);
    // 정답 공개는 레이어만 연다
    expect(ids(visibleStrokes(mixed, foldedMask(classHidden([1], true), page)))).toEqual(["b", "c"]);
    expect(isHiddenIn(withLayer(mask, 3, false), mixed[0])).toBe(true);
    expect(isHiddenIn(withLayer(mask, 3, false), mixed[1])).toBe(false);
  });

  it("접힌 획은 지우개·모두 지우기로 사라지지 않고 제자리에 남는다", () => {
    const mask = foldedMask(0, page);
    const cleared = fullAction(made.strokes, { type: "clear" }, mask);
    expect(cleared).toMatchObject({ type: "commit" });
    const after = applyInk({ p1: { past: [], present: made.strokes, future: [] } }, "p1", cleared).p1;
    expect(ids(after.present)).toEqual(["a", "b"]);
    const wrote = fullAction(made.strokes, { type: "commit", strokes: [made.strokes[2], line("d", 500, 500)] }, mask);
    expect(ids((wrote as { strokes: Stroke[] }).strokes)).toEqual(["a", "b", "c", "d"]);
  });

  it("접기를 실행 취소하면 필기가 그대로 보인다 (남은 접힘 기록은 아무것도 감추지 않는다)", () => {
    expect(foldedInk(page, all)).toBe(all);
    expect(foldInk(all).size).toBe(0);
  });

  it("펼친 묶음 둘레 안에 새로 쓴 획은 함께 접히고, 밖은 아니다", () => {
    const open = new Set([made.id]);
    const inside = line("n", 210, 315, 30);
    const outside = line("m", 400, 315, 30);
    const got = joinFolds(made.strokes, [...made.strokes, inside, outside], open, size);
    expect(got.map((s) => s.fold ?? null)).toEqual([made.id, made.id, null, made.id, null]);
    // 접혀 있으면 (그 위에 쓴 것이라도) 들이지 않는다
    const list = [...made.strokes, inside];
    expect(joinFolds(made.strokes, list, new Set(), size)).toBe(list);
    // 지운 것·옮긴 것은 건드리지 않는다
    expect(joinFolds(made.strokes, made.strokes, open, size)).toBe(made.strokes);
  });

  it("묶인 획과 새 획을 함께 골라 접으면 그 묶음에 넣고 접는다", () => {
    const open = patchFold([page], "p1", made.id, { open: true, name: "풀이" })[0];
    const more = [...made.strokes, line("n", 210, 360)];
    const again = foldStrokes(open, more, new Set(["a", "b", "n"]), size)!;
    expect(again.id).toBe(made.id);
    expect(again.folds).toEqual([{ ...made.folds[0], name: "풀이" }]);
    expect(again.strokes.filter((s) => s.fold === made.id)).toHaveLength(3);
    expect(foldStrokes(page, all, new Set(["없음"]), size)).toBeNull();
  });

  it("아이콘은 필기 왼쪽 위에, 종이 안에, 서로 겹치지 않게", () => {
    const area = { x: 0.2, y: 0.2, w: 0.3, h: 0.1 };
    const first = iconSpot(area, size);
    expect(first.x).toBeLessThan(0.2);
    expect(first.y).toBeCloseTo(0.2);
    const second = iconSpot(area, size, [{ id: "x", ...first }]);
    expect(second.y).toBeGreaterThan(first.y + 0.02);
    for (const a of [
      { x: 0, y: 0, w: 1, h: 1 },
      { x: 0.99, y: 0.99, w: 0.01, h: 0.01 },
    ]) {
      const p = iconSpot(a, size);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.x + 0.04).toBeLessThanOrEqual(1.0001);
      expect(p.y + 40 / 1400).toBeLessThanOrEqual(1.0001);
    }
  });

  it("풀면 제자리에, 붙여 넣은 사본에는 묶음이 없다", () => {
    expect(foldInk(unfold(made.strokes, made.id)).size).toBe(0);
    expect(unfold(made.strokes, made.id).map(({ points }) => points)).toEqual(all.map(({ points }) => points));
    expect("fold" in plain(made.strokes[0])).toBe(false);
  });

  it("이름·색은 기본값이면 적지 않는다", () => {
    const [p] = patchFold([page], "p1", made.id, { name: "배경", color: FOLD_COLORS[2] });
    expect(p.folds![0]).toMatchObject({ name: "배경", color: FOLD_COLORS[2] });
    expect(patchFold([p], "p1", made.id, { name: undefined, color: FOLD_COLORS[0] })[0].folds).toEqual(made.folds);
    expect(patchFold([page], "p2", made.id, { name: "x" })[0]).toBe(page);
  });

  it("교실 화면에 보내는 쪽에는 접은 것의 흔적이 없다", () => {
    const named = patchFold([page], "p1", made.id, { name: "정답" })[0];
    expect(JSON.stringify(withoutFolds(named))).not.toContain("정답");
    expect(withoutFolds(named)).toBe(withoutFolds(named));
    const none = blank();
    expect(withoutFolds(none)).toBe(none);
  });

  it("가위로 자르면 아이콘도 필기가 간 쪽으로, 페이지를 늘리면 제자리에", () => {
    const ring: [number, number][] = [
      [0.05, 0.1],
      [0.5, 0.1],
      [0.5, 0.4],
      [0.05, 0.4],
    ];
    const cut = cutPage(page, made.strokes, ring, ctx)!;
    expect(cut.piece.page.folds?.map((f) => f.id)).toEqual([made.id]);
    expect(cut.rest?.page.folds).toBeUndefined();
    const grown = reframe(page, made.strokes, { frame: { x: 0, y: 0, w: 1, h: 2 } }, ctx);
    expect(grown.page.folds![0].y).toBeCloseTo(made.folds[0].y / 2, 4);
    expect(grown.page.folds![0].x).toBeCloseTo(made.folds[0].x, 4);
  });
});

import { describe, expect, it } from "vitest";
import type { Page, TextBox } from "./types";
import { collectVeils, paperFigures, quizView, readRecord, readingOrder, rectIn, shuffled } from "./veilQuiz";

const veil = (id: string, x: number, y: number, w = 0.1, h = 0.03): TextBox => ({ id, x, y, w, h, text: "", size: 24, color: "#fff", veil: { color: "#34336b" } });
const blank = (id: string, boxes: TextBox[], aspect = 0.707): Page => ({ id, kind: "blank", background: "plain", aspect, boxes }) as Page;

describe("베일 모으기", () => {
  it("쪽 차례·읽는 차례로, 보통 글상자와 숨긴 쪽은 뺀다", () => {
    const text = { ...veil("t", 0.1, 0.1), veil: undefined } as TextBox;
    const pages = [
      blank("p1", [veil("c", 0.1, 0.5), veil("b", 0.6, 0.105), text, veil("a", 0.2, 0.1)]),
      blank("p2", [veil("x", 0.1, 0.1)]),
      blank("p3", [veil("d", 0.1, 0.1)]),
      { id: "w", kind: "html", asset: "h", aspect: "16:9", boxes: [veil("w1", 0.1, 0.1)] } as Page,
    ];
    const { items, skipped } = collectVeils({ pages, hidden: ["p2"], assets: {} });
    expect(items.map((i) => i.id)).toEqual(["a", "b", "c", "d"]);
    expect(items[3].pageNo).toBe(2);
    expect(skipped).toBe(1);
  });
  it("가로 2단 학습지는 왼쪽 단을 먼저", () => {
    const list = ["l1:0.1:0.1", "r1:0.6:0.1", "l2:0.1:0.5", "r2:0.6:0.5"].map((s) => {
      const [id, x, y] = s.split(":");
      return { id, rect: { x: Number(x), y: Number(y), w: 0.1, h: 0.03 } };
    });
    expect(readingOrder(list, 1.41).map((i) => i.id)).toEqual(["l1", "l2", "r1", "r2"]);
    expect(readingOrder(list, 0.7).map((i) => i.id)).toEqual(["l1", "r1", "l2", "r2"]);
  });
});

describe("문제에 보여 줄 부분", () => {
  it("세로 페이지는 폭 전체, 베일이 가운데 · 페이지 안", () => {
    const v = quizView({ x: 0.2, y: 0.5, w: 0.1, h: 0.03 }, 0.7, 1.8, false);
    expect(v.w).toBe(1);
    expect(v.y + v.h / 2).toBeCloseTo(0.515, 5);
    expect((v.w * 0.7) / v.h).toBeCloseTo(1.8, 5);
    const top = quizView({ x: 0.2, y: 0, w: 0.1, h: 0.03 }, 0.7, 1.8, false);
    expect(top.y).toBe(0);
    const near = quizView({ x: 0.9, y: 0.98, w: 0.1, h: 0.02 }, 0.7, 1.8, true);
    expect(near.w).toBeCloseTo(0.55, 5);
    expect(near.x + near.w).toBeCloseTo(1, 5);
    expect(near.y + near.h).toBeCloseTo(1, 5);
  });
  it("큰 베일도 다 들어간다", () => {
    const r = { x: 0.05, y: 0.1, w: 0.9, h: 0.7 };
    const v = quizView(r, 0.7, 1.8, true);
    const at = rectIn(v, r)!;
    expect(at.x).toBeGreaterThanOrEqual(0);
    expect(at.y).toBeGreaterThanOrEqual(0);
    expect(at.x + at.w).toBeLessThanOrEqual(1);
    expect(at.y + at.h).toBeLessThanOrEqual(1);
  });
  it("겹치지 않는 베일은 그리지 않는다", () => {
    expect(rectIn({ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.6, y: 0, w: 0.1, h: 0.1 })).toBeNull();
  });
});

describe("시험지", () => {
  const items = collectVeils({ pages: [blank("p1", [veil("a", 0.1, 0.2), veil("b", 0.5, 0.21), veil("c", 0.1, 0.3), veil("d", 0.1, 0.9)]), blank("p2", [veil("e", 0.1, 0.2)])], hidden: [], assets: {} }).items;
  it("가까운 베일은 한 그림에 번호를 매겨 함께, 먼 것과 다른 쪽은 따로", () => {
    const f = paperFigures(items, () => 0.707);
    expect(f.map((x) => x.blanks.map((b) => b.no))).toEqual([[1, 2, 3], [4], [5]]);
    expect(f[0].view.y).toBeLessThan(0.2);
    expect(f[0].view.y + f[0].view.h).toBeGreaterThan(0.33);
    expect(f[1].view.y + f[1].view.h).toBeLessThanOrEqual(1);
  });
  it("쪽 맨 위에 가까우면 제목까지 싣는다", () => {
    expect(paperFigures(items, () => 0.707)[2].view.y).toBeGreaterThan(0);
    const top = collectVeils({ pages: [blank("p", [veil("a", 0.1, 0.17)])], hidden: [], assets: {} }).items;
    expect(paperFigures(top, () => 0.707)[0].view.y).toBe(0);
  });
});

describe("섞기·지난 결과", () => {
  it("빠지거나 겹치지 않는다", () => {
    const src = Array.from({ length: 30 }, (_, i) => i);
    const out = shuffled(src);
    expect([...out].sort((a, b) => a - b)).toEqual(src);
  });
  it("모양이 다르면 없는 것으로", () => {
    expect(readRecord({ at: 1, total: 3, wrong: ["a", 2] })).toEqual({ at: 1, total: 3, wrong: ["a"] });
    expect(readRecord({ at: 1 })).toBeNull();
    expect(readRecord(undefined)).toBeNull();
  });
});

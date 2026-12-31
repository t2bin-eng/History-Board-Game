import { describe, expect, it } from "vitest";
import type { Stroke } from "../ink/types";
import { gatherMarks, hueOf, inOrder, isOut, labelOf, marksOf, movedOrder, parseBook, sameGroups, textUnder, type BookSource } from "./book";
import { RICH_HIGHLIGHTERS } from "./swatches";
import type { Page } from "./types";

const A = 210 / 297;
const H = 1000 / A;
/** 줄 하나: x0~x1(0~1000), y(0~1000/비율) */
const hl = (id: string, x0: number, x1: number, y: number, color = "#fff200", width = 20): Stroke => ({
  id,
  tool: "highlighter",
  color,
  width,
  points: [
    [(x0 + width / 2) / 1000, y / H, 0.5],
    [(x1 - width / 2) / 1000, y / H, 0.5],
  ],
});
const page = (id: string): Page => ({ id, kind: "blank", background: "plain", aspect: A }) as Page;
const src = (id: string, ink: Record<string, Stroke[]>, hidden: string[] = []): BookSource => ({ id, title: id, pages: Object.keys(ink).map(page), hidden, aspectOf: () => A, inkOf: (p) => ink[p] ?? [] });

describe("형광펜 색 갈래", () => {
  it("앱의 형광펜 색은 모두 여섯 갈래에 든다", () => {
    expect(RICH_HIGHLIGHTERS.slice(0, 6).map(hueOf)).toEqual(["yellow", "green", "blue", "red", "orange", "purple"]);
    for (const c of RICH_HIGHLIGHTERS) expect(hueOf(c)).not.toBeNull();
    expect(["#ff0000", "#ff6b6b", "#ffcf70", "#ccff00", "#ffe066"].map(hueOf)).toEqual(["red", "red", "orange", "yellow", "yellow"]);
  });
  it("색이 없는 것은 모으지 않는다", () => {
    for (const c of ["#808080", "#000000", "#ffffff", "이상한 값"]) expect(hueOf(c)).toBeNull();
  });
});

describe("칠한 자리", () => {
  it("같은 줄에서 나눠 칠한 것은 하나, 멀면 따로, 색이 다르면 따로", () => {
    const m = marksOf([hl("a", 100, 200, 300), hl("b", 220, 300, 302), hl("c", 500, 600, 300), hl("d", 300, 400, 300, "#3fd5ff")], A);
    expect(m.map((x) => x.ids)).toEqual([["a", "b"], ["d"], ["c"]]);
    expect(m[0].area.x).toBeCloseTo(0.096, 3);
    expect(m[0].area.x + m[0].area.w).toBeCloseTo(0.304, 3);
  });
  it("여러 줄로 이어 칠한 문장은 하나", () => {
    // 줄 사이가 넓어도 오른쪽 끝에서 다음 줄 처음으로 바로 이으면
    expect(marksOf([hl("a", 600, 900, 300), hl("b", 100, 900, 340), hl("c", 100, 300, 380)], A).map((x) => x.ids)).toEqual([["a", "b", "c"]]);
    // 다닥다닥한 줄
    expect(marksOf([hl("a", 100, 500, 300), hl("b", 120, 480, 330)], A)).toHaveLength(1);
    // 줄마다 낱말 하나씩은 따로
    expect(marksOf([hl("a", 200, 300, 300), hl("b", 220, 320, 345)], A)).toHaveLength(2);
  });
  it("위에서 아래, 같은 줄은 왼쪽부터 (칠한 순서와 상관없이)", () => {
    const m = marksOf([hl("low", 100, 200, 900), hl("right", 700, 800, 300), hl("left", 100, 200, 304)], A);
    expect(m.map((x) => x.key)).toEqual(["left", "right", "low"]);
  });
  it("펜 필기는 모으지 않는다", () => {
    expect(marksOf([{ ...hl("a", 100, 200, 300), tool: "pen" }], A)).toEqual([]);
  });
});

describe("여러 문서에서", () => {
  const list = gatherMarks([src("한국사", { p1: [hl("a", 100, 200, 300)], p2: [], p3: [hl("b", 100, 200, 300)] }, ["p2"]), src("한국사 사본", { q1: [hl("a", 100, 200, 300), hl("z", 100, 200, 900)] })]);
  it("쪽 번호를 달고, 복제한 문서의 같은 획은 한 번", () => {
    expect(list.map((i) => [i.docId, i.pageNo, i.key])).toEqual([
      ["한국사", 1, "a"],
      ["한국사", 2, "b"],
      ["한국사 사본", 1, "z"],
    ]);
  });
});

describe("순서", () => {
  const it4 = ["a", "b", "c", "d"].map((k) => ({ key: k, ids: [k, `${k}2`] }));
  const keys = (l: { key: string }[]) => l.map((i) => i.key).join("");
  it("옮긴 순서를 지키고 나중에 칠한 것은 앞 자리 뒤에", () => {
    expect(keys(inOrder(it4, undefined))).toBe("abcd");
    expect(keys(inOrder(it4, ["d", "b", "a"]))).toBe("dbca");
    expect(keys(inOrder(it4, ["d", "c", "b"]))).toBe("adcb");
    // 첫 획이 지워져도 남은 획으로 알아본다
    expect(keys(inOrder(it4, ["d2", "a", "b", "c"]))).toBe("dabc");
  });
  it("한 색만 보며 옮겨도 다른 색 사이의 자리는 그대로", () => {
    const shown = [it4[0], it4[2], it4[3]];
    expect(movedOrder(it4, shown, "d", "c").join("")).toBe("abdc");
    expect(movedOrder(it4, shown, "a", null).join("")).toBe("bcda");
    expect(movedOrder(it4, it4, "c", "a").join("")).toBe("cabd");
    expect(movedOrder(it4, [it4[1]], "b", null).join("")).toBe("acdb");
  });
  it("뺀 자리", () => {
    expect(isOut(it4[0], ["a2"])).toBe(true);
    expect(isOut(it4[1], ["a2"])).toBe(false);
  });
});

describe("중복", () => {
  it("띄어쓰기·부호를 빼고 같은 말, 거의 다 든 말도", () => {
    const items = ["1", "2", "3", "4", "5", "6"].map((key) => ({ key }));
    const text = new Map([
      ["1", "강화도 조약"],
      ["2", "척화비"],
      ["3", "‘강화도조약’"],
      ["4", "조약"],
      ["5", "강화도 조약(1876)"],
      ["6", ""],
    ]);
    expect(sameGroups(items, text).map((g) => g.map((i) => i.key))).toEqual([["1", "3"]]);
    text.set("5", "강화도 조약은");
    expect(sameGroups(items, text)[0].map((i) => i.key)).toEqual(["1", "3", "5"]);
  });
});

describe("덮은 글자", () => {
  it("칠한 데의 글자만, 여러 줄은 이어서", () => {
    const runs = [
      { text: "가나다라마바사아자차", x0: 100, x1: 300, y0: 290, y1: 310 },
      { text: "다음 줄", x0: 100, x1: 180, y0: 330, y1: 350 },
      { text: "먼 줄", x0: 100, x1: 180, y0: 500, y1: 520 },
    ];
    expect(textUnder([{ x0: 140, x1: 200, y0: 290, y1: 310 }], runs)).toBe("다라마");
    expect(
      textUnder(
        [
          { x0: 240, x1: 310, y0: 288, y1: 312 },
          { x0: 90, x1: 200, y0: 328, y1: 352 },
        ],
        runs,
      ),
    ).toBe("아자차 다음 줄");
  });
  it("영어는 낱말째로: 절반 넘게 칠했으면 온 낱말, 아니면 뺀다", () => {
    const run = [{ x0: 0, x1: 260, y0: 0, y1: 20, text: "granted extraterritorial" }];
    // 한 글자 약 10.6: granted 0~75, extraterritorial 80~260
    expect(textUnder([{ x0: 20, x1: 130, y0: 0, y1: 20 }], run)).toBe("granted");
    expect(textUnder([{ x0: 100, x1: 240, y0: 0, y1: 20 }], run)).toBe("extraterritorial");
  });
});

describe("저장값", () => {
  it("틀린 값은 버리고, 지운 것은 지웠음만", () => {
    expect(parseBook("b1", { name: "  1차   지필 ", docs: ["d1", 3, "d1", "d2"], labels: { yellow: " 개념 ", pink: "x", red: "" }, order: [], out: ["s"], updatedAt: 5 })).toEqual({
      id: "b1",
      name: "1차 지필",
      docs: ["d1", "d2"],
      out: ["s"],
      labels: { yellow: "개념" },
      createdAt: 0,
      updatedAt: 5,
    });
    expect(parseBook("b1", { name: "x", docs: ["d"], deleted: true, updatedAt: 9 })).toEqual({ id: "b1", name: "", docs: [], createdAt: 0, updatedAt: 9, deleted: true });
    expect(parseBook("b1", null)).toBeNull();
  });
  it("색 이름", () => {
    expect(labelOf(null, "green")).toBe("사료 및 사례");
    expect(labelOf({ labels: { green: "사료" } }, "green")).toBe("사료");
  });
});

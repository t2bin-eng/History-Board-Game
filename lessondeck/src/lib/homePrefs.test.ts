import { describe, expect, it } from "vitest";
import { recentDocs, withOpened, workedAt } from "./homePrefs";

// 홈 최근 작업 (v0.59, SPEC 5장 lessondeck.recentOpened)
describe("최근 작업 (v0.59)", () => {
  const docs = [
    { id: "a", updatedAt: 100 },
    { id: "b", updatedAt: 300 },
    { id: "c", updatedAt: 200 },
  ];

  it("고친 때와 이 기기에서 연 때 중 나중 순서", () => {
    expect(recentDocs(docs, {}).map((d) => d.id)).toEqual(["b", "c", "a"]);
    // a를 최근에 열었으면 맨 앞 (고치지 않고 수업만 해도)
    expect(recentDocs(docs, { a: 500 }).map((d) => d.id)).toEqual(["a", "b", "c"]);
    // 예전에 연 기록은 더 나중에 고친 것을 앞지르지 않는다
    expect(recentDocs(docs, { c: 50 }).map((d) => d.id)).toEqual(["b", "c", "a"]);
    expect(workedAt(docs[0], { a: 50 })).toBe(100);
  });

  it("n개까지, 원래 목록은 그대로", () => {
    expect(recentDocs(docs, {}, 2)).toHaveLength(2);
    expect(docs.map((d) => d.id)).toEqual(["a", "b", "c"]);
  });

  it("연 시각은 가장 최근 30개만 남긴다", () => {
    let opened: Record<string, number> = {};
    for (let i = 0; i < 40; i++) opened = withOpened(opened, `d${i}`, i);
    expect(Object.keys(opened)).toHaveLength(30);
    expect(opened.d39).toBe(39);
    expect(opened.d9).toBeUndefined();
    expect(withOpened(opened, "d10", 99).d10).toBe(99);
  });
});

import { describe, expect, it } from "vitest";
import { addTab, closeTab, MAX_TABS, parseTabs, pruneTabs } from "./docTabs";

describe("문서 탭 (v0.67)", () => {
  it("저장된 값은 문자열 id만, 겹치지 않게, 많아야 10개", () => {
    expect(parseTabs(["a", 3, "b", "a", "", null])).toEqual(["a", "b"]);
    expect(parseTabs({ a: 1 })).toEqual([]);
    expect(parseTabs(Array.from({ length: 14 }, (_, i) => `d${i}`))).toHaveLength(MAX_TABS);
  });

  it("문서를 열면 없을 때만 맨 오른쪽에, 넘치면 연 문서가 아닌 맨 왼쪽을 뺀다", () => {
    expect(addTab(["a", "b"], "c")).toEqual(["a", "b", "c"]);
    const same = ["a", "b"];
    expect(addTab(same, "a")).toBe(same);
    const full = Array.from({ length: MAX_TABS }, (_, i) => `d${i}`);
    const next = addTab(full, "new");
    expect(next).toHaveLength(MAX_TABS);
    expect(next[0]).toBe("d1");
    expect(next[MAX_TABS - 1]).toBe("new");
  });

  it("지금 문서의 탭을 닫으면 오른쪽(없으면 왼쪽) 탭으로, 마지막 탭이면 홈", () => {
    expect(closeTab(["a", "b", "c"], "b", "b")).toEqual({ tabs: ["a", "c"], next: "c" });
    expect(closeTab(["a", "b", "c"], "c", "c")).toEqual({ tabs: ["a", "b"], next: "b" });
    expect(closeTab(["a"], "a", "a")).toEqual({ tabs: [], next: null });
    // 다른 탭을 닫으면 지금 문서 그대로
    expect(closeTab(["a", "b", "c"], "a", "c")).toEqual({ tabs: ["b", "c"], next: "c" });
  });

  it("지운 문서·휴지통 문서의 탭은 뺀다 (그대로면 같은 배열)", () => {
    const t = ["a", "b", "c"];
    expect(pruneTabs(t, (id) => id !== "b")).toEqual(["a", "c"]);
    expect(pruneTabs(t, () => true)).toBe(t);
  });
});

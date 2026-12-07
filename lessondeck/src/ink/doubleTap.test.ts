import { describe, expect, it } from "vitest";
import { doubleTapVerdict, tapWhileWriting, DOUBLE_TAP_MS, WRITING_GAP_MS } from "./doubleTap";

const first = { x: 100, y: 100, t: 1000 };

describe("펜 두 번 톡 (v0.70.1)", () => {
  it("같은 자리를 빠르게 두 번 → 메뉴 (떨림 몇 px는 괜찮음)", () => {
    expect(doubleTapVerdict(first, 100, 100, 1150)).toBe("menu");
    expect(doubleTapVerdict(first, 103, 102, 1150)).toBe("menu");
    expect(doubleTapVerdict(first, 96, 97, 1150)).toBe("menu"); // 위로 조금
    expect(doubleTapVerdict(first, 106, 105, 1150)).toBe("menu"); // 아래로 4px 넘어도 옆으로 더 갔으면 떨림
  });

  it("콜론(:)·세미콜론(;)처럼 아래로 찍은 두 번째 점 → 메뉴 아님", () => {
    // 작게 쓴 콜론: 두 점 사이 1~3mm (5~16px)
    expect(doubleTapVerdict(first, 100, 105, 1150)).toBe("stacked");
    expect(doubleTapVerdict(first, 101, 110, 1150)).toBe("stacked");
    expect(doubleTapVerdict(first, 99, 16 + 100, 1150)).toBe("stacked");
    // 세미콜론의 짧은 쉼표: 조금 왼쪽 아래
    expect(doubleTapVerdict(first, 97, 107, 1150)).toBe("stacked");
  });

  it("0.70까지 메뉴가 되던 거리(8~18px)는 다른 자리", () => {
    expect(doubleTapVerdict(first, 112, 100, 1150)).toBe("far");
    expect(doubleTapVerdict(first, 90, 92, 1150)).toBe("far");
  });

  it("늦게 누르면 아님", () => {
    expect(doubleTapVerdict(first, 100, 100, 1000 + DOUBLE_TAP_MS + 1)).toBe("late");
  });

  it("그은 획을 뗀 직후의 톡은 쓰는 중", () => {
    expect(tapWhileWriting(null, 5000)).toBe(false);
    expect(tapWhileWriting(4800, 5000)).toBe(true);
    expect(tapWhileWriting(5000 - WRITING_GAP_MS, 5000)).toBe(true);
    expect(tapWhileWriting(5000 - WRITING_GAP_MS - 1, 5000)).toBe(false);
  });
});

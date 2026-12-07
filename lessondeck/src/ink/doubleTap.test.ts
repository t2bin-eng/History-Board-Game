import { describe, expect, it } from "vitest";
import { doubleTapVerdict, inkSize, sameSpotRadius, tapWhileWriting, DOUBLE_TAP_MS, SAME_SPOT_MAX_PX, SAME_SPOT_MIN_PX, WRITING_GAP_MS } from "./doubleTap";

const first = { x: 100, y: 100, t: 1000 };

describe("펜 두 번 톡 (v0.70.1)", () => {
  it("같은 자리를 빠르게 두 번 → 메뉴 (떨림 몇 px는 괜찮음)", () => {
    expect(doubleTapVerdict(first, 100, 100, 1150)).toBe("menu");
    expect(doubleTapVerdict(first, 103, 102, 1150)).toBe("menu");
    expect(doubleTapVerdict(first, 96, 97, 1150)).toBe("menu"); // 위로 조금
    expect(doubleTapVerdict(first, 104, 103, 1150)).toBe("menu"); // 옆으로 더 갔으면 떨림
  });

  it("콜론(:)·세미콜론(;)처럼 아래로 찍은 두 번째 점 → 메뉴 아님", () => {
    // 작게 쓴 콜론: 두 점 사이 1~3mm (5~16px)
    expect(doubleTapVerdict(first, 100, 105, 1150)).toBe("stacked");
    expect(doubleTapVerdict(first, 101, 110, 1150)).toBe("stacked");
    expect(doubleTapVerdict(first, 99, 16 + 100, 1150)).toBe("stacked");
    // 세미콜론의 짧은 쉼표: 조금 왼쪽 아래
    expect(doubleTapVerdict(first, 97, 107, 1150)).toBe("stacked");
  });

  it("아래 점부터 찍은 콜론도 위아래로 찍은 점 (v0.71.1)", () => {
    expect(doubleTapVerdict(first, 100, 95, 1150)).toBe("stacked");
    expect(doubleTapVerdict(first, 102, 93, 1150)).toBe("stacked");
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

describe("같은 자리 = 글씨 크기·점 크기 (v0.71.1)", () => {
  it("글씨 크기는 최근 획 크기의 가운데 값", () => {
    expect(inkSize([])).toBeNull();
    expect(inkSize([10, 40, 12])).toBe(12);
    expect(inkSize([10, 20, 30, 200])).toBe(25);
  });

  it("작게 쓰면 좁게, 크게 쓰면 넓게 (한도 안)", () => {
    expect(sameSpotRadius(10, 2)).toBe(SAME_SPOT_MIN_PX);
    expect(sameSpotRadius(15, 2)).toBeCloseTo(4.5);
    expect(sameSpotRadius(60, 2)).toBe(SAME_SPOT_MAX_PX);
    // 굵은 펜을 크게 확대하면 점 안이 같은 자리
    expect(sameSpotRadius(12, 12)).toBe(6);
  });

  it("확대해 좁은 칸에 작게 쓴 콜론(4px 옆·4px 아래)은 점, 크게 쓰던 중이면 같은 자리", () => {
    // 0.71까지: 8px 안이고 아래로 4px를 넘지 않아 메뉴였다
    const small = sameSpotRadius(inkSize([14, 16, 12, 18, 15]), 3);
    expect(doubleTapVerdict(first, 96, 104, 1150, small)).toBe("far");
    expect(doubleTapVerdict(first, 104, 103, 1150, small)).toBe("far");
    // 같은 자리 두 번 톡은 작게 쓰던 중에도 메뉴
    expect(doubleTapVerdict(first, 102, 101, 1150, small)).toBe("menu");
    expect(doubleTapVerdict(first, 101, 97, 1150, small)).toBe("menu");
    const big = sameSpotRadius(inkSize([40, 55, 48]), 3);
    expect(doubleTapVerdict(first, 104, 103, 1150, big)).toBe("menu");
  });
});

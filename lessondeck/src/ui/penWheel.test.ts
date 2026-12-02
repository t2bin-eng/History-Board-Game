import { describe, expect, it } from "vitest";
import { clampCenter, wheelAngles } from "./PenWheel";

describe("펜 원형 메뉴 (v0.67)", () => {
  it("단추는 고르게, 첫 둘이 위 가운데를 사이에 둔다 (굵기 왼쪽 위 · 필압 오른쪽 위)", () => {
    const a = wheelAngles(7);
    expect(a).toHaveLength(7);
    expect(a[0]).toBeCloseTo(-90 - 360 / 14);
    expect(a[1]).toBeCloseTo(-90 + 360 / 14);
    expect(a[4]).toBeCloseTo(90);
    // 형광펜은 다섯
    expect(wheelAngles(5)[0]).toBeCloseTo(-126);
  });

  it("가운데 자리는 링이 화면 밖으로 잘리지 않게 안으로", () => {
    expect(clampCenter(500, 400, 1100, 900)).toEqual({ x: 500, y: 400 });
    const edge = clampCenter(10, 890, 1100, 900);
    expect(edge.x).toBe(178);
    expect(edge.y).toBe(900 - 178);
    // 화면이 링보다 작으면 가운데
    expect(clampCenter(10, 10, 300, 300)).toEqual({ x: 150, y: 150 });
  });
});

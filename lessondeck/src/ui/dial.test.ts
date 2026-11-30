import { describe, expect, it } from "vitest";
import { dialPos, dialValue } from "./Dial";

describe("돌리는 다이얼 (v0.56)", () => {
  it("자리 ↔ 값: 양 끝, 한 칸 반올림, 범위 안", () => {
    expect(dialValue(0, 8, 120, 1, "log")).toBe(8);
    expect(dialValue(1, 8, 120, 1, "log")).toBe(120);
    expect(dialValue(-0.2, 0.5, 12, 0.1, "log")).toBe(0.5);
    expect(dialValue(1.3, 0.5, 12, 0.1, "log")).toBe(12);
    expect(dialValue(0.5, 0, 10, 1)).toBe(5);
    // 0.1 단위는 소수 한 자리로 떨어진다 (3.2000000000000006 같은 값이 남지 않게)
    const v = dialValue(dialPos(3.2, 0.5, 12, "log"), 0.5, 12, 0.1, "log");
    expect(v).toBe(3.2);
  });

  it("log 눈금은 작은 값일수록 섬세하다: 글자 크기 8~24가 반 바퀴 가까이", () => {
    const at24 = dialPos(24, 8, 120, "log");
    expect(at24).toBeGreaterThan(0.38);
    expect(at24).toBeLessThan(0.45);
    expect(dialPos(24, 8, 120, "linear")).toBeLessThan(0.15);
  });
});

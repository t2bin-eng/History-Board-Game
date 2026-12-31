import { describe, expect, it } from "vitest";
import { typedNumber } from "./NumberInput";

describe("숫자로 바로 넣기 (v1.9)", () => {
  it("쓴 숫자 그대로, 소수는 반올림", () => {
    expect(typedNumber("36", 8, 300)).toBe(36);
    expect(typedNumber(" 27.6 ", 8, 300)).toBe(28);
  });
  it("넘치거나 모자라면 끝값", () => {
    expect(typedNumber("999", 8, 300)).toBe(300);
    expect(typedNumber("3", 8, 300)).toBe(8);
    expect(typedNumber("0", 8, 300)).toBe(8);
  });
  it("전각 숫자와 단위도 읽고, 숫자가 없으면 null", () => {
    expect(typedNumber("３６", 8, 300)).toBe(36);
    expect(typedNumber("48pt", 8, 300)).toBe(48);
    expect(typedNumber("", 8, 300)).toBeNull();
    expect(typedNumber("크게", 8, 300)).toBeNull();
  });
});

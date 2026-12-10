import { describe, expect, it } from "vitest";
import { COLOR_MODES, parseColorMode, shownMode } from "./theme";

// 화면 밝기 (v0.76, SPEC 5장 lessondeck.colorMode)
describe("화면 밝기 (v0.76)", () => {
  it("저장된 값 읽기: 모르는 값이면 기기 설정 따라", () => {
    expect(parseColorMode("light")).toBe("light");
    expect(parseColorMode("dark")).toBe("dark");
    expect(parseColorMode("system")).toBe("system");
    expect(parseColorMode(null)).toBe("system");
    expect(parseColorMode("DARK")).toBe("system");
    expect(parseColorMode(1)).toBe("system");
  });

  it("기기 설정 따라는 기기 값으로, 밝게·어둡게는 기기와 상관없이", () => {
    expect(shownMode("system", true)).toBe("dark");
    expect(shownMode("system", false)).toBe("light");
    expect(shownMode("light", true)).toBe("light");
    expect(shownMode("dark", false)).toBe("dark");
  });

  it("고르기 목록: 기기 설정 따라가 먼저(기본)", () => {
    expect(COLOR_MODES.map((m) => m.id)).toEqual(["system", "light", "dark"]);
  });
});

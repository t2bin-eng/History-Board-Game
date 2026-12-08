import { describe, expect, it } from "vitest";
import { palmWatchOf, worstWatch, PALM_SUSPECT_CSS, PALM_WATCH_MAX_MS, PALM_WATCH_MS } from "./palmWatch";

describe("손바닥 지켜보기 (v0.71.2)", () => {
  it("막 닿은 손은 잠깐 화면을 움직이지 않는다", () => {
    expect(palmWatchOf(0, 20)).toBe("young");
    expect(palmWatchOf(PALM_WATCH_MS - 1, 30)).toBe("young");
    expect(palmWatchOf(PALM_WATCH_MS, 30)).toBe("go");
  });

  it("손가락치고 큰 접촉은 더 지켜본다 (커지는 손바닥), 한도가 지나면 손가락", () => {
    expect(palmWatchOf(50, PALM_SUSPECT_CSS)).toBe("suspect");
    expect(palmWatchOf(200, 56)).toBe("suspect");
    expect(palmWatchOf(PALM_WATCH_MAX_MS, 56)).toBe("go");
  });

  it("여러 손가락은 하나라도 지켜보는 중이면 지켜본다", () => {
    expect(worstWatch([])).toBe("go");
    expect(worstWatch(["go", "young"])).toBe("young");
    expect(worstWatch(["young", "suspect", "go"])).toBe("suspect");
  });
});

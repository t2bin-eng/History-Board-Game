import { describe, expect, it } from "vitest";
import { grew, liftFollows, spreading, palmWatchOf, worstWatch, PALM_GROW_HOLD_MS, PALM_GROW_STEP_CSS, PALM_SUSPECT_CSS, PALM_WATCH_MAX_MS, PALM_WATCH_MS } from "./palmWatch";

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

describe("손바닥이 넓어지는 동안은 움직임이 아님 (v0.71.3)", () => {
  it("커진 뒤 잠깐은 커지는 중 — 오래 닿아 있던 손도", () => {
    expect(palmWatchOf(2000, 40, 0)).toBe("growing");
    expect(palmWatchOf(2000, 40, PALM_GROW_HOLD_MS - 1)).toBe("growing");
    expect(palmWatchOf(2000, 40, PALM_GROW_HOLD_MS)).toBe("go");
    expect(palmWatchOf(50, 56, 10)).toBe("growing");
  });

  it("커짐: 기준보다 4px 넘게 (재는 값의 떨림은 아님)", () => {
    expect(grew(30, 33)).toBe(false);
    expect(grew(30, 30 + PALM_GROW_STEP_CSS)).toBe(true);
    expect(grew(0, 40)).toBe(false);
  });

  it("뗄 때 따라가는 것은 막 닿은 튕기기뿐", () => {
    expect(liftFollows("go")).toBe(true);
    expect(liftFollows("young")).toBe(true);
    expect(liftFollows("suspect")).toBe(false);
    expect(liftFollows("growing")).toBe(false);
    expect(worstWatch(["suspect", "growing", "young"])).toBe("growing");
  });

  it("넓어짐 = 커진 만큼 안에서 옮겨짐, 끄는 손가락은 아님", () => {
    // 아래가 닿아 있다가 위 부분이 닿음: 26px 커지며 22px 위로 튐
    expect(spreading(22, 26)).toBe(true);
    expect(spreading(6, 7)).toBe(true);
    // 끌던 손가락이 4px 눌려 커지는 동안 24px 움직임
    expect(spreading(24, 4)).toBe(false);
  });
});

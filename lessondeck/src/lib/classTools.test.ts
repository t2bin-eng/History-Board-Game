import { describe, expect, it } from "vitest";
import { addTime, clockText, DEFAULT_PREFS, draw, elapsed, isDone, newClock, parsePrefs, parseSkip, pause, pool, randomBelow, remaining, start } from "./classTools";

describe("수업 도구 (v0.79)", () => {
  it("타이머: 시작 → 멈춤 → 이어서, 멈춘 동안은 흐르지 않는다", () => {
    let c = start(newClock(300_000), 1000);
    expect(remaining(c, 61_000)).toBe(240_000);
    c = pause(c, 61_000);
    expect(remaining(c, 999_000)).toBe(240_000);
    c = start(c, 1_000_000);
    expect(remaining(c, 1_010_000)).toBe(230_000);
    expect(isDone(c, 1_239_999)).toBe(false);
    expect(isDone(c, 1_240_000)).toBe(true);
    expect(remaining(c, 2_000_000)).toBe(0);
  });

  it("1분 더하기: 흐르는 중에는 남은 시간에, 끝난 뒤에는 새 1분 · 끝난 시계는 다시 시작되지 않는다", () => {
    const c = start(newClock(60_000), 0);
    expect(remaining(addTime(c, 60_000, 30_000), 30_000)).toBe(90_000);
    const done = pause(c, 60_000);
    expect(start(done, 70_000)).toBe(done);
    expect(addTime(done, 60_000, 70_000)).toEqual({ startedAt: null, spent: 0, total: 60_000 });
  });

  it("초시계는 끝이 없다 · 시계가 뒤로 가도 음수가 되지 않는다", () => {
    const c = start(newClock(null), 5000);
    expect(isDone(c, 9e9)).toBe(false);
    expect(elapsed(c, 1000)).toBe(0);
  });

  it("시간 글자: 남은 시간은 올림, 흐른 시간은 내림", () => {
    expect(clockText(300_000, false)).toBe("5:00");
    expect(clockText(299_100, false)).toBe("5:00");
    expect(clockText(100, false)).toBe("0:01");
    expect(clockText(0, false)).toBe("0:00");
    expect(clockText(61_900, true)).toBe("1:01");
    expect(clockText(3_723_000, true)).toBe("1:02:03");
  });

  it("번호 뽑기: 뺄 번호·이미 뽑은 번호는 나오지 않고, 모두 한 번씩 나온다", () => {
    const p = { ...DEFAULT_PREFS, max: 12, count: 5, skip: [3, 7] };
    const drawn: number[] = [];
    for (let i = 0; i < 3; i++) drawn.push(...draw(p, drawn));
    expect([...drawn].sort((a, b) => a - b)).toEqual([1, 2, 4, 5, 6, 8, 9, 10, 11, 12]);
    expect(draw(p, drawn)).toEqual([]);
    expect(pool({ ...p, again: true }, drawn)).toHaveLength(10);
    expect(new Set(draw({ ...p, again: true }, drawn)).size).toBe(5);
  });

  it("고르게 뽑는다: 나머지로 치우치는 값은 버리고 다시", () => {
    const seq = [2 ** 32 - 1, 7];
    expect(randomBelow(30, () => seq.shift()!)).toBe(7);
    const hits = new Array(30).fill(0);
    for (let i = 0; i < 9000; i++) hits[randomBelow(30)]++;
    expect(Math.min(...hits)).toBeGreaterThan(200);
    expect(Math.max(...hits)).toBeLessThan(400);
  });

  it("설정: 틀린 값만 처음 값으로, 뺄 번호 글자 읽기", () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("{깨짐")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('{"tab":"picker","minutes":-3,"max":25,"count":99,"skip":[7,7,30,"x",2],"again":1}')).toEqual({ tab: "picker", minutes: 5, max: 25, count: 1, skip: [2, 7], again: false });
    expect(parseSkip("7번, 13 7 / 40", 30)).toEqual([7, 13]);
  });
});

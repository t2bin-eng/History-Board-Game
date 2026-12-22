import { describe, expect, it } from "vitest";
import { STILL_TOUCH, STILL_WRITE, stillWatch, type StillRule } from "./stillPress";

const run = (pts: [number, number][], rule: StillRule) => {
  const w = stillWatch(pts[0][0], pts[0][1], rule);
  return pts.slice(1).every(([x, y]) => w(x, y));
};

describe("stillWatch", () => {
  it("가만히 댄 펜의 떨림(±1px)과 천천히 밀린 2px은 가만히 누른 것", () => {
    const tremor = Array.from({ length: 260 }, (_, i): [number, number] => [100 + 0.7 * Math.sin(i * 0.9), 100 + 0.7 * Math.cos(i * 1.3)]);
    expect(run(tremor, STILL_WRITE)).toBe(true);
    const drift = Array.from({ length: 200 }, (_, i): [number, number] => [100 + i * 0.01 + 0.3 * Math.sin(i), 100 + 0.3 * Math.cos(i * 1.7)]);
    expect(run(drift, STILL_WRITE)).toBe(true);
  });

  it("작은 글씨는 가만히 누른 것이 아니다: 작은 ㅇ(지름 5~7px), 5px 안의 ㄹ, 5px 획", () => {
    const circle = (r: number) => Array.from({ length: 40 }, (_, i): [number, number] => [100 + r * Math.cos((i / 40) * 2 * Math.PI), 100 + r * Math.sin((i / 40) * 2 * Math.PI)]);
    expect(run(circle(3.5), STILL_WRITE)).toBe(false);
    expect(run(circle(2.5), STILL_WRITE)).toBe(false);
    expect(run([[0, 0], [2, 0], [4, 0], [4, 2], [2, 2], [0, 2], [0, 4], [2, 4], [4, 4]], STILL_WRITE)).toBe(false);
    expect(run([[0, 0], [0, 2], [0, 3.5], [0, 5]], STILL_WRITE)).toBe(false);
  });

  it("0.76까지의 기준(10px 안)이면 작은 글씨도 가만히 누른 것으로 보였다", () => {
    const circle = Array.from({ length: 40 }, (_, i): [number, number] => [100 + 3.5 * Math.cos((i / 40) * 2 * Math.PI), 100 + 3.5 * Math.sin((i / 40) * 2 * Math.PI)]);
    expect(run(circle, STILL_TOUCH)).toBe(true);
  });

  it("쓰지 않는 손가락은 예전처럼 10px 안까지, 한 번 벗어나면 돌아와도 아니다", () => {
    expect(run([[0, 0], [6, 0], [9, 2], [3, 1]], STILL_TOUCH)).toBe(true);
    const w = stillWatch(0, 0, STILL_TOUCH);
    expect(w(11, 0)).toBe(false);
    expect(w(0, 0)).toBe(false);
  });
});

// 휘갈겨 쓴 작은 글씨 (v0.79, SPEC 5장 "작은 글씨는 더 약하게"): 7~14px 글자가 쓴 모양·크기 그대로인지
import { describe, expect, it } from "vitest";
import { stillWatch } from "../lib/stillPress";
import { bounceRelation, type PenLift } from "./bounce";
import { boxOf, CURSIVE, glyphPath, keepAll, overlap, PAGE, penSamples, setSeed } from "./cursive.testutil";
import { writingSmall } from "./doubleTap";
import { inkCurve } from "./evenStroke";
import { strokeOutline } from "./geometry";
import { settlePoints } from "./liveInk";
import { smallTol, stabilizeOf, strokeSigmaUnits, type StabilizeLevel } from "./smoothing";
import type { InkPoint, Stroke } from "./types";

const W = 2;
/** 글자 하나를 앱처럼 써서 [칠해진 모양이 쓴 길과 겹친 비율, 쓴 크기에 견준 점의 크기] */
function write(name: string, size: number, v: number, level: StabilizeLevel, fixed: boolean, small: boolean): [number, number] {
  const path = glyphPath(CURSIVE[name], size);
  setSeed(size * 31 + name.charCodeAt(0));
  const samples = penSamples(path, v, 0.1, 0.12).map((s) => ({ ...s, p: 0.5 }));
  const tol = stabilizeOf(level).tol;
  const points = keepAll(samples, level, small ? smallTol(tol) : tol);
  const radius = stabilizeOf(level).radius;
  const st: Stroke = { id: "a", tool: "pen", color: "#000", width: W, points, smooth: 2, smoothSigma: strokeSigmaUnits(level, PAGE.width), ...(radius !== 2 ? { smoothR: radius } : {}), ...(fixed ? { fixedWidth: true as const } : {}) };
  st.points = settlePoints(st, PAGE, 1, 1, small);
  const kept = boxOf(st.points.map((q) => [q[0] * PAGE.width, q[1] * PAGE.height]));
  return [overlap(path, strokeOutline(st, PAGE), W), Math.max(...kept) / Math.max(...boxOf(path))];
}
const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;

describe("휘갈겨 쓴 작은 글씨 (v0.79)", () => {
  it("작은 글씨를 쓰는 중이면 거르기·자르기가 약해져 쓴 모양에 더 가깝다", () => {
    for (const level of [2, 3, 4] as StabilizeLevel[])
      for (const fixed of [true, false]) {
        const run = (small: boolean) => Object.keys(CURSIVE).flatMap((n) => [7, 10, 14].map((s) => write(n, s, 0.3, level, fixed, small)));
        const now = run(true);
        const before = run(false);
        expect(mean(now.map((x) => x[0])), `세기 ${level}`).toBeGreaterThan(mean(before.map((x) => x[0])));
        expect(mean(now.map((x) => x[0])), `세기 ${level}`).toBeGreaterThan(0.83);
        expect(mean(now.map((x) => x[1])), `세기 ${level}`).toBeGreaterThan(0.95);
      }
  });

  it("쓰는 중인지: 최근 획 둘 이상, 가운데 크기가 작은 획 기준 안", () => {
    expect(writingSmall([], 28)).toBe(false);
    expect(writingSmall([12], 28)).toBe(false);
    expect(writingSmall([12, 9, 60], 28)).toBe(true);
    expect(writingSmall([40, 55, 12], 28)).toBe(false);
  });

  it("ㅎ·ㅊ의 윗점·ㅐ의 가운데 획을 튄 점으로 버리지 않는다 — 40·30ms 안에 다시 닿은 것만", () => {
    const dot: PenLift = { id: "a", raw: [], t: 1000, end: [100, 100], vel: [0.1, 0], len: 2, style: "pen" };
    expect(bounceRelation(dot, 1090, [98, 102], "pen", 2)).toBe("dropDot");
    expect(bounceRelation(dot, 1090, [98, 102], "pen", 2, undefined, true)).toBeNull();
    expect(bounceRelation(dot, 1030, [101, 101], "pen", 2, undefined, true)).toBe("dropDot");
    // 8px ㅐ의 가운데 획(3.2px) 뒤 45ms에 오른쪽 세로획 — 0.78은 버려서 ㅣㅣ가 됐다
    const bar: PenLift = { ...dot, len: 3.2, vel: [0.35, 0] };
    expect(bounceRelation(bar, 1045, [100.2, 96.2], "pen", 2)).toBe("dropDot");
    expect(bounceRelation(bar, 1045, [100.2, 96.2], "pen", 2, undefined, true)).toBeNull();
    expect(bounceRelation(bar, 1025, [100.2, 96.2], "pen", 2, undefined, true)).toBe("dropDot");
  });

  it("5px 안에서 이어 쓰면 멈춘 것이 아니다, 가만히 든 펜의 떨림은 멈춘 것", () => {
    const hold = () => stillWatch(100, 100, { radius: Infinity, travel: 7.5, step: 2.5 });
    // 쓴 자리에서 시작해 지름 5px 안을 돈다
    const write = stillWatch(102.4, 100, { radius: Infinity, travel: 7.5, step: 2.5 });
    let still = true;
    for (let i = 0; i < 40; i++) still = write(100 + 2.4 * Math.cos(i * 0.6), 100 + 2.4 * Math.sin(i * 0.6));
    expect(still).toBe(false);
    const rest = hold();
    for (let i = 0; i < 90; i++) still = rest(100 + Math.cos(i * 1.7), 100 + Math.sin(i * 2.3));
    expect(still).toBe(true);
  });

  it("inkCurve: 원래 점·필압은 그대로 지나고, 사이 점의 필압은 앞뒤 사이", () => {
    const pts: InkPoint[] = [[0, 0, 0.2], [2, 0, 0.4], [3, 1.6, 0.6], [2, 3, 0.8], [0, 3, 0.5]];
    const out = inkCurve(pts, 1);
    expect(out.length).toBeGreaterThan(pts.length);
    for (const p of pts) expect(out).toContainEqual(p);
    expect(out.every((q) => q[2] >= 0.2 && q[2] <= 0.8 && Number.isFinite(q[0] + q[1]))).toBe(true);
    // 곧은 줄은 점을 늘리지 않는다
    const line: InkPoint[] = [[0, 0, 0.5], [3, 0, 0.5], [6, 0, 0.5]];
    expect(inkCurve(line, 1)).toHaveLength(3);
  });
});

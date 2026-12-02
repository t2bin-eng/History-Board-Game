// 원호 맞추기 (v0.67.2, SPEC 6장 "곡선 다듬기 — 원호"): 손으로 그린 C · ( 는 원·세워진 타원의 일부로, S자·꺾인 획·곧은 선·닫힌 원은 아님
import { describe, expect, it } from "vitest";
import { fitArc, fitCircle } from "./curveFit";
import { handPath, type Pt } from "./handDrawn.testutil";
import { holdResult } from "./holdShape";

const page = { width: 1000, height: 1414 };
const arc = (from: number, to: number, sy = 1) => (t: number): Pt => {
  const a = ((from + (to - from) * t) * Math.PI) / 180;
  return [Math.cos(a), Math.sin(a) * sy];
};
const draw = (f: (t: number) => Pt, size: number, seed: number, jitter = 0.8, wobble = 0.025) => handPath(f, { size, tilt: 0, jitter, wobble, seed, step: 1.5 });
/** 결과 점이 원 하나 위에 있는지 (원호), 또는 타원이면 null 아님만 */
const onCircle = (pts: Pt[]) => {
  const c = fitCircle(pts)!;
  return Math.max(...pts.map((p) => Math.abs(Math.hypot(p[0] - c.c[0], p[1] - c.c[1]) - c.r))) / c.r;
};

describe("원호 맞추기", () => {
  it("손으로 그린 C (크기 30·45·80px, 떨림·출렁임)는 원호로 — 원 하나 위의 점, 두 끝은 쓴 끝 가까이", () => {
    let hit = 0;
    let total = 0;
    for (const size of [30, 45, 80])
      for (let seed = 1; seed <= 10; seed++) {
        total++;
        const px = draw(arc(45, 315), size, seed);
        const out = fitArc(px);
        if (!out) continue;
        hit++;
        expect(onCircle(out)).toBeLessThan(0.01);
        const end = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
        expect(end(out[0], px[0])).toBeLessThan(0.2 * size);
        expect(end(out[out.length - 1], px[px.length - 1])).toBeLessThan(0.2 * size);
      }
    expect(hit).toBeGreaterThanOrEqual(total - 2);
  });

  it("위아래로 긴 C (1.35배)는 세워진 타원의 일부로", () => {
    let hit = 0;
    for (let seed = 1; seed <= 10; seed++) if (fitArc(draw(arc(50, 310, 1.35), 60, seed))) hit++;
    expect(hit).toBeGreaterThanOrEqual(8);
  });

  it("( · ) 처럼 조금 돈 호, 살짝 꺾인 ( 도", () => {
    let hit = 0;
    for (let seed = 1; seed <= 10; seed++) {
      if (fitArc(draw(arc(130, 230), 60, seed))) hit++;
      // 가운데서 20° 꺾인 ( : 위 반은 반지름 1, 아래 반은 조금 다른 방향
      const kinked = (t: number): Pt => (t < 0.5 ? arc(130, 180)(t * 2) : (([x, y]) => [x + 0.04, y] as Pt)(arc(185, 230)((t - 0.5) * 2)));
      if (fitArc(draw(kinked, 60, seed))) hit++;
    }
    expect(hit).toBeGreaterThanOrEqual(17);
  });

  it("S자·물결·직각(ㄱ)·곧은 선·닫힌 원은 원호가 아니다", () => {
    for (let seed = 1; seed <= 8; seed++) {
      expect(fitArc(draw((t) => [t, 0.25 * Math.sin(2 * Math.PI * t)], 60, seed))).toBeNull();
      expect(fitArc(draw((t) => [t, 0.1 * Math.sin(6 * Math.PI * t)], 80, seed))).toBeNull();
      expect(fitArc(draw((t) => (t < 0.5 ? [t * 2, 0] : [1, (t - 0.5) * 2]), 40, seed, 0.6, 0.01))).toBeNull();
      expect(fitArc(draw((t) => [t, 0.02 * t], 60, seed))).toBeNull();
      expect(fitArc(draw(arc(0, 360), 50, seed))).toBeNull();
    }
  });

  it("멈춤·자동 도형 보정(holdResult)에서 C는 다듬은 곡선(원호)", () => {
    let hit = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const r = holdResult(draw(arc(45, 315), 45, seed), page, 2.5, false);
      if (r?.type === "smooth" && onCircle(r.pts) < 0.01) hit++;
    }
    expect(hit).toBeGreaterThanOrEqual(8);
  });
});

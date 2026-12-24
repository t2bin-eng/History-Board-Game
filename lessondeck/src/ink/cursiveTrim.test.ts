// 흘려 쓴 글씨를 줄이지 않는다 (v0.78, SPEC 5장 같은 이름): 필기 보정을 꺼도 펜을 뗄 때 도는 시작·끝 자르기가
// 모음 윗부분·자음 삐침을 잘라 내던 것을 잰다. 앱과 같은 길(떨림 거르기 → 뗄 때 자르기)로, 다듬기 보통·강하게.
import { describe, expect, it } from "vitest";
import { boxOf, CURSIVE, glyphPath, keepAll, lineDist, PAGE, penSamples, setSeed, type P } from "./cursive.testutil";
import { settlePoints } from "./liveInk";
import { SMOOTH_V2, trimHooks, trimSlips, type TrimLevel } from "./smoothing";
import type { InkPoint, Stroke } from "./types";

const WIDTH = 2;
const px = (l: InkPoint[]): P[] => l.map((q) => [q[0] * PAGE.width, q[1] * PAGE.height]);
const stroke = (points: InkPoint[], width = WIDTH): Stroke => ({ id: "a", tool: "pen", color: "#000", width, points, smooth: SMOOTH_V2, fixedWidth: true });

/** 0.77까지의 자르기 */
function legacy(points: InkPoint[], strong: boolean): InkPoint[] {
  const scr = (q: InkPoint): P => [q[0] * PAGE.width, q[1] * PAGE.height];
  return trimSlips(trimHooks(points, scr, strong), scr, WIDTH, strong);
}

/** 쓴 줄 가운데 남은 선에서 굵기 반 + 0.4px 넘게 떨어진(= 사라진) 길이 */
function lostLen(raw: P[], left: P[]): number {
  let L = 0;
  for (let i = 1; i < raw.length; i++) {
    const m: P = [(raw[i][0] + raw[i - 1][0]) / 2, (raw[i][1] + raw[i - 1][1]) / 2];
    if (lineDist(m, left) > WIDTH / 2 + 0.4) L += Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]);
  }
  return L;
}

const SIZES = [14, 22, 34];
const TRIALS = 24;
function measure(name: string, settle: (p: InkPoint[]) => InkPoint[]) {
  let lost = 0;
  let height = 1;
  for (const size of SIZES) {
    for (let k = 0; k < TRIALS; k++) {
      setSeed(1000 + k * 77 + size);
      const pts = keepAll(penSamples(glyphPath(CURSIVE[name], size), 0.25 + (k % 8) * 0.12), 2);
      const out = settle(pts);
      lost += lostLen(px(pts), px(out)) / (SIZES.length * TRIALS);
      height = Math.min(height, boxOf(px(out))[1] / boxOf(px(pts))[1]);
    }
  }
  return { lost, height };
}

describe("흘려 쓴 글씨는 줄이지 않는다 (v0.78)", () => {
  it("자음(ㅎ·ㄹ·ㅈ·ㅊ·ㅂ)·이어 쓴 모음(ㅐ·ㅔ·ㅏ)은 보통·강하게 모두 거의 쓴 그대로 — 0.77은 잘랐다", () => {
    let old = 0;
    for (const name of ["ㅎ", "ㄹ", "ㄹ(ㄴ자)", "ㅈ", "ㅊ", "ㅂ", "ㅐ", "ㅔ", "ㅏ"]) {
      for (const trim of [1, 2] as TrimLevel[]) {
        const now = measure(name, (p) => settlePoints(stroke(p), PAGE, 1, trim));
        expect(now.lost, `${name} ${trim}`).toBeLessThan(0.1);
        expect(now.height, `${name} ${trim}`).toBeGreaterThan(0.93);
      }
      old = Math.max(old, measure(name, (p) => legacy(p, true)).lost);
    }
    expect(old).toBeGreaterThan(1.5);
  });

  it("ㅣ의 높이는 비스듬한 시작·날린 끝이 있어도 그대로 — 0.77은 윗부분이 최대 15% 넘게 사라졌다", () => {
    let old = 1;
    for (const name of ["ㅣ(왼깃)", "ㅣ(오른깃)", "ㅣ(휨)", "ㅣ(날림)"]) {
      for (const trim of [1, 2] as TrimLevel[]) expect(measure(name, (p) => settlePoints(stroke(p), PAGE, 1, trim)).height, `${name} ${trim}`).toBeGreaterThan(0.97);
      old = Math.min(old, measure(name, (p) => legacy(p, false)).height);
    }
    expect(old).toBeLessThan(0.85);
  });

  it("굵기에 묻히는 미끄러짐은 여전히 없애되 줄기는 그만큼 늘인다", () => {
    // 오른쪽 위 1.6px에서 닿아 미끄러진 ㅣ (줄기 x = 100, y 101.2 ~ 131)
    const at = (x: number, y: number): InkPoint => [x / PAGE.width, y / PAGE.height, 0.6];
    const pts = [at(101.8, 100), at(100.8, 100.7), ...Array.from({ length: 11 }, (_, i) => at(100, 101.2 + i * 3))];
    const out = settlePoints(stroke(pts), PAGE, 1);
    expect(out).not.toBe(pts);
    for (const [x] of px(out)) expect(Math.abs(x - 100)).toBeLessThan(0.01);
    expect(px(out)[0][1]).toBeCloseTo(100, 1);
    expect(out[out.length - 1]).toBe(pts[pts.length - 1]);
    // 다듬기 끄기는 쓴 그대로
    expect(settlePoints(stroke(pts), PAGE, 1, 0)).toBe(pts);
  });
});

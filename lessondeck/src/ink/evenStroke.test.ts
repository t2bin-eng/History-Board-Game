import { describe, expect, it } from "vitest";
import { CURSIVE, glyphPath, inside, keepAll, lineDist, PAGE, penSamples, setSeed, type P } from "./cursive.testutil";
import { curveThrough, evenOutline, polygonPath } from "./evenStroke";
import { strokeOutline, strokeToSvgPath } from "./geometry";
import { SMOOTH_V2, strokeSigmaUnits } from "./smoothing";
import type { Stroke } from "./types";

/** 띠가 가운데 선에서 r까지만, 빠짐없이 칠해지는지: 칠해지지 않은 안쪽·칠해진 바깥쪽 표본의 비율 */
function check(line: P[], poly: P[], r: number) {
  let holes = 0;
  let spill = 0;
  let n = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1];
    const [bx, by] = line[i];
    const l = Math.hypot(bx - ax, by - ay);
    if (l < 0.05) continue;
    const nx = -(by - ay) / l;
    const ny = (bx - ax) / l;
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    for (const f of [-0.95, -0.5, 0, 0.5, 0.95]) {
      n++;
      if (!inside(mx + nx * r * f, my + ny * r * f, poly)) holes++;
    }
    for (const f of [-1.08, 1.08]) {
      const q: P = [mx + nx * r * f, my + ny * r * f];
      if (lineDist(q, line) > r * 1.05 && inside(q[0], q[1], poly)) spill++;
    }
  }
  return { holes: holes / n, spill: spill / n };
}

const evenPen = (points: Stroke["points"], width: number, more: Partial<Stroke> = {}): Stroke => ({
  id: "a",
  tool: "pen",
  color: "#000",
  width,
  points,
  smooth: SMOOTH_V2,
  smoothSigma: strokeSigmaUnits(2, PAGE.width),
  fixedWidth: true,
  ...more,
});

describe("정말로 같은 굵기 (v0.78)", () => {
  it("흘려 쓴 글씨의 꺾인 곳·되돌아간 곳에서도 얇아지거나 튀어나오지 않고 구멍이 없다", () => {
    for (const [name, key] of Object.entries(CURSIVE))
      for (const size of [14, 34])
        for (const w of [1.6, 4, 9]) {
          setSeed(size * 7 + w * 10);
          const pts = penSamples(glyphPath(key, size), 0.5).map((s): P => [s.x, s.y]);
          const { holes, spill } = check(curveThrough(pts, w / 2), evenOutline(pts, w), w / 2);
          expect(holes, `${name} ${size} ${w}`).toBeLessThan(0.004);
          expect(spill, `${name} ${size} ${w}`).toBe(0);
        }
  });

  it("점을 지나는 선은 듬성한 점에서도 둥글다 (반지름 8px 원, 45°마다)", () => {
    const ring = Array.from({ length: 9 }, (_, i): P => [8 * Math.cos((i * Math.PI) / 4), 8 * Math.sin((i * Math.PI) / 4)]);
    // 처음·끝 토막은 이웃이 한쪽뿐이라 빼고
    const mid = curveThrough(ring).filter((q) => q[0] < 5.6);
    for (const q of mid) expect(Math.abs(Math.hypot(q[0], q[1]) - 8)).toBeLessThan(0.25);
  });

  it("시작·끝은 같은 굵기의 반원 — 만년필도 필압을 끄면 가늘어지지 않는다", () => {
    const pts: Stroke["points"] = Array.from({ length: 21 }, (_, i) => [0.1, 0.1 + (i * 2) / PAGE.height, 0.05 + i * 0.04]);
    const ball = strokeOutline(evenPen(pts, 4), PAGE);
    for (const nib of [undefined, "fountain"] as const) {
      const poly = strokeOutline(evenPen(pts, 4, nib ? { nib } : {}), PAGE);
      expect(poly).toEqual(ball);
      // 양 끝에서 0.3px 안쪽에서도 굵기의 0.9배 넘게
      for (const y of [pts[0][1] * PAGE.height + 0.3, pts[20][1] * PAGE.height - 0.3]) {
        expect(inside(100 - 1.8, y, poly)).toBe(true);
        expect(inside(100 + 1.8, y, poly)).toBe(true);
        expect(inside(100 - 2.1, y, poly)).toBe(false);
      }
    }
    // 연필은 0.9배로 가늘게
    const pencil = strokeOutline(evenPen(pts, 4, { nib: "pencil" }), PAGE);
    expect(inside(100 + 1.9, 170, pencil)).toBe(false);
    expect(inside(100 + 1.7, 170, pencil)).toBe(true);
  });

  it("필압이 달라도 같은 모양, 점 하나는 같은 굵기의 점, 빈 획은 빈 path", () => {
    setSeed(3);
    const pts = keepAll(penSamples(glyphPath(CURSIVE["ㅎ"], 30), 0.4), 2);
    const flat = pts.map((p): Stroke["points"][number] => [p[0], p[1], 0.5]);
    expect(strokeToSvgPath(evenPen(pts, 2), PAGE)).toBe(strokeToSvgPath(evenPen(flat, 2), PAGE));
    const dot = evenOutline([[10, 10]], 4);
    for (const [x, y] of dot) expect(Math.hypot(x - 10, y - 10)).toBeCloseTo(2, 5);
    expect(polygonPath(evenOutline([], 4))).toBe("");
  });
});

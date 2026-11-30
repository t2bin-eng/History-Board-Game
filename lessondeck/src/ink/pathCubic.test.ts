import { describe, expect, it } from "vitest";
import { outlineToSvgPath } from "./geometry";
import { toCubicPath } from "./pathCubic";

// PDF 내보내기 (v0.58): 필기 외곽선의 2차 곡선을 같은 3차 곡선으로
type P = [number, number];
const quad = (p0: P, q: P, p1: P, t: number): P => [
  (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * q[0] + t * t * p1[0],
  (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * q[1] + t * t * p1[1],
];
const cubic = (p0: P, c1: P, c2: P, p1: P, t: number): P => {
  const u = 1 - t;
  return [
    u ** 3 * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t ** 3 * p1[0],
    u ** 3 * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t ** 3 * p1[1],
  ];
};

/** M·C·L·Z 경로의 곡선 조각들 [시작, 조절1, 조절2, 끝] */
function segments(d: string): [P, P, P, P][] {
  const out: [P, P, P, P][] = [];
  let cur: P = [0, 0];
  for (const m of d.matchAll(/([MLCZ])([^MLCZ]*)/g)) {
    const n = m[2].trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (m[1] === "M" || m[1] === "L") cur = [n[0], n[1]];
    if (m[1] === "C") {
      out.push([cur, [n[0], n[1]], [n[2], n[3]], [n[4], n[5]]]);
      cur = [n[4], n[5]];
    }
  }
  return out;
}

describe("SVG 경로 → M·L·C·Z (v0.58)", () => {
  it("Q는 같은 곡선의 C로", () => {
    const d = toCubicPath("M10,20 Q50,90 100,20");
    expect(d.startsWith("M10 20C")).toBe(true);
    const [[p0, c1, c2, p1]] = segments(d);
    for (const t of [0.1, 0.25, 0.5, 0.8]) {
      const a = quad([10, 20], [50, 90], [100, 20], t);
      const b = cubic(p0, c1, c2, p1, t);
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(0.02);
    }
  });

  it("이어지는 T는 바로 앞 조절점을 되비춘다", () => {
    // Q 조절점 (20,40) 끝 (40,0) → T 조절점 (60,-40) 끝 (80,0) → T 조절점 (100,40) 끝 (120,0)
    const segs = segments(toCubicPath("M0 0 Q20 40 40 0 T80 0 120 0Z"));
    expect(segs).toHaveLength(3);
    const refs: [P, P, P][] = [
      [[0, 0], [20, 40], [40, 0]],
      [[40, 0], [60, -40], [80, 0]],
      [[80, 0], [100, 40], [120, 0]],
    ];
    segs.forEach(([p0, c1, c2, p1], i) => {
      const [q0, q, q1] = refs[i];
      for (const t of [0.2, 0.5, 0.7]) {
        const a = quad(q0, q, q1, t);
        const b = cubic(p0, c1, c2, p1, t);
        expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(0.02);
      }
    });
  });

  it("상대 좌표·H·V·S·이어지는 L, 닫으면 시작점으로", () => {
    expect(toCubicPath("M10 10 l5 0 h5 v5 z m1 1 L20 20 30 30")).toBe("M10 10L15 10L20 10L20 15ZM11 11L20 20L30 30");
    const segs = segments(toCubicPath("M0 0 C0 10 10 10 10 0 S20 -10 20 0"));
    expect(segs[1][1]).toEqual([10, -10]);
  });

  it("필기 외곽선을 바꿔도 점 개수만큼 곡선이 남는다", () => {
    const outline = Array.from({ length: 12 }, (_, i): number[] => [i * 3, Math.sin(i) * 4]);
    const d = toCubicPath(outlineToSvgPath(outline));
    expect(d).toMatch(/^M[\d.]+ [-\d.]+C/);
    expect(d.endsWith("Z")).toBe(true);
    expect(segments(d)).toHaveLength(outline.length - 2);
    expect(/[QTqt]/.test(d)).toBe(false);
  });

  it("알 수 없는 명령 뒤는 버린다", () => {
    expect(toCubicPath("M0 0 L1 1 A5 5 0 0 1 9 9 L3 3")).toBe("M0 0L1 1");
  });
});

// 손떨림 보정이 곡선을 줄이지 않는다 (v0.64, SPEC 검증 기록 "괄호가 작아짐"): 괄호 "("를 앱과 같은 길(떨림 거르기 → 갈고리·혹 자르기 →
// 다듬기 → perfect-freehand)로 그려, 칠해진 불룩함이 쓴 그대로 그린 것(다듬지 않음)과 얼마나 같은지 잰다. 0.63까지는 앞뒤 점 수로
// 다듬어, 점이 듬성한 획(빠르게 쓴 괄호, 펜 입력이 60~120Hz인 기기)에서 불룩함이 약하게 76%, 보통 70%까지 줄었다.
// 떨림은 여전히 줄어야 한다: 천천히 떨며 그은 선의 흔들림은 0.63 보통만큼 줄인다.
import { describe, expect, it } from "vitest";
import { freehandOutline, strokeOptions, strokeOutline } from "./geometry";
import { settlePoints } from "./liveInk";
import { keepPoint, SMOOTH_V2, STABILIZE_LEVELS, strokeSigmaUnits, type Dropped, type StabilizeLevel } from "./smoothing";
import type { InkPoint, Stroke } from "./types";

const page = { width: 1000, height: 1414 };
type S = { x: number; y: number; p: number };

/** 괄호 "(": 높이 H, 불룩함(화살) 0.22H, 평균 속도 v px/ms(종 모양), hz 표본, 처음·끝 15%에서 필압이 오르내림 */
function paren(H: number, v: number, hz: number): S[] {
  const sag = 0.22 * H;
  const R = (H * H) / 4 / (2 * sag) + sag / 2;
  const half = Math.asin(H / 2 / R);
  const T = (2 * half * R) / v;
  const out: S[] = [];
  for (let t = 0; t <= T + 1e-6; t += 1000 / hz) {
    const u = Math.min(1, t / T);
    const a = -half + 2 * half * (u - Math.sin(2 * Math.PI * u) / (2 * Math.PI));
    out.push({ x: 300 + R - R * Math.cos(a), y: 300 + R * Math.sin(a), p: 0.15 + 0.4 * Math.min(1, u / 0.15, (1 - u) / 0.15) });
  }
  return out;
}

/** InkCanvas와 같은 길로 쓴 획 (세기 level). legacy: 0.63까지(점 수로 다듬기) */
function write(samples: S[], level: StabilizeLevel, legacy = false): Stroke {
  const lv = STABILIZE_LEVELS.find((l) => l.id === level)!;
  const pts: InkPoint[] = [[samples[0].x / page.width, samples[0].y / page.height, samples[0].p]];
  let dropped: Dropped | null = null;
  let pending: InkPoint | null = null;
  const scr = (q: InkPoint) => ({ x: q[0] * page.width, y: q[1] * page.height });
  for (const s of samples.slice(1)) {
    const pt: InkPoint = [s.x / page.width, s.y / page.height, s.p];
    const n = pts.length;
    const j = keepPoint(n > 1 ? scr(pts[n - 2]) : null, scr(pts[n - 1]), scr(pt), dropped, lv.tol);
    dropped = j.dropped;
    if (!j.keep) {
      pending = pt;
      continue;
    }
    pending = null;
    pts.push(pt);
  }
  if (pending) pts.push(pending);
  const st: Stroke = {
    id: "s",
    tool: "pen",
    color: "#000",
    width: 2,
    points: pts,
    smooth: SMOOTH_V2,
    ...(lv.radius !== 2 ? { smoothR: lv.radius } : {}),
    ...(legacy ? {} : { smoothSigma: strokeSigmaUnits(level, page.width) }),
  };
  return { ...st, points: settlePoints(st, page, 1) };
}

const widthOf = (poly: number[][]) => {
  const xs = poly.map((q) => q[0]);
  return Math.max(...xs) - Math.min(...xs);
};
/** 쓴 그대로(다듬지 않고 streamline 없이) 칠한 가로 폭 */
const idealWidth = (samples: S[]) =>
  widthOf(freehandOutline(samples.map((q): InkPoint => [q.x, q.y, q.p]), { ...strokeOptions("pen", 2, false, true, true, false), streamline: 0, smoothing: 0 }, true));

const CASES: { hz: number; H: number; v: number }[] = [];
for (const hz of [240, 120, 60]) for (const H of [12, 16, 24]) for (const v of [0.15, 0.3, 0.6]) if (Math.ceil((1.15 * H * hz) / 1000 / v) >= 4) CASES.push({ hz, H, v });

describe("손떨림 보정이 곡선을 줄이지 않는다 (v0.64)", () => {
  it("괄호의 불룩함: 끄기·약하게·보통은 쓴 그대로의 98% 넘게, 강하게·최대도 96% 넘게 (0.63은 70%까지 줄었다)", () => {
    const lines: string[] = [];
    let worstOld = Infinity;
    for (const { hz, H, v } of CASES) {
      const samples = paren(H, v, hz);
      const ideal = idealWidth(samples);
      const cells: string[] = [];
      for (const lv of STABILIZE_LEVELS) {
        const kept = widthOf(strokeOutline(write(samples, lv.id), page, true)) / ideal;
        cells.push(`${lv.label} ${(kept * 100).toFixed(0)}%`);
        expect(kept, `${hz}Hz 높이 ${H} 속도 ${v} ${lv.label}`).toBeGreaterThan(lv.id <= 2 ? 0.98 : 0.96);
        if (lv.id === 2) worstOld = Math.min(worstOld, widthOf(strokeOutline(write(samples, 2, true), page, true)) / ideal);
      }
      lines.push(`${hz}Hz H${H} v${v}: ${cells.join(" · ")}`);
    }
    console.log(lines.join("\n") + `\n0.63 보통 가장 줄어든 것 ${(worstOld * 100).toFixed(0)}%`);
    expect(worstOld).toBeLessThan(0.8);
  });

  it("천천히 떨며 그은 선의 흔들림은 0.63만큼 줄인다 (보통·강하게), 약하게는 쓴 그대로보다 덜 흔들린다", () => {
    let seed = 7;
    const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const gauss = () => Math.sqrt(-2 * Math.log(Math.max(1e-9, rand()))) * Math.cos(2 * Math.PI * rand());
    /** 가로 60px, 0.08px/ms, 9.5Hz 떨림 0.35px + 센서 잡음 0.15px */
    const shaky = (): S[] => {
      const out: S[] = [];
      for (let t = 0; t <= 750; t += 1000 / 240) out.push({ x: 300 + t * 0.08, y: 300 + 0.35 * Math.sin((2 * Math.PI * 9.5 * t) / 1000) + gauss() * 0.15, p: 0.5 });
      return out;
    };
    /** 칠한 윗변의 들쭉날쭉 (가운데 40px, 1px 간격 윗변 높이의 이웃 차이 평균) */
    const rough = (st: Stroke) => {
      const poly = strokeOutline(st, page, true);
      const tops: number[] = [];
      for (let x = 312; x <= 352; x += 1) {
        let top = Infinity;
        for (let i = 0; i < poly.length; i++) {
          const [ax, ay] = poly[i];
          const [bx, by] = poly[(i + 1) % poly.length];
          if ((ax <= x && bx > x) || (bx <= x && ax > x)) top = Math.min(top, ay + ((x - ax) / (bx - ax)) * (by - ay));
        }
        tops.push(top);
      }
      let s = 0;
      for (let i = 1; i < tops.length; i++) s += Math.abs(tops[i] - tops[i - 1]);
      return s / (tops.length - 1);
    };
    const avg = (f: () => number) => {
      let s = 0;
      for (let k = 0; k < 12; k++) s += f();
      return s / 12;
    };
    const res: Record<string, number> = {};
    for (const [name, level, legacy] of [["끄기", 0, false], ["약하게", 1, false], ["보통", 2, false], ["0.63 보통", 2, true], ["강하게", 3, false], ["0.63 강하게", 3, true]] as const) {
      seed = 7;
      res[name] = avg(() => rough(write(shaky(), level, legacy)));
    }
    console.log(Object.entries(res).map(([k, v]) => `${k} ${v.toFixed(3)}`).join(" · "));
    expect(res["약하게"]).toBeLessThan(res["끄기"]);
    expect(res["보통"]).toBeLessThan(res["0.63 보통"] * 1.15);
    expect(res["강하게"]).toBeLessThan(res["0.63 강하게"] * 1.15);
    expect(res["강하게"]).toBeLessThan(res["보통"]);
  });
});

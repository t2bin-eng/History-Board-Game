// 쓰는 동안의 깜빡임·보정 움직임 측정 (v0.61, SPEC 검증 기록 "깜빡임 없는 필기"):
// S펜 흉내 입력(240Hz, 120Hz 화면)을 앱과 같은 길로 화면마다 그려(외곽선을 0.25px 격자로 칠함),
// ① 앞 화면에 칠해졌다가 다음 화면에서 사라지는 넓이(깜빡임·끝이 늘었다 줄기) ② 펜을 뗄 때 바뀌는 넓이(보정 움직임)를 잰다.
import { describe, expect, it } from "vitest";
import { strokeOutline } from "./geometry";
import { LIVE_LAST, liveExtra, settlePoints } from "./liveInk";
import { capPrediction, keepPoint, SMOOTH_V2, strokeSigmaUnits, type Dropped } from "./smoothing";
import type { InkPoint, Stroke } from "./types";

const page = { width: 1000, height: 1414 };
type P = [number, number];

let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const gauss = () => Math.sqrt(-2 * Math.log(Math.max(1e-9, rand()))) * Math.cos(2 * Math.PI * rand());

interface Sample {
  x: number;
  y: number;
  t: number;
  p: number;
}

/** 기준 길 → 펜 표본 (240Hz, 종 모양 속도, 손떨림·잡음, 필압) */
function penSamples(path: P[], speed: number, tremor = 0.25, noise = 0.12): Sample[] {
  const seg = [0];
  for (let i = 1; i < path.length; i++) seg.push(seg[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const L = seg[seg.length - 1];
  const T = L / speed;
  const out: Sample[] = [];
  const phase = rand() * 6;
  for (let t = 0; t <= T + 1e-6; t += 1000 / 240) {
    const u = t / T;
    const s = L * (u - Math.sin(2 * Math.PI * u) / (2 * Math.PI));
    let k = 1;
    while (k < seg.length - 1 && seg[k] < s) k++;
    const f = (s - seg[k - 1]) / Math.max(1e-9, seg[k] - seg[k - 1]);
    const x = path[k - 1][0] + (path[k][0] - path[k - 1][0]) * f;
    const y = path[k - 1][1] + (path[k][1] - path[k - 1][1]) * f;
    out.push({
      x: x + tremor * Math.sin((2 * Math.PI * 9.5 * t) / 1000 + phase) + gauss() * noise,
      y: y + tremor * Math.cos((2 * Math.PI * 8.3 * t) / 1000 + phase * 1.7) + gauss() * noise,
      t,
      p: 0.35 + 0.3 * Math.sin(Math.PI * Math.min(1, u * 1.2)),
    });
  }
  return out;
}

/** 다각형(nonzero)을 격자에 칠한다 */
function raster(poly: number[][], box: { x0: number; y0: number; w: number; h: number }, res: number): Uint8Array {
  const cols = Math.ceil(box.w / res);
  const rows = Math.ceil(box.h / res);
  const mask = new Uint8Array(cols * rows);
  const n = poly.length;
  if (n < 3) return mask;
  for (let r = 0; r < rows; r++) {
    const y = box.y0 + (r + 0.5) * res;
    const xs: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const [ax, ay] = poly[i];
      const [bx, by] = poly[(i + 1) % n];
      if ((ay <= y && by > y) || (by <= y && ay > y)) xs.push([ax + ((y - ay) / (by - ay)) * (bx - ax), by > ay ? 1 : -1]);
    }
    xs.sort((a, b) => a[0] - b[0]);
    let wind = 0;
    for (let k = 0; k < xs.length - 1; k++) {
      wind += xs[k][1];
      if (!wind) continue;
      const c0 = Math.max(0, Math.ceil((xs[k][0] - box.x0) / res - 0.5));
      const c1 = Math.min(cols - 1, Math.floor((xs[k + 1][0] - box.x0) / res - 0.5));
      for (let c = c0; c <= c1; c++) mask[r * cols + c] = 1;
    }
  }
  return mask;
}

const RES = 0.25;

interface Measure {
  /** 앞 화면에 있다가 사라진 넓이 합 (px²) */
  flicker: number;
  /** 그런 화면 수 (0.5px² 넘게) */
  flickerFrames: number;
  /** 뗄 때 바뀐 넓이 (px²) */
  lift: number;
  area: number;
}

/**
 * 앱과 같은 길로 한 획을 쓴다. legacy: v0.60까지(끝 다듬기 쓰는 중·예측 12px·뗄 때 갈고리 자르기) · 아니면 v0.61 liveInk
 */
function measure(samples: Sample[], legacy: boolean, width = 2): Measure {
  const stroke: Stroke = { id: "s", tool: "pen", color: "#000", width, points: [[samples[0].x / page.width, samples[0].y / page.height, samples[0].p]], smooth: SMOOTH_V2, ...(legacy ? {} : { smoothSigma: strokeSigmaUnits(2, page.width) }) };
  let dropped: Dropped | null = null;
  let pending: InkPoint | null = null;
  const scr = (q: InkPoint) => ({ x: q[0] * page.width, y: q[1] * page.height });
  const frames: number[][][] = [];
  const raw: Sample[] = [samples[0]];
  for (let i = 1; i < samples.length; i++) {
    const s = samples[i];
    raw.push(s);
    const pt: InkPoint = [s.x / page.width, s.y / page.height, s.p];
    const n = stroke.points.length;
    const judged = keepPoint(n > 1 ? scr(stroke.points[n - 2]) : null, scr(stroke.points[n - 1]), scr(pt), dropped, 1);
    dropped = judged.dropped;
    if (!judged.keep) pending = pt;
    else {
      pending = null;
      stroke.points.push(pt);
    }
    // 120Hz 화면: 표본 2개마다 그린다. 예측은 크롬처럼 최근 속도로 12ms 앞 (화면 12px까지 → v0.61은 liveExtra가 정함)
    if (i % 2 === 0) {
      const a = raw[raw.length - 2];
      const b = raw[raw.length - 1];
      const vx = (b.x - a.x) / (b.t - a.t);
      const vy = (b.y - a.y) / (b.t - a.t);
      let px = vx * 12;
      let py = vy * 12;
      const d = Math.hypot(px, py);
      if (d > 12) {
        px = (px / d) * 12;
        py = (py / d) * 12;
      }
      const predicted = capPrediction(stroke.points[stroke.points.length - 1], [[(b.x + px) / page.width, (b.y + py) / page.height, b.p]], page, 12);
      if (legacy) frames.push(strokeOutline(stroke, page, false, pending ? [pending, ...predicted] : predicted));
      else frames.push(strokeOutline(stroke, page, LIVE_LAST, liveExtra(pending)));
    }
  }
  const done: Stroke = { ...stroke, points: pending ? [...stroke.points, pending] : stroke.points.slice() };
  // 뗀 뒤: 둘 다 갈고리·미끄러짐 자르기를 한 획
  const final = strokeOutline({ ...done, points: settlePoints(done, page, 1) }, page, true);
  const all = [...frames, final].flat();
  const xs = all.map((q) => q[0]);
  const ys = all.map((q) => q[1]);
  const box = { x0: Math.min(...xs) - 1, y0: Math.min(...ys) - 1, w: Math.max(...xs) - Math.min(...xs) + 2, h: Math.max(...ys) - Math.min(...ys) + 2 };
  const cell = RES * RES;
  let flicker = 0;
  let flickerFrames = 0;
  let prev: Uint8Array | null = null;
  for (const f of frames) {
    const m = raster(f, box, RES);
    if (prev) {
      let gone = 0;
      for (let i = 0; i < m.length; i++) if (prev[i] && !m[i]) gone++;
      flicker += gone * cell;
      if (gone * cell > 0.5) flickerFrames++;
    }
    prev = m;
  }
  const fm = raster(final, box, RES);
  let lift = 0;
  let area = 0;
  for (let i = 0; i < fm.length; i++) {
    if (fm[i]) area++;
    if (prev && prev[i] !== fm[i]) lift++;
  }
  return { flicker, flickerFrames, lift: lift * cell, area: area * cell };
}

// 손글씨 크기의 획들 (화면 px): ㄱ · 작은 ㅇ · ㅅ 삐침 · 긴 곡선 · 빠른 사선
const ARC = (cx: number, cy: number, r: number, a0: number, a1: number, n = 40): P[] =>
  Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.cos(a0 + ((a1 - a0) * i) / n), cy + r * Math.sin(a0 + ((a1 - a0) * i) / n)]);
const POLY = (...pts: P[]): P[] => {
  const out: P[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) for (let k = 1; k <= 20; k++) out.push([pts[i - 1][0] + ((pts[i][0] - pts[i - 1][0]) * k) / 20, pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * k) / 20]);
  return out;
};
const SHAPES: { name: string; path: P[]; speed: number }[] = [
  { name: "ㄱ", path: POLY([300, 300], [330, 300], [328, 335]), speed: 0.25 },
  { name: "작은 ㅇ", path: ARC(400, 320, 7, -Math.PI / 2, Math.PI * 1.5), speed: 0.15 },
  { name: "ㅅ 삐침", path: POLY([500, 300], [488, 325], [478, 336]), speed: 0.35 },
  { name: "긴 곡선", path: ARC(600, 400, 60, Math.PI, Math.PI * 2.2, 80), speed: 0.6 },
  { name: "빠른 사선", path: POLY([300, 500], [380, 540]), speed: 1.2 },
];

export const __test = { penSamples, raster, SHAPES, page, reseed: (n: number) => (seed = n) };

describe("쓰는 동안 깜빡임·뗄 때 움직임 (v0.61)", () => {
  it("v0.60까지와 v0.61을 잰다", () => {
    const rows: string[] = [];
    const sum = { old: { flicker: 0, frames: 0, lift: 0 }, now: { flicker: 0, frames: 0, lift: 0 } };
    for (const s of SHAPES) {
      seed = 7;
      const samples = penSamples(s.path, s.speed);
      const o = measure(samples, true);
      const n = measure(samples, false);
      rows.push(
        `${s.name.padEnd(6)} 사라짐 ${o.flicker.toFixed(1).padStart(6)}→${n.flicker.toFixed(1).padStart(5)}px² (화면 ${o.flickerFrames}→${n.flickerFrames}) · 뗄 때 ${o.lift.toFixed(1).padStart(5)}→${n.lift.toFixed(1).padStart(5)}px² / 획 ${n.area.toFixed(0)}px²`,
      );
      sum.old.flicker += o.flicker;
      sum.old.frames += o.flickerFrames;
      sum.old.lift += o.lift;
      sum.now.flicker += n.flicker;
      sum.now.frames += n.flickerFrames;
      sum.now.lift += n.lift;
    }
    console.log(rows.join("\n"));
    console.log("합계", JSON.stringify(sum));
    // 쓰는 동안 사라지는 잉크는 0.60의 4분의 1 아래, 끝이 늘었다 줄어든 화면 수도 절반 아래, 뗄 때 바뀌는 넓이도 늘지 않는다
    expect(sum.now.flicker).toBeLessThan(sum.old.flicker / 4);
    expect(sum.now.frames).toBeLessThan(sum.old.frames / 2);
    expect(sum.now.lift).toBeLessThanOrEqual(sum.old.lift);
  });
});

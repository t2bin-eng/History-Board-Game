// 흘려 쓴 한글 흉내 (v0.78, SPEC 검증 기록 "흘려 쓴 글씨"): 글자 모양(1×1 칸의 열쇠점) → 매끈한 길 → 240Hz S펜 표본(손떨림·센서 잡음·
// 닿을 때 차오르고 뗄 때 빠지는 필압) → 앱처럼 떨림을 거른 점. 자음 ㅎ·ㄹ·ㅈ·ㅊ·ㅂ과 이어 쓴 ㅣ·ㅏ·ㅐ·ㅔ.
import { keepPoint, stabilizeOf, type Dropped, type StabilizeLevel } from "./smoothing";
import type { InkPoint } from "./types";

export type P = [number, number];
export const PAGE = { width: 1000, height: 1414 };

let seed = 1;
export const setSeed = (n: number) => (seed = n);
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const gauss = () => Math.sqrt(-2 * Math.log(Math.max(1e-9, rand()))) * Math.cos(2 * Math.PI * rand());

export const CURSIVE: Record<string, P[]> = {
  "ㅎ": [[0.42, 0.0], [0.58, 0.06], [0.45, 0.2], [0.1, 0.3], [0.55, 0.27], [0.95, 0.24], [0.6, 0.42], [0.25, 0.62], [0.35, 0.92], [0.7, 0.92], [0.78, 0.62], [0.5, 0.46], [0.3, 0.55]],
  "ㄹ": [[0.05, 0.08], [0.5, 0.02], [0.85, 0.08], [0.75, 0.35], [0.3, 0.45], [0.1, 0.5], [0.12, 0.72], [0.3, 0.9], [0.7, 0.9], [1.0, 0.82]],
  "ㄹ(ㄴ자)": [[0.1, 0.1], [0.8, 0.05], [0.2, 0.45], [0.75, 0.42], [0.15, 0.85], [0.95, 0.8]],
  "ㅈ": [[0.05, 0.1], [0.5, 0.06], [0.9, 0.05], [0.6, 0.4], [0.05, 0.95], [0.45, 0.5], [0.95, 0.9]],
  "ㅊ": [[0.4, 0.0], [0.6, 0.05], [0.1, 0.28], [0.9, 0.22], [0.6, 0.5], [0.05, 1], [0.5, 0.6], [0.95, 0.95]],
  "ㅂ": [[0.1, 0.0], [0.08, 0.5], [0.1, 0.95], [0.5, 0.98], [0.85, 0.9], [0.88, 0.4], [0.85, 0.02], [0.8, 0.45], [0.12, 0.5]],
  "ㅣ(왼깃)": [[-0.12, 0.05], [0.0, 0.0], [0.02, 0.3], [0.0, 0.7], [0.0, 1.0]],
  "ㅣ(오른깃)": [[0.14, -0.02], [0.02, 0.03], [0.0, 0.3], [0.0, 0.7], [0.0, 1.0]],
  "ㅣ(휨)": [[0.1, 0.0], [0.03, 0.12], [0.0, 0.35], [0.0, 0.7], [-0.06, 1.0]],
  "ㅣ(날림)": [[0.0, 0.0], [0.0, 0.5], [-0.01, 0.9], [-0.12, 1.02]],
  "ㅐ": [[0.0, 0.05], [0.0, 0.5], [0.0, 0.95], [0.15, 0.55], [0.35, 0.48], [0.4, 0.0], [0.4, 0.5], [0.4, 1.05]],
  "ㅔ": [[0.0, 0.5], [0.2, 0.48], [0.2, 0.1], [0.2, 0.9], [0.4, 0.4], [0.45, 0.0], [0.45, 0.5], [0.44, 1.05]],
  "ㅏ": [[0.0, 0.0], [0.0, 0.5], [0.0, 1.0], [0.05, 0.6], [0.35, 0.45]],
};

/** 열쇠점을 지나는 매끈한 길 (size px, 왼쪽 위 at) */
export function glyphPath(key: P[], size: number, at: P = [300, 300], per = 24): P[] {
  const k = key.map(([x, y]): P => [at[0] + x * size, at[1] + y * size]);
  const out: P[] = [];
  for (let i = 0; i < k.length - 1; i++) {
    const p0 = k[Math.max(0, i - 1)];
    const p1 = k[i];
    const p2 = k[i + 1];
    const p3 = k[Math.min(k.length - 1, i + 2)];
    for (let j = 0; j < per; j++) {
      const t = j / per;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (n: 0 | 1) => (2 * t3 - 3 * t2 + 1) * p1[n] + (t3 - 2 * t2 + t) * (p2[n] - p0[n]) * 0.4 + (-2 * t3 + 3 * t2) * p2[n] + (t3 - t2) * (p3[n] - p1[n]) * 0.4;
      out.push([f(0), f(1)]);
    }
  }
  out.push(k[k.length - 1]);
  return out;
}

export interface PenSample {
  x: number;
  y: number;
  p: number;
}

/** 길 → 240Hz 펜 표본. v: 평균 빠르기 px/ms */
export function penSamples(path: P[], v: number, noise = 0.12, tremor = 0.2): PenSample[] {
  const seg = [0];
  for (let i = 1; i < path.length; i++) seg.push(seg[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const L = seg[seg.length - 1];
  const T = L / v;
  const out: PenSample[] = [];
  const ph = rand() * 6;
  for (let t = 0; t <= T; t += 1000 / 240) {
    const u = t / T;
    const s = L * (0.6 * u + 0.4 * (u - Math.sin(2 * Math.PI * u) / (2 * Math.PI)));
    let k = 1;
    while (k < seg.length - 1 && seg[k] < s) k++;
    const f = (s - seg[k - 1]) / Math.max(1e-9, seg[k] - seg[k - 1]);
    out.push({
      x: path[k - 1][0] + (path[k][0] - path[k - 1][0]) * f + gauss() * noise + tremor * Math.sin(t * 0.06 + ph),
      y: path[k - 1][1] + (path[k][1] - path[k - 1][1]) * f + gauss() * noise + tremor * Math.cos(t * 0.052 + ph),
      p: Math.min(1, 0.15 + 0.5 * Math.min(1, t / 20)) * (u > 0.85 ? 1 - (u - 0.85) * 5 : 1),
    });
  }
  return out;
}

/** InkCanvas처럼 떨림을 거른 점 (0~1 좌표) */
export function keepAll(ss: PenSample[], level: StabilizeLevel, tol = stabilizeOf(level).tol): InkPoint[] {
  const at = (s: PenSample): InkPoint => [s.x / PAGE.width, s.y / PAGE.height, s.p];
  const scr = (q: InkPoint) => ({ x: q[0] * PAGE.width, y: q[1] * PAGE.height });
  const pts: InkPoint[] = [at(ss[0])];
  let dropped: Dropped | null = null;
  let pending: InkPoint | null = null;
  for (const s of ss.slice(1)) {
    const pt = at(s);
    const j = keepPoint(pts.length > 1 ? scr(pts[pts.length - 2]) : null, scr(pts[pts.length - 1]), scr(pt), dropped, tol);
    dropped = j.dropped;
    pending = j.keep ? null : pt;
    if (j.keep) pts.push(pt);
  }
  if (pending) pts.push(pending);
  return pts;
}

function segDist(p: P, a: P, b: P): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** 점에서 꺾은선까지 */
export function lineDist(p: P, line: P[]): number {
  let m = line.length === 1 ? Math.hypot(p[0] - line[0][0], p[1] - line[0][1]) : Infinity;
  for (let i = 1; i < line.length; i++) m = Math.min(m, segDist(p, line[i - 1], line[i]));
  return m;
}

/** 다각형(nonzero) 안인지 */
export function inside(x: number, y: number, poly: number[][]): boolean {
  let w = 0;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % poly.length];
    if (ay <= y !== by <= y && ax + ((y - ay) / (by - ay)) * (bx - ax) > x) w += by > ay ? 1 : -1;
  }
  return w !== 0;
}

/** 꺾은선·점들의 [너비, 높이] */
export function boxOf(l: number[][]): [number, number] {
  const x = l.map((q) => q[0]);
  const y = l.map((q) => q[1]);
  return [Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y)];
}

/** 쓴 길에 굵기 width로 두른 띠와 칠해진 다각형(nonzero)이 겹친 비율 (교집합 ÷ 합집합) */
export function overlap(path: P[], poly: number[][], width: number, step = 0.4): number {
  const line = path.filter((_, i) => i % 3 === 0 || i === path.length - 1);
  const xs = path.map((p) => p[0]);
  const ys = path.map((p) => p[1]);
  let both = 0;
  let any = 0;
  for (let y = Math.min(...ys) - width; y <= Math.max(...ys) + width; y += step)
    for (let x = Math.min(...xs) - width; x <= Math.max(...xs) + width; x += step) {
      const drawn = inside(x, y, poly);
      const want = lineDist([x, y], line) <= width / 2;
      if (drawn && want) both++;
      if (drawn || want) any++;
    }
  return both / any;
}

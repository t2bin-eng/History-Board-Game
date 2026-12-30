import { holdResult } from "./holdShape";
import { curveMid, lineEnds, shapePathsPx } from "./shapes";
import type { ShapeSpec } from "./types";

// 가위 — 멈추면 도형으로 (v0.81, SPEC 6장 "가위 — 멈추면 반듯하게"): 펜의 멈춤 도형 보정(holdResult)과 같은 판정으로
// 두른 자국을 반듯한 고리로 바꾼다. 순수 함수, 모두 화면 px.

type P = [number, number];
type Size = { width: number; height: number };

export interface CutShape {
  /** 자를 고리 */
  ring: P[];
  /** shape: 알아본 도형 · polygon: 여러 모난 도형(ㄴ자 등) · smooth: 다듬은 고리 · split: 선이 페이지를 둘로 나눔 */
  how: "shape" | "polygon" | "smooth" | "split";
}

/** 이보다 짧은 자국은 바꾸지 않는다 */
const MIN_LEN = 40;
/** 고리로 보는 처음과 끝 사이: 자국 길이의 이만큼 (또는 LOOP_PX) */
const LOOP_GAP = 0.12;
const LOOP_PX = 18;
/** 곡선의 끝이 페이지 가장자리에서 이만큼(가로 대비) 안이면 가장자리까지 간 것 */
const EDGE = 0.07;
/** 곧은 선은 페이지 가로의 이만큼은 넘어야 페이지를 가로지르는 선 */
const LINE_MIN = 0.12;
/** 곧은 변으로 보는 휨 (sagitta) */
const STRAIGHT = 0.045;
/** 이웃한 두 변이 이만큼(라디안)보다 덜 꺾였으면 한 변 */
const MERGE = 0.45;

const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lengthOf = (p: P[]) => p.reduce((s, q, i) => (i ? s + dist(p[i - 1], q) : 0), 0);
export function areaOf(ring: P[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return Math.abs(a / 2);
}
const boxOf = (p: P[]) => {
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
};
const diagOf = (p: P[]) => {
  const b = boxOf(p);
  return Math.hypot(b.x1 - b.x0, b.y1 - b.y0);
};

/** 같은 간격으로 다시 찍기 */
function resample(p: P[], step: number): P[] {
  const out: P[] = [p[0]];
  let left = step;
  for (let i = 1; i < p.length; i++) {
    let a = p[i - 1];
    const b = p[i];
    let d = dist(a, b);
    while (d >= left && d > 0) {
      const t = left / d;
      a = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      out.push(a);
      d -= left;
      left = step;
    }
    left -= d;
  }
  return out;
}

/** 처음과 끝이 만나는 자국이면 겹치거나 모자란 끝을 뺀 고리 (닫는 점 없음), 아니면 null */
export function closeLoop(px: P[]): P[] | null {
  const len = lengthOf(px);
  const p = resample(px, Math.max(2, len / 240));
  const part = Math.floor(p.length * 0.22);
  if (part < 2) return null;
  let best = Infinity;
  let at: [number, number] = [0, p.length - 1];
  for (let i = 0; i < part; i++) {
    for (let j = p.length - 1; j >= p.length - part; j--) {
      // 끝을 많이 버릴수록 조금 불리하게
      const d = dist(p[i], p[j]) + (i + p.length - 1 - j) * 0.02 * (len / p.length);
      if (d < best) {
        best = d;
        at = [i, j];
      }
    }
  }
  if (dist(p[at[0]], p[at[1]]) > Math.max(LOOP_PX, len * LOOP_GAP)) return null;
  const ring = p.slice(at[0], at[1] + 1);
  // 납작하게 되돌아온 선(왔다 갔다)은 고리가 아니다
  return areaOf(ring) < 0.02 * diagOf(ring) ** 2 ? null : ring;
}

/** 꺾은선 줄이기 (RDP) — 남는 점의 번호 */
function corners(p: P[], tol: number): number[] {
  const keep = new Set([0, p.length - 1]);
  const stack: [number, number][] = [[0, p.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const dx = p[b][0] - p[a][0];
    const dy = p[b][1] - p[a][1];
    const l = Math.hypot(dx, dy);
    let far = -1;
    let top = tol;
    for (let i = a + 1; i < b; i++) {
      const d = l ? Math.abs(dx * (p[i][1] - p[a][1]) - dy * (p[i][0] - p[a][0])) / l : dist(p[i], p[a]);
      if (d > top) {
        top = d;
        far = i;
      }
    }
    if (far > 0) {
      keep.add(far);
      stack.push([a, far], [far, b]);
    }
  }
  return [...keep].sort((a, b) => a - b);
}

/** 두 끝을 잇는 줄에서 가운데 토막이 벗어난 정도 (길이 대비) */
function sagitta(p: P[]): number {
  const [a, b] = [p[0], p[p.length - 1]];
  const l = dist(a, b);
  if (p.length < 5 || l < 1) return 0;
  const from = Math.floor(p.length * 0.35);
  const mid = p.slice(from, p.length - from);
  const d = mid.reduce((s, q) => s + ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / l, 0) / mid.length;
  return Math.abs(d) / l;
}

/**
 * 모난 고리(ㄴ자·ㄷ자·오각형처럼 변이 곧은 것) → 곧은 변의 다각형. 가로·세로에 가까운 변은 딱 맞춘다.
 * 둥근 고리는 null
 */
export function fitPolygon(loop: P[]): P[] | null {
  const diag = diagOf(loop);
  const short = 0.09 * diag;
  const step = lengthOf(loop) / (loop.length - 1);
  let p: P[] = [];
  let k: number[] = [];
  let edges: [number, number][] = [];
  const turn = ([a, b]: [number, number], [c, d]: [number, number]) => {
    const t = Math.atan2(p[d][1] - p[c][1], p[d][0] - p[c][0]) - Math.atan2(p[b][1] - p[a][1], p[b][0] - p[a][0]);
    return Math.abs(Math.atan2(Math.sin(t), Math.cos(t)));
  };
  const from = (start: number) => {
    p = [...loop.slice(start), ...loop.slice(0, start), loop[start]];
    // 손이 둥글린 모서리(짧은 변)는 빼고 긴 변만
    k = corners(p, Math.max(5, 0.03 * diag));
    edges = [];
    for (let i = 1; i < k.length; i++) {
      const e: [number, number] = [k[i - 1], k[i]];
      const l = dist(p[e[0]], p[e[1]]);
      // 덜 닫힌 틈(긋지 않은 자리)도 변이 아니다: 모서리 앞에서 멈췄으면 두 변을 늘여 꼭짓점을 만든다
      if (l < short || (e[1] - e[0]) * step < 0.55 * l) continue;
      const prev = edges[edges.length - 1];
      // 휘어서 둘로 나뉜 한 변은 도로 하나로
      if (prev && prev[1] === e[0] && turn(prev, e) < MERGE) prev[1] = e[1];
      else edges.push(e);
    }
  };
  // 가장 먼 점에서 시작하면 대개 꼭짓점에서 시작한다
  const c: P = [loop.reduce((s, q) => s + q[0], 0) / loop.length, loop.reduce((s, q) => s + q[1], 0) / loop.length];
  let start = 0;
  loop.forEach((q, i) => {
    if (dist(q, c) > dist(loop[start], c)) start = i;
  });
  from(start);
  // 변 가운데서 시작했으면(처음 변과 끝 변이 한 줄) 다음 꼭짓점에서 다시
  if (edges.length > 3 && turn(edges[edges.length - 1], edges[0]) < MERGE) from((start + edges[0][1]) % loop.length);
  if (edges.length < 3 || edges.length > 14) return null;
  // 둥근 고리: 변의 가운데 부분이 휘었다 (원을 토막 내면 길이의 7%쯤, 손으로 그은 곧은 변은 4% 안)
  const bent = edges.reduce((s, [a, b]) => {
    const cut = Math.floor((b - a) * 0.15);
    return s + (sagitta(p.slice(a + cut, b - cut + 1)) > STRAIGHT ? dist(p[a], p[b]) : 0);
  }, 0);
  if (bent > 0.15 * edges.reduce((s, [a, b]) => s + dist(p[a], p[b]), 0)) return null;
  // 긴 변들이 둘레의 대부분이어야 한다
  const around = k.reduce((s, i, n) => (n ? s + dist(p[k[n - 1]], p[i]) : 0), 0);
  if (edges.reduce((s, [a, b]) => s + dist(p[a], p[b]), 0) < 0.75 * around) return null;

  const lines = edges.map(([a, b]) => {
    const cut = Math.floor((b - a) * 0.15);
    const seg = p.slice(a + cut, b - cut + 1);
    const m: P = [seg.reduce((s, q) => s + q[0], 0) / seg.length, seg.reduce((s, q) => s + q[1], 0) / seg.length];
    let xx = 0;
    let xy = 0;
    let yy = 0;
    for (const q of seg) {
      xx += (q[0] - m[0]) ** 2;
      xy += (q[0] - m[0]) * (q[1] - m[1]);
      yy += (q[1] - m[1]) ** 2;
    }
    let t = Math.atan2(2 * xy, xx - yy) / 2;
    const near = Math.round(t / (Math.PI / 2)) * (Math.PI / 2);
    if (Math.abs(t - near) < (8 * Math.PI) / 180) t = near;
    return { m, d: [Math.cos(t), Math.sin(t)] as P };
  });
  const out: P[] = [];
  for (let i = 0; i < lines.length; i++) {
    const a = lines[(i + lines.length - 1) % lines.length];
    const b = lines[i];
    const den = a.d[0] * b.d[1] - a.d[1] * b.d[0];
    // 거의 나란한 이웃 변은 꼭짓점이 멀리 튄다
    if (Math.abs(den) < Math.sin((14 * Math.PI) / 180)) return null;
    const t = ((b.m[0] - a.m[0]) * b.d[1] - (b.m[1] - a.m[1]) * b.d[0]) / den;
    const x: P = [a.m[0] + a.d[0] * t, a.m[1] + a.d[1] * t];
    if (Math.min(...p.map((q) => dist(q, x))) > 0.12 * diag) return null;
    out.push(x);
  }
  return out;
}

/** 둥근 고리의 떨림을 고르게 (모양은 그대로) */
export function smoothLoop(loop: P[]): P[] {
  const len = lengthOf(loop) + dist(loop[0], loop[loop.length - 1]);
  const p = resample([...loop, loop[0]], len / 180).slice(0, 180);
  const n = p.length;
  const sigma = 3.2;
  const w: number[] = [];
  for (let k = -9; k <= 9; k++) w.push(Math.exp(-(k * k) / (2 * sigma * sigma)));
  const sum = w.reduce((a, b) => a + b, 0);
  return p.map((_, i): P => {
    let x = 0;
    let y = 0;
    for (let k = -9; k <= 9; k++) {
      const q = p[(i + k + n * 2) % n];
      x += q[0] * w[k + 9];
      y += q[1] * w[k + 9];
    }
    return [x / sum, y / sum];
  });
}

/** 페이지 테두리에서의 자리 (왼쪽 위에서 시계 방향으로 간 길이) */
function along([x, y]: P, { width: w, height: h }: Size): number {
  const d = [Math.abs(y), Math.abs(w - x), Math.abs(h - y), Math.abs(x)];
  const side = d.indexOf(Math.min(...d));
  return side === 0 ? x : side === 1 ? w + y : side === 2 ? w + h + (w - x) : 2 * w + h + (h - y);
}

/** 테두리에서 테두리로 가는 선이 나눈 두 쪽 가운데 작은 쪽 (비슷하면 아래·오른쪽) */
export function splitRing(line: P[], page: Size): P[] {
  const { width: w, height: h } = page;
  const total = 2 * (w + h);
  const marks: [number, P][] = [
    [w, [w, 0]],
    [w + h, [w, h]],
    [2 * w + h, [0, h]],
    [total, [0, 0]],
  ];
  const walk = (from: number, to: number): P[] => {
    const end = to <= from ? to + total : to;
    const out: [number, P][] = [];
    for (const lap of [0, total]) for (const [s, p] of marks) if (s + lap > from + 1e-6 && s + lap < end - 1e-6) out.push([s + lap, p]);
    return out.sort((a, b) => a[0] - b[0]).map(([, p]) => p);
  };
  const a = along(line[0], page);
  const b = along(line[line.length - 1], page);
  const one = [...line, ...walk(b, a)];
  const two = [...[...line].reverse(), ...walk(a, b)];
  const [s1, s2] = [areaOf(one), areaOf(two)];
  if (Math.abs(s1 - s2) > 0.06 * w * h) return s1 < s2 ? one : two;
  const low = (r: P[]) => {
    const b2 = boxOf(r);
    return (b2.x0 + b2.x1) / w + (b2.y0 + b2.y1) / h;
  };
  return low(one) > low(two) ? one : two;
}

/** 곧은 선을 페이지 양쪽 테두리까지 늘인 것 */
function acrossPage(a: P, b: P, { width: w, height: h }: Size): [P, P] | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  let t0 = -Infinity;
  let t1 = Infinity;
  for (const [o, d, max] of [
    [a[0], dx, w],
    [a[1], dy, h],
  ]) {
    if (Math.abs(d) < 1e-9) {
      if (o < 0 || o > max) return null;
      continue;
    }
    const u = (0 - o) / d;
    const v = (max - o) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t1 > t0 ? [[a[0] + dx * t0, a[1] + dy * t0], [a[0] + dx * t1, a[1] + dy * t1]] : null;
}

/** 페이지 테두리에서 가장 가까운 점과 거리 */
function toEdge([x, y]: P, { width: w, height: h }: Size): { at: P; d: number } {
  const cx = Math.max(0, Math.min(w, x));
  const cy = Math.max(0, Math.min(h, y));
  const list: P[] = [[cx, 0], [w, cy], [cx, h], [0, cy]];
  const at = list.reduce((s, q) => (dist(q, [x, y]) < dist(s, [x, y]) ? q : s));
  return { at, d: x <= 0 || y <= 0 || x >= w || y >= h ? 0 : dist(at, [x, y]) };
}

const OPEN = new Set<ShapeSpec["kind"]>(["line", "arrow", "arrow2", "arc"]);

function curvePts(spec: ShapeSpec, page: Size): P[] {
  const path = shapePathsPx({ ...spec, kind: "line" }, page, 1)[0];
  if (path?.length > 2) return path;
  const [a, b] = lineEnds(spec, page);
  return [a, curveMid(spec, page), b];
}

/** 두르다 멈춘 자국(화면 px, page는 화면에 보이는 페이지 크기) → 반듯한 고리. 모르는 모양이면 null (그은 그대로) */
export function tidyCut(px: P[], page: Size): CutShape | null {
  const len = lengthOf(px);
  if (len < MIN_LEN) return null;
  const small = diagOf(px) < 28;
  const r = holdResult(px, page, 2, small);
  const loop = closeLoop(px);
  // 여러 모난 도형(ㄴ자 등)은 변을 다시 맞춘다 — 가로·세로가 딱 맞게
  const poly = loop && (r?.type !== "shape" || r.spec.kind === "polygon") ? fitPolygon(loop) : null;
  if (poly) return { ring: poly, how: "polygon" };
  if (r?.type === "shape" && !OPEN.has(r.spec.kind)) {
    const outline = shapePathsPx(r.spec, page, 2, true)[0] ?? [];
    const ring = outline.length > 1 && dist(outline[0], outline[outline.length - 1]) < 1e-6 ? outline.slice(0, -1) : outline;
    if (ring.length > 2) return { ring, how: "shape" };
  }
  if (loop) return { ring: smoothLoop(loop), how: "smooth" };

  const ends: [P, P] = [px[0], px[px.length - 1]];
  const straight = r?.type === "line" || (r?.type === "curve" && r.straight) || (r?.type === "shape" && r.spec.kind === "line" && !r.spec.curve);
  if (straight) {
    if (dist(...ends) < LINE_MIN * page.width) return null;
    // 가로·세로에서 4° 안이면 딱 맞춘다
    const [a, b] = ends;
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const near = Math.round(t / (Math.PI / 2)) * (Math.PI / 2);
    const m: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const u = Math.abs(t - near) < (4 * Math.PI) / 180 ? near : t;
    const line = acrossPage(m, [m[0] + Math.cos(u), m[1] + Math.sin(u)], page);
    return line ? { ring: splitRing(line, page), how: "split" } : null;
  }
  const line = r?.type === "smooth" ? r.pts : r?.type === "curve" ? curvePts(r.spec, page) : null;
  if (!line || line.length < 3) return null;
  const e0 = toEdge(line[0], page);
  const e1 = toEdge(line[line.length - 1], page);
  const near = EDGE * page.width;
  if (e0.d <= near && e1.d <= near) return { ring: splitRing([e0.at, ...line, e1.at], page), how: "split" };
  // 페이지 안에서 끝난 곡선은 아직 다 두르지 않은 것 — 그은 그대로 이어 간다
  return null;
}

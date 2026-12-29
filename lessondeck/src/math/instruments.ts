import type { Placed } from "../lib/mathTools";
import type { PageSize } from "../ink/geometry";
import { hasShape, lineEnds, shapeFrame, shapePathsPx } from "../ink/shapes";
import type { Stroke } from "../ink/types";

// 자·삼각자·각도기·컴퍼스의 기하 (v0.80, SPEC 6장 "수학 도구"). 길이는 모두 cm, 도구 안 좌표는 x 오른쪽 · y 아래.

export type P = [number, number];

/** 1cm의 페이지 px: 종이를 A4로 본다 (세로 페이지 가로 21cm, 가로 페이지 가로 29.7cm) */
export const pxPerCm = (page: PageSize): number => page.width / (page.height >= page.width ? 21 : 29.7);

export interface Edge {
  a: P;
  b: P;
  /** 바깥쪽 (길이 1) */
  n: P;
  /** a가 0인 눈금이 있다 */
  ticks?: true;
}

/** 자의 폭과 양 끝 여유 */
export const RULER_W = 2.4;
export const RULER_END = 0.45;
/** 각도기 밑변 아래 띠 */
export const PROTRACTOR_BASE = 0.5;
/** 컴퍼스 다리 길이와 가장 낮은 높이 */
const LEG = 5.2;
const LOW = 1.7;

const RAD = Math.PI / 180;
const turn = ([x, y]: P, deg: number): P => {
  const [c, s] = [Math.cos(deg * RAD), Math.sin(deg * RAD)];
  return [x * c - y * s, x * s + y * c];
};
export const toWorld = (t: Placed, p: P): P => {
  const [x, y] = turn(p, t.rot);
  return [t.x + x, t.y + y];
};
export const toLocal = (t: Placed, p: P): P => turn([p[0] - t.x, p[1] - t.y], -t.rot);

/** 삼각자의 세 꼭짓점: 직각 · 눈금 변의 끝 · 위 */
export function triangle(t: Placed): [P, P, P] {
  const w = t.size * Math.cos((t.kind === "set45" ? 45 : 30) * RAD);
  const h = t.size * Math.sin((t.kind === "set45" ? 45 : 30) * RAD);
  const s = t.flip ? -1 : 1;
  return [
    [(-w / 3) * s, h / 3],
    [((2 * w) / 3) * s, h / 3],
    [(-w / 3) * s, (-2 * h) / 3],
  ];
}

/** 대고 그을 수 있는 곧은 변 (도구 안 좌표) */
export function toolEdges(t: Placed): Edge[] {
  if (t.kind === "ruler")
    return [
      { a: [-t.size / 2, 0], b: [t.size / 2, 0], n: [0, -1], ticks: true },
      { a: [-t.size / 2 - RULER_END, RULER_W], b: [t.size / 2 + RULER_END, RULER_W], n: [0, 1] },
    ];
  if (t.kind === "protractor") return [{ a: [-t.size, PROTRACTOR_BASE], b: [t.size, PROTRACTOR_BASE], n: [0, 1] }];
  if (t.kind === "compass") return [];
  const [a, b, c] = triangle(t);
  const s = t.flip ? -1 : 1;
  const len = Math.hypot(b[0] - c[0], b[1] - c[1]);
  return [
    { a, b, n: [0, 1], ticks: true },
    { a, b: c, n: [-s, 0], ticks: true },
    { a: b, b: c, n: [((b[1] - c[1]) / len) * s, -Math.abs(b[0] - c[0]) / len] },
  ];
}

const along = (e: Edge, p: P) => {
  const len = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
  const [ux, uy] = [(e.b[0] - e.a[0]) / len, (e.b[1] - e.a[1]) / len];
  return { len, u: (p[0] - e.a[0]) * ux + (p[1] - e.a[1]) * uy, off: (p[0] - e.a[0]) * e.n[0] + (p[1] - e.a[1]) * e.n[1], at: (u: number): P => [e.a[0] + ux * u, e.a[1] + uy * u] };
};

/** p(도구 안)에서 reach 안에 있는 가장 가까운 변의 번호 */
export function nearEdge(t: Placed, p: P, reach: number): number | null {
  let best: { i: number; d: number } | null = null;
  toolEdges(t).forEach((e, i) => {
    const { len, u, off } = along(e, p);
    const d = Math.hypot(off, Math.max(0, -u, u - len));
    if (d <= reach && (!best || d < best.d)) best = { i, d };
  });
  return best ? (best as { i: number }).i : null;
}

const mm = (v: number) => Math.round(v * 10) / 10;

/** 변 위의 자리(cm): 눈금 변은 1mm에, points(도구 안)가 가까우면 그 자리에 붙는다 */
export function edgeSpot(e: Edge, p: P, points: P[] = [], near = 0.22): number {
  const { len, u } = along(e, p);
  let best: number | null = null;
  for (const q of points) {
    const a = along(e, q);
    if (Math.abs(a.off) > near || a.u < -0.01 || a.u > len + 0.01 || Math.abs(a.u - u) > near) continue;
    if (best === null || Math.abs(a.u - u) < Math.abs(best - u)) best = a.u;
  }
  return Math.min(len, Math.max(0, best ?? (e.ticks ? mm(u) : u)));
}

/** 변 위의 자리 → 그을 점: 선 굵기의 절반만큼 변 바깥에 (실제로 펜을 댄 것처럼) */
export const edgePoint = (e: Edge, u: number, out: number): P => {
  const [x, y] = along(e, [0, 0]).at(u);
  return [x + e.n[0] * out, y + e.n[1] * out];
};

/** 각을 15°마다 붙인다 (2° 안) */
export function snapTurn(deg: number): number {
  const near = Math.round(deg / 15) * 15;
  const v = Math.abs(deg - near) < 2 ? near : Math.round(deg * 2) / 2;
  return ((((v + 180) % 360) + 360) % 360) - 180;
}

/** 보여 줄 기울기: 가로에서 시계 반대 방향 */
export function tiltLabel(t: Placed): number {
  const v = ((-t.rot % 360) + 360) % 360;
  return Math.round((t.kind === "ruler" ? v % 180 : v > 180 ? v - 360 : v) * 10) / 10;
}

/**
 * 다른 도구의 변에 붙이기: 두 변이 거의 나란하고(4° 안) 마주 보며 가까우면(0.3cm) 딱 맞춘다 —
 * 삼각자를 자에 대고 밀어 평행선·수선을 긋는다.
 */
export function dockTool(t: Placed, others: Placed[]): Placed | null {
  let best: { d: number; to: Placed } | null = null;
  for (const e of toolEdges(t)) {
    const n = turn(e.n, t.rot);
    for (const o of others)
      for (const f of toolEdges(o)) {
        const m = turn(f.n, o.rot);
        const diff = Math.atan2(n[0] * -m[1] - n[1] * -m[0], -(n[0] * m[0] + n[1] * m[1])) / RAD;
        if (Math.abs(diff) > 4) continue;
        const spun: Placed = { ...t, rot: t.rot + diff };
        const [a, b] = [toWorld(spun, e.a), toWorld(spun, e.b)];
        const [fa, fb] = [toWorld(o, f.a), toWorld(o, f.b)];
        const off = (a[0] - fa[0]) * m[0] + (a[1] - fa[1]) * m[1];
        const len = Math.hypot(fb[0] - fa[0], fb[1] - fa[1]);
        const u = [a, b].map((p) => ((p[0] - fa[0]) * (fb[0] - fa[0]) + (p[1] - fa[1]) * (fb[1] - fa[1])) / len);
        // 변끼리 1cm는 겹쳐야
        if (Math.abs(off) > 0.3 || Math.min(len, Math.max(...u)) - Math.max(0, Math.min(...u)) < 1) continue;
        if (!best || Math.abs(off) < best.d) best = { d: Math.abs(off), to: { ...spun, x: spun.x - m[0] * off, y: spun.y - m[1] * off } };
      }
  }
  return best ? (best as { to: Placed }).to : null;
}

/** 변을 점에 맞추기: 두 점이 한 변 가까이 있으면 두 점을 지나게(각도까지), 하나면 그 점에 닿게 */
export function alignTool(t: Placed, points: P[], near = 0.22): Placed | null {
  let best: { n: number; d: number; to: Placed } | null = null;
  for (const e of toolEdges(t)) {
    const hits = points
      .map((w) => ({ w, ...along(e, toLocal(t, w)) }))
      .filter((h) => Math.abs(h.off) <= near && h.u >= -0.05 && h.u <= h.len + 0.05)
      .sort((a, b) => a.u - b.u);
    if (!hits.length) continue;
    const [p, q] = [hits[0], hits[hits.length - 1]];
    let to = t;
    const two = q.u - p.u > 1;
    if (two) {
      const now = Math.atan2(e.b[1] - e.a[1], e.b[0] - e.a[0]) / RAD + t.rot;
      const want = Math.atan2(q.w[1] - p.w[1], q.w[0] - p.w[0]) / RAD;
      to = { ...t, rot: t.rot + ((((want - now + 180) % 360) + 360) % 360) - 180 };
    }
    const nearest = two ? p : hits.reduce((a, b) => (Math.abs(b.off) < Math.abs(a.off) ? b : a));
    const off = along(e, toLocal(to, nearest.w)).off;
    const [nx, ny] = turn(e.n, to.rot);
    to = { ...to, x: to.x + nx * off, y: to.y + ny * off };
    const n = two ? 2 : 1;
    if (!best || n > best.n || (n === best.n && Math.abs(nearest.off) < best.d)) best = { n, d: Math.abs(nearest.off), to };
  }
  return best ? (best as { to: Placed }).to : null;
}

/** 가까운 점 (cm) */
export function nearPoint(p: P, points: P[], near = 0.22): P | null {
  let best: P | null = null;
  let d = near;
  for (const q of points) {
    const k = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (k <= d) [best, d] = [q, k];
  }
  return best;
}

/** 컴퍼스의 꼭지: 바늘 (0,0) · 연필 (r, 0) 위쪽 */
export const hinge = (r: number): P => [r / 2, -Math.max(LOW, Math.sqrt(Math.max(0, LEG * LEG - (r * r) / 4)))];

/** 이 페이지에서 도구가 달라붙을 점 (cm): 선의 끝 · 꼭짓점 · 원과 호의 중심 · 콕 찍은 점 · 도형끼리 만나는 점 */
export function snapPoints(strokes: Stroke[], page: PageSize): P[] {
  const u = pxPerCm(page);
  const out: P[] = [];
  const add = (x: number, y: number) => {
    const p: P = [x / u, y / u];
    if (!out.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.03)) out.push(p);
  };
  const paths: P[][] = [];
  for (const s of strokes) {
    if (s.tool !== "pen") continue;
    if (!hasShape(s)) {
      const xs = s.points.map((q) => q[0] * page.width);
      const ys = s.points.map((q) => q[1] * page.height);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      if (Math.max(x1 - x0, y1 - y0) < u * 0.2) add((x0 + x1) / 2, (y0 + y1) / 2);
      continue;
    }
    const k = s.shape.kind;
    if (k === "line" || k === "arrow" || k === "arrow2") {
      if (s.shape.curve) continue;
      const ends = lineEnds(s.shape, page);
      ends.forEach(([x, y]) => add(x, y));
      paths.push(ends);
    } else if (k === "ellipse" || k === "arc" || k === "sector") {
      const f = shapeFrame(s.shape, page);
      add(f.cx, f.cy);
      const path = shapePathsPx(s.shape, page, 1)[0];
      if (k !== "ellipse") for (const i of k === "sector" ? [1, path.length - 2] : [0, path.length - 1]) add(...path[i]);
      paths.push(path);
    } else if (k === "polygon" || k === "rect" || k === "triangle") {
      const path = shapePathsPx(s.shape, page, 1)[0];
      path.forEach(([x, y]) => add(x, y));
      paths.push(path);
    }
  }
  // 만나는 점은 나중에 그린 도형 14개까지만
  const recent = paths.slice(-14);
  for (let i = 0; i < recent.length; i++) for (let j = i + 1; j < recent.length; j++) for (const p of crossings(recent[i], recent[j])) add(...p);
  return out;
}

function crossings(a: P[], b: P[]): P[] {
  const out: P[] = [];
  const box = (q: P[]) => [Math.min(...q.map((p) => p[0])), Math.max(...q.map((p) => p[0])), Math.min(...q.map((p) => p[1])), Math.max(...q.map((p) => p[1]))];
  const [A, B] = [box(a), box(b)];
  if (A[0] > B[1] || B[0] > A[1] || A[2] > B[3] || B[2] > A[3]) return out;
  for (let i = 1; i < a.length; i++) {
    const [x1, y1] = a[i - 1];
    const [dx, dy] = [a[i][0] - x1, a[i][1] - y1];
    for (let j = 1; j < b.length; j++) {
      const [x3, y3] = b[j - 1];
      const [ex, ey] = [b[j][0] - x3, b[j][1] - y3];
      const det = dx * ey - dy * ex;
      if (Math.abs(det) < 1e-9) continue;
      const t = ((x3 - x1) * ey - (y3 - y1) * ex) / det;
      const s = ((x3 - x1) * dy - (y3 - y1) * dx) / det;
      if (t >= 0 && t <= 1 && s >= 0 && s <= 1) out.push([x1 + dx * t, y1 + dy * t]);
    }
  }
  return out;
}

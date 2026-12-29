import type { InkPoint } from "./types";

// 정말로 같은 굵기인 획 (v0.78, SPEC 5장 "고른 굵기 획 — 정말로 같은 굵기")
// perfect-freehand 외곽선은 thinning 0이어도 급하게 꺾이거나 되돌아가는 곳에서 바깥 점을 건너뛰고 이어 그려, 굵기가 40~80%로
// 얇아졌다(필압을 껐는데 필압이 남은 것처럼 보임). 여기서는 점을 지나는 매끈한 곡선에 어디서나 같은 굵기인 띠를 두른다.
// - 가운데 선: 점을 지나는 곡선(centripetal Catmull-Rom — 듬성한 점에서도 고리·뾰족점이 생기지 않음)을 잘게 나눈 꺾은선
// - 띠: 꺾은선 양쪽으로 반지름만큼, 바깥쪽 이음은 둥글게, 안쪽 이음은 (급하게 휘면) 꺾인 점을 거쳐 — nonzero로 칠하면 구멍이 없다
// - 양 끝: 같은 굵기의 반원

type P = [number, number];

/** 곡선·둥근 이음을 꺾은선으로 바꿀 때 벗어나도 되는 거리 (px) */
const FLAT_TOL = 0.02;
/** 이보다 가까운 점은 하나로 (px) */
const MIN_GAP = 0.02;
/** 이음의 꺾임이 이보다 작으면(rad) 점 하나로 */
const MITER_MAX = 0.2;

/** 점을 지나는 매끈한 곡선을 꺾은선으로 (radius: 띠의 바깥 가장자리도 매끈하게) */
export function curveThrough(pts: P[], radius = 0): P[] {
  const n = pts.length;
  if (n < 3) return pts;
  const out: P[] = [pts[0]];
  const knot = (a: P, b: P) => Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1]));
  for (let i = 0; i < n - 1; i++) {
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const d = knot(p1, p2);
    /** 점에서의 접선 × 이 토막의 매듭 길이 (끝 점은 현의 방향) */
    const tangent = (a: P | undefined, b: P, c: P | undefined): P => {
      if (!a || !c) return [p2[0] - p1[0], p2[1] - p1[1]];
      const d0 = knot(a, b);
      const d1 = knot(b, c);
      const f = (k: 0 | 1) => ((b[k] - a[k]) / d0 - (c[k] - a[k]) / (d0 + d1) + (c[k] - b[k]) / d1) * d;
      return [f(0), f(1)];
    };
    const m1 = tangent(pts[i - 1], p1, p2);
    const m2 = tangent(p1, p2, pts[i + 2]);
    const len = d * d;
    const turn = Math.abs(angleBetween(m1, [p2[0] - p1[0], p2[1] - p1[1]])) + Math.abs(angleBetween([p2[0] - p1[0], p2[1] - p1[1]], m2));
    // 원호로 보면 현에서 벗어나는 만큼: 가운데 선은 길이 × 꺾임 / 8n², 띠 가장자리는 반지름 × 꺾임² / 8n²
    const steps = Math.min(16, Math.max(1, Math.ceil(Math.sqrt((len * turn + radius * turn * turn) / (8 * FLAT_TOL)))));
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const h1 = 2 * t3 - 3 * t2 + 1;
      const h2 = t3 - 2 * t2 + t;
      const h3 = -2 * t3 + 3 * t2;
      const h4 = t3 - t2;
      out.push([h1 * p1[0] + h2 * m1[0] + h3 * p2[0] + h4 * m2[0], h1 * p1[1] + h2 * m1[1] + h3 * p2[1] + h4 * m2[1]]);
    }
    out.push(p2);
  }
  return out;
}

/**
 * 필압이 있는 점을 지나는 매끈한 곡선 (v0.79): 새로 넣은 점의 필압은 앞뒤 점 사이를 길이로 나눈 값.
 * 휘갈겨 쓰면 점이 2px씩 떨어져, 1~3px 고리가 각지게 이어지고 외곽선이 모서리를 안쪽으로 깎아 글자가 작아졌다
 */
export function inkCurve(pts: InkPoint[], radius: number): InkPoint[] {
  const n = pts.length;
  if (n < 3) return pts;
  const line = curveThrough(pts.map((q): P => [q[0], q[1]]), radius);
  if (line.length === n) return pts;
  const out: InkPoint[] = [];
  let k = 0;
  for (let i = 0; i < line.length; i++) {
    const [x, y] = line[i];
    if (x === pts[k][0] && y === pts[k][1]) {
      out.push(pts[k]);
      if (k < n - 1) k++;
      continue;
    }
    const a = pts[k - 1];
    const b = pts[k];
    const da = Math.hypot(x - a[0], y - a[1]);
    const db = Math.hypot(x - b[0], y - b[1]);
    out.push([x, y, a[2] + (b[2] - a[2]) * (da / Math.max(1e-9, da + db))]);
  }
  return out;
}

/** u → v로 꺾인 각 (rad, 부호 있음) */
function angleBetween(u: P, v: P): number {
  return Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);
}

/** 아주 가까운 점을 하나로 (끝 점은 남긴다) */
function dedupe(pts: P[]): P[] {
  const out: P[] = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > MIN_GAP) out.push(p);
  }
  const last = pts[pts.length - 1];
  if (out.length > 1 && last) out[out.length - 1] = last;
  return out;
}

/** 둥근 이음·반원을 나누는 각 (rad) */
const arcStep = (r: number) => Math.min(0.6, Math.max(0.1, 2 * Math.acos(Math.max(0, 1 - FLAT_TOL / Math.max(FLAT_TOL, r)))));

/** 어디서나 굵기 size인 띠의 외곽선 (닫힌 다각형, nonzero로 칠한다). pts: 이미 다듬은 점 (px) */
export function evenOutline(pts: readonly (InkPoint | P)[], size: number): P[] {
  const r = size / 2;
  if (!pts.length || !(r > 0)) return [];
  const line = dedupe(curveThrough(dedupe(pts.map((p): P => [p[0], p[1]])), r));
  const step = arcStep(r);
  /** 중심 c에서 각 a0부터 sweep만큼 도는 호 (두 끝 포함) */
  const arc = (to: P[], c: P, a0: number, sweep: number) => {
    const n = Math.max(1, Math.ceil(Math.abs(sweep) / step));
    for (let k = 0; k <= n; k++) {
      const a = a0 + (sweep * k) / n;
      to.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
    }
  };
  if (line.length === 1) {
    const dot: P[] = [];
    arc(dot, line[0], 0, 2 * Math.PI);
    dot.pop();
    return dot;
  }
  const n = line.length;
  const dir: number[] = [];
  const len: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dir.push(Math.atan2(line[i + 1][1] - line[i][1], line[i + 1][0] - line[i][0]));
    len.push(Math.hypot(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]));
  }
  // 왼쪽(진행 방향 − 90°)과 오른쪽(+ 90°) 가장자리를 처음부터 끝까지 모은다
  const left: P[] = [];
  const right: P[] = [];
  const at = (c: P, a: number): P => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
  const Q = Math.PI / 2;
  left.push(at(line[0], dir[0] - Q));
  right.push(at(line[0], dir[0] + Q));
  for (let i = 1; i < n - 1; i++) {
    const c = line[i];
    const a = dir[i - 1];
    let turn = dir[i] - a;
    if (turn > Math.PI) turn -= 2 * Math.PI;
    else if (turn < -Math.PI) turn += 2 * Math.PI;
    // 오른쪽(+)으로 꺾이면 왼쪽이 바깥
    const outer = turn > 0 ? left : right;
    const inner = turn > 0 ? right : left;
    const so = turn > 0 ? -Q : Q;
    const t = Math.abs(turn);
    if (t <= MITER_MAX) {
      const k = r / Math.cos(t / 2);
      const m = a + turn / 2 + so;
      outer.push([c[0] + k * Math.cos(m), c[1] + k * Math.sin(m)]);
    } else arc(outer, c, a + so, turn);
    // 안쪽: 이음이 토막의 절반을 넘게 먹으면(반지름보다 급하게 휨) 꺾인 점을 거친다 — 안쪽이 뒤집혀 구멍이 나지 않게
    if (t <= MITER_MAX && r * Math.tan(t / 2) <= 0.45 * Math.min(len[i - 1], len[i])) {
      const k = r / Math.cos(t / 2);
      const m = a + turn / 2 - so;
      inner.push([c[0] + k * Math.cos(m), c[1] + k * Math.sin(m)]);
    } else inner.push(at(c, a - so), c, at(c, dir[i] - so));
  }
  const e = line[n - 1];
  const ed = dir[n - 2];
  const out = left;
  // 끝 반원: 왼쪽에서 진행 방향을 거쳐 오른쪽으로
  arc(out, e, ed - Q, Math.PI);
  for (let i = right.length - 1; i > 0; i--) out.push(right[i]);
  // 시작 반원: 오른쪽에서 뒤를 거쳐 왼쪽으로
  arc(out, line[0], dir[0] + Q, Math.PI);
  return out;
}

/** 닫힌 다각형 → SVG path (곧은 선으로) */
export function polygonPath(poly: P[]): string {
  if (!poly.length) return "";
  const f = (n: number) => (Math.round(n * 100) / 100).toString();
  return `M${poly.map(([x, y]) => `${f(x)},${f(y)}`).join("L")}Z`;
}

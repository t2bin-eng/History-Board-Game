// 손그림 도형 흉내 (시험용, 앱에는 들어가지 않음 — SPEC 검증 기록 "도형 보정 넓히기"):
// 꼭짓점이 둥글고, 변이 휘고, 아무 데서나 시작해 지나치거나 덜 닫고, 기울고, 손떨림·출렁임이 있고, 모서리에서 느려진다.

export type Pt = [number, number];

export function rng(seed: number): () => number {
  let s = Math.max(1, Math.floor(seed) % 2147483647);
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647 - 0.5;
  };
}

export interface HandOpts {
  /** 크기 (긴 쪽 px) */
  size: number;
  /** 모서리 둥글기: 이웃 변 길이 대비 (0~0.4) */
  round: number;
  /** 변 휨: 변 길이 대비 */
  bow: number;
  /** 둘레 어디서 시작 (0~1) */
  start: number;
  /** 1 = 딱 닫음, 1.08 = 지나침, 0.93 = 덜 닫음 */
  close: number;
  /** 기울기 (도) */
  tilt: number;
  /** 손떨림 (px) */
  jitter: number;
  /** 크게 출렁임: 크기 대비 */
  wobble: number;
  seed: number;
}

export const DEFAULT_HAND: HandOpts = { size: 200, round: 0.1, bow: 0.02, start: 0, close: 1, tilt: 0, jitter: 1.5, wobble: 0.01, seed: 1 };

/** 닫힌 꺾은선(꼭짓점 순서대로, 가운데 0 근처 단위 크기)을 손으로 그린 길로 */
export function handPolygon(unit: Pt[], o: HandOpts): Pt[] {
  const r = rng(o.seed * 7919 + 13);
  const n = unit.length;
  // 크기: 긴 쪽이 size
  const xs = unit.map((p) => p[0]);
  const ys = unit.map((p) => p[1]);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) || 1;
  const V = unit.map(([x, y]): Pt => [(x * o.size) / span, (y * o.size) / span]);
  // 둘레를 촘촘한 길로: 변마다 둥근 모서리 사이를 곧게(조금 휨), 모서리는 2차 곡선
  const dense: Pt[] = [];
  const cut = (i: number) => {
    const a = V[(i - 1 + n) % n];
    const b = V[i];
    const c = V[(i + 1) % n];
    const la = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const d = Math.min(la, lc) * o.round;
    const p: Pt = [b[0] + ((a[0] - b[0]) / la) * d, b[1] + ((a[1] - b[1]) / la) * d];
    const q: Pt = [b[0] + ((c[0] - b[0]) / lc) * d, b[1] + ((c[1] - b[1]) / lc) * d];
    return { p, q, b };
  };
  const cuts = V.map((_, i) => cut(i));
  for (let i = 0; i < n; i++) {
    const { p, q, b } = cuts[i];
    // 모서리 (느려져 점이 촘촘)
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      dense.push([(1 - t) ** 2 * p[0] + 2 * (1 - t) * t * b[0] + t * t * q[0], (1 - t) ** 2 * p[1] + 2 * (1 - t) * t * b[1] + t * t * q[1]]);
    }
    // 다음 모서리까지 변
    const e = cuts[(i + 1) % n].p;
    const len = Math.hypot(e[0] - q[0], e[1] - q[1]);
    const m = Math.max(2, Math.round(len / 4));
    const nx = -(e[1] - q[1]) / (len || 1);
    const ny = (e[0] - q[0]) / (len || 1);
    const bowSign = r() > 0 ? 1 : -1;
    for (let k = 1; k < m; k++) {
      const f = k / m;
      const bw = Math.sin(f * Math.PI) * o.bow * len * bowSign;
      dense.push([q[0] + (e[0] - q[0]) * f + nx * bw, q[1] + (e[1] - q[1]) * f + ny * bw]);
    }
  }
  return finish(dense, o, r);
}

/** 닫힌 매끈한 곡선 f(t), t ∈ [0, 1) */
export function handCurve(f: (t: number) => Pt, o: HandOpts, samples = 160): Pt[] {
  const r = rng(o.seed * 104729 + 7);
  const raw = Array.from({ length: samples }, (_, i) => f(i / samples));
  const xs = raw.map((p) => p[0]);
  const ys = raw.map((p) => p[1]);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) || 1;
  return finish(
    raw.map(([x, y]): Pt => [(x * o.size) / span, (y * o.size) / span]),
    o,
    r,
  );
}

/** 시작 자리·닫힘·출렁임·기울기·떨림 */
function finish(dense: Pt[], o: HandOpts, r: () => number): Pt[] {
  const total = dense.length;
  const s0 = Math.floor(o.start * total);
  const count = Math.max(3, Math.round(total * o.close));
  const t = (o.tilt * Math.PI) / 180;
  const ph = r() * 10;
  const out: Pt[] = [];
  for (let i = 0; i < count; i++) {
    const [x0, y0] = dense[(s0 + i) % total];
    const u = i / total;
    const wob = o.wobble * o.size;
    const x = x0 + Math.sin(u * 2 * Math.PI * 2.3 + ph) * wob;
    const y = y0 + Math.cos(u * 2 * Math.PI * 1.7 + ph * 1.3) * wob;
    out.push([500 + x * Math.cos(t) - y * Math.sin(t) + r() * o.jitter * 2, 500 + x * Math.sin(t) + y * Math.cos(t) + r() * o.jitter * 2]);
  }
  return out;
}

/** 열린 꺾은선(화살표 등)을 손으로: 변마다 촘촘히, 조금 휨, 떨림 */
export function handOpen(V: Pt[], o: { jitter: number; bow: number; seed: number; tilt?: number; round?: number }): Pt[] {
  const r = rng(o.seed * 7727 + 3);
  const out: Pt[] = [];
  const t = ((o.tilt ?? 0) * Math.PI) / 180;
  const rot = ([x, y]: Pt): Pt => [500 + x * Math.cos(t) - y * Math.sin(t), 500 + x * Math.sin(t) + y * Math.cos(t)];
  for (let i = 1; i < V.length; i++) {
    const a = V[i - 1];
    const b = V[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const m = Math.max(2, Math.round(len / 3));
    const nx = -(b[1] - a[1]) / (len || 1);
    const ny = (b[0] - a[0]) / (len || 1);
    const bs = r() > 0 ? 1 : -1;
    for (let k = i === 1 ? 0 : 1; k <= m; k++) {
      const f = k / m;
      const bw = Math.sin(f * Math.PI) * o.bow * len * bs;
      const [x, y] = rot([a[0] + (b[0] - a[0]) * f + nx * bw, a[1] + (b[1] - a[1]) * f + ny * bw]);
      out.push([x + r() * o.jitter * 2, y + r() * o.jitter * 2]);
    }
  }
  return out;
}

// ── 단위 모양 ──

export const regularPts = (n: number, startDeg: number, radii: number[] = [1]): Pt[] =>
  Array.from({ length: n }, (_, i) => {
    const a = ((startDeg + (360 / n) * i) * Math.PI) / 180;
    const rr = radii[i % radii.length];
    return [Math.cos(a) * rr, Math.sin(a) * rr];
  });

/** 한 번에 그린 오각별: 바깥 꼭짓점을 하나 건너 (0 → 2 → 4 → 1 → 3) */
export const pentagram = (startDeg = -90): Pt[] => {
  const o = regularPts(5, startDeg);
  return [o[0], o[2], o[4], o[1], o[3]];
};

/** 하트 (위 가운데 오목, 아래 뾰족) — 위 오목한 곳에서 시작해 왼쪽으로 */
export const heartCurve = (t: number): Pt => {
  const a = Math.PI + t * 2 * Math.PI * -1;
  // 고전 하트 곡선: x = 16 sin³, y = -(13cos - 5cos2 - 2cos3 - cos4) (화면 아래가 +)
  const s = -a;
  return [16 * Math.sin(s) ** 3, -(13 * Math.cos(s) - 5 * Math.cos(2 * s) - 2 * Math.cos(3 * s) - Math.cos(4 * s))];
};

/** 오른쪽 블록 화살표(⇨) 윤곽 7꼭짓점 */
export const blockArrow = (shaft = 0.3, headLen = 0.4, headW = 0.75): Pt[] => [
  [-0.5, -shaft / 2],
  [0.5 - headLen, -shaft / 2],
  [0.5 - headLen, -headW / 2],
  [0.5, 0],
  [0.5 - headLen, headW / 2],
  [0.5 - headLen, shaft / 2],
  [-0.5, shaft / 2],
];

/** 열린 곡선 f(t) (t 0..1)을 손으로 (v0.65 곡선 다듬기 시험): 긴 쪽 size px, 기울기(도), 떨림(px), 출렁임(크기 대비), 종 모양 속도, 점 간격 step px (기본 3) */
export function handPath(f: (t: number) => Pt, o: { size: number; tilt: number; jitter: number; wobble: number; seed: number; step?: number }): Pt[] {
  const r = rng(o.seed * 31 + 7);
  const raw: Pt[] = Array.from({ length: 400 }, (_, i) => f(i / 399));
  let L = 0;
  for (let i = 1; i < raw.length; i++) L += Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]);
  const xs = raw.map((p) => p[0]), ys = raw.map((p) => p[1]);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) || 1;
  const k = o.size / span;
  const n = Math.max(12, Math.round((L * k) / (o.step ?? 3)));
  const t0 = (o.tilt * Math.PI) / 180;
  const ph = r() * 6, ph2 = r() * 6;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const s = u - Math.sin(2 * Math.PI * u) / (2 * Math.PI); // 종 모양 속도
    const [x, y] = f(s);
    const wx = o.wobble * o.size * Math.sin(s * 9 + ph), wy = o.wobble * o.size * Math.cos(s * 7 + ph2);
    const X = x * k + wx, Y = y * k + wy;
    out.push([500 + X * Math.cos(t0) - Y * Math.sin(t0) + r() * o.jitter * 2, 500 + X * Math.sin(t0) + Y * Math.cos(t0) + r() * o.jitter * 2]);
  }
  return out;
}

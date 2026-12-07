// 곡선 다듬기 (v0.71, SPEC 6장 "곡선 다듬기"): 멈춘 곡선을 쓴 대략의 모양을 바탕으로 반듯하게 — 출렁임마다(휘는 방향이 바뀌는 곳마다)
// 3차 베지어 하나로 맞춰, 마디가 매끈하게(접선이 같게) 이어진 곡선으로 다시 그린다.
// 0.65~0.70의 smoothCurve는 떨림만 걷어 쓴 모양 그대로 두었고, 꺾임을 획 전체 길이에 비례한 폭(길이의 5%)으로 재어
// 세 번 넘게 출렁이는 물결은 마루를 꺾임으로 보고 그대로 두었다(측정: 네 번 출렁임 53/54 그대로).
// 꺾임은 이제 길이와 상관없이 손떨림을 걷어 낸 작은 폭(5~12px)에서 한 점에 모인 꺾임만 — 지그재그·ㄱ·Z·ㄹ 같은 글씨는 그대로.

import { bezier } from "./curveFit";

export type Pt = [number, number];

/** 다듬을 수 있는 가장 짧은 곡선 (그은 길이 px) */
export const FAIR_MIN_LENGTH = 12;
/** 이만큼(도) 넘게 한 점에 모여 꺾인 곳이 있으면 곡선이 아니다 */
const CORNER_DEG = 60;
/** 꺾임을 잴 앞뒤 거리 (px, 떨림이 크면 더 멀리) */
const CORNER_PX = 5;
/** 앞뒤 절반 거리로 재도 이만큼 넘게 돌면 한 점에 모인 꺾임 (soft), HARD 넘게면 틀림없는 꺾임 */
const CORNER_SHARE = 0.65;
const CORNER_HARD_SHARE = 0.8;
/** 양옆이 곧으면 이만큼(도, 앞뒤 h로 잰) 돈 곳도 꺾임 후보 */
const CORNER_SOFT_DEG = 45;
/** 그 꺾임도 앞뒤 절반 거리로 재어 이만큼 넘게 (물결의 둥근 마루는 반쯤) */
const CORNER_SOFT_SHARE = 0.6;
/** 같은 방향으로 이만큼(도) 넘게 돌아야 출렁임 하나 — 더 작은 휨은 손 출렁임으로 보고 이웃에 합친다 */
const MIN_RUN_TURN = 25;
/** 베지어 하나가 맡을 가장 큰 돈 각도 (도): 나선·크게 도는 곡선은 이만큼씩 나눈다 (반원까지는 베지어 하나로 거의 꼭 맞는다) */
const MAX_PIECE_TURN = 170;

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function cumulative(pts: Pt[]): number[] {
  const c = [0];
  for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + dist(pts[i - 1], pts[i]));
  return c;
}

/**
 * 천천히 그은 곳(특히 대고 뗄 때)에 몰린 점들을 그 가운데 하나로: 모은 점들의 평균에서 r px 안의 잇단 점을 모아 평균.
 * 몰린 점의 떨림이 그은 길이를 부풀려(제자리에서 엉킨 길) 끝에 갈고리가 생기고 꺾임으로 보였다
 */
export function declutter(pts: Pt[], r: number): Pt[] {
  const out: Pt[] = [];
  let i = 0;
  while (i < pts.length) {
    const a = pts[i];
    let x = a[0];
    let y = a[1];
    let k = 1;
    // 묶음의 가운데(지금까지의 평균)에서 r 안이면 같은 자리
    while (i + k < pts.length && dist(pts[i + k], [x / k, y / k]) < r) {
      x += pts[i + k][0];
      y += pts[i + k][1];
      k++;
    }
    out.push([x / k, y / k]);
    i += k;
  }
  // 끝점은 쓴 끝 그대로 (마지막 묶음의 평균이 끝에서 조금 안쪽)
  if (out.length > 1 && dist(out[out.length - 1], pts[pts.length - 1]) > r) out.push(pts[pts.length - 1]);
  return out;
}

/** 그은 길이를 따라 ds 간격으로 다시 찍는다 (끝점은 그대로) */
export function resample(pts: Pt[], ds: number): Pt[] {
  const cum = cumulative(pts);
  const L = cum[cum.length - 1];
  const n = Math.max(2, Math.round(L / ds));
  const out: Pt[] = [];
  let j = 1;
  for (let k = 0; k <= n; k++) {
    const s = (L * k) / n;
    while (j < cum.length - 1 && cum[j] < s) j++;
    const seg = cum[j] - cum[j - 1];
    const f = seg > 1e-9 ? (s - cum[j - 1]) / seg : 0;
    const a = pts[j - 1];
    const b = pts[j];
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return out;
}

/**
 * 고른 간격 점들의 가우스 흐리기 (sigma: 점 개수) — 창 안에서 1차식으로 맞춘 값(국소 선형 회귀)이라 끝에서도 안쪽으로 당겨지지 않는다.
 * 끝점을 그대로 두면 떨린 첫 점·끝 점 쪽으로 갈고리가 생겨 꺾임으로 보였다
 */
export function gaussSmooth(pts: Pt[], sigma: number): Pt[] {
  const n = pts.length;
  if (sigma < 0.3 || n < 3) return pts.slice();
  const r = Math.ceil(3 * sigma);
  const w = Array.from({ length: 2 * r + 1 }, (_, k) => Math.exp(-((k - r) ** 2) / (2 * sigma * sigma)));
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    let s0 = 0;
    let s1 = 0;
    let s2 = 0;
    let tx0 = 0;
    let tx1 = 0;
    let ty0 = 0;
    let ty1 = 0;
    for (let j = Math.max(0, i - r); j <= Math.min(n - 1, i + r); j++) {
      const d = j - i;
      const wk = w[d + r];
      s0 += wk;
      s1 += wk * d;
      s2 += wk * d * d;
      tx0 += wk * pts[j][0];
      tx1 += wk * d * pts[j][0];
      ty0 += wk * pts[j][1];
      ty1 += wk * d * pts[j][1];
    }
    const det = s0 * s2 - s1 * s1;
    out.push(det > 1e-9 ? [(s2 * tx0 - s1 * tx1) / det, (s2 * ty0 - s1 * ty1) / det] : [tx0 / s0, ty0 / s0]);
  }
  return out;
}

function angleBetween(v1: Pt, v2: Pt): number {
  const c = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) || 1);
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
}

/** 점들 pts[lo..hi]에 맞춘 곧은 줄: 방향(단위 벡터, 부호 없음)과 줄에서 벗어난 정도(RMS, px) */
function lineFit(pts: Pt[], lo: number, hi: number): { dir: Pt; rms: number } {
  const n = hi - lo + 1;
  let mx = 0;
  let my = 0;
  for (let i = lo; i <= hi; i++) {
    mx += pts[i][0];
    my += pts[i][1];
  }
  mx /= n;
  my /= n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = lo; i <= hi; i++) {
    const dx = pts[i][0] - mx;
    const dy = pts[i][1] - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const lmin = (sxx + syy) / 2 - Math.sqrt(((sxx - syy) / 2) ** 2 + sxy * sxy);
  return { dir: [Math.cos(th), Math.sin(th)], rms: Math.sqrt(Math.max(0, lmin) / n) };
}

/**
 * 고른 간격(ds px) 점들에서 꺾인 곳 (글씨·꺾은선·지그재그). 처음·끝 skip점은 보지 않는다(갈고리). h: 잴 거리(점 개수).
 * 앞뒤 h점으로 잰 꺾임 t가 60° 넘고 앞뒤 h/2로 재도 많이 돌면 한 점에 모인 꺾임 — 고르게 휜 곳(원·나선)은 반만 돈다:
 * - "hard": 80% 넘게 (손으로 그은 지그재그·ㄱ의 모서리)
 * - "soft": 65% 넘게, 또는 양옆이 곧은 꺾임 — 앞뒤 h로 45° 넘게(h/2로 60% 넘게) 돈 곳의 양옆 h~40px를 곧은 줄에 맞춰
 *   둘 다 straightPx 안이고 두 줄이 60° 넘게. 떨림이 모서리를 깎은 ㄱ·ㄴ(57°·71%)과 물결의 좁은 마루(65°·68%)가 여기에 든다
 */
export function sharpCorner(pts: Pt[], h: number, ds: number, skip: number, straightPx: number): "hard" | "soft" | null {
  const hs = Math.max(2, Math.round(h));
  const h2 = Math.max(1, Math.round(hs / 2));
  const far = Math.max(4 * hs, Math.round(40 / ds));
  const turn = (i: number, k: number) => {
    const p = pts[i];
    const a = pts[i - k];
    const b = pts[i + k];
    return angleBetween([p[0] - a[0], p[1] - a[1]], [b[0] - p[0], b[1] - p[1]]);
  };
  const lo = Math.max(hs + 1, skip);
  const hi = Math.min(pts.length - 2 - hs, pts.length - 1 - skip);
  let found: "soft" | null = null;
  for (let i = lo; i < hi; i++) {
    const t = turn(i, hs);
    if (t <= CORNER_SOFT_DEG) continue;
    const share = turn(i, h2) / t;
    if (t > CORNER_DEG && share > CORNER_HARD_SHARE) return "hard";
    if (found) continue;
    if (t > CORNER_DEG && share > CORNER_SHARE) {
      found = "soft";
      continue;
    }
    // 둘레에서 가장 많이 돈 곳에서만 양옆을 본다
    if (turn(i - 1, hs) > t || turn(i + 1, hs) >= t || share < CORNER_SOFT_SHARE) continue;
    const aLo = Math.max(0, i - far);
    const bHi = Math.min(pts.length - 1, i + far);
    if (i - hs - aLo < 2 * hs || bHi - (i + hs) < 2 * hs) continue;
    const a = lineFit(pts, aLo, i - hs);
    const b = lineFit(pts, i + hs, bHi);
    if (a.rms > straightPx || b.rms > straightPx) continue;
    // 두 줄이 이루는 꺾임: 들어오는 방향(a)과 나가는 방향(b)
    const ina: Pt = [pts[i - hs][0] - pts[aLo][0], pts[i - hs][1] - pts[aLo][1]];
    const outb: Pt = [pts[bHi][0] - pts[i + hs][0], pts[bHi][1] - pts[i + hs][1]];
    const da: Pt = a.dir[0] * ina[0] + a.dir[1] * ina[1] < 0 ? [-a.dir[0], -a.dir[1]] : a.dir;
    const db: Pt = b.dir[0] * outb[0] + b.dir[1] * outb[1] < 0 ? [-b.dir[0], -b.dir[1]] : b.dir;
    if (angleBetween(da, db) > CORNER_DEG) found = "soft";
  }
  return found;
}

/**
 * 끝(atEnd) 또는 처음에서 region점 안에 한 점에 모인 꺾임(갈고리)이 있으면 그 끝에서 꺾인 곳까지 점 개수, 없으면 0.
 * 갈고리 끝은 꺾인 곳에서 reach px 넘게 뻗어야 — 천천히 떼며 떨린 점 뭉치(제자리 엉킴)는 갈고리가 아니다
 */
function hookLength(pts: Pt[], h: number, region: number, atEnd: boolean, reach: number): number {
  const n = pts.length;
  const hs = Math.max(2, Math.round(h));
  const h2 = Math.max(1, Math.round(hs / 2));
  const turn = (i: number, k: number) => {
    const p = pts[i];
    const a = pts[i - k];
    const b = pts[i + k];
    return angleBetween([p[0] - a[0], p[1] - a[1]], [b[0] - p[0], b[1] - p[1]]);
  };
  let best = 0;
  let bestT = 0;
  for (let d = hs; d <= Math.round(region); d++) {
    const i = atEnd ? n - 1 - d : d;
    if (i - hs < 0 || i + hs > n - 1) break;
    const t = turn(i, hs);
    const tip = pts[atEnd ? n - 1 : 0];
    if (t > CORNER_DEG && t > bestT && turn(i, h2) > CORNER_SHARE * t && dist(pts[i], tip) > reach) {
      best = d;
      bestT = t;
    }
  }
  return best;
}

/** 점 i의 방향 (단위 벡터). 끝에서는 한쪽 2차 차분(-3f0 + 4f1 - f2)으로 — 한쪽 줄 방향은 휘는 끝에서 늦어 끝이 살짝 거꾸로 휘었다 */
function tangentAt(pts: Pt[], i: number, reach = 2): Pt {
  const n = pts.length;
  const k = Math.max(1, Math.round(reach / 2));
  let v: Pt;
  if (i - reach < 0 && i + 2 * k < n) {
    const [f0, f1, f2] = [pts[i], pts[i + k], pts[i + 2 * k]];
    v = [-3 * f0[0] + 4 * f1[0] - f2[0], -3 * f0[1] + 4 * f1[1] - f2[1]];
  } else if (i + reach > n - 1 && i - 2 * k >= 0) {
    const [f0, f1, f2] = [pts[i], pts[i - k], pts[i - 2 * k]];
    v = [3 * f0[0] - 4 * f1[0] + f2[0], 3 * f0[1] - 4 * f1[1] + f2[1]];
  } else {
    const a = pts[Math.max(0, i - reach)];
    const b = pts[Math.min(n - 1, i + reach)];
    v = [b[0] - a[0], b[1] - a[1]];
  }
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
}

export interface Run {
  /** 이 출렁임이 맡은 점 범위 [a, b] */
  a: number;
  b: number;
  /** 돈 각도 (도, 왼쪽 +) */
  sum: number;
}

/** 휘는 방향이 같은 구간들 (출렁임). 작은 휨은 이웃에 합친다 */
function runsOf(H: Pt[]): Run[] {
  const n = H.length;
  const turn: number[] = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const v1: Pt = [H[i][0] - H[i - 1][0], H[i][1] - H[i - 1][1]];
    const v2: Pt = [H[i + 1][0] - H[i][0], H[i + 1][1] - H[i][1]];
    turn[i] = (Math.atan2(v1[0] * v2[1] - v1[1] * v2[0], v1[0] * v2[0] + v1[1] * v2[1]) * 180) / Math.PI;
  }
  const runs: Run[] = [];
  for (let i = 1; i < n - 1; i++) {
    const last = runs[runs.length - 1];
    const sign = Math.sign(turn[i]);
    if (last && (sign === 0 || Math.sign(last.sum) === 0 || Math.sign(last.sum) === sign)) {
      last.b = i;
      last.sum += turn[i];
    } else runs.push({ a: i, b: i, sum: turn[i] });
  }
  if (!runs.length) return [{ a: 0, b: n - 1, sum: 0 }];
  // 작은 휨부터 이웃과 합친다 (가운데면 앞뒤 둘과 하나로)
  while (runs.length > 1) {
    let j = 0;
    for (let k = 1; k < runs.length; k++) if (Math.abs(runs[k].sum) < Math.abs(runs[j].sum)) j = k;
    if (Math.abs(runs[j].sum) >= MIN_RUN_TURN) break;
    if (j === 0) runs.splice(0, 2, { a: runs[0].a, b: runs[1].b, sum: runs[0].sum + runs[1].sum });
    else if (j === runs.length - 1) runs.splice(j - 1, 2, { a: runs[j - 1].a, b: runs[j].b, sum: runs[j - 1].sum + runs[j].sum });
    else runs.splice(j - 1, 3, { a: runs[j - 1].a, b: runs[j + 1].b, sum: runs[j - 1].sum + runs[j].sum + runs[j + 1].sum });
  }
  runs[0].a = 0;
  runs[runs.length - 1].b = n - 1;
  return runs;
}

/** 나눌 점들: 처음·끝, 출렁임 사이(휘는 방향이 바뀌는 곳), 크게 도는 출렁임은 MAX_PIECE_TURN씩 */
function splitPoints(H: Pt[], runs: Run[]): number[] {
  const first = runs[0].a;
  const last = runs[runs.length - 1].b;
  const cuts = [first];
  for (let j = 0; j < runs.length; j++) {
    const r = runs[j];
    const pieces = Math.ceil(Math.abs(r.sum) / MAX_PIECE_TURN);
    if (pieces > 1) {
      // 돈 각도가 고르게 나뉘는 곳
      let acc = 0;
      let next = 1;
      for (let i = Math.max(1, r.a); i < Math.min(H.length - 1, r.b) && next < pieces; i++) {
        const v1: Pt = [H[i][0] - H[i - 1][0], H[i][1] - H[i - 1][1]];
        const v2: Pt = [H[i + 1][0] - H[i][0], H[i + 1][1] - H[i][1]];
        acc += Math.abs(Math.atan2(v1[0] * v2[1] - v1[1] * v2[0], v1[0] * v2[0] + v1[1] * v2[1]) * 180) / Math.PI;
        if (acc >= (Math.abs(r.sum) * next) / pieces) {
          cuts.push(i);
          next++;
        }
      }
    }
    if (j < runs.length - 1) cuts.push(Math.round((r.b + runs[j + 1].a) / 2));
  }
  cuts.push(last);
  // 너무 가까운 나눔은 하나로
  const out = [cuts[0]];
  for (const c of cuts.slice(1)) if (c - out[out.length - 1] >= 4 || c === last) out.push(c);
  if (out.length > 2 && out[out.length - 1] - out[out.length - 2] < 4) out.splice(out.length - 2, 1);
  return out;
}

export interface Seg {
  p0: Pt;
  c1: Pt;
  c2: Pt;
  p3: Pt;
}

function bezierD1(s: Seg, t: number): Pt {
  const u = 1 - t;
  return [
    3 * u * u * (s.c1[0] - s.p0[0]) + 6 * u * t * (s.c2[0] - s.c1[0]) + 3 * t * t * (s.p3[0] - s.c2[0]),
    3 * u * u * (s.c1[1] - s.p0[1]) + 6 * u * t * (s.c2[1] - s.c1[1]) + 3 * t * t * (s.p3[1] - s.c2[1]),
  ];
}

function bezierD2(s: Seg, t: number): Pt {
  const u = 1 - t;
  return [
    6 * u * (s.c2[0] - 2 * s.c1[0] + s.p0[0]) + 6 * t * (s.p3[0] - 2 * s.c2[0] + s.c1[0]),
    6 * u * (s.c2[1] - 2 * s.c1[1] + s.p0[1]) + 6 * t * (s.p3[1] - 2 * s.c2[1] + s.c1[1]),
  ];
}

const at = (s: Seg, t: number) => bezier(s.p0, s.c1, s.c2, s.p3, t);

/** 두 끝과 두 끝의 방향(t0: 처음에서 나가는 쪽, t1: 끝으로 들어오는 쪽)을 정하고 팔 길이만 최소제곱으로 (Schneider) */
function fitPiece(P: Pt[], t0: Pt, t1: Pt): { seg: Seg; err: number; worst: number } {
  const p0 = P[0];
  const p3 = P[P.length - 1];
  const chord = dist(p0, p3) || 1e-6;
  const cum = cumulative(P);
  const L = cum[cum.length - 1] || 1;
  let us = cum.map((c) => c / L);
  let seg: Seg = { p0, c1: p0, c2: p3, p3 };
  for (let iter = 0; iter < 5; iter++) {
    let c11 = 0;
    let c12 = 0;
    let c22 = 0;
    let x1 = 0;
    let x2 = 0;
    for (let i = 0; i < P.length; i++) {
      const u = us[i];
      const v = 1 - u;
      const b0 = v * v * v;
      const b1 = 3 * v * v * u;
      const b2 = 3 * v * u * u;
      const b3 = u * u * u;
      const a1: Pt = [t0[0] * b1, t0[1] * b1];
      const a2: Pt = [-t1[0] * b2, -t1[1] * b2];
      const d: Pt = [P[i][0] - (b0 + b1) * p0[0] - (b2 + b3) * p3[0], P[i][1] - (b0 + b1) * p0[1] - (b2 + b3) * p3[1]];
      c11 += a1[0] * a1[0] + a1[1] * a1[1];
      c12 += a1[0] * a2[0] + a1[1] * a2[1];
      c22 += a2[0] * a2[0] + a2[1] * a2[1];
      x1 += a1[0] * d[0] + a1[1] * d[1];
      x2 += a2[0] * d[0] + a2[1] * d[1];
    }
    const det = c11 * c22 - c12 * c12;
    let al1 = Math.abs(det) > 1e-12 ? (x1 * c22 - c12 * x2) / det : 0;
    let al2 = Math.abs(det) > 1e-12 ? (c11 * x2 - c12 * x1) / det : 0;
    if (!(al1 > 0.02 * chord) || !(al2 > 0.02 * chord)) al1 = al2 = chord / 3;
    al1 = Math.min(al1, 1.5 * L);
    al2 = Math.min(al2, 1.5 * L);
    seg = { p0, c1: [p0[0] + t0[0] * al1, p0[1] + t0[1] * al1], c2: [p3[0] - t1[0] * al2, p3[1] - t1[1] * al2], p3 };
    // 뉴턴 한 걸음으로 점마다 곡선 위 가장 가까운 t
    us = us.map((u, i) => {
      if (i === 0 || i === P.length - 1) return u;
      const q = at(seg, u);
      const d1 = bezierD1(seg, u);
      const d2 = bezierD2(seg, u);
      const dx = q[0] - P[i][0];
      const dy = q[1] - P[i][1];
      const num = dx * d1[0] + dy * d1[1];
      const den = d1[0] * d1[0] + d1[1] * d1[1] + dx * d2[0] + dy * d2[1];
      const nu = Math.abs(den) > 1e-9 ? u - num / den : u;
      return Math.max(0, Math.min(1, nu));
    });
  }
  let err = 0;
  let worst = Math.floor(P.length / 2);
  for (let i = 1; i < P.length - 1; i++) {
    const e = dist(at(seg, us[i]), P[i]);
    if (e > err) {
      err = e;
      worst = i;
    }
  }
  return { seg, err, worst };
}

/** 다듬은 곡선을 그릴 점들 (약 step px 간격) */
export function sampleSegs(segs: Seg[], step = 2.5): Pt[] {
  const out: Pt[] = [segs[0].p0];
  for (const s of segs) {
    const approx = dist(s.p0, s.c1) + dist(s.c1, s.c2) + dist(s.c2, s.p3);
    const n = Math.max(2, Math.ceil(approx / step));
    for (let k = 1; k <= n; k++) out.push(at(s, k / n));
  }
  return out;
}

/** 점 q에서 꺾은선 poly까지 */
function toPoly(q: Pt, poly: Pt[]): number {
  let m = Infinity;
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i - 1];
    const b = poly[i];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2)) : 0;
    m = Math.min(m, Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy));
  }
  return m;
}

/** 이 획의 손떨림 (px): 점마다 이웃 두 점을 잇는 줄에서 벗어난 거리의 중앙값으로 (꺾인 곳 몇 개는 중앙값에 들지 않는다) */
export function jitterOf(pts: Pt[]): number {
  const d: number[] = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1];
    const b = pts[i + 1];
    const l = dist(a, b);
    if (l < 1e-6) continue;
    const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    d.push(Math.abs(((b[0] - a[0]) * (pts[i][1] - m[1]) - (b[1] - a[1]) * (pts[i][0] - m[0])) / l));
  }
  if (!d.length) return 0;
  d.sort((x, y) => x - y);
  // |N(0, s·√1.5)|의 중앙값 = 0.6745·s·√1.5
  return d[Math.floor(d.length / 2)] / (0.6745 * Math.sqrt(1.5));
}

export interface FairResult {
  /** bezier: 출렁임마다 베지어 하나, wave: 고른 물결(사인)로 */
  kind: "bezier" | "wave";
  segs: Seg[];
  pts: Pt[];
}

/** 고른 물결로 볼 만큼: 마루 사이 간격·마루 높이가 가장 큰 것이 가장 작은 것의 이만큼 안 */
const WAVE_SPREAD = 2.2;

/**
 * 고른 물결 (v0.71): 휘는 방향이 세 번 넘게 바뀌고(가운데 마루 둘 이상), 변곡점들이 거의 한 줄 위에 고른 간격으로 있고, 마루 높이가 비슷하면
 * 그 줄을 축으로 한 사인 물결 — 간격은 변곡점 간격의 평균, 높이는 마루들 높이의 평균. 처음·끝의 덜 그린 마루는 그 물결을 잇되 두 끝은 쓴 끝으로.
 * B: 떨림을 걷어 낸 곡선, H: 크게 흐린 곡선 (같은 점 번호), runs: 출렁임들. 고른 물결이 아니면 null
 */
export function regularWave(B: Pt[], H: Pt[], runs: Run[], ds: number): Pt[] | null {
  // 가운데 마루가 둘 넘게 (변곡점 셋 이상) — 덜 그린 마루 둘 사이에 하나뿐인 곡선(강줄기 등)은 물결이 아니다
  if (runs.length < 4) return null;
  const cut = runs.slice(1).map((r, k) => Math.round((runs[k].b + r.a) / 2));
  const I = cut.map((c) => H[c]);
  // 축: 변곡점들에 맞춘 줄, 획이 나아가는 쪽으로
  let mx = 0;
  let my = 0;
  for (const p of I) {
    mx += p[0] / I.length;
    my += p[1] / I.length;
  }
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of I) {
    sxx += (p[0] - mx) ** 2;
    sxy += (p[0] - mx) * (p[1] - my);
    syy += (p[1] - my) ** 2;
  }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let d: Pt = [Math.cos(th), Math.sin(th)];
  const go: Pt = [I[I.length - 1][0] - I[0][0], I[I.length - 1][1] - I[0][1]];
  if (d[0] * go[0] + d[1] * go[1] < 0) d = [-d[0], -d[1]];
  const nrm: Pt = [-d[1], d[0]];
  const uv = (p: Pt): Pt => [(p[0] - mx) * d[0] + (p[1] - my) * d[1], (p[0] - mx) * nrm[0] + (p[1] - my) * nrm[1]];
  const first = runs[0].a;
  const last = runs[runs.length - 1].b;
  const UV = B.map(uv);
  // 변곡점 간격: u_k ≈ u0 + k·λ (최소제곱)
  const uk = I.map((p) => uv(p)[0]);
  const m = uk.length;
  const kbar = (m - 1) / 2;
  const ubar = uk.reduce((a, b) => a + b, 0) / m;
  let num = 0;
  let den = 0;
  uk.forEach((u, k) => {
    num += (k - kbar) * (u - ubar);
    den += (k - kbar) ** 2;
  });
  const lambda = num / den;
  if (!(lambda > 0)) return null;
  const u0 = ubar - lambda * kbar;
  const gaps = uk.slice(1).map((u, k) => u - uk[k]);
  if (Math.min(...gaps) <= 0 || Math.max(...gaps) > WAVE_SPREAD * Math.min(...gaps)) return null;
  if (uk.some((u, k) => Math.abs(u - (u0 + k * lambda)) > 0.3 * lambda)) return null;
  // 축을 따라 앞으로만 나아가야 (고리·되돌아감은 물결 아님)
  let ahead = -Infinity;
  for (let i = first; i <= last; i++) {
    if (UV[i][0] < ahead - 0.15 * lambda) return null;
    ahead = Math.max(ahead, UV[i][0]);
  }
  // 처음 어림: 가운데 마루 높이 (축에서 가장 먼 곳), 번갈아 위아래
  const humpAmps = (V: (i: number) => number, want0: number): number[] | null => {
    const out: number[] = [];
    for (let k = 0; k + 1 < cut.length; k++) {
      let best = 0;
      for (let i = cut[k]; i <= cut[k + 1]; i++) if (Math.abs(V(i)) > Math.abs(best)) best = V(i);
      if (best === 0 || Math.sign(best) !== want0 * (k % 2 ? -1 : 1)) return null;
      out.push(Math.abs(best));
    }
    return Math.max(...out) > WAVE_SPREAD * Math.min(...out) ? null : out;
  };
  let sign0 = 0;
  for (let i = cut[0]; i <= cut[1]; i++) if (Math.abs(UV[i][1]) > Math.abs(sign0)) sign0 = UV[i][1];
  sign0 = Math.sign(sign0);
  const amps = sign0 ? humpAmps((i) => UV[i][1], sign0) : null;
  if (!amps) return null;
  // 처음·끝 마루도 다 그렸으면(가장 높은 곳이 그 마루 안쪽) 맞추는 데 넣는다
  const complete = (lo: number, hi: number, want: number, edge: number) => {
    let best = 0;
    let at = edge;
    for (let i = lo; i <= hi; i++)
      if (Math.sign(UV[i][1]) === want && Math.abs(UV[i][1]) > Math.abs(best)) {
        best = UV[i][1];
        at = i;
      }
    return Math.abs(at - edge) > 0.25 * Math.abs(hi - lo) && Math.abs(best) <= WAVE_SPREAD * Math.min(...amps);
  };
  const lo = complete(first, cut[0], -sign0, first) ? first : cut[0];
  const hi = complete(cut[cut.length - 1], last, (cut.length % 2 ? -1 : 1) * sign0, last) ? last : cut[cut.length - 1];
  // 사인 물결을 쓴 점에 맞춘다: 축 기울기·축 자리·위상·간격·높이 (변곡점 자리는 곧게 내려가는 곳이라 따라 어긋나기 쉬워,
  // 변곡점만으로 잡은 축은 마루가 한쪽만 큰 물결에서 반 마루 높이까지 치우쳤다)
  const A0 = (sign0 * amps.reduce((a, b) => a + b, 0)) / amps.length;
  const fit = fitSine(UV, lo, hi, [0, 0, u0, lambda, A0]);
  if (!fit) return null;
  const [rot, c, U0, lam, A] = fit;
  if (Math.abs(rot) > 0.35 || Math.abs(lam - lambda) > 0.3 * lambda || Math.abs(U0 - u0) > 0.5 * lambda || Math.sign(A) !== sign0) return null;
  const [ct, st] = [Math.cos(rot), Math.sin(rot)];
  // 맞춘 틀: u' = 축을 따라, v' = 축에서 (UV를 rot 돌리고 c 옮김)
  const F = (p: Pt): Pt => [p[0] * ct + p[1] * st, -p[0] * st + p[1] * ct - c];
  const W = UV.map(F);
  if (!humpAmps((i) => W[i][1], sign0)) return null;
  const amp = Math.abs(A);
  // 변곡점이 축에서 멀면(물결 축이 휘었다) 아님
  if (I.some((p) => Math.abs(F(uv(p))[1]) > 0.6 * amp)) return null;
  const sine = (u: number) => A * Math.sin((Math.PI * (u - U0)) / lam);
  const wave = (u: number): Pt => {
    const v = sine(u) + c;
    const U = u * ct - v * st;
    const V = u * st + v * ct;
    return [mx + U * d[0] + V * nrm[0], my + U * d[1] + V * nrm[1]];
  };
  const uS = W[first][0];
  const uE = W[last][0];
  if (!(uE > uS)) return null;
  // 두 끝은 쓴 끝 그대로: 끝에서 어긋난 만큼을 덜 그린 끝 마루에 걸쳐 부드럽게 풀어 준다 (가운데 물결은 고른 그대로)
  const w0 = wave(uS);
  const w1 = wave(uE);
  const dS: Pt = [B[first][0] - w0[0], B[first][1] - w0[1]];
  const dE: Pt = [B[last][0] - w1[0], B[last][1] - w1[1]];
  const ease = (x: number) => {
    const t = Math.max(0, Math.min(1, x));
    return t * t * (3 - 2 * t);
  };
  // 풀어 주는 길이: 덜 그린 끝 마루 안에서 (반 물결의 절반~하나) — 가운데 마루까지 건드리지 않게
  const uFirst = F(uv(I[0]))[0];
  const uLast = F(uv(I[I.length - 1]))[0];
  const spanS = Math.max(0.5 * lam, Math.min(lam, uFirst - uS));
  const spanE = Math.max(0.5 * lam, Math.min(lam, uE - uLast));
  const shaped = (u: number): Pt => {
    const p = wave(u);
    const a = ease(1 - (u - uS) / spanS);
    const b = ease(1 - (uE - u) / spanE);
    return [p[0] + dS[0] * a + dE[0] * b, p[1] + dS[1] * a + dE[1] * b];
  };
  const fine: Pt[] = [];
  const step = Math.max(0.5, ds);
  for (let u = uS; u < uE; u += step) fine.push(shaped(u));
  fine.push(shaped(uE));
  // 쓴 획과 너무 다르면 아님: 쓴 점이 물결에서 평균 높이의 30%(3px 이상) 안
  let sum = 0;
  let cnt = 0;
  for (let i = first; i <= last; i += 2) {
    sum += Math.abs(W[i][1] - sine(W[i][0]));
    cnt++;
  }
  if (sum / cnt > Math.max(3, 0.3 * amp)) return null;
  return resample(fine, 2.5);
}

/**
 * 사인 물결 v = A·sin(π(u − u0)/λ) 를 (u, v) 점들[lo..hi]에 최소제곱으로 맞춘다 (Levenberg–Marquardt).
 * x = [θ 축 돌림, c 축 옮김, u0, λ, A] — 점을 θ 돌리고 c 옮긴 틀에서 잰다. 맞지 않으면 null
 */
function fitSine(UV: Pt[], lo: number, hi: number, x0: number[]): number[] | null {
  const res = (x: number[], i: number) => {
    const [th, c, u0, lam, A] = x;
    const [u, v] = UV[i];
    const uu = u * Math.cos(th) + v * Math.sin(th);
    const vv = -u * Math.sin(th) + v * Math.cos(th) - c;
    return { uu, vv, r: vv - A * Math.sin((Math.PI * (uu - u0)) / lam) };
  };
  const cost = (x: number[]) => {
    let f = 0;
    for (let i = lo; i <= hi; i++) f += res(x, i).r ** 2;
    return f;
  };
  let x = x0.slice();
  let f = cost(x);
  let mu = 1e-3;
  for (let it = 0; it < 40; it++) {
    const JtJ = Array.from({ length: 5 }, () => [0, 0, 0, 0, 0]);
    const Jtr = [0, 0, 0, 0, 0];
    const [, c, u0, lam, A] = x;
    for (let i = lo; i <= hi; i++) {
      const { uu, vv, r } = res(x, i);
      const ph = (Math.PI * (uu - u0)) / lam;
      const k = (A * Math.cos(ph) * Math.PI) / lam;
      const J = [-uu - k * (vv + c), -1, k, (k * (uu - u0)) / lam, -Math.sin(ph)];
      for (let a = 0; a < 5; a++) {
        Jtr[a] += J[a] * r;
        for (let b = 0; b < 5; b++) JtJ[a][b] += J[a] * J[b];
      }
    }
    let stepped = false;
    for (let tries = 0; tries < 10 && !stepped; tries++) {
      const M = JtJ.map((row, a) => row.map((v, b) => (a === b ? v * (1 + mu) + 1e-9 : v)));
      const dx = solve5(M, Jtr.map((v) => -v));
      const xn = dx ? x.map((v, a) => v + dx[a]) : null;
      const fn = xn && xn[3] > 0 ? cost(xn) : Infinity;
      if (xn && fn < f) {
        const gain = f - fn;
        x = xn;
        f = fn;
        mu = Math.max(1e-7, mu / 3);
        stepped = true;
        if (gain < 1e-7 * f) return x;
      } else mu *= 4;
    }
    if (!stepped) break;
  }
  return x.every(Number.isFinite) ? x : null;
}

/** 5×5 연립방정식 (부분 피벗 가우스 소거) */
function solve5(M: number[][], b: number[]): number[] | null {
  const n = b.length;
  const A = M.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let p = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[p][col])) p = r;
    if (Math.abs(A[p][col]) < 1e-12) return null;
    [A[col], A[p]] = [A[p], A[col]];
    for (let r = col + 1; r < n; r++) {
      const f = A[r][col] / A[col][col];
      for (let k = col; k <= n; k++) A[r][k] -= f * A[col][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = A[r][n];
    for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k];
    x[r] = s / A[r][r];
  }
  return x;
}

/**
 * 멈춘 곡선을 쓴 대략의 모양대로 반듯하게 (v0.71): 떨림을 걷고(σ 2~4px), 크게 흐린 곡선에서 휘는 방향이 바뀌는 곳을 찾아
 * 출렁임마다 베지어 하나 — 크게 도는 곳은 170°씩, 맞지 않으면 가장 먼 곳에서 더 나눈다. 고르게 출렁이면 사인 물결(opts.wave, 기본 켬).
 * 꺾인 곳(글씨)·닫힌 모양이면 null
 */
export function fairCurve(input: Pt[], why?: (reason: string) => void, opts: { wave?: boolean } = {}): FairResult | null {
  const raw = input.filter((p, i) => i === 0 || dist(p, input[i - 1]) > 0.3);
  if (raw.length < 6) return null;
  const clean = declutter(raw, 3);
  const L0 = cumulative(raw)[raw.length - 1];
  if (L0 < FAIR_MIN_LENGTH) return null;
  const xs = raw.map((p) => p[0]);
  const ys = raw.map((p) => p[1]);
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  // 닫힌 모양(끝이 시작 근처로 돌아옴)은 도형 쪽
  if (dist(raw[0], raw[raw.length - 1]) < 0.12 * L0 && L0 > 2 * size) return null;
  const ds = Math.max(0.75, L0 / 900);
  let U = resample(clean.length >= 4 ? clean : raw, ds);
  // 꺾임은 덜 걷어 낸 곡선에서 (몰린 점만 1px로 묶고, 이 획의 떨림만큼만 흐림 — 많이 걷으면 직각 ㄱ이 둥글어져 60°도 안 됐다), 끝(갈고리) 빼고
  const tight = declutter(raw, 1);
  const jit = jitterOf(tight);
  const sigK = Math.min(4, Math.max(1.5, 2.5 * jit));
  const K = gaussSmooth(resample(tight, ds), sigK / ds);
  const skip = Math.round(Math.max(8, 0.04 * L0) / ds);
  const hK = Math.max(CORNER_PX, 3 * sigK) / ds;
  const corner = K.length > 2 * skip + 8 ? sharpCorner(K, hK, ds, skip, 0.3 + 0.3 * jit) : null;
  // 끝의 갈고리(대고 뗄 때 끝 10~15px 안에서 한 점에 모여 꺾인 곳)는 잘라 낸다 — 반대로 휜 것도, 같은 쪽으로 말린 것도
  const hookReach = Math.max(4, 3 * jit);
  const cutS = hookLength(K, hK, Math.max(10, Math.min(0.06 * L0, 15)) / ds, false, hookReach) * ds;
  const cutE = hookLength(K, hK, Math.max(10, Math.min(0.06 * L0, 15)) / ds, true, hookReach) * ds;
  if (cutS || cutE) {
    const a = Math.round(cutS / ds);
    const b = U.length - Math.round(cutE / ds);
    if (b - a > 12) U = U.slice(a, b);
  }
  if (corner === "hard") {
    why?.("꺾임");
    return null;
  }
  // 떨림을 걷어 낸 곡선 (맞출 대상)
  const sigC = Math.min(5, Math.max(2, 0.01 * L0));
  const B = gaussSmooth(U, sigC / ds);
  // 크게 흐린 곡선 (휘는 방향이 바뀌는 곳·방향)
  const sigH = Math.min(12, Math.max(2.5, 0.015 * L0));
  const H = gaussSmooth(U, sigH / ds);
  const runs = runsOf(H);
  // 대고 뗄 때의 짧은 갈고리(길이의 8%·12px 안에서 반대로 휜 끝)는 버린다
  const hook = Math.min(0.08 * L0, 12) / ds;
  if (runs.length >= 2 && runs[0].b - runs[0].a < hook) {
    const at = Math.round((runs[0].b + runs[1].a) / 2);
    runs.shift();
    runs[0].a = at;
  }
  if (runs.length >= 2 && runs[runs.length - 1].b - runs[runs.length - 1].a < hook) {
    const at = Math.round((runs[runs.length - 2].b + runs[runs.length - 1].a) / 2);
    runs.pop();
    runs[runs.length - 1].b = at;
  }
  // 애매한 꺾임(soft)은 휘는 방향이 세 번 넘게 바뀌는 물결이면 좁은 마루로 본다 — 글자의 ㄱ·ㄴ·Z·ㄹ는 두 번 안
  if (corner === "soft" && runs.length < 4) {
    why?.("꺾임 (soft)");
    return null;
  }
  // 고른 물결이면 사인 물결로 (출렁임 높이·간격을 고르게)
  const wave = opts.wave === false ? null : regularWave(B, H, runs, ds);
  if (wave) {
    why?.(`물결 ${runs.length}`);
    return { kind: "wave", segs: [], pts: wave };
  }
  const cuts = splitPoints(H, runs);
  const reach = Math.max(1, Math.round(Math.min(sigH, 6) / ds));
  const tan = (i: number) => tangentAt(H, i, reach);
  const tol = Math.min(10, Math.max(2, 0.035 * size));
  const segs: Seg[] = [];
  const fitRange = (i0: number, i1: number, depth: number) => {
    const P = B.slice(i0, i1 + 1);
    const f = fitPiece(P, tan(i0), tan(i1));
    if (f.err <= tol || i1 - i0 < 10 || depth >= 6) {
      segs.push(f.seg);
      return;
    }
    const m = Math.max(i0 + 5, Math.min(i1 - 5, i0 + f.worst));
    fitRange(i0, m, depth + 1);
    fitRange(m, i1, depth + 1);
  };
  for (let k = 1; k < cuts.length; k++) fitRange(cuts[k - 1], cuts[k], 0);
  if (!segs.length) return null;
  const pts = sampleSegs(segs);
  // 맞춘 곡선이 쓴 획에서 크게 벗어나면 그대로 (맞추지 못한 낙서)
  let worst = 0;
  for (let i = 0; i < raw.length; i += 2) worst = Math.max(worst, toPoly(raw[i], pts));
  if (worst > Math.max(5, 0.09 * size)) {
    why?.(`벗어남 ${worst.toFixed(1)}`);
    return null;
  }
  why?.(`runs ${runs.map((r) => r.sum.toFixed(0)).join(",")} cuts ${cuts.length - 1} segs ${segs.length}`);
  return { kind: "bezier", segs, pts };
}

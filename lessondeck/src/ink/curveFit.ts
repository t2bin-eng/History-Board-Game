// 손으로 그은 곡선 → 매끈한 곡선 (긋다가 멈추면, v0.24, SPEC 6장 "도형 보정").
// 0.23까지는 알아보지 못한 획을 모두 직선으로 바꿔서, 휘어지게 그은 선(밑줄 그은 곳을 가리키는 휜 화살표 등)도 곧아졌다.
// 이제 곧지 않은 획은 두 끝을 지나는 3차 베지어 곡선 하나로 맞춰 본다(Schneider의 곡선 맞추기: 길이 비율로 t를 정하고
// 최소제곱으로 두 조절점을 구한 뒤 뉴턴법으로 t를 다듬음). 끝에서 되꺾인 짧은 날개가 있으면 휜 화살표.
// 곡선 하나로 맞지 않는 획(글씨·낙서)은 null → 그리던 쪽이 예전처럼 직선으로.

export type Pt = [number, number];

export interface CurveGuess {
  kind: "line" | "arrow";
  /** 시작·끝 (페이지 px) */
  a: Pt;
  b: Pt;
  /** 3차 베지어 조절점 (페이지 px). 곧으면 곧은 선의 1/3·2/3 자리 */
  c1: Pt;
  c2: Pt;
  /** 거의 곧음 (직선·곧은 화살표로) */
  straight: boolean;
  /** 화살표의 줄기 점 (다듬은 것, 촉 날개 앞까지) — 쓴 획과 가까운지는 줄기로만 본다 (v0.62) */
  stem?: Pt[];
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * 곧은 선으로 보는 휨 (v0.65): 다듬은 점이 두 끝을 잇는 줄에서 이만큼(줄 길이 대비) 안, 맞춘 곡선이 이만큼 안 — 0.64까지 6%·8%라
 * 일부러 완만하게 휜 곡선(6%)도 멈추면 곧게 펴졌다. 손으로 곧게 그은 선은 대개 3% 안
 */
const STRAIGHT_DEV = 0.04;
/** 곡선 하나로 볼 가장 짧은 획 (그은 길이·두 끝 사이 px, v0.65: 60·40 → 12·10 — 필기하듯 작게 그린 곡선도) */
const CURVE_MIN_LEN = 12;
const CURVE_MIN_CHORD = 10;
const STRAIGHT_BULGE = 0.045;
/** 줄 양쪽으로 출렁이는 획은 0.64까지처럼 6%·8% */
const STRAIGHT_DEV_WAVY = 0.06;
/** 이만큼(px)도 휘지 않았으면 곧은 선 (아주 작은 선의 떨림을 곡선으로 보지 않게, v0.65) */
const STRAIGHT_MIN_PX = 1.5;
const STRAIGHT_BULGE_WAVY = 0.08;
/** 곡선 하나에 있으면 안 되는 꺾임 (도) */
const CURVE_CORNER_DEG = 65;

function smooth(pts: Pt[]): Pt[] {
  return pts.map((p, i) => {
    if (i === 0 || i === pts.length - 1) return p;
    const a = pts[i - 1];
    const b = pts[i + 1];
    return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
  });
}

function cumulative(pts: Pt[]): number[] {
  const out = [0];
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1] + dist(pts[i - 1], pts[i]));
  return out;
}

/** 직선 위 점에서 부호 있는 거리 */
function side(p: Pt, a: Pt, b: Pt): number {
  const l = dist(a, b) || 1;
  return ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l;
}

/**
 * 꺾인 곳이 있는지: 그은 길이를 따라 앞뒤로 길이의 frac(minPx 이상) 떨어진 점으로 잰 꺾임이 deg 넘게.
 * sharp: 그 꺾임이 한 점에 모여 있어야(앞뒤 절반 거리로 재도 70% 넘게) — 물결의 마루처럼 고르게 휜 곳은 꺾임이 아니다
 */
function hasCorner(pts: Pt[], deg: number, minPx = 2, frac = 0.04, sharp = false): boolean {
  const cum = cumulative(pts);
  const L = cum[cum.length - 1];
  const h = Math.max(minPx, frac * L);
  const at = (s: number): Pt => {
    let i = cum.findIndex((c) => c >= s);
    if (i < 0) return pts[pts.length - 1];
    if (i === 0) return pts[0];
    const k = (s - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k];
  };
  const turn = (s: number, w: number) => {
    const p = at(s);
    const a = at(s - w);
    const b = at(s + w);
    const v1: Pt = [p[0] - a[0], p[1] - a[1]];
    const v2: Pt = [b[0] - p[0], b[1] - p[1]];
    const c = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) || 1);
    return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
  };
  for (let s = h; s <= L - h; s += h / 4) {
    const t = turn(s, h);
    if (t > deg && (!sharp || turn(s, h / 2) > 0.7 * t)) return true;
  }
  return false;
}

export function bezier(p0: Pt, c1: Pt, c2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t;
  const b0 = u * u * u;
  const b1 = 3 * u * u * t;
  const b2 = 3 * u * t * t;
  const b3 = t * t * t;
  return [b0 * p0[0] + b1 * c1[0] + b2 * c2[0] + b3 * p3[0], b0 * p0[1] + b1 * c1[1] + b2 * c2[1] + b3 * p3[1]];
}

function bezierD1(p0: Pt, c1: Pt, c2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t;
  return [
    3 * u * u * (c1[0] - p0[0]) + 6 * u * t * (c2[0] - c1[0]) + 3 * t * t * (p3[0] - c2[0]),
    3 * u * u * (c1[1] - p0[1]) + 6 * u * t * (c2[1] - c1[1]) + 3 * t * t * (p3[1] - c2[1]),
  ];
}

function bezierD2(p0: Pt, c1: Pt, c2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t;
  return [
    6 * u * (c2[0] - 2 * c1[0] + p0[0]) + 6 * t * (p3[0] - 2 * c2[0] + c1[0]),
    6 * u * (c2[1] - 2 * c1[1] + p0[1]) + 6 * t * (p3[1] - 2 * c2[1] + c1[1]),
  ];
}

/** 두 끝을 고정하고 t에 맞는 두 조절점 (최소제곱) */
function fitControls(pts: Pt[], ts: number[], p0: Pt, p3: Pt): [Pt, Pt] {
  let a11 = 0;
  let a12 = 0;
  let a22 = 0;
  const r1: Pt = [0, 0];
  const r2: Pt = [0, 0];
  pts.forEach((q, i) => {
    const t = ts[i];
    const u = 1 - t;
    const b0 = u * u * u;
    const b1 = 3 * u * u * t;
    const b2 = 3 * u * t * t;
    const b3 = t * t * t;
    a11 += b1 * b1;
    a12 += b1 * b2;
    a22 += b2 * b2;
    for (const k of [0, 1]) {
      const r = q[k] - b0 * p0[k] - b3 * p3[k];
      r1[k] += b1 * r;
      r2[k] += b2 * r;
    }
  });
  const det = a11 * a22 - a12 * a12;
  const third = (k: number): Pt => [p0[0] + ((p3[0] - p0[0]) * k) / 3, p0[1] + ((p3[1] - p0[1]) * k) / 3];
  if (Math.abs(det) < 1e-9) return [third(1), third(2)];
  return [
    [(a22 * r1[0] - a12 * r2[0]) / det, (a22 * r1[1] - a12 * r2[1]) / det],
    [(a11 * r2[0] - a12 * r1[0]) / det, (a11 * r2[1] - a12 * r1[1]) / det],
  ];
}

/** 점에서 곡선까지 가장 가까운 거리 (곡선을 촘촘히 찍어 잼) */
function nearest(q: Pt, p0: Pt, c1: Pt, c2: Pt, p3: Pt): number {
  let best = Infinity;
  for (let i = 0; i <= 64; i++) best = Math.min(best, dist(q, bezier(p0, c1, c2, p3, i / 64)));
  return best;
}

/** 점들을 지나는 3차 베지어 하나 (끝 고정). 가장 먼 점까지의 어긋남도 */
export function fitCubic(pts: Pt[]): { c1: Pt; c2: Pt; error: number } {
  const p0 = pts[0];
  const p3 = pts[pts.length - 1];
  const cum = cumulative(pts);
  const total = cum[cum.length - 1] || 1;
  const ts = cum.map((c) => c / total);
  let [c1, c2] = fitControls(pts, ts, p0, p3);
  for (let iter = 0; iter < 4; iter++) {
    for (let i = 1; i < pts.length - 1; i++) {
      const t = ts[i];
      const b = bezier(p0, c1, c2, p3, t);
      const d1 = bezierD1(p0, c1, c2, p3, t);
      const d2 = bezierD2(p0, c1, c2, p3, t);
      const dx = b[0] - pts[i][0];
      const dy = b[1] - pts[i][1];
      const den = d1[0] * d1[0] + d1[1] * d1[1] + dx * d2[0] + dy * d2[1];
      if (Math.abs(den) > 1e-9) ts[i] = Math.min(1, Math.max(0, t - (dx * d1[0] + dy * d1[1]) / den));
    }
    [c1, c2] = fitControls(pts, ts, p0, p3);
  }
  let error = 0;
  pts.forEach((q, i) => (error = Math.max(error, dist(q, bezier(p0, c1, c2, p3, ts[i])))));
  return { c1, c2, error };
}

/**
 * 획(페이지 px)이 매끈한 곡선 하나(끝에 화살촉 날개가 있으면 휜 화살표)인지. 거의 곧은 선은 straight로,
 * 곡선 하나로 맞지 않으면(글씨·낙서·지그재그) null
 */
export function recognizeCurve(input: Pt[]): CurveGuess | null {
  const raw = input.filter((p, i) => i === 0 || dist(p, input[i - 1]) > 0.5);
  if (raw.length < 6) return null;
  const pts = smooth(smooth(raw));
  const cum = cumulative(pts);
  const L = cum[cum.length - 1];
  // 글씨 획처럼 작은 것은 곡선으로 보지 않는다
  if (L < CURVE_MIN_LEN) return null;

  // 끝에서 되꺾인 날개 찾기: 뒤쪽 45% 안에서 처음으로 크게(115° 넘게) 꺾인 곳 = 화살촉 끝
  let shaft = pts;
  let kind: CurveGuess["kind"] = "line";
  /** 끝에서 크게 되꺾였는데 화살표가 아님 (날려 쓴 끝·삐침) */
  let hooked = false;
  const h = Math.max(3, L * 0.035);
  const at = (s: number): Pt => {
    let i = cum.findIndex((c) => c >= s);
    if (i < 0) return pts[pts.length - 1];
    if (i === 0) return pts[0];
    const k = (s - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k];
  };
  for (let i = 1; i < pts.length - 1; i++) {
    if (cum[i] < L * 0.55 || L - cum[i] < h) continue;
    const before = at(cum[i] - h);
    const after = at(cum[i] + h);
    const v1: Pt = [pts[i][0] - before[0], pts[i][1] - before[1]];
    const v2: Pt = [after[0] - pts[i][0], after[1] - pts[i][1]];
    const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) || 1);
    if (cos > Math.cos((115 * Math.PI) / 180)) continue;
    // 꺾임은 창(±h) 때문에 조금 일찍 잡히므로, 그 근처에서 줄기 방향으로 가장 멀리 나간 점을 촉 끝으로
    const l1 = Math.hypot(...v1) || 1;
    let k = i;
    for (let j = i; j < pts.length && cum[j] <= cum[i] + 2 * h; j++) {
      const ahead = ((pts[j][0] - before[0]) * v1[0] + (pts[j][1] - before[1]) * v1[1]) / l1;
      const best = ((pts[k][0] - before[0]) * v1[0] + (pts[k][1] - before[1]) * v1[1]) / l1;
      if (ahead > best) k = j;
    }
    if (k >= pts.length - 2) {
      hooked = true;
      break;
    }
    // 날개: 촉 끝 근처에 머물고(줄기의 45% 안), 줄기가 끝나는 방향의 뒤쪽으로, 한쪽이라도 벌어짐
    const tip = pts[k];
    const head = pts.slice(k + 1);
    const stem = pts.slice(0, k + 1);
    const stemLen = cum[k];
    const back = at(Math.max(0, cum[k] - Math.max(h * 2, stemLen * 0.12)));
    const reach = Math.max(...head.map((p) => dist(p, tip)));
    const behind = head.filter((p) => (p[0] - tip[0]) * (back[0] - tip[0]) + (p[1] - tip[1]) * (back[1] - tip[1]) > 0);
    const wing = Math.max(...head.map((p) => Math.abs(side(p, back, tip))));
    // 날개는 양쪽으로 (v0.51): 한쪽만 꺾인 것은 끝을 날려 쓴 글씨(ㅅ·ㅣ 삐침)와 같아, 멈추면 화살표가 됐다. 도형 화살표와 같게
    const wingL = Math.max(0, ...head.map((p) => side(p, back, tip)));
    const wingR = Math.max(0, ...head.map((p) => -side(p, back, tip)));
    const both = Math.min(wingL, wingR) >= Math.max(2, 0.02 * stemLen);
    if (reach <= 0.45 * stemLen && reach >= 4 && behind.length >= head.length * 0.6 && wing >= Math.max(3, 0.03 * stemLen) && both) {
      shaft = stem;
      kind = "arrow";
    } else hooked = true;
    break;
  }
  // 끝을 날려 쓴 획(한쪽으로만 되꺾인 끝)은 곡선 하나가 아니다 (v0.51: 멈추면 휜 선 도형이 됐다)
  if (hooked) return null;

  const a = shaft[0];
  const b = shaft[shaft.length - 1];
  const chord = dist(a, b);
  if (chord < CURVE_MIN_CHORD) return null;
  const shaftLen = cumulative(shaft)[shaft.length - 1];
  // 너무 많이 돌아가는 것(고리·소용돌이)은 곡선 하나가 아님
  if (shaftLen > 2.6 * chord) return null;
  // 꺾인 곳이 있으면 곡선 하나가 아님 (v0.65: 작은 획도 보게 되어 흘려 쓴 ㄱ·ㄴ이 휜 선이 됐다)
  if (hasCorner(shaft, CURVE_CORNER_DEG)) return null;
  const dev = Math.max(...shaft.map((p) => Math.abs(side(p, a, b))));
  const third = (k: number): Pt => [a[0] + ((b[0] - a[0]) * k) / 3, a[1] + ((b[1] - a[1]) * k) / 3];
  const stem = kind === "arrow" ? { stem: shaft } : {};
  // 거의 곧으면 곧은 선 (v0.65: 6% → 4% — 완만하게 휜 곡선이 멈추면 곧게 펴졌다)
  // 줄 양쪽으로 출렁이는 획(물결·손떨림)은 더 넓게 곧은 선으로 — 한쪽으로만 휜 것(일부러 그은 완만한 곡선)만 4%
  const sides = shaft.map((p) => side(p, a, b));
  const oneSided = Math.max(...sides) * Math.min(...sides) >= -Math.pow(0.015 * chord, 2);
  if (dev < Math.max(STRAIGHT_MIN_PX, (oneSided ? STRAIGHT_DEV : STRAIGHT_DEV_WAVY) * chord)) return { kind, a, b, c1: third(1), c2: third(2), straight: true, ...stem };
  const fit = fitCubic(shaft);
  // 다듬기 전 점들도 곡선 가까이 있어야 (지그재그를 다듬어 곡선처럼 만든 것 막기)
  const rawShaft = raw.slice(0, shaft.length);
  const rawErr = Math.max(...rawShaft.map((q) => nearest(q, a, fit.c1, fit.c2, b)));
  const limit = Math.max(2.5, 0.07 * chord);
  if (fit.error > limit || rawErr > limit * 1.4) return null;
  // 맞춘 곡선이 곧은 선에서 거의 벗어나지 않으면(물결·손떨림이 평균으로 사라짐) 곧은 선으로
  let bulge = 0;
  for (let i = 1; i < 32; i++) bulge = Math.max(bulge, Math.abs(side(bezier(a, fit.c1, fit.c2, b, i / 32), a, b)));
  if (bulge < Math.max(STRAIGHT_MIN_PX, (oneSided ? STRAIGHT_BULGE : STRAIGHT_BULGE_WAVY) * chord)) return { kind, a, b, c1: third(1), c2: third(2), straight: true, ...stem };
  return { kind, a, b, c1: fit.c1, c2: fit.c2, straight: false, ...stem };
}

// ── 곡선 다듬기 (v0.65, SPEC 6장 "곡선 다듬기"): 베지어 하나로 맞지 않는 곡선(물결·크게 돌아가는 곡선·길게 휘두른 곡선)도 멈추면
// 쓴 모양 그대로 매끈하게. 획 길이 위 국소 2차 회귀(가우스 무게, LOESS)로 떨림·작은 출렁임만 걷어 낸다 — 2차로 맞추면 굽은 곳이
// 안쪽으로 당겨지지 않고, 양 끝에서도 창을 안쪽으로 옮겨 맞춰 끝의 떨림까지 고르게 된다. 꺾인 곳(글씨·꺾은선)이 있거나 다듬은 모양이
// 쓴 획에서 벗어나면 null (그대로)

/** 다듬을 수 있는 가장 짧은 곡선 (그은 길이 px) */
export const SMOOTH_CURVE_MIN = 12;
/** 이만큼(도) 넘게 꺾인 곳이 있으면 곡선이 아니다 (앞뒤로 그은 길이의 3%·4px 떨어진 점으로 잰다) */
const SMOOTH_CORNER_DEG = 60;

/** 가중 최소제곱 2차식 a + b·u + c·u² 의 a (u는 σ로 나눈 값) */
function quadAt(us: number[], ws: number[], vs: number[]): number {
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  let s3 = 0;
  let s4 = 0;
  let t0 = 0;
  let t1 = 0;
  let t2 = 0;
  for (let i = 0; i < us.length; i++) {
    const u = us[i];
    const w = ws[i];
    const u2 = u * u;
    s0 += w;
    s1 += w * u;
    s2 += w * u2;
    s3 += w * u2 * u;
    s4 += w * u2 * u2;
    t0 += w * vs[i];
    t1 += w * u * vs[i];
    t2 += w * u2 * vs[i];
  }
  // 3×3 [s0 s1 s2; s1 s2 s3; s2 s3 s4] · [a b c] = [t0 t1 t2] — 크라메르
  const det = s0 * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s3 * s2) + s2 * (s1 * s3 - s2 * s2);
  if (Math.abs(det) < 1e-12) return t0 / (s0 || 1);
  const da = t0 * (s2 * s4 - s3 * s3) - s1 * (t1 * s4 - s3 * t2) + s2 * (t1 * s3 - s2 * t2);
  return da / det;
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

/** 멈춘 곡선을 매끈하게 다듬은 점들 (페이지 px, 약 2.5px 간격). 곡선이 아니면 null */
export function smoothCurve(input: Pt[]): Pt[] | null {
  const raw = input.filter((p, i) => i === 0 || dist(p, input[i - 1]) > 0.5);
  if (raw.length < 6) return null;
  const base = smooth(smooth(raw));
  const cum = cumulative(base);
  const L = cum[cum.length - 1];
  if (L < SMOOTH_CURVE_MIN) return null;
  const xs = base.map((p) => p[0]);
  const ys = base.map((p) => p[1]);
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  // 닫힌 모양(끝이 시작 근처로 돌아옴)은 도형 쪽
  if (dist(base[0], base[base.length - 1]) < 0.12 * L && L > 2 * size) return null;
  const at = (s: number): Pt => {
    let i = cum.findIndex((c) => c >= s);
    if (i < 0) return base[base.length - 1];
    if (i === 0) return base[0];
    const k = (s - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
    return [base[i - 1][0] + (base[i][0] - base[i - 1][0]) * k, base[i - 1][1] + (base[i][1] - base[i - 1][1]) * k];
  };
  // 국소 2차 회귀: σ = 그은 길이의 3.5% (3~24px), 창 ±3σ (끝에서는 안쪽으로 옮김)
  const sigma = Math.min(24, Math.max(1.5, 0.035 * L));
  const half = Math.min(3 * sigma, L / 2);
  const n = Math.min(400, Math.max(16, Math.round(L / 2.5)));
  const out: Pt[] = [];
  for (let k = 0; k <= n; k++) {
    const s = (L * k) / n;
    const lo = Math.max(0, Math.min(s - half, L - 2 * half));
    const hi = lo + 2 * half;
    const us: number[] = [];
    const ws: number[] = [];
    const vx: number[] = [];
    const vy: number[] = [];
    for (let i = 0; i < base.length; i++) {
      if (cum[i] < lo - 1e-9 || cum[i] > hi + 1e-9) continue;
      const u = (cum[i] - s) / sigma;
      // 점이 맡은 길이만큼 무게 (촘촘한 곳이 더 세지 않게)
      const share = ((i < base.length - 1 ? cum[i + 1] : cum[i]) - (i > 0 ? cum[i - 1] : cum[i])) / 2 || 1e-6;
      us.push(u);
      ws.push(Math.exp(-(u * u) / 2) * share);
      vx.push(base[i][0]);
      vy.push(base[i][1]);
    }
    out.push(us.length >= 3 ? [quadAt(us, ws, vx), quadAt(us, ws, vy)] : at(s));
  }
  // 꺾인 곳이 있으면 곡선이 아니다 (글씨·지그재그·꺾은선·화살촉): 떨림을 걷어 낸 곡선에서 앞뒤 2σ(4px·길이의 5% 이상) 떨어진 점으로,
  // 꺾임이 한 점에 모여 있을 때만 — 가까이 재면 둥글어진 직각 ㄱ을 놓치고, 떨림이 남은 점으로 재면 물결의 마루를 꺾임으로 봤다.
  // 더 멀리(3σ) 재면 물결의 마루도 꺾임이 된다 (측정: 물결 두 번 30/30·세 번 25/30 다듬고, 직각 ㄱ·ㄴ은 3/30만 — 0.75초 넘게 멈춰 쓰는 글씨는 거의 없다)
  if (hasCorner(out, SMOOTH_CORNER_DEG, Math.max(4, 2 * sigma), 0.05, true)) return null;
  // 쓴 모양 그대로인지: 쓴 점이 다듬은 곡선에서 크기의 4%(3px 이상) 안, 평균 1.5%(1.2px 이상) 안
  let sum = 0;
  let worst = 0;
  for (const q of raw) {
    const d = toPoly(q, out);
    sum += d;
    worst = Math.max(worst, d);
  }
  if (worst > Math.max(2.5, 0.045 * size) || sum / raw.length > Math.max(1, 0.015 * size)) return null;
  return out;
}

/** 다듬은 곡선이 두 끝을 잇는 줄에서 가장 멀리 벗어난 정도 (줄 길이 대비) — 물결·작은 ~ 를 곧은 선과 가리기 (v0.65) */
export function curveBulge(pts: Pt[]): number {
  const a = pts[0];
  const b = pts[pts.length - 1];
  const chord = dist(a, b);
  if (chord < 1e-6) return Infinity;
  return Math.max(...pts.map((p) => Math.abs(side(p, a, b)))) / chord;
}

/** 다듬은 곡선이 줄에서 뚜렷이(줄 길이의 6%, 1.5px 넘게) 벗어나는지 — 곧은 선보다 먼저 곡선으로 */
export function clearlyCurved(pts: Pt[]): boolean {
  const chord = dist(pts[0], pts[pts.length - 1]);
  return curveBulge(pts) * chord > Math.max(STRAIGHT_MIN_PX, 0.06 * chord);
}

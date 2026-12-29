import type { InkPoint } from "./types";

// 떨림 거르기·끝 다듬기 (v0.32, SPEC 5장 "떨림 거르기·끝 다듬기 획")
// - 쓰는 동안: 마지막으로 남긴 점에서 아주 가까운 점은 버린다(손 떨림). 단 진행 방향이 크게 꺾이면 남겨 모서리를 지킨다.
// - 그릴 때: 점을 앞뒤 이웃과 고르게 다듬되 끝으로 갈수록 다듬는 폭을 줄여 맨 끝 점은 그대로 둔다.
//   쓰는 동안에는 새 점이 올 때마다 끝 몇 점만 다시 다듬어지고, 이웃이 다 온 앞쪽 점은 더 바뀌지 않는다.
//   그래서 펜 끝을 늦게 따라가게 하는 streamline을 낮춰도 매끄럽다.

/** 이 값을 가진 획만 새 방식으로 그린다 (Stroke.smooth) */
export const SMOOTH_V2 = 2;

/** 떨림으로 보는 거리 (화면 px) */
export const JITTER_PX = 1;
/** 가까워도 남기는 꺾임: 진행 방향이 30° 넘게 바뀜 (cos 30°) */
const CORNER_COS = Math.cos(Math.PI / 6);
/** 자리 다듬기 폭 (앞뒤 점 수) */
const POS_RADIUS = 2;
/** 필압 다듬기 폭 — 자리보다 넓게: 필압이 튀어도 굵기가 출렁이지 않게 */
const PRESSURE_RADIUS = 3;
/** 이만큼(도) 넘게 꺾인 곳은 모서리: 다듬지 않고, 다듬는 폭이 모서리를 넘지 않는다 */
const CORNER_DEG = 70;
/** 꺾임을 잴 때 앞뒤로 이만큼(px) 떨어진 점을 본다 (촘촘한 점의 작은 떨림을 꺾임으로 보지 않게) */
const CORNER_REACH_PX = 4;

// ── 손떨림 보정 세기 (v0.42, SPEC 5장 "손떨림 보정 세기"·`lessondeck.stabilize`) ──

export type StabilizeLevel = 0 | 1 | 2 | 3 | 4;
export const STABILIZE_KEY = "lessondeck.stabilize";
/**
 * 세기마다 떨림 거르기 거리(화면 px), 옛 앱이 쓰는 다듬는 폭(앞뒤 점 수, `smoothR`), 획 길이로 다듬는 폭(화면 px, v0.64 `smoothSigma`).
 * 끄기(0, v0.64)는 거의 쓴 그대로 — 같은 자리에 겹친 점만 버리고 다듬지 않는다
 */
export const STABILIZE_LEVELS: readonly { id: StabilizeLevel; label: string; tol: number; radius: number; sigma: number }[] = [
  { id: 0, label: "끄기", tol: 0.25, radius: 1, sigma: 0 },
  { id: 1, label: "약하게", tol: 0.6, radius: 1, sigma: 0.6 },
  { id: 2, label: "보통", tol: JITTER_PX, radius: POS_RADIUS, sigma: 1.7 },
  { id: 3, label: "강하게", tol: 1.5, radius: 4, sigma: 3.6 },
  { id: 4, label: "최대", tol: 2, radius: 7, sigma: 7 },
];

export function stabilizeOf(level: StabilizeLevel | undefined) {
  return STABILIZE_LEVELS.find((l) => l.id === level) ?? STABILIZE_LEVELS[1];
}

export function loadStabilize(): StabilizeLevel {
  try {
    const raw = localStorage.getItem(STABILIZE_KEY);
    const n = raw === null || raw.trim() === "" ? NaN : Number(raw);
    return STABILIZE_LEVELS.some((l) => l.id === n) ? (n as StabilizeLevel) : 2;
  } catch {
    return 2;
  }
}

export function saveStabilize(level: StabilizeLevel) {
  try {
    localStorage.setItem(STABILIZE_KEY, String(level));
  } catch {
    // 저장하지 못해도 이번에는 쓴다
  }
}

/** 획에 붙은 다듬는 폭 (없거나 이상하면 보통) */
export function strokeSmoothRadius(smoothR: unknown): number {
  return typeof smoothR === "number" && Number.isInteger(smoothR) && smoothR >= 1 && smoothR <= 8 ? smoothR : POS_RADIUS;
}

/**
 * 펜을 댈 때 획에 붙일 획 길이 다듬는 폭 (v0.64, 페이지 단위 — 페이지 너비 1000): 세기의 화면 px 폭을 지금 화면에 보이는
 * 페이지 너비(px, 확대 포함)로 나눈다. 확대해서 쓴 글씨도 화면에서 보던 만큼만 다듬는다
 */
export function strokeSigmaUnits(level: StabilizeLevel | undefined, pageWidthOnScreen: number): number {
  const sigma = stabilizeOf(level).sigma;
  if (!sigma || !(pageWidthOnScreen > 0)) return 0;
  return Math.round((sigma * 1000 * 1000) / pageWidthOnScreen) / 1000;
}

/** 획의 획 길이 다듬는 폭 (페이지 단위). 없거나 이상하면 null — 0.63까지처럼 점 수로 다듬는다 */
export function strokeSmoothSigma(smoothSigma: unknown): number | null {
  return typeof smoothSigma === "number" && Number.isFinite(smoothSigma) && smoothSigma >= 0 && smoothSigma <= 50 ? smoothSigma : null;
}

interface Pt {
  x: number;
  y: number;
}

/** 마지막으로 남긴 점 뒤로 버린 점 중 가장 멀리 간 것 (남기면 지운다) */
export interface Dropped {
  x: number;
  y: number;
  /** 마지막으로 남긴 점에서의 거리 */
  dist: number;
}

/**
 * 새 점 cand를 남길지 (삼성노트의 떨림 허용 범위와 같은 생각). last는 마지막으로 남긴 점, prev는 그 앞에 남긴 점(없으면 null),
 * dropped는 last 뒤로 버린 점 중 가장 멀리 간 것(없으면 null). 모두 화면 px.
 * - last에서 tol 넘게 떨어지면 남긴다
 * - 이미 버린 점이 있고 tol/5 넘게 움직였는데 진행 방향(prev→last 대비 last→cand)이 30° 넘게 꺾였으면 남긴다(모서리)
 * - 멀리 갔던 점에서 되돌아오는 중이면(작은 갈고리) 남긴다
 * - 그 밖은 버린다. 버리면 dropped를 고쳐 돌려준다 (남기면 null)
 */
export function keepPoint(prev: Pt | null, last: Pt, cand: Pt, dropped: Dropped | null, tol = JITTER_PX): { keep: boolean; dropped: Dropped | null } {
  const dx = cand.x - last.x;
  const dy = cand.y - last.y;
  const d = Math.hypot(dx, dy);
  const keep = { keep: true, dropped: null };
  if (d > tol) return keep;
  const small = tol / 5;
  // 버린 점이 쌓인 뒤의 꺾임: 바로 다음 점은 보지 않는다 (촘촘히 떨리는 점을 모두 모서리로 보지 않게)
  if (dropped && d > small && prev) {
    const px = last.x - prev.x;
    const py = last.y - prev.y;
    const pl = Math.hypot(px, py);
    if (pl > 0 && (px * dx + py * dy) / (pl * d) < CORNER_COS) return keep;
  }
  // 멀리 갔던 점에서 되돌아옴
  if (dropped && dropped.dist > small) {
    const bx = cand.x - dropped.x;
    const by = cand.y - dropped.y;
    if (Math.hypot(bx, by) > small && bx * (dropped.x - last.x) + by * (dropped.y - last.y) < 0) return keep;
  }
  const far = !dropped || d > dropped.dist ? { x: cand.x, y: cand.y, dist: d } : dropped;
  return { keep: false, dropped: far };
}

/** i번 점에서 앞뒤로 reach px 넘게 떨어진 점까지 보고 꺾인 각(도). 양쪽 중 하나라도 그만큼 떨어진 점이 없으면 0 */
function turnDeg(pts: InkPoint[], i: number, reach: number): number {
  const [x, y] = pts[i];
  let a = -1;
  for (let j = i - 1; j >= 0; j--) {
    if (Math.hypot(pts[j][0] - x, pts[j][1] - y) >= reach) {
      a = j;
      break;
    }
  }
  let b = -1;
  for (let j = i + 1; j < pts.length; j++) {
    if (Math.hypot(pts[j][0] - x, pts[j][1] - y) >= reach) {
      b = j;
      break;
    }
  }
  if (a < 0 || b < 0) return 0;
  const ux = x - pts[a][0];
  const uy = y - pts[a][1];
  const vx = pts[b][0] - x;
  const vy = pts[b][1] - y;
  const cos = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy));
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
}

/**
 * 점을 고르게 다듬는다 (페이지 px 점, 새 배열). 첫 점·끝 점은 그대로, 끝에 가까울수록 다듬는 폭이 줄어든다.
 * 무게는 가운데가 무거운 삼각형(폭 2면 1·2·3·2·1). 크게 꺾인 모서리는 그대로 두고 그 너머 점과는 섞지 않는다.
 */
export function smoothPoints(pts: InkPoint[], posRadius = POS_RADIUS, pressureRadius = PRESSURE_RADIUS): InkPoint[] {
  const n = pts.length;
  if (n < 3) return pts.slice();
  // 모서리 찾기: 다듬는 폭이 모서리를 넘지 않게 앞뒤로 가장 가까운 모서리 번호를 둔다
  const corner: boolean[] = new Array(n).fill(false);
  for (let i = 1; i < n - 1; i++) corner[i] = turnDeg(pts, i, CORNER_REACH_PX) > CORNER_DEG;
  const prevCorner: number[] = new Array(n);
  const nextCorner: number[] = new Array(n);
  let c = 0;
  for (let i = 0; i < n; i++) {
    if (corner[i]) c = i;
    prevCorner[i] = c;
  }
  c = n - 1;
  for (let i = n - 1; i >= 0; i--) {
    if (corner[i]) c = i;
    nextCorner[i] = c;
  }
  const out: InkPoint[] = new Array(n);
  for (let i = 0; i < n; i++) {
    if (corner[i]) {
      out[i] = [pts[i][0], pts[i][1], smoothValue(pts, i, Math.min(pressureRadius, i, n - 1 - i))];
      continue;
    }
    // 끝(또는 모서리)까지 남은 점 수만큼만 → 양쪽이 같은 폭이라 끝 점은 그대로, 끝으로 갈수록 덜 다듬는다
    const k = Math.min(posRadius, i - prevCorner[i], nextCorner[i] - i);
    let sx = 0;
    let sy = 0;
    let sw = 0;
    for (let j = -k; j <= k; j++) {
      const w = k + 1 - Math.abs(j);
      sx += pts[i + j][0] * w;
      sy += pts[i + j][1] * w;
      sw += w;
    }
    out[i] = [sx / sw, sy / sw, smoothValue(pts, i, Math.min(pressureRadius, i, n - 1 - i))];
  }
  return out;
}

/** 급하게 휜 곳은 약하게 (v0.78): 다듬는 폭은 휜 반지름의 이만큼까지 — 이 폭이면 되살린 뒤 반지름이 1%쯤만 줄어든다 */
const CURVE_SIGMA = 0.45;

/**
 * 휜 곳에서도 지키는 다듬는 폭 (획의 폭 sigma에 대한 비율): 약하게의 폭 (v0.79 — 0.78은 보통의 폭이라, 휘갈겨 쓴 작은 글씨의
 * 반지름 1~3px 고리가 보통 세기에서도 줄었다). 세기는 획의 smoothR로 안다(보통은 없음 = 2). 약하게·끄기(1)는 1 (줄이지 않음)
 */
export function curveFloor(smoothR: unknown): number {
  const level = STABILIZE_LEVELS.find((l) => l.radius === strokeSmoothRadius(smoothR) && l.sigma > CURVE_FLOOR_PX);
  return level ? CURVE_FLOOR_PX / level.sigma : 1;
}
const CURVE_FLOOR_PX = 0.6;

/** 작은 글씨를 쓰는 중의 떨림 거르기 거리 (v0.79): 세기 값의 40% — 1px씩 거르면 7~10px 글자의 고리·꺾임이 깎였다 */
export function smallTol(tol: number): number {
  return Math.min(tol, Math.max(0.25, tol * 0.4));
}

/**
 * 점마다 다듬는 폭 (v0.78): 앞뒤 sigma px의 현이 꺾인 각으로 휜 반지름 R = sigma ÷ 각(rad)을 재고, 폭을 CURVE_SIGMA × R까지로.
 * 이웃(sigma 안)에서 가장 급한 곳을 따라가 고리에 들고 나는 곳도 같이 약해진다. 강하게·최대가 흘려 쓴 ㅎ·ㄹ의 고리를 줄이지 않게
 */
function curveSigma(pts: InkPoint[], s: number[], sigma: number, floor: number): number[] {
  const n = pts.length;
  /** 획 길이 l 자리 (사이는 곧게) — k부터 앞으로 찾는다 */
  const at = (l: number, k: number): [number, number] => {
    while (k > 0 && s[k] > l) k--;
    while (k < n - 2 && s[k + 1] < l) k++;
    const f = (l - s[k]) / Math.max(1e-9, s[k + 1] - s[k]);
    return [pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f];
  };
  const bend = pts.map((p, i) => {
    const d = Math.min(sigma, s[i], s[n - 1] - s[i]);
    if (d < sigma / 2) return 0;
    const a = at(s[i] - d, i);
    const b = at(s[i] + d, i);
    const ux = p[0] - a[0];
    const uy = p[1] - a[1];
    const vx = b[0] - p[0];
    const vy = b[1] - p[1];
    return Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)) / d;
  });
  return bend.map((_, i) => {
    let k = 0;
    for (let j = i; j >= 0 && s[i] - s[j] <= sigma; j--) k = Math.max(k, bend[j]);
    for (let j = i + 1; j < n && s[j] - s[i] <= sigma; j++) k = Math.max(k, bend[j]);
    return k > 0 ? Math.max(floor, Math.min(sigma, CURVE_SIGMA / k)) : sigma;
  });
}

/**
 * 획 길이(px) 위에서 점 자리를 다듬는다 (v0.64, SPEC 5장 "획 길이로 다듬기"). 페이지 px 점, 새 배열.
 * - 가우스 무게(σ = sigmaPx)를 획 길이로 매긴다: 촘촘한 점(천천히 쓴 곳의 떨림)은 고르게 섞고, 몇 px 떨어진 듬성한 점(빠르게 쓴
 *   곡선)은 섞지 않는다 — 점 수로 다듬으면(smoothPoints) 듬성한 괄호의 굽은 곳이 납작해졌다. 점마다 무게에 그 점이 맡은 길이를 곱한다.
 * - 처음·끝 점과 크게 꺾인 모서리는 그대로. 다듬는 창은 끝·모서리까지 남은 길이만큼만, 양쪽 같게(쓰는 동안 앞쪽 점은 바뀌지 않는다)
 * - 휜 정도 되살리기: 한 번 다듬은 Q를 한 번 더 다듬은 R과 견주어 2Q − R — 곡선이 안쪽으로 당겨진 만큼(≈ σ²/2R)을 되돌린다.
 *   짧은 흔들림은 Q에서 이미 거의 사라져 되살아나지 않는다(주파수 응답 g(2 − g) ≤ 1)
 * - 급하게 휜 곳은 폭을 minSigma까지 줄인다 (v0.78, curveSigma — 기본은 줄이지 않음)
 * 필압은 pressureRadius > 0이면 앞뒤 점 수로 (캘리그래피 펜)
 */
export function smoothAlong(pts: InkPoint[], sigmaPx: number, pressureRadius = 0, minSigma = sigmaPx): InkPoint[] {
  const n = pts.length;
  if (n < 3) return pts.slice();
  const pressure = (i: number) => (pressureRadius > 0 ? smoothValue(pts, i, Math.min(pressureRadius, i, n - 1 - i)) : pts[i][2]);
  if (!(sigmaPx > 0)) return pts.map((p, i): InkPoint => [p[0], p[1], pressure(i)]);
  const corner: boolean[] = new Array(n).fill(false);
  for (let i = 1; i < n - 1; i++) corner[i] = turnDeg(pts, i, CORNER_REACH_PX) > CORNER_DEG;
  const s: number[] = [0];
  for (let i = 1; i < n; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  // 점이 맡은 길이: 앞뒤 이웃까지 거리의 절반씩 (아주 가까운 점도 0은 아니게)
  const share = s.map((_, i) => Math.max(1e-6, ((i < n - 1 ? s[i + 1] : s[i]) - (i > 0 ? s[i - 1] : s[i])) / 2));
  // 점마다 섞을 이웃과 무게 (두 번 다듬기에 같이 쓴다)
  const from: number[] = new Array(n);
  const weights: number[][] = new Array(n);
  const widths = minSigma < sigmaPx ? curveSigma(pts, s, sigmaPx, minSigma) : null;
  let prevCorner = 0;
  const nextCorner: number[] = new Array(n);
  let c = n - 1;
  for (let i = n - 1; i >= 0; i--) {
    if (corner[i]) c = i;
    nextCorner[i] = c;
  }
  for (let i = 0; i < n; i++) {
    if (corner[i]) prevCorner = i;
    const sigma = widths ? widths[i] : sigmaPx;
    const h = corner[i] ? 0 : Math.min(3 * sigma, s[i] - s[prevCorner], s[nextCorner[i]] - s[i]);
    if (h <= 1e-6) {
      from[i] = i;
      weights[i] = [1];
      continue;
    }
    const sg = Math.min(sigma, h / 2);
    let a = i;
    while (a > 0 && s[i] - s[a - 1] <= h) a--;
    let b = i;
    while (b < n - 1 && s[b + 1] - s[i] <= h) b++;
    const w: number[] = [];
    for (let j = a; j <= b; j++) {
      const d = s[j] - s[i];
      w.push(Math.exp(-(d * d) / (2 * sg * sg)) * share[j]);
    }
    from[i] = a;
    weights[i] = w;
  }
  const pass = (src: [number, number][]): [number, number][] =>
    src.map((_, i) => {
      const w = weights[i];
      if (w.length === 1) return src[i];
      let sx = 0;
      let sy = 0;
      let sw = 0;
      for (let k = 0; k < w.length; k++) {
        const q = src[from[i] + k];
        sx += q[0] * w[k];
        sy += q[1] * w[k];
        sw += w[k];
      }
      return [sx / sw, sy / sw];
    });
  const q = pass(pts.map((p): [number, number] => [p[0], p[1]]));
  const r = pass(q);
  return pts.map((p, i): InkPoint => (weights[i].length === 1 ? [p[0], p[1], pressure(i)] : [2 * q[i][0] - r[i][0], 2 * q[i][1] - r[i][1], pressure(i)]));
}

/** i번 점의 필압을 앞뒤 k점과 삼각형 무게로 */
function smoothValue(pts: InkPoint[], i: number, k: number): number {
  let s = 0;
  let sw = 0;
  for (let j = -k; j <= k; j++) {
    const w = k + 1 - Math.abs(j);
    s += pts[i + j][2] * w;
    sw += w;
  }
  return s / sw;
}

/**
 * 예측 좌표 줄이기 (v0.36): 브라우저가 내다본 펜 끝(getPredictedEvents)을 마지막 실제 점에서 maxPx(페이지 CSS px)까지만.
 * 빠르게 긋거나 화면이 바쁠 때 예측이 멀리 튀어, 그리는 동안 끝이 늘었다가 놓으면 줄어드는 것처럼 보였다.
 */
export function capPrediction(last: InkPoint | undefined, predicted: InkPoint[], page: { width: number; height: number }, maxPx: number): InkPoint[] {
  if (!last || !predicted.length) return [];
  const out: InkPoint[] = [];
  let px = last[0] * page.width;
  let py = last[1] * page.height;
  let total = 0;
  for (const p of predicted) {
    const x = p[0] * page.width;
    const y = p[1] * page.height;
    total += Math.hypot(x - px, y - py);
    if (total > maxPx) break;
    out.push(p);
    px = x;
    py = y;
  }
  return out;
}

// ── 댈 때·뗄 때 갈고리 자르기 (v0.47.2, SPEC 5장 "댈 때·뗄 때 갈고리 자르기") ──

/** 뗄 때 갈고리: 끝에서 이만큼(화면 px)·점 수 안, 이만큼 넘게 꺾임 */
const HOOK_END_PX = 5;
const HOOK_END_PTS = 5;
const HOOK_END_DEG = 45;
/** 댈 때 미끄러짐: 처음 이만큼(화면 px)·점 수 안, 남길 첫 점은 뒤의 진행 줄에서 이만큼 안 (미끄러졌다 돌아온 자리) */
const HOOK_START_PX = 6;
const HOOK_START_PTS = 5;
const HOOK_START_ONLINE_PX = 1.2;
/** 머리가 진행 줄에서 이만큼(화면 px) 넘게 벗어났으면 미끄러짐 (줄을 따라 되돌아간 것은 꺾임 각도로) */
const HOOK_START_DEV_PX = 1.5;
const HOOK_START_DEG = 60;
/** 꺾임을 잴 때 갈고리 앞(뒤) 진행 방향을 이만큼(화면 px) 본다 */
const HOOK_REF_PX = 6;
/** 갈고리 필압이 그 획 필압 가운데값의 이 비율보다 낮아야 (일부러 꺾은 끝은 필압이 그대로) */
const HOOK_PRESSURE = 0.75;
/** 꺾인 뒤 첫 점의 필압이 가운데 필압의 이만큼보다 낮아야 갈고리 (v0.51, 날려 쓴 끝은 꺾을 때 아직 눌려 있음) */
const HOOK_TURN_PRESSURE = 0.65;
/** 이보다 짧은 획(화면 px)은 그대로 (점·짧은 삐침) */
const HOOK_MIN_STROKE_PX = 12;
/**
 * 꺾이는 점까지는 곧게 와야 갈고리: 꺾인 곳 앞 6px와 그 앞 6px의 방향 차이가 이보다 작아야 한다
 * (작은 ㅇ처럼 고르게 휘는 곳·꼬리 가운데를 꺾인 곳으로 잘못 보지 않게)
 */
const HOOK_STRAIGHT_DEG = 25;

/** 다듬기 세기 (v0.73, 내 필기에 맞추기 — 기기 필기 프로필 `trim`): 0 끄기 · 1 보통 · 2 강하게 */
export type TrimLevel = 0 | 1 | 2;

/** 갈고리로 볼 길이·점 수·필압 (보통 = 위 값, 강하게 = 더 길고 덜 빠진 것까지) */
interface HookTune {
  endPx: number;
  endPts: number;
  startPx: number;
  startPts: number;
  pressure: number;
  turnPressure: number;
}
const HOOK_NORMAL: HookTune = { endPx: HOOK_END_PX, endPts: HOOK_END_PTS, startPx: HOOK_START_PX, startPts: HOOK_START_PTS, pressure: HOOK_PRESSURE, turnPressure: HOOK_TURN_PRESSURE };
const HOOK_STRONG: HookTune = { endPx: 8, endPts: 8, startPx: 9, startPts: 8, pressure: 0.85, turnPressure: 0.8 };

/**
 * 펜을 대고 뗄 때 생긴 갈고리를 잘라 낸 점 (바뀌지 않으면 같은 배열). toScreen: 점 → 화면 px.
 * 끝(뗄 때): 끝에서 5px·5점 안의 꼬리가 앞의 진행 방향에서 45° 넘게 꺾이고 필압이 떨어졌으면 그 꼬리를 뗀다.
 * 시작(댈 때): 처음 6px·5점 안의 머리가 뒤의 진행 방향에서 60° 넘게 꺾이고 필압이 낮으면, 진행 줄로 돌아온 점부터 남긴다.
 * strong (v0.73 다듬기 강하게): 끝 8px·8점, 머리 9px·8점, 필압 85%(꺾인 뒤 첫 점 80%)까지
 * maxPx (v0.78): 자를 길이의 위 한계 (화면 px, liveInk가 펜 굵기·획 크기로 정함) — 이보다 길면 일부러 쓴 삐침
 */
export function trimHooks(points: InkPoint[], toScreen: (p: InkPoint) => [number, number], strong = false, maxPx = Infinity): InkPoint[] {
  const T = strong ? HOOK_STRONG : HOOK_NORMAL;
  const n = points.length;
  if (n < 6) return points;
  const s = points.map(toScreen);
  let total = 0;
  for (let i = 1; i < n; i++) total += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
  if (total < HOOK_MIN_STROKE_PX) return points;
  const sorted = points.map((p) => p[2]).sort((a, b) => a - b);
  const median = sorted[Math.floor(n / 2)];
  const lowPressure = (from: number, to: number) => {
    let sum = 0;
    for (let i = from; i <= to; i++) sum += points[i][2];
    return sum / (to - from + 1) < median * T.pressure;
  };
  /** a → b 와 c → d 방향 사이 각(도) */
  const angle = (a: number, b: number, c: number, d: number) => {
    const ux = s[b][0] - s[a][0];
    const uy = s[b][1] - s[a][1];
    const vx = s[d][0] - s[c][0];
    const vy = s[d][1] - s[c][1];
    const l = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    if (!l) return 0;
    return (Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / l))) * 180) / Math.PI;
  };
  /** i에서 dir 쪽으로 HOOK_REF_PX 넘게 떨어진 점 (없으면 -1) */
  const reach = (i: number, dir: 1 | -1) => {
    for (let j = i + dir; j >= 0 && j < n; j += dir) if (Math.hypot(s[j][0] - s[i][0], s[j][1] - s[i][1]) >= HOOK_REF_PX) return j;
    return -1;
  };

  // 끝: 가장 긴 꼬리부터 (b = 꼬리가 시작하는 점, 남길 마지막 점)
  let end = n - 1;
  let tail = 0;
  for (let b = n - 2; b >= Math.max(1, n - 1 - T.endPts); b--) {
    tail += Math.hypot(s[b + 1][0] - s[b][0], s[b + 1][1] - s[b][1]);
    if (tail > Math.min(T.endPx, maxPx)) break;
    const a = reach(b, -1);
    const a2 = a < 0 ? -1 : reach(a, -1);
    if (a2 < 0 || tail < 0.8) continue;
    // 꺾인 자리에서 이미 펜이 들리고 있어야 갈고리 (v0.51): 일부러 날려 쓴 끝(ㅅ·ㅣ 삐침)은 펜을 누른 채 꺾고 나서 힘이 빠진다
    // b가 꺾인 자리 그 점이어야 (v0.51): b는 줄기(a2 → a)를 늘인 줄 위 — 날린 끝 안쪽 점을 모서리로 잡아 끝 절반을 자르지 않게
    const sx = s[a][0] - s[a2][0];
    const sy = s[a][1] - s[a2][1];
    const onStem = Math.abs((s[b][0] - s[a][0]) * sy - (s[b][1] - s[a][1]) * sx) / (Math.hypot(sx, sy) || 1) <= HOOK_START_ONLINE_PX;
    if (
      angle(a2, a, a, b) < HOOK_STRAIGHT_DEG &&
      onStem &&
      angle(a, b, b, n - 1) > HOOK_END_DEG &&
      lowPressure(b + 1, n - 1) &&
      points[b + 1][2] < median * T.turnPressure
    )
      end = b;
  }
  // 시작: 가장 긴 머리부터 (h = 머리가 끝나는 점, 남길 첫 점)
  let start = 0;
  let head = 0;
  for (let h = 1; h <= Math.min(T.startPts, end - 2); h++) {
    head += Math.hypot(s[h][0] - s[h - 1][0], s[h][1] - s[h - 1][1]);
    if (head > Math.min(T.startPx, maxPx)) break;
    const c = reach(h, 1);
    const c2 = c < 0 ? -1 : reach(c, 1);
    if (c2 < 0 || c2 > end || head < 0.8) continue;
    if (angle(h, c, c, c2) >= HOOK_STRAIGHT_DEG || !lowPressure(0, h - 1)) continue;
    // 뒤의 진행 줄(c2 → c를 뒤로 늘인 줄)에서 떨어진 거리
    const lx = s[c][0] - s[c2][0];
    const ly = s[c][1] - s[c2][1];
    const ll = Math.hypot(lx, ly) || 1;
    const off = (i: number) => Math.abs((s[i][0] - s[c][0]) * ly - (s[i][1] - s[c][1]) * lx) / ll;
    let dev = 0;
    for (let i = 0; i < h; i++) dev = Math.max(dev, off(i));
    // 머리가 꺾여 있거나(줄을 따라 되돌아간 것 포함) 옆으로 벗어났고, 남길 첫 점 h는 진행 줄 위 (미끄러진 바깥 점에서 자르지 않게)
    // 진행 줄로 돌아온 첫 점에서 (그 뒤의 제대로 쓴 점까지 자르지 않게)
    if ((angle(0, h, h, c) > HOOK_START_DEG || dev > HOOK_START_DEV_PX) && off(h) <= HOOK_START_ONLINE_PX) {
      start = h;
      break;
    }
  }
  return start === 0 && end === n - 1 ? points : points.slice(start, end + 1);
}

// ── 댈 때 미끄러짐 혹 (v0.53, SPEC 5장 "댈 때·뗄 때 갈고리 자르기") ──

/** 혹으로 볼 자리: 첫 점에서 R(굵기의 이만큼, 화면 px, 아래 범위)의 SLIP_REACH배 안 — 일부러 그은 시작 돌기(1의 깃 등)는 이보다 길다 */
const SLIP_WIDTHS = 1.2;
const SLIP_MIN_PX = 2;
const SLIP_MAX_PX = 4.5;
const SLIP_REACH = 1.4;
/** 그 안의 점이 이만큼 넘게(화면 px, 반지름 대비) 진행 줄 옆으로 벗어났으면 혹 */
const SLIP_LAT_PX = 0.9;
const SLIP_LAT = 0.3;
/** 혹은 펜이 닿는(떨어지는) 순간의 몇 점뿐 — 천천히 그린 둥근 시작(많은 점)은 건드리지 않는다 */
const SLIP_MAX_PTS = 4;
/** 머리에서 꺾인 각이 이만큼 넘고, 뒤이은 휨(같은 길이)의 두 배 + 15°보다 커야 혹 — 곡선(괄호·ㅇ)의 시작은 고르게 휜다 */
const SLIP_TURN_DEG = 35;
/** 강하게 (v0.73): R의 이만큼 안·처음 이만큼 점까지 혹으로 본다 */
const SLIP_STRONG_REACH = 2;
const SLIP_STRONG_PTS = 6;

const turn = (ax: number, ay: number, bx: number, by: number) => {
  const l = Math.hypot(ax, ay) * Math.hypot(bx, by);
  return l ? (Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / l))) * 180) / Math.PI : 0;
};

/** s[0]에서 시작하는 혹의 길이(남길 첫 점 번호, 없으면 0) */
function slipHead(s: [number, number][], R: number, reach = SLIP_REACH, maxPts = SLIP_MAX_PTS, maxPx = Infinity): number {
  const dist = (i: number, j: number) => Math.hypot(s[i][0] - s[j][0], s[i][1] - s[j][1]);
  const ahead = (from: number, len: number) => {
    for (let i = from + 1; i < s.length; i++) if (dist(i, from) >= len) return i;
    return -1;
  };
  // 미끄러짐이 끝나고 줄기가 시작하는 자리(꺾인 곳): 첫 점에서 가까운 처음 몇 점 중 가장 크게 꺾인 점
  let c = 0;
  let best = 0;
  for (let i = 1; i <= maxPts && i < s.length - 2; i++) {
    if (dist(i, 0) > Math.min(reach * R, maxPx)) break;
    const m = ahead(i, R);
    if (m < 0 || dist(i, 0) < 0.5) continue;
    const t = turn(s[i][0] - s[0][0], s[i][1] - s[0][1], s[m][0] - s[i][0], s[m][1] - s[i][1]);
    if (t > best) {
      best = t;
      c = i;
    }
  }
  if (!c) return 0;
  // 줄기: c에서 3R 넘게 간 첫 점까지. 머리의 점이 그 줄에서 옆으로 벗어난 만큼
  const f = ahead(c, 3 * R);
  const m = ahead(c, R);
  if (f < 0 || m < 0) return 0;
  const ux = s[f][0] - s[c][0];
  const uy = s[f][1] - s[c][1];
  const ul = Math.hypot(ux, uy) || 1;
  let lat = 0;
  for (let i = 0; i < c; i++) lat = Math.max(lat, Math.abs((s[i][0] - s[c][0]) * uy - (s[i][1] - s[c][1]) * ux) / ul);
  if (lat <= Math.max(SLIP_LAT_PX, R * SLIP_LAT)) return 0;
  // 꺾임을 그 뒤 같은 길이의 휨과 견준다 (고르게 휜 곡선의 시작이 아니어야)
  const m2 = ahead(m, R);
  const next = m2 < 0 ? 0 : turn(s[m][0] - s[c][0], s[m][1] - s[c][1], s[m2][0] - s[m][0], s[m2][1] - s[m][1]);
  return best > Math.max(SLIP_TURN_DEG, next * 2 + 15) ? c : 0;
}

/**
 * 댈 때 미끄러짐 혹 (v0.53): 펜이 닿는 순간(몇 점) 굵기 남짓 안에서 옆으로 미끄러진 자국은, 필압과 상관없이 뗀다.
 * 둥근 끝과 겹쳐 획 시작에 굵기의 1.5~2배인 점(혹)으로 보였다 — trimHooks는 필압이 약한 갈고리만 자르므로
 * 빠르게 꾹 눌러 쓴 글씨(필압을 끈 펜 포함)에 남았다. 끝은 건드리지 않는다(일부러 날려 쓴 끝과 구별할 수 없음, v0.51).
 * widthPx: 화면에 보이는 펜 굵기. maxPx (v0.78): 자를 길이의 위 한계 (trimHooks와 같음)
 */
export function trimSlips(points: InkPoint[], toScreen: (p: InkPoint) => [number, number], widthPx: number, strong = false, maxPx = Infinity): InkPoint[] {
  const n = points.length;
  if (n < 6) return points;
  const s = points.map(toScreen);
  const R = Math.min(SLIP_MAX_PX, Math.max(SLIP_MIN_PX, widthPx * SLIP_WIDTHS));
  let total = 0;
  for (let i = 1; i < n; i++) total += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
  // 짧은 획(점·짧은 삐침)은 그대로
  if (total < R * 6) return points;
  const start = strong ? slipHead(s, R, SLIP_STRONG_REACH, SLIP_STRONG_PTS, maxPx) : slipHead(s, R, SLIP_REACH, SLIP_MAX_PTS, maxPx);
  return start === 0 || n - start < 4 ? points : points.slice(start);
}

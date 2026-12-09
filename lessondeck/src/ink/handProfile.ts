import type { PageSize } from "./geometry";
import { settlePoints } from "./liveInk";
import { keepPoint, SMOOTH_V2, stabilizeOf, strokeSigmaUnits, type Dropped, type StabilizeLevel } from "./smoothing";
import type { InkPoint, PenNib, Stroke } from "./types";

// 내 필기에 맞추기 (v0.72, SPEC 5장 "필압 곡선"·기기 설정 `lessondeck.handProfile`, 6장 "내 필기에 맞추기")
// 보기 문장을 따라 쓴 원래 입력(펜이 보낸 자리·필압·시각)으로 이 사람이 누르는 힘과 떨림을 재고,
// 필압 곡선(감마)과 손떨림 보정 세기를 고른다. 원래 입력은 맞추는 화면 안에서만 쓰고 저장하지 않는다 — 남는 것은 숫자 몇 개.

/** 원래 입력 한 점: 써 보는 칸 기준 화면 px, 시각 ms, 펜이 보낸 필압 0~1 */
export interface RawSample {
  x: number;
  y: number;
  t: number;
  p: number;
}

export interface RawStroke {
  pointerType: string;
  samples: RawSample[];
}

// ── 필압 곡선 ──

/** 획 몸통의 필압이 이 값이 되게 맞춘다 (perfect-freehand에서 필압 0.5 = 고른 펜 굵기 그대로) */
export const PRESSURE_TARGET = 0.5;
export const GAMMA_MIN = 0.3;
export const GAMMA_MAX = 2.5;
/** 감마가 1에서 이만큼 안이면 1 (펜이 보낸 그대로) */
const GAMMA_SNAP = 0.06;

/** 펜이 보낸 필압 p를 필압 곡선 p^gamma로 */
export function curvePressure(p: number, gamma: number): number {
  const q = Math.min(1, Math.max(0, p));
  return gamma === 1 ? q : Math.pow(q, gamma);
}

/** 몸통 필압 중간값이 PRESSURE_TARGET이 되는 감마 (소수 둘째 자리, GAMMA_MIN~MAX) */
export function gammaFor(median: number): number {
  if (!(median > 0 && median < 1)) return 1;
  const g = Math.min(GAMMA_MAX, Math.max(GAMMA_MIN, Math.log(PRESSURE_TARGET) / Math.log(median)));
  return Math.abs(g - 1) < GAMMA_SNAP ? 1 : Math.round(g * 100) / 100;
}

/** 획 몸통: 처음·끝 이만큼(획 길이 비율)은 빼고 잰다 (댈 때 꾹·뗄 때 빠짐) */
const BODY_TRIM = 0.15;
/** 이보다 짧은 획(px)은 필압을 재지 않는다 (점·짧은 삐침은 몸통이 없다) */
const BODY_MIN_PX = 10;
/** 몸통 필압을 믿으려면 펜 획이 이만큼, 몸통 길이가 이만큼(px) 있어야 */
export const BODY_MIN_STROKES = 6;
export const BODY_MIN_TOTAL_PX = 150;

function arcLengths(s: RawSample[]): number[] {
  const out = [0];
  for (let i = 1; i < s.length; i++) out.push(out[i - 1] + Math.hypot(s[i].x - s[i - 1].x, s[i].y - s[i - 1].y));
  return out;
}

/**
 * 펜 획 몸통의 필압 중간값 — 점 수가 아니라 획 길이로 센다(천천히 쓴 곳의 촘촘한 점이 더 세지지 않게, 보이는 잉크 길이만큼).
 * 펜 필압이 없거나(마우스·손가락) 너무 적게 썼으면 null
 */
export function bodyPressure(strokes: RawStroke[]): number | null {
  const items: { p: number; w: number }[] = [];
  let used = 0;
  let total = 0;
  for (const st of strokes) {
    if (st.pointerType !== "pen") continue;
    const s = st.samples;
    const cum = arcLengths(s);
    const len = cum[cum.length - 1] ?? 0;
    if (len < BODY_MIN_PX) continue;
    let any = false;
    for (let i = 0; i < s.length; i++) {
      if (cum[i] < BODY_TRIM * len || cum[i] > (1 - BODY_TRIM) * len || !(s[i].p > 0)) continue;
      const w = ((i < s.length - 1 ? cum[i + 1] : cum[i]) - (i > 0 ? cum[i - 1] : cum[i])) / 2;
      if (!(w > 0)) continue;
      items.push({ p: Math.min(1, s[i].p), w });
      total += w;
      any = true;
    }
    if (any) used++;
  }
  if (used < BODY_MIN_STROKES || total < BODY_MIN_TOTAL_PX) return null;
  items.sort((a, b) => a.p - b.p);
  let acc = 0;
  for (const it of items) {
    acc += it.w;
    if (acc >= total / 2) return it.p;
  }
  return items[items.length - 1].p;
}

// ── 떨림 ──

/** 떨림을 재는 창: 가운데 점에서 앞뒤로 이만큼(px) 안의 잇단 점 */
const JITTER_WINDOW_PX = 3;
/** 창에 점이 이만큼은 있어야 (빠르게 그은 듬성한 곳은 떨림이 보이지 않아 재지 않는다) */
const JITTER_MIN_POINTS = 6;
/** 창 사이 간격 (px) — 겹친 창을 너무 많이 세지 않게 */
const JITTER_STEP_PX = 1.5;
/** 떨림을 믿으려면 창이 이만큼 */
export const JITTER_MIN_WINDOWS = 20;

/**
 * 창 안 점들(a~b)의 떨림: 점들이 늘어선 방향(주축)을 u, 그 수직을 v로 두고 v = c0 + c1·u + c2·u²로 맞춘 나머지의 RMS.
 * 2차식이 굽은 곳을 따라가므로 글씨의 곡선은 빼고 흔들림만 남는다
 */
function windowJitter(s: RawSample[], a: number, b: number): number {
  const m = b - a + 1;
  let mx = 0;
  let my = 0;
  for (let i = a; i <= b; i++) {
    mx += s[i].x;
    my += s[i].y;
  }
  mx /= m;
  my /= m;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = a; i <= b; i++) {
    const dx = s[i].x - mx;
    const dy = s[i].y - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const c = Math.cos(th);
  const sn = Math.sin(th);
  // 정규 방정식 (u의 0~4제곱 합, v·u^k 합)
  const S = [0, 0, 0, 0, 0];
  const T = [0, 0, 0];
  const uv: [number, number][] = [];
  for (let i = a; i <= b; i++) {
    const dx = s[i].x - mx;
    const dy = s[i].y - my;
    const u = dx * c + dy * sn;
    const v = -dx * sn + dy * c;
    uv.push([u, v]);
    let k = 1;
    for (let e = 0; e <= 4; e++) {
      S[e] += k;
      if (e <= 2) T[e] += v * k;
      k *= u;
    }
  }
  const coef = solve3(
    [
      [S[0], S[1], S[2]],
      [S[1], S[2], S[3]],
      [S[2], S[3], S[4]],
    ],
    T,
  );
  if (!coef) return NaN;
  let sse = 0;
  for (const [u, v] of uv) {
    const r = v - (coef[0] + coef[1] * u + coef[2] * u * u);
    sse += r * r;
  }
  return Math.sqrt(sse / (m - 3));
}

/** 3×3 연립방정식 (크라메르) — 풀 수 없으면 null */
function solve3(A: number[][], b: number[]): [number, number, number] | null {
  const det = (M: number[][]) =>
    M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  const d = det(A);
  if (!(Math.abs(d) > 1e-12)) return null;
  const col = (k: number) => A.map((row, i) => row.map((v, j) => (j === k ? b[i] : v)));
  return [det(col(0)) / d, det(col(1)) / d, det(col(2)) / d];
}

/**
 * 펜 획의 떨림 (화면 px): 획을 따라 JITTER_STEP_PX마다 앞뒤 JITTER_WINDOW_PX 창을 잡아 진행 방향에 수직인 흔들림을 재고,
 * 그 중간값 — 꺾인 모서리처럼 2차식에 안 맞는 창은 몇 개 있어도 중간값을 흔들지 못한다. 잴 창이 모자라면 null
 */
export function jitterOf(strokes: RawStroke[]): number | null {
  const vals: number[] = [];
  for (const st of strokes) {
    if (st.pointerType !== "pen") continue;
    const s = st.samples;
    const n = s.length;
    if (n < JITTER_MIN_POINTS) continue;
    const cum = arcLengths(s);
    let next = 0;
    for (let i = 0; i < n; i++) {
      if (cum[i] < next) continue;
      const near = (j: number) => Math.hypot(s[j].x - s[i].x, s[j].y - s[i].y) <= JITTER_WINDOW_PX;
      let a = i;
      while (a > 0 && near(a - 1)) a--;
      let b = i;
      while (b < n - 1 && near(b + 1)) b++;
      // 양쪽이 창 끝까지 와야 (획 끝의 반쪽 창은 재지 않는다)
      if (a === 0 || b === n - 1 || b - a + 1 < JITTER_MIN_POINTS) continue;
      const r = windowJitter(s, a, b);
      if (!Number.isFinite(r)) continue;
      vals.push(r);
      next = cum[i] + JITTER_STEP_PX;
    }
  }
  if (vals.length < JITTER_MIN_WINDOWS) return null;
  vals.sort((x, y) => x - y);
  return vals[Math.floor(vals.length / 2)];
}

/**
 * 떨림(화면 px) → 손떨림 보정 세기: 떨림의 두 배쯤을 거르는 가장 약한 세기 (거르기 거리 0.6 · 1 · 1.5 · 2px).
 * 끄기는 추천하지 않는다 (펜이 보낸 떨림까지 다 남는다 — 쓰는 사람이 직접 고른다)
 */
export const JITTER_LEVELS: readonly { max: number; level: StabilizeLevel }[] = [
  { max: 0.25, level: 1 },
  { max: 0.5, level: 2 },
  { max: 0.9, level: 3 },
];

export function levelFor(jitter: number): StabilizeLevel {
  for (const j of JITTER_LEVELS) if (jitter <= j.max) return j.level;
  return 4;
}

// ── 읽은 결과 ──

export interface HandReading {
  /** 몸통 필압 중간값 (펜 필압을 못 읽었으면 null) */
  median: number | null;
  /** 추천 필압 곡선 (못 읽었으면 1) */
  gamma: number;
  /** 떨림 (화면 px, 못 쟀으면 null) */
  jitter: number | null;
  /** 추천 손떨림 보정 세기 (못 쟀으면 null — 지금 세기 그대로) */
  level: StabilizeLevel | null;
  /** 펜으로 쓴 획 수 */
  penStrokes: number;
}

export function readHand(strokes: RawStroke[]): HandReading {
  const median = bodyPressure(strokes);
  const jitter = jitterOf(strokes);
  return {
    median,
    gamma: median === null ? 1 : gammaFor(median),
    jitter,
    level: jitter === null ? null : levelFor(jitter),
    penStrokes: strokes.filter((s) => s.pointerType === "pen").length,
  };
}

/** 누르는 힘을 말로 */
export function pressureWord(median: number): string {
  return median < 0.35 ? "가볍게 쓰는 편" : median > 0.65 ? "세게 쓰는 편" : "보통";
}

/** 떨림을 말로 */
export function jitterWord(jitter: number): string {
  return jitter <= JITTER_LEVELS[0].max ? "적은 편" : jitter <= JITTER_LEVELS[1].max ? "보통" : "많은 편";
}

/** 감마를 말로 (설정 창·슬라이더 옆) */
export function gammaWord(gamma: number): string {
  return gamma === 1 ? "펜이 보낸 그대로" : gamma < 1 ? "가볍게 눌러도 굵게" : "세게 눌러야 굵게";
}

// ── 비교 그림: 원래 입력 → 앱이 그리는 획 (InkCanvas와 같은 길) ──

export interface PreviewPen {
  color: string;
  width: number;
  nib?: PenNib;
  opacity?: number;
  fixedWidth?: boolean;
}

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;

/**
 * 써 보는 칸(page = 칸 크기 px, 확대 없음)에서 쓴 원래 입력을 앱이 남기는 획으로 — InkCanvas처럼 필압 곡선을 지나
 * 떨림을 거르고(세기의 거르기 거리), 세기의 다듬는 폭을 붙이고, 뗄 때 갈고리·미끄러짐을 자른다(settle).
 * 펜이 튄 획 잇기·도형 보정·필기 보정은 하지 않는다 (따라 쓴 글씨 그대로 견주게)
 */
export function previewStroke(raw: RawStroke, id: string, pen: PreviewPen, page: PageSize, gamma: number, level: StabilizeLevel, settle = true): Stroke {
  const isPen = raw.pointerType === "pen";
  const tol = stabilizeOf(level).tol;
  const toPoint = (q: RawSample, prev?: InkPoint): InkPoint => [
    r5(q.x / page.width),
    r5(q.y / page.height),
    r5(isPen ? (q.p > 0 ? curvePressure(q.p, gamma) : (prev?.[2] ?? curvePressure(0.2, gamma))) : 0.5),
  ];
  const s = raw.samples;
  const points: InkPoint[] = s.length ? [toPoint(s[0])] : [];
  let dropped: Dropped | null = null;
  let pending: InkPoint | null = null;
  const onScreen = (q: InkPoint) => ({ x: q[0] * page.width, y: q[1] * page.height });
  for (let i = 1; i < s.length; i++) {
    const pt = toPoint(s[i], points[points.length - 1]);
    const n = points.length;
    const judged = keepPoint(n > 1 ? onScreen(points[n - 2]) : null, onScreen(points[n - 1]), onScreen(pt), dropped, tol);
    dropped = judged.dropped;
    if (!judged.keep) {
      pending = pt;
      continue;
    }
    pending = null;
    points.push(pt);
  }
  if (pending) points.push(pending);
  const radius = stabilizeOf(level).radius;
  const stroke: Stroke = {
    id,
    tool: "pen",
    color: pen.color,
    width: pen.width,
    points,
    simulatePressure: !isPen,
    smooth: SMOOTH_V2,
    ...(radius !== 2 ? { smoothR: radius } : {}),
    smoothSigma: strokeSigmaUnits(level, page.width),
    ...(pen.fixedWidth ? { fixedWidth: true as const } : {}),
    ...(pen.nib ? { nib: pen.nib } : {}),
    ...(pen.opacity !== undefined ? { opacity: pen.opacity } : {}),
  };
  if (settle) stroke.points = settlePoints(stroke, page, 1);
  return stroke;
}

// ── 기기에 기억 (SPEC 5장 기기 설정 `lessondeck.handProfile`) ──

export const HAND_PROFILE_KEY = "lessondeck.handProfile";

export interface HandProfile {
  v: 1;
  /** 필압 곡선 p^gamma */
  gamma: number;
  /** 맞춘 때 (ISO) */
  at: string;
  /** 그때 잰 몸통 필압 중간값·떨림(화면 px) — 설정 창에 보여 주기만 */
  median?: number;
  jitter?: number;
}

export function parseHandProfile(raw: unknown): HandProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.v !== 1 || typeof o.gamma !== "number" || !Number.isFinite(o.gamma) || o.gamma < GAMMA_MIN || o.gamma > GAMMA_MAX) return null;
  const out: HandProfile = { v: 1, gamma: o.gamma, at: typeof o.at === "string" ? o.at : "" };
  if (typeof o.median === "number" && o.median > 0 && o.median <= 1) out.median = o.median;
  if (typeof o.jitter === "number" && o.jitter >= 0 && Number.isFinite(o.jitter)) out.jitter = o.jitter;
  return out;
}

/** 읽은 값 (펜을 댈 때마다 localStorage를 읽지 않게). undefined: 아직 안 읽음 */
let cached: HandProfile | null | undefined;

export function loadHandProfile(): HandProfile | null {
  if (cached !== undefined) return cached;
  try {
    const raw = localStorage.getItem(HAND_PROFILE_KEY);
    cached = raw ? parseHandProfile(JSON.parse(raw)) : null;
  } catch {
    cached = null;
  }
  return cached;
}

/** null이면 지운다 (펜이 보낸 그대로) */
export function saveHandProfile(p: HandProfile | null) {
  cached = p;
  try {
    if (p) localStorage.setItem(HAND_PROFILE_KEY, JSON.stringify(p));
    else localStorage.removeItem(HAND_PROFILE_KEY);
  } catch {
    // 저장하지 못해도 이번에는 쓴다
  }
}

/** 시험용: 다음에 다시 읽게 */
export function forgetHandProfileCache() {
  cached = undefined;
}

/** 지금 이 기기의 필압 곡선 (맞춘 적 없으면 1) */
export function pressureGamma(): number {
  return loadHandProfile()?.gamma ?? 1;
}

import { setPalmTuning, type PalmTuning } from "../lib/palmWatch";
import { abruptLift, BOUNCE_WINDOWS, bounceRelation, endVelocity, type BounceLevel, type PenLift } from "./bounce";
import { unitsToPx, type PageSize } from "./geometry";
import { letterSize, longSide, TIDY_LABELS, tidyStroke, type HandLetters, type TidyLevel } from "./handShapes";
import { settlePoints } from "./liveInk";
import { keepPoint, SMOOTH_V2, stabilizeOf, strokeSigmaUnits, type Dropped, type StabilizeLevel, type TrimLevel } from "./smoothing";
import type { InkPoint, PenNib, Stroke } from "./types";

// 내 필기에 맞추기 (v0.72, SPEC 5장 "필압 곡선"·기기 설정 `lessondeck.handProfile`, 6장 "내 필기에 맞추기")
// 보기 문장을 따라 쓴 원래 입력(펜이 보낸 자리·필압·시각)으로 이 사람이 누르는 힘과 떨림을 재고,
// 필압 곡선(감마)과 손떨림 보정 세기를 고른다. v0.73: 시작·끝 갈고리와 펜 튐도 세어 다듬기 세기·튐 잇는 시간을 고른다.
// 원래 입력은 맞추는 화면 안에서만 쓰고 저장하지 않는다 — 남는 것은 숫자 몇 개.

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
  /** 펜을 뗀 시각 ms (v0.73, 펜 튐 — 없으면 마지막 점 시각) */
  up?: number;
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
/** 획 하나의 몸통 점들 (필압, 획 길이 무게). 짧은 획(BODY_MIN_PX 안)이면 빈 목록 */
function bodyItems(s: RawSample[]): { p: number; w: number }[] {
  const out: { p: number; w: number }[] = [];
  const cum = arcLengths(s);
  const len = cum[cum.length - 1] ?? 0;
  if (len < BODY_MIN_PX) return out;
  for (let i = 0; i < s.length; i++) {
    if (cum[i] < BODY_TRIM * len || cum[i] > (1 - BODY_TRIM) * len || !(s[i].p > 0)) continue;
    const w = ((i < s.length - 1 ? cum[i + 1] : cum[i]) - (i > 0 ? cum[i - 1] : cum[i])) / 2;
    if (w > 0) out.push({ p: Math.min(1, s[i].p), w });
  }
  return out;
}

/** 무게 가운데 값 */
function weightedMedian(items: { p: number; w: number }[]): number {
  const total = items.reduce((a, it) => a + it.w, 0);
  items.sort((a, b) => a.p - b.p);
  let acc = 0;
  for (const it of items) {
    acc += it.w;
    if (acc >= total / 2) return it.p;
  }
  return items[items.length - 1].p;
}

export function bodyPressure(strokes: RawStroke[]): number | null {
  const items: { p: number; w: number }[] = [];
  let used = 0;
  let total = 0;
  for (const st of strokes) {
    if (st.pointerType !== "pen") continue;
    const own = bodyItems(st.samples);
    if (!own.length) continue;
    used++;
    for (const it of own) {
      items.push(it);
      total += it.w;
    }
  }
  if (used < BODY_MIN_STROKES || total < BODY_MIN_TOTAL_PX) return null;
  return weightedMedian(items);
}

/** 펜 획 하나의 몸통 필압 (v0.74 평소 필기로 맞추기): 짧은 획이면 null */
export function strokeBodyPressure(s: RawSample[]): number | null {
  const items = bodyItems(s);
  return items.length ? weightedMedian(items) : null;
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

/** 맞춘 설정 한 벌 (비교 그림·측정) */
export interface HandTune {
  gamma: number;
  level: StabilizeLevel;
  trim: TrimLevel;
  bounce: BounceLevel;
  /** 내 글씨로 다듬기 (v1.7): 세기와 배운 글씨 */
  tidy?: TidyLevel;
  letters?: HandLetters | null;
}

/** 획의 점들을 배운 글씨 쪽으로 (v1.7). 알아보지 못하면 받은 그대로 (같은 배열). w·h: 0~1 좌표를 화면 px로 */
export function tidyPoints(points: InkPoint[], letters: HandLetters, level: TidyLevel, w: number, h: number, recent: readonly number[] = []): InkPoint[] {
  const r = tidyStroke(
    points.map(([x, y]): [number, number] => [x * w, y * h]),
    letters,
    level,
    letterSize(letters, recent),
  );
  if (!r) return points;
  return points.map((q, i): InkPoint => [Math.round((r.points[i][0] / w) * 1e5) / 1e5, Math.round((r.points[i][1] / h) * 1e5) / 1e5, q[2]]);
}

/** 써 보는 칸의 펜은 하나 — 이을 수 있는 같은 펜 */
const PAD_STYLE = "pad";

/** 뗀 획의 기록 (InkCanvas의 lastLift와 같게, 칸 px) */
function liftOf(raw: RawStroke, id: string, points: InkPoint[], page: PageSize, gamma: number): PenLift {
  const s = raw.samples;
  const last = s[s.length - 1];
  let len = 0;
  for (let i = 1; i < points.length; i++) len += Math.hypot((points[i][0] - points[i - 1][0]) * page.width, (points[i][1] - points[i - 1][1]) * page.height);
  return { id, raw: points, t: raw.up ?? last.t, end: [last.x, last.y], vel: endVelocity(s), len, style: PAD_STYLE, abrupt: abruptLift(points, gamma) };
}

/** 앞 획(lift)과 이번 획(raw)의 관계 — InkCanvas처럼 펜 획끼리만 */
function relationOf(lift: PenLift | null, raw: RawStroke, page: PageSize, pen: PreviewPen, bounce: BounceLevel) {
  if (!lift || raw.pointerType !== "pen" || !raw.samples.length) return null;
  const f = raw.samples[0];
  return { kind: bounceRelation(lift, f.t, [f.x, f.y], PAD_STYLE, unitsToPx(pen.width, page), BOUNCE_WINDOWS[bounce]), dt: f.t - lift.t };
}

/**
 * 한 칸에 쓴 획들을 앱이 남기는 획으로 (v0.73): previewStroke에 InkCanvas처럼 펜이 잠깐 튄 획 잇기(앞 획에 이음·닿는 순간 튄 점 버림)와
 * 다듬기 세기를 더한다
 */
export function previewStrokes(raws: RawStroke[], pen: PreviewPen, page: PageSize, tune: HandTune): Stroke[] {
  const out: Stroke[] = [];
  let lift: PenLift | null = null;
  raws.forEach((raw, i) => {
    const st = previewStroke(raw, `s${i}`, pen, page, tune.gamma, tune.level, false);
    const rel = relationOf(lift, raw, page, pen, tune.bounce);
    if (rel?.kind && lift && out[out.length - 1]?.id === lift.id) {
      out.pop();
      if (rel.kind === "join") st.points = [...lift.raw, ...st.points];
    }
    const rawPts = st.points.slice();
    st.points = settlePoints(st, page, 1, tune.trim);
    if (tune.tidy && tune.letters) st.points = tidyPoints(st.points, tune.letters, tune.tidy, page.width, page.height, out.slice(-8).map((q) => longSide(q.points.map(([x, y]): [number, number] => [x * page.width, y * page.height]))));
    out.push(st);
    lift = raw.pointerType === "pen" && raw.samples.length ? liftOf(raw, st.id, rawPts, page, tune.gamma) : null;
  });
  return out;
}

// ── 시작·끝 갈고리, 펜 튐 (v0.73, SPEC 5장 "다듬기 세기"·"잇는 시간") ──

/** 이보다 짧은 획(칸 px)은 갈고리를 세지 않는다 (trimHooks가 건드리지 않는 점·짧은 삐침) */
const HOOK_COUNT_MIN_PX = 12;
/** 갈고리를 믿으려면 잰 획이 이만큼 */
export const HOOK_MIN_STROKES = 6;
/** 강하게가 보통보다 이만큼(잰 획의 비율, 적어도 HOOK_EXTRA_MIN획) 더 다듬으면 강하게를 추천 */
export const HOOK_EXTRA_SHARE = 0.2;
const HOOK_EXTRA_MIN = 3;

export interface EndsReading {
  /** 갈고리를 잰 펜 획 수 (HOOK_MIN_STROKES보다 적으면 못 잼) */
  hookStrokes: number;
  /** 보통·강하게로 다듬어지는 획 수 */
  hookNormal: number;
  hookStrong: number;
  /** 추천 다듬기 세기 (못 쟀으면 1 보통 — 끄기는 추천하지 않는다) */
  trim: TrimLevel;
  /** 펜 튐 (가장 긴 잇는 시간으로 찾은 것): 횟수·가장 오래 뜬 시간 ms */
  bounces: number;
  bounceMaxMs: number;
  /** 추천 잇는 시간: 찾은 튐을 모두 잇는 가장 짧은 것 */
  bounce: BounceLevel;
}

/** 칸 하나에 쓴 것 */
export interface PadWriting {
  strokes: RawStroke[];
  page: PageSize;
}

/**
 * 시작·끝 갈고리와 펜 튐을 센다 (v0.73). gamma·level: 이 값으로 앱 획을 만들어 잰다(추천한 필압 곡선·손떨림 보정).
 * 갈고리: 획마다 보통·강하게로 다듬어지는지 — 강하게만 다듬는 획이 많으면, 펜을 대고 뗄 때 보통이 놓치는 긴(덜 빠진) 갈고리를 내는 손.
 * 튐: 잇달아 쓴 펜 획 둘이 가장 긴 잇는 시간(더 길게)으로 이어지는(점이면 버려지는) 것 — 그 떴던 시간을 모두 덮는 가장 짧은 시간을 추천
 */
export function readEnds(pads: PadWriting[], pen: PreviewPen, gamma: number, level: StabilizeLevel): EndsReading {
  let hookStrokes = 0;
  let hookNormal = 0;
  let hookStrong = 0;
  let bounces = 0;
  let bounceMaxMs = 0;
  let bounce: BounceLevel = 0;
  const longest = (BOUNCE_WINDOWS.length - 1) as BounceLevel;
  for (const { strokes, page } of pads) {
    let lift: PenLift | null = null;
    strokes.forEach((raw, i) => {
      const st = previewStroke(raw, `e${i}`, pen, page, gamma, level, false);
      const isPen = raw.pointerType === "pen" && raw.samples.length > 0;
      if (isPen) {
        let len = 0;
        for (let k = 1; k < st.points.length; k++) len += Math.hypot((st.points[k][0] - st.points[k - 1][0]) * page.width, (st.points[k][1] - st.points[k - 1][1]) * page.height);
        if (len >= HOOK_COUNT_MIN_PX) {
          hookStrokes++;
          if (settlePoints(st, page, 1, 1) !== st.points) hookNormal++;
          if (settlePoints(st, page, 1, 2) !== st.points) hookStrong++;
        }
      }
      const rel = relationOf(lift, raw, page, pen, longest);
      if (rel?.kind) {
        bounces++;
        bounceMaxMs = Math.max(bounceMaxMs, rel.dt);
        const need = BOUNCE_WINDOWS.findIndex((w) => rel.dt <= (rel.kind === "join" ? w.joinMs : w.dotMs));
        bounce = Math.max(bounce, need < 0 ? longest : need) as BounceLevel;
      }
      lift = isPen ? liftOf(raw, st.id, st.points, page, gamma) : null;
    });
  }
  const enough = hookStrokes >= HOOK_MIN_STROKES;
  const strong = enough && hookStrong - hookNormal >= Math.max(HOOK_EXTRA_MIN, Math.ceil(hookStrokes * HOOK_EXTRA_SHARE));
  return { hookStrokes, hookNormal, hookStrong, trim: strong ? 2 : 1, bounces, bounceMaxMs: Math.round(bounceMaxMs), bounce };
}

export const TRIM_LABELS: Record<TrimLevel, string> = { 0: "끄기", 1: "보통", 2: "강하게" };
export const BOUNCE_LABELS: Record<BounceLevel, string> = { 0: "기본", 1: "길게", 2: "더 길게" };

/** 잇는 시간을 초로 (0.04초) */
export function bounceSeconds(b: BounceLevel): string {
  return `${(BOUNCE_WINDOWS[b].joinMs / 1000).toFixed(2)}초`;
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
  /** 시작·끝 다듬기 (v0.73): 0 끄기 · 2 강하게 (없으면 1 보통) */
  trim?: 0 | 2;
  /** 펜 튐 잇는 시간 (v0.73): 1 길게 · 2 더 길게 (없으면 0 기본) */
  bounce?: 1 | 2;
  /** 손바닥 기준 (v0.74, 없으면 64px · 0.1초 · 0.3초) */
  palm?: PalmTuning;
  /** 작은 획 기준 (v0.74, 화면 px, 없으면 28) */
  small?: number;
  /** 평소 필기로 조금씩 맞추기 (v0.74 필압 곡선, v1.7 배운 글씨 — handLearn.ts) */
  learn?: true;
  /** 내 글씨로 다듬기 (v1.7, 없으면 끔 — 배운 글씨는 lessondeck.handLetters) */
  tidy?: 1 | 2 | 3;
}

/** 작은 획 기준 (화면 px): 이보다 작은 펜 획은 글씨 — 뗄 때마다 도형 보정이 도형으로 보지 않는다 (0.73까지 늘 28) */
export const SMALL_PX = 28;
export const SMALL_MAX_PX = 60;
/** 손바닥 기준의 범위 (맞춘 값이 이 밖이면 버린다) */
export const PALM_RANGE = { size: [40, 100], young: [100, 200], watch: [300, 600] } as const;

const inRange = (v: unknown, [lo, hi]: readonly [number, number]): v is number => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

export function parseHandProfile(raw: unknown): HandProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.v !== 1 || typeof o.gamma !== "number" || !Number.isFinite(o.gamma) || o.gamma < GAMMA_MIN || o.gamma > GAMMA_MAX) return null;
  const out: HandProfile = { v: 1, gamma: o.gamma, at: typeof o.at === "string" ? o.at : "" };
  if (typeof o.median === "number" && o.median > 0 && o.median <= 1) out.median = o.median;
  if (typeof o.jitter === "number" && o.jitter >= 0 && Number.isFinite(o.jitter)) out.jitter = o.jitter;
  if (o.trim === 0 || o.trim === 2) out.trim = o.trim;
  if (o.bounce === 1 || o.bounce === 2) out.bounce = o.bounce;
  const palm = o.palm as Record<string, unknown> | undefined;
  if (palm && typeof palm === "object" && inRange(palm.size, PALM_RANGE.size) && inRange(palm.young, PALM_RANGE.young) && inRange(palm.watch, PALM_RANGE.watch))
    out.palm = { size: palm.size, young: palm.young, watch: palm.watch };
  if (typeof o.small === "number" && o.small > SMALL_PX && o.small <= SMALL_MAX_PX) out.small = o.small;
  if (o.learn === true) out.learn = true;
  if (o.tidy === 1 || o.tidy === 2 || o.tidy === 3) out.tidy = o.tidy;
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
  // 손바닥 기준은 입력 판정(lib)이 늘 쓰므로 읽을 때 넘긴다 (v0.74)
  setPalmTuning(cached?.palm ?? null);
  return cached;
}

const profileListeners = new Set<(p: HandProfile | null) => void>();

/** 프로필이 바뀔 때 (평소 필기로 맞춘 감마가 설정 창에 보이게, v0.74) */
export function onHandProfile(fn: (p: HandProfile | null) => void): () => void {
  profileListeners.add(fn);
  return () => profileListeners.delete(fn);
}

/** null이면 지운다 (펜이 보낸 그대로) */
export function saveHandProfile(p: HandProfile | null) {
  cached = p;
  setPalmTuning(p?.palm ?? null);
  try {
    if (p) localStorage.setItem(HAND_PROFILE_KEY, JSON.stringify(p));
    else localStorage.removeItem(HAND_PROFILE_KEY);
  } catch {
    // 저장하지 못해도 이번에는 쓴다
  }
  for (const fn of profileListeners) fn(p);
}

/** 시험용: 다음에 다시 읽게 */
export function forgetHandProfileCache() {
  cached = undefined;
}

/** 지금 이 기기의 필압 곡선 (맞춘 적 없으면 1) */
export function pressureGamma(): number {
  return loadHandProfile()?.gamma ?? 1;
}

/** 지금 이 기기의 시작·끝 다듬기 세기 (v0.73, 맞춘 적 없으면 1 보통) */
export function handTrim(): TrimLevel {
  return loadHandProfile()?.trim ?? 1;
}

/** 지금 이 기기의 펜 튐 잇는 시간 (v0.73, 맞춘 적 없으면 0 기본) */
export function handBounce(): BounceLevel {
  return loadHandProfile()?.bounce ?? 0;
}

/** 지금 이 기기의 작은 획 기준 (v0.74, 화면 px, 맞춘 적 없으면 28) */
export function handSmall(): number {
  return loadHandProfile()?.small ?? SMALL_PX;
}

/** 지금 이 기기의 내 글씨로 다듬기 세기 (v1.7, 맞춘 적 없으면 0 끄기) */
export function handTidy(): TidyLevel {
  return loadHandProfile()?.tidy ?? 0;
}

/** 손바닥 기준을 말로 ("64px · 0.3초", "58px · 0.35초") — 지켜보는 시간은 50ms 단위 */
export function palmText(t: PalmTuning): string {
  return `${t.size}px · ${(t.watch / 1000).toFixed(t.watch % 100 ? 2 : 1)}초`;
}

/** 맞춘 설정 중 기본값과 다른 것을 말로 (설정 창 요약, v0.73) */
export function handSummary(p: Pick<HandProfile, "gamma" | "trim" | "bounce" | "palm" | "small" | "learn" | "tidy">): string[] {
  const out: string[] = [];
  if (p.gamma !== 1) out.push(`필압 ${gammaWord(p.gamma)}`);
  const trim = p.trim ?? 1;
  if (trim !== 1) out.push(`다듬기 ${TRIM_LABELS[trim]}`);
  const bounce = p.bounce ?? 0;
  if (bounce !== 0) out.push(`튐 잇기 ${BOUNCE_LABELS[bounce]}`);
  if (p.palm) out.push(`손바닥 ${palmText(p.palm)}`);
  if (p.small) out.push(`작은 획 ${p.small}px`);
  if (p.tidy) out.push(`내 글씨로 다듬기 ${TIDY_LABELS[p.tidy]}`);
  if (p.learn) out.push("평소 필기로 맞추는 중");
  return out;
}

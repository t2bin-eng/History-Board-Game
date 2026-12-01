// 손으로 그린 획 → 도형 알아보기 (긋다가 떼지 않고 멈추면, SPEC 6장 "도형 보정").
// 큰 모양은 공개된 CALI 인식기(Fonseca 외, 2002)의 넓이 비로 가린다: 볼록 껍질이 가장 작은 둘레 사각형을 꽉 채우면 사각형
// (모서리가 둥글거나 변이 휘어도), 껍질 안의 가장 큰 삼각형이 껍질을 거의 채우면 삼각형.
// 별·오각형·육각형·마름모 같은 나머지는 공개된 ShortStraw 방법(Wolin 외, 2008)으로 모서리를 찾는다: 고른 간격으로 다시 찍은 점에서
// 앞뒤 몇 점 사이 거리("빨대")가 짧아지는 곳이 모서리. 모서리 사이가 모두 곧으면 다각형, 아니면 타원 맞추기로 원·타원.
// 결과는 페이지 px 기준 (중심·크기·회전). 모르면 null → 그리던 쪽이 직선으로 바꾼다.
// v0.62 (SPEC 6장 "도형 보정 — 더 많은 도형"): 꼭짓점 수는 k개 다각형 맞추기(shapeFit.bestPolygons)의 오차가 뚝 떨어지는 곳으로 —
// 원·타원·하트는 그런 곳이 없다. 사변형은 각·평행으로 사각형·마름모·평행사변형·사다리꼴, 한 번에 그린 오각별은 별, 오목한
// 7꼭짓점은 블록 화살표, 하트는 본뜬 모양 맞추기. 새 모양(평행사변형·사다리꼴·블록 화살표)은 다각형(polygon + pts)으로 저장해
// 옛 앱도 그린다.

import { shapePathsPx } from "./shapes";
import { bestPolygons, fitScore, fitStats, type FitStats } from "./shapeFit";
import type { ShapeKind } from "./types";

export type Pt = [number, number];

export interface ShapeGuess {
  kind: ShapeKind;
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** 도 */
  rot: number;
  pts?: [number, number][];
  /** 다각형으로 저장하는 모양의 이름 (저장하지 않음, 시험·알림용) */
  form?: "parallelogram" | "trapezoid" | "blockarrow";
  /** 알아보며 이미 쓴 획과 가까운지 확인함 (한 번에 그린 오각별: 안쪽 줄은 별 테두리에서 멀다) */
  checked?: boolean;
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const deg = (rad: number) => (rad * 180) / Math.PI;

function pathLength(pts: Pt[]): number {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]);
  return L;
}

function bounds(pts: Pt[]) {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY, diag: Math.hypot(maxX - minX, maxY - minY) };
}

/** 닫힌 길을 n개의 고른 간격 점으로 (마지막 점은 첫 점과 겹치지 않음) */
export function resampleClosed(pts: Pt[], n: number): Pt[] {
  const loop = [...pts, pts[0]];
  const step = pathLength(loop) / n;
  const out: Pt[] = [loop[0]];
  let acc = 0;
  for (let i = 1; i < loop.length && out.length < n; i++) {
    let a = loop[i - 1];
    const b = loop[i];
    let d = dist(a, b);
    while (acc + d >= step && out.length < n) {
      const t = (step - acc) / d;
      const p: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      out.push(p);
      a = p;
      d = dist(a, b);
      acc = 0;
    }
    acc += d;
  }
  while (out.length < n) out.push(loop[loop.length - 1]);
  return out;
}

/** [1/4, 1/2, 1/4] 고르기 (열린 꺾은선, 끝점 유지) */
function smooth(pts: Pt[]): Pt[] {
  return pts.map((p, i) => {
    if (i === 0 || i === pts.length - 1) return p;
    const a = pts[i - 1];
    const b = pts[i + 1];
    return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
  });
}

/** 점에서 선분까지 거리 */
function lineDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** 직선 위 점에서 부호 있는 거리 (왼쪽 +) */
function side(p: Pt, a: Pt, b: Pt): number {
  const l = dist(a, b) || 1;
  return ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l;
}

/**
 * 획(페이지 px 점들)이 어떤 도형인지. 닫힌 모양(원·타원·삼각형·사각형·마름모·오각형·육각형·별·다각형)과
 * 화살표를 알아본다. 모르면 null.
 */
export function recognizeShape(input: Pt[]): ShapeGuess | null {
  const raw = input.filter((p, i) => i === 0 || dist(p, input[i - 1]) > 0.01);
  if (raw.length < 5) return null;
  // 손떨림은 먼저 고르게 (끝점은 그대로)
  const pts = smooth(smooth(raw));
  const box = bounds(pts);
  const D = box.diag;
  // 아주 작은 것만 빼고 (v0.65: 16px → 8px — 필기하듯 작게 그린 도형도)
  if (D < SHAPE_MIN_DIAG) return null;
  const L = pathLength(pts);

  // 끝이 시작 근처로 돌아왔는지 (시작점을 조금 지나쳐 그린 것도: 그은 길이의 뒤쪽 20%에서 시작점에 가장 가까운 곳까지).
  // v0.62: 0.61까지는 점 수의 뒤쪽 40% — 한 번에 그린 오각별은 그 안에서 시작점 근처를 가로지르는 줄이 있어 별을 거기서 잘랐다
  let end = pts.length - 1;
  let gap = dist(pts[0], pts[end]);
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    run += dist(pts[i - 1], pts[i]);
    if (run < 0.8 * L) continue;
    const d = dist(pts[0], pts[i]);
    if (d < gap) {
      gap = d;
      end = i;
    }
  }
  // 덜 닫은 것(둘레의 몇 %)도 닫힌 모양으로
  // (U·C·ㄱ처럼 열린 모양은 틈이 그은 길이의 30% 넘게)
  const closed = gap < Math.max(0.22 * D, 0.12 * L, CLOSE_GAP_PX) && L > 1.6 * D;
  if (!closed) return recognizeArrow(pts, L);
  return recognizeClosed(pts.slice(0, end + 1));
}

/** 화살표 줄기가 곧은지: 줄기 점이 꼬리 → 촉 줄에서 이만큼(줄기 길이 대비, px 하한) 안 */
const ARROW_SHAFT_DEV = 0.07;
const ARROW_SHAFT_DEV_PX = 4;
/** 알아볼 가장 작은 모양 (테두리 상자 대각선 px, v0.65: 16 → 8) · 닫힘으로 보는 틈의 하한 (px, v0.65: 12 → 4 — 작은 c·ㄷ이 닫힌 모양이 되지 않게) */
const SHAPE_MIN_DIAG = 8;
const CLOSE_GAP_PX = 4;
/** 촉은 이만큼(px, 줄기 대비) 넘게 커야 (끝의 떨림을 촉으로 보지 않게), 날개는 양쪽으로 촉 크기의 이만큼(px 하한) 넘게 벌어져야 */
const ARROW_HEAD_MIN_PX = 3;
const ARROW_HEAD_MIN = 0.03;
const ARROW_WING = 0.15;
const ARROW_WING_MIN_PX = 1.5;
/**
 * 촉은 줄기의 이만큼까지, 줄기는 그은 길이의 이만큼 넘게 (v0.64: 0.63까지 50%·45% — 짧은 줄기에 ㄴ자로 크게 그린 촉(날개가 줄기의 40~55%)은
 * 되짚어 그으면 그은 길이가 줄기의 두 배를 넘어 화살표가 되지 않았다)
 */
const ARROW_HEAD_MAX = 0.85;
const ARROW_WING_BACK = 0.6;
const ARROW_SHAFT_OF_PATH = 0.33;
/**
 * 화살표 줄기의 가장 짧은 길이 (px, v0.64.2: 0.64.1까지 30) — 태블릿에서 필기하듯 작게 그린 화살표(줄기 5~8mm ≈ 25~35px)가
 * 30px에 걸려 하나도 화살표가 되지 않았다
 */
export const ARROW_SHAFT_MIN_PX = 8;

/**
 * 한 번에 그린 화살표: 긴 줄기 끝에서 꺾여 돌아오는 짧은 날개 (양쪽으로).
 * v0.62: 촉 끝 = 시작점에서 가장 먼 점(날개는 촉 끝보다 줄기 쪽), 줄기가 곧은지는 여기서 확인하고(checked) 촉 크기는 묻지 않는다 —
 * 0.61까지는 그린 촉이 도형의 표준 촉보다 크거나 넓으면 쓴 획과 멀다고 걸렀다(크게 그린 화살표의 20%)
 */
/**
 * 촉 끝에서 본 두 날개 (v0.63.1): 가장 멀리 간 날개와, 그것과 가장 크게 벌어진(촉 크기의 wing2배 넘게 간) 날개가 25° 넘게 벌어지고
 * 둘 다 줄기 쪽(뒤, 줄기 반대 방향에서 80° 안)이면 V 촉 — 촉이 줄기 선에서 옆으로 밀려 한쪽 날개가 줄기 선을 넘지 않아도
 */
/** 두 번째 날개는 촉 크기의 이만큼 넘게 (한 획 화살표). 여러 획을 합칠 때는 더 길게(0.5) — 촉 꼭짓점이 줄기 끝에서 조금 어긋난 것을 날개로 보지 않게 */
const V_WING2 = 0.3;

export function isVHead(head: Pt[], tip: Pt, tail: Pt, reach: number, wing2 = V_WING2): boolean {
  const back: Pt = [tail[0] - tip[0], tail[1] - tip[1]];
  const ang = (v: Pt, w: Pt) => deg(Math.acos(Math.max(-1, Math.min(1, (v[0] * w[0] + v[1] * w[1]) / ((Math.hypot(v[0], v[1]) * Math.hypot(w[0], w[1])) || 1)))));
  let a: Pt | null = null;
  let best = 0;
  for (const p of head) {
    const d = dist(p, tip);
    if (d > best) {
      best = d;
      a = [p[0] - tip[0], p[1] - tip[1]];
    }
  }
  if (!a || ang(a, back) > 80) return false;
  let spread = 0;
  for (const p of head) {
    if (dist(p, tip) < wing2 * reach) continue;
    const v: Pt = [p[0] - tip[0], p[1] - tip[1]];
    if (ang(v, back) > 80) continue;
    spread = Math.max(spread, ang(a, v));
  }
  return spread >= 25;
}

function recognizeArrow(pts: Pt[], L: number): ShapeGuess | null {
  const tail = pts[0];
  // 촉 끝: 시작점에서 가장 먼 거리에 거의(5%·4px 안) 닿은 첫 점 — 되짚어 그린 촉은 끝을 두 번 지나고,
  // 따로 그은 V 촉은 꼭짓점이 줄기 끝을 조금 넘기도 한다 (v0.63.1: 3% → 5%)
  let far = 0;
  for (const p of pts) far = Math.max(far, dist(tail, p));
  const tipTol = Math.max(2, 0.05 * far);
  let tipIndex = pts.findIndex((p) => dist(tail, p) >= far - tipTol);
  // 거기서 줄기를 따라 더 나아가다 처음 되돌아서는 곳 (v0.63.1: 0.63까지는 촉 끝 근처의 가까운 점을 이어 따라가,
  // 작은 날개를 갔다 돌아온 두 번째 촉 끝을 잡아 날개 하나를 줄기로 봤다)
  for (let i = tipIndex + 1; i < pts.length; i++) {
    const d = dist(tail, pts[i]);
    const best = dist(tail, pts[tipIndex]);
    if (d >= best) tipIndex = i;
    else if (best - d > Math.max(1, 0.01 * far)) break;
  }
  const tip = pts[tipIndex];
  const shaft = dist(tail, tip);
  if (shaft < ARROW_SHAFT_OF_PATH * L || shaft < ARROW_SHAFT_MIN_PX) return null;
  const head = pts.slice(tipIndex + 1);
  if (head.length < 2 || head.some((p) => dist(p, tip) > ARROW_HEAD_MAX * shaft)) return null;
  // 날개는 촉 끝에서 줄기를 따라 줄기의 60%보다 뒤로 내려오지 않는다 (v0.65: 작은 "4"처럼 가로줄이 줄기 아래쪽에 걸친 글씨)
  const bx = (tail[0] - tip[0]) / shaft;
  const by = (tail[1] - tip[1]) / shaft;
  if (head.some((p) => (p[0] - tip[0]) * bx + (p[1] - tip[1]) * by > ARROW_WING_BACK * shaft)) return null;
  // 줄기가 곧아야
  const dev = Math.max(ARROW_SHAFT_DEV_PX, ARROW_SHAFT_DEV * shaft);
  for (let i = 1; i < tipIndex; i++) if (lineDist(pts[i], tail, tip) > dev) return null;
  // 촉 크기: 촉 끝에서 가장 멀리 간 날개. 날개는 양쪽으로 촉 크기의 15% 넘게 (v0.63.1: 0.63까지 줄기의 6% — 긴 화살표에 작은 촉을
  // 그리면 날개가 모자라다고 걸렀다, 현실적인 손그림의 40%)
  const headReach = Math.max(...head.map((p) => dist(p, tip)));
  if (headReach < Math.max(ARROW_HEAD_MIN_PX, ARROW_HEAD_MIN * shaft)) return null;
  const sides = head.map((p) => side(p, tail, tip));
  const behind = head.filter((p) => (p[0] - tip[0]) * (tail[0] - tip[0]) + (p[1] - tip[1]) * (tail[1] - tip[1]) > 0);
  const wingMin = Math.max(ARROW_WING_MIN_PX, ARROW_WING * headReach);
  const bothSides = Math.max(...sides) >= wingMin && Math.min(...sides) <= -wingMin;
  if ((!bothSides && !isVHead(head, tip, tail, headReach)) || behind.length < head.length * 0.5) return null;
  return {
    kind: "arrow",
    cx: (tail[0] + tip[0]) / 2,
    cy: (tail[1] + tip[1]) / 2,
    w: shaft,
    h: 0,
    rot: deg(Math.atan2(tip[1] - tail[1], tip[0] - tail[0])),
    checked: true,
  };
}

const N = 96;
const STRAW = 3;
/** 꼭짓점 수 맞추기: 고른 간격 점 수, 가장 많은 꼭짓점 */
const POLY_N = 48;
const POLY_KMAX = 10;
/** 이 꼭짓점 수에서 오차가 크기의 이만큼 안이고, 하나 적을 때보다 이 배 넘게 줄어야 다각형 */
const ELBOW_ERR = 0.04;
/** 삼각형은 모서리를 아주 둥글게 그려도 (하트는 먼저 본다) */
const ELBOW_ERR_TRI = 0.055;
const ELBOW_RATIO = 1.9;

function recognizeClosed(loopPts: Pt[]): ShapeGuess | null {
  const R = resampleClosed(loopPts, N);
  const box = bounds(R);
  const D = box.diag;

  const ell = fitEllipse(R);
  const ellErr = R.reduce((sum, p) => sum + ellipseDist(p, ell), 0) / N / D;
  // ── 별 (v0.62): 가운데에서 멀고 가까움이 다섯 번 뚜렷이 번갈아 (테두리로 그리든 한 번에 하나 건너 그리든) ──
  const star = starGuess(R, loopPts, D);
  if (star) return star;
  // ── 꼭짓점 수 (v0.62): k개 다각형 맞추기의 오차가 뚝 떨어지는 가장 작은 k ──
  const fits = bestPolygons(resampleClosed(loopPts, POLY_N), POLY_KMAX);
  const err = (k: number) => (fits[k - 2]?.rms ?? Infinity) / D;
  let elbow = 0;
  for (let k = 3; k <= POLY_KMAX; k++) {
    if (err(k) <= (k === 3 ? ELBOW_ERR_TRI : ELBOW_ERR) && err(k - 1) >= ELBOW_RATIO * err(k)) {
      elbow = k;
      break;
    }
  }
  // 하트 (v0.62): 꼭짓점이 뚜렷하지 않거나 모서리가 아주 둥근 삼각형 같을 때만 본다 (하트는 거꾸로 선 둥근 삼각형과 비슷하다)
  let heartTried = false;
  const heart = () => {
    heartTried = true;
    return heartGuess(R, D, ellErr);
  };
  if (elbow === 3 && err(3) > ELBOW_ERR) {
    const h = heart();
    if (h) return h;
  }
  if (elbow) {
    const g = polygonByCorners(fits[elbow - 2].V, loopPts, D);
    // 이름 없는 막다각형이면 하트를 먼저 (둥근 하트가 꼭짓점 5~6개로 맞춰질 때가 있다)
    if (g && g.kind === "polygon" && !g.form && !heartTried) {
      const h = heart();
      if (h) return h;
    }
    if (g) return g;
  }
  if (!heartTried) {
    const h = heart();
    if (h) return h;
  }

  // ── 꼭짓점이 뚜렷하지 않음: 모서리가 아주 둥근 사각형·삼각형, 원·타원, 하트 ──
  // ShortStraw 모서리 (사각형·삼각형 판정을 돕는 정도)
  const at = (i: number) => R[((i % N) + N) % N];
  const straws = R.map((_, i) => dist(at(i - STRAW), at(i + STRAW)));
  const median = [...straws].sort((a, b) => a - b)[N >> 1];
  let corners: number[] = [];
  for (let i = 0; i < N; i++) {
    if (straws[i] >= median * 0.95) continue;
    let isMin = true;
    for (let k = -STRAW; k <= STRAW; k++) if (k && straws[((i + k) % N + N) % N] < straws[i]) isMin = false;
    if (isMin) corners.push(i);
  }
  // 모서리 a → b 사이 점들이 곧은 선에서 벗어난 정도 (가장 먼 거리 / 직선 길이)
  const bend = (a: number, b: number) => {
    const A = at(a);
    const B = at(b);
    const steps = ((b - a) % N + N) % N || N;
    let m = 0;
    for (let k = 1; k < steps; k++) m = Math.max(m, lineDist(at(a + k), A, B));
    return m / Math.max(1e-6, dist(A, B));
  };
  let changed = true;
  while (changed && corners.length > 2) {
    changed = false;
    for (let k = 0; k < corners.length; k++) {
      const prev = corners[(k - 1 + corners.length) % corners.length];
      const next = corners[(k + 1) % corners.length];
      if (bend(prev, next) < 0.045) {
        corners.splice(k, 1);
        changed = true;
        break;
      }
    }
  }
  corners = [...new Set(corners)].sort((a, b) => a - b);
  const V = corners.map(at);
  const k = V.length;
  const polyValid = k >= 3 && corners.every((c, j) => bend(c, corners[(j + 1) % k]) < 0.08);
  const polyErr = polyValid ? R.reduce((sum, p) => sum + Math.min(...V.map((v, j) => lineDist(p, v, V[(j + 1) % k]))), 0) / N / D : Infinity;

  // ── 전체 모양 (CALI): 볼록 껍질 / 가장 작은 둘레 사각형, 껍질 안 가장 큰 삼각형 / 껍질 ──
  const hull = convexHull(R);
  const hullArea = polygonArea(hull);
  const rect = minAreaRect(hull);
  const fill = hullArea / Math.max(1e-6, rect.w * rect.h);
  const tri = largestTriangle(hull);
  const triFill = tri.area / Math.max(1e-6, hullArea);

  // 사각형: 원·타원은 π/4(손그림도 0.79 아래), 정육각형 0.75, 모서리가 아주 둥글고 변이 휜 사각형도 0.82 넘게
  if (fill >= 0.83) return rectGuess(rect, hull);
  // 삼각형: 원 안 가장 큰 삼각형은 원의 0.41, 사각형은 0.5
  if (triFill >= 0.85) return classifyPolygon(tri.pts);
  // 꼭짓점이 뚜렷하지 않은 다각형은 여섯 꼭짓점까지만 (v0.62: 일곱 넘는 막다각형은 글씨·낙서일 때가 많다)
  if (polyValid && polyErr <= ellErr * 0.85 && k <= 6 && !isStarCorners(V)) return classifyPolygon(V);
  if (ellErr < 0.06) return ellipseGuess(ell);
  if (polyValid && polyErr < 0.04 && k <= 6 && !isStarCorners(V)) return classifyPolygon(V);
  return null;
}

/**
 * 뚜렷한 꼭짓점 V(길 순서)로 도형 (v0.62). 3: 삼각형, 4: 사각형·마름모·평행사변형·사다리꼴, 5: 오각별(한 번에)·오각형,
 * 6: 육각형, 7: 블록 화살표, 10: 테두리 별, 그 밖(8 이하)은 다각형. 모르는 모양이면 null.
 */
function polygonByCorners(V: Pt[], stroke: Pt[], D: number): ShapeGuess | null {
  const k = V.length;
  if (k === 4) return classifyQuad(V);
  if (k === 5 && V.every((_, i) => angleAt(V, i) < 72)) return pentagramGuess(V, stroke, D);
  if (k === 7) return blockArrowGuess(V);
  if (k === 10) return isStar10(V, centroid(V)) ? regularGuess("star", V, centroid(V), 5) : null;
  // 일곱 넘는 막다각형은 바꾸지 않는다 (글씨·낙서일 때가 많다)
  if (k > 6) return null;
  return classifyPolygon(V);
}

/** 별 모양 모서리: 한 번에 그린 오각별(뾰족한 꼭짓점 5개) 또는 멀고 가까움을 번갈아 하는 꼭짓점 10개 */
function isStarCorners(V: Pt[]): boolean {
  if (V.length === 5) return V.every((_, i) => angleAt(V, i) < 72);
  return V.length === 10 && isStar10(V, centroid(V));
}

/** 볼록 껍질 (Andrew monotone chain, 시계 반대 방향) */
function convexHull(points: Pt[]): Pt[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Pt[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Pt[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

function polygonArea(P: Pt[]): number {
  let a = 0;
  for (let i = 0; i < P.length; i++) {
    const [x1, y1] = P[i];
    const [x2, y2] = P[(i + 1) % P.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** w 쪽 변의 방향 (라디안) */
  t: number;
}

/** 볼록 껍질을 감싸는 가장 작은 사각형 (껍질의 한 변과 나란한 것 중에서) */
function minAreaRect(hull: Pt[]): Box {
  let best: Box = { cx: 0, cy: 0, w: 0, h: 0, t: 0 };
  let bestArea = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const cos = Math.cos(t);
    const sin = Math.sin(t);
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const [x, y] of hull) {
      const u = x * cos + y * sin;
      const v = -x * sin + y * cos;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area < bestArea) {
      bestArea = area;
      const mu = (minU + maxU) / 2;
      const mv = (minV + maxV) / 2;
      best = { cx: mu * cos - mv * sin, cy: mu * sin + mv * cos, w: maxU - minU, h: maxV - minV, t };
    }
  }
  return best;
}

/** 껍질 꼭짓점으로 만들 수 있는 가장 큰 삼각형 (꼭짓점이 많으면 고르게 골라서) */
function largestTriangle(hull: Pt[]): { area: number; pts: Pt[] } {
  const step = Math.max(1, Math.ceil(hull.length / 36));
  const H = hull.filter((_, i) => i % step === 0);
  let best = { area: 0, pts: H.slice(0, 3) };
  for (let i = 0; i < H.length; i++) {
    for (let j = i + 1; j < H.length; j++) {
      for (let k = j + 1; k < H.length; k++) {
        const area = Math.abs((H[j][0] - H[i][0]) * (H[k][1] - H[i][1]) - (H[k][0] - H[i][0]) * (H[j][1] - H[i][1])) / 2;
        if (area > best.area) best = { area, pts: [H[i], H[j], H[k]] };
      }
    }
  }
  return best;
}

/** 둘레 사각형 → 사각형 도형 (기울기 ±8°면 바로 세우고, 가로세로가 10% 안이면 정사각형) */
function rectGuess(box: Box, hull: Pt[]): ShapeGuess {
  let { w, h } = box;
  let rot = deg(box.t);
  // w가 가로에 가까운 쪽이 되게 (-45°, 45°]
  rot = ((rot % 180) + 180) % 180;
  if (rot > 90) rot -= 180;
  if (rot > 45) {
    rot -= 90;
    [w, h] = [h, w];
  } else if (rot <= -45) {
    rot += 90;
    [w, h] = [h, w];
  }
  let { cx, cy } = box;
  if (Math.abs(rot) <= 8) {
    rot = 0;
    const b = bounds(hull);
    cx = (b.minX + b.maxX) / 2;
    cy = (b.minY + b.maxY) / 2;
    w = b.w;
    h = b.h;
  }
  if (Math.abs(w - h) < 0.1 * Math.max(w, h)) w = h = (w + h) / 2;
  return { kind: "rect", cx, cy, w, h, rot: rot === -0 ? 0 : rot };
}

interface Ellipse {
  cx: number;
  cy: number;
  a: number;
  b: number;
  /** 긴 축 방향 (라디안) */
  t: number;
}

/** 주성분 방향으로 맞춘 타원 (축 길이는 그 방향의 폭) */
function fitEllipse(R: Pt[]): Ellipse {
  const cx = R.reduce((s, p) => s + p[0], 0) / R.length;
  const cy = R.reduce((s, p) => s + p[1], 0) / R.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const [x, y] of R) {
    sxx += (x - cx) ** 2;
    syy += (y - cy) ** 2;
    sxy += (x - cx) * (y - cy);
  }
  const t = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const [x, y] of R) {
    const u = (x - cx) * cos + (y - cy) * sin;
    const v = -(x - cx) * sin + (y - cy) * cos;
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  }
  const mu = (minU + maxU) / 2;
  const mv = (minV + maxV) / 2;
  return {
    cx: cx + mu * cos - mv * sin,
    cy: cy + mu * sin + mv * cos,
    a: Math.max(1, (maxU - minU) / 2),
    b: Math.max(1, (maxV - minV) / 2),
    t,
  };
}

function ellipseDist(p: Pt, e: Ellipse): number {
  const dx = p[0] - e.cx;
  const dy = p[1] - e.cy;
  const u = dx * Math.cos(e.t) + dy * Math.sin(e.t);
  const v = -dx * Math.sin(e.t) + dy * Math.cos(e.t);
  const r = Math.hypot(u, v);
  if (r < 1e-6) return Math.min(e.a, e.b);
  const phi = Math.atan2(v / e.b, u / e.a);
  return Math.abs(r - Math.hypot(e.a * Math.cos(phi), e.b * Math.sin(phi)));
}

function ellipseGuess(e: Ellipse): ShapeGuess {
  let w = e.a * 2;
  let h = e.b * 2;
  let rot = deg(e.t);
  // 거의 동그라면 원, 축이 가로·세로에 가까우면 바로 세운다
  if (Math.abs(w - h) < 0.12 * Math.max(w, h)) {
    w = h = (w + h) / 2;
    rot = 0;
  }
  rot = snapRot(rot, 90, 10);
  if (rot === 90 || rot === -90) {
    [w, h] = [h, w];
    rot = 0;
  }
  return { kind: "ellipse", cx: e.cx, cy: e.cy, w, h, rot };
}

/** step 도의 배수 근처(tol 이내)면 그 배수로, (-180, 180] */
function snapRot(r: number, step: number, tol: number): number {
  let a = ((r % 360) + 540) % 360 - 180;
  const near = Math.round(a / step) * step;
  if (Math.abs(a - near) <= tol) a = near;
  if (a <= -180) a += 360;
  return a === -0 ? 0 : a;
}

/** 꼭짓점의 안쪽 각 (0~180도) */
function angleAt(V: Pt[], i: number): number {
  const n = V.length;
  const p = V[(i - 1 + n) % n];
  const c = V[i];
  const q = V[(i + 1) % n];
  const a1 = Math.atan2(p[1] - c[1], p[0] - c[0]);
  const a2 = Math.atan2(q[1] - c[1], q[0] - c[0]);
  let d = Math.abs(deg(a1 - a2));
  if (d > 180) d = 360 - d;
  return d;
}

function centroid(V: Pt[]): Pt {
  return [V.reduce((s, p) => s + p[0], 0) / V.length, V.reduce((s, p) => s + p[1], 0) / V.length];
}

/** 값들이 고른 정도 (표준편차 / 평균) */
function spread(values: number[]): number {
  const m = values.reduce((s, v) => s + v, 0) / values.length;
  const sd = Math.sqrt(values.reduce((s, v) => s + (v - m) ** 2, 0) / values.length);
  return sd / (m || 1);
}

function classifyPolygon(V: Pt[]): ShapeGuess {
  const k = V.length;
  const angles = V.map((_, i) => angleAt(V, i));
  const sides = V.map((v, i) => dist(v, V[(i + 1) % k]));
  const c = centroid(V);

  if (k === 4) {
    // 마름모: 두 대각선이 가로·세로
    const d1 = deg(Math.atan2(V[2][1] - V[0][1], V[2][0] - V[0][0]));
    const d2 = deg(Math.atan2(V[3][1] - V[1][1], V[3][0] - V[1][0]));
    const axis = (d: number) => {
      const off = (((d % 90) + 90) % 90);
      return Math.min(off, 90 - off);
    };
    if (axis(d1) < 12 && axis(d2) < 12) {
      const b = bounds(V);
      return { kind: "diamond", cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, w: b.w, h: b.h, rot: 0 };
    }
  }
  if (k === 4 && angles.every((a) => Math.abs(a - 90) < 13)) {
    // 사각형: 네 변 방향의 평균(90도 단위)으로 기울기
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < 4; i++) {
      const t = Math.atan2(V[(i + 1) % 4][1] - V[i][1], V[(i + 1) % 4][0] - V[i][0]) * 4;
      sx += Math.cos(t);
      sy += Math.sin(t);
    }
    const rot = snapRot(deg(Math.atan2(sy, sx) / 4), 90, 8);
    const { cx, cy, w, h } = rotatedExtent(V, rot);
    const square = Math.abs(w - h) < 0.1 * Math.max(w, h);
    return { kind: "rect", cx, cy, w: square ? (w + h) / 2 : w, h: square ? (w + h) / 2 : h, rot };
  }
  if ((k === 5 && angles.every((a) => a < 72)) || (k === 10 && isStar10(V, c))) {
    return regularGuess("star", V, c, 5);
  }
  if (k === 5 && spread(sides) < 0.22 && angles.every((a) => Math.abs(a - 108) < 20)) return regularGuess("pentagon", V, c, 5);
  if (k === 6 && spread(sides) < 0.22 && angles.every((a) => Math.abs(a - 120) < 20)) return regularGuess("hexagon", V, c, 6);
  if (k === 3) {
    const S = snapEdges(V);
    const b = bounds(S);
    // 밑변이 가로이고 꼭대기가 가운데면 이등변삼각형
    for (let i = 0; i < 3; i++) {
      const p = S[i];
      const q = S[(i + 1) % 3];
      const apex = S[(i + 2) % 3];
      if (Math.abs(p[1] - q[1]) > 0.5 && Math.abs(p[1] - q[1]) > 0.02 * b.w) continue;
      const mid = (p[0] + q[0]) / 2;
      if (Math.abs(apex[0] - mid) < 0.1 * Math.abs(q[0] - p[0])) {
        return { kind: "triangle", cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, w: b.w, h: b.h, rot: apex[1] > p[1] ? 180 : 0 };
      }
    }
    // 직각삼각형 (v0.64): 한 각이 90° ±RIGHT_TRI_DEG면 직각삼각형 도형 (도형 목록의 "직각삼각형"과 같은 것)
    const right = rightTriangleGuess(V);
    if (right) return right;
    return polygonGuess(S);
  }
  return polygonGuess(snapEdges(V));
}

/** 직각으로 보는 각의 여유 (도) */
const RIGHT_TRI_DEG = 10;

/**
 * 직각삼각형 (v0.64): 직각 꼭짓점 R에서 두 다리. 도형 "rtriangle"은 상자 왼쪽 아래가 직각(다리는 오른쪽 w, 위쪽 h)이라
 * 오른쪽 다리가 위쪽 다리를 시계 반대로 90° 돌린 쪽이 되게 고르고, 돌린 각(±8°면 0·90·180·270으로)을 rot로
 */
function rightTriangleGuess(V: Pt[]): ShapeGuess | null {
  const angles = V.map((_, i) => angleAt(V, i));
  let r = -1;
  for (let i = 0; i < 3; i++) if (Math.abs(angles[i] - 90) <= RIGHT_TRI_DEG && (r < 0 || Math.abs(angles[i] - 90) < Math.abs(angles[r] - 90))) r = i;
  if (r < 0) return null;
  const R = V[r];
  const A = V[(r + 1) % 3];
  const B = V[(r + 2) % 3];
  const u: Pt = [A[0] - R[0], A[1] - R[1]];
  const v: Pt = [B[0] - R[0], B[1] - R[1]];
  // 화면 좌표(y 아래)에서 "위쪽 다리 = 오른쪽 다리를 -90° 돌린 것": (x, y) → (y, -x)
  const cross = u[0] * v[1] - u[1] * v[0];
  const [right, up] = cross < 0 ? [u, v] : [v, u];
  let rot = snapRot(deg(Math.atan2(right[1], right[0])), 90, 8);
  const t = (rot * Math.PI) / 180;
  const ex: Pt = [Math.cos(t), Math.sin(t)];
  const ey: Pt = [Math.sin(t), -Math.cos(t)];
  const w = Math.max(1, right[0] * ex[0] + right[1] * ex[1]);
  const h = Math.max(1, up[0] * ey[0] + up[1] * ey[1]);
  // 상자 가운데 = 직각 꼭짓점 + (w/2)·오른쪽 + (h/2)·위쪽
  const cx = R[0] + (w / 2) * ex[0] + (h / 2) * ey[0];
  const cy = R[1] + (w / 2) * ex[1] + (h / 2) * ey[1];
  rot = ((rot % 360) + 360) % 360;
  if (rot > 180) rot -= 360;
  return { kind: "rtriangle", cx, cy, w, h, rot: rot === -0 ? 0 : rot };
}

/** 꼭짓점 10개가 멀고 가까움을 번갈아 하면 별 */
function isStar10(V: Pt[], c: Pt): boolean {
  const r = V.map((v) => dist(v, c));
  const odd = r.filter((_, i) => i % 2);
  const even = r.filter((_, i) => i % 2 === 0);
  const [outer, inner] = Math.min(...odd) > Math.max(...even) ? [odd, even] : [even, odd];
  return Math.min(...outer) > Math.max(...inner) * 1.4;
}

/** 정다각형·별: 바깥 꼭짓점의 평균 거리와 가장 위쪽 꼭짓점 방향으로 */
function regularGuess(kind: "star" | "pentagon" | "hexagon", V: Pt[], c: Pt, n: number): ShapeGuess {
  const outer = kind === "star" && V.length === 10 ? farthestHalf(V, c) : V;
  const center = kind === "star" && V.length === 5 ? c : centroid(outer);
  const R = outer.reduce((s, v) => s + dist(v, center), 0) / outer.length;
  // 기준 꼭짓점: 별·오각형은 위(-90도), 육각형은 오른쪽(0도)
  const base = kind === "hexagon" ? 0 : -90;
  const step = 360 / n;
  // 꼭짓점 방향들의 원형 평균 (n배 해서 step이 한 바퀴가 되게)
  let sx = 0;
  let sy = 0;
  for (const v of outer) {
    const a = (Math.atan2(v[1] - center[1], v[0] - center[0]) - (base * Math.PI) / 180) * n;
    sx += Math.cos(a);
    sy += Math.sin(a);
  }
  const rot = snapRot(deg(Math.atan2(sy, sx) / n), step, 10);
  // 단위 모양(상자에 꽉 차게)의 크기·중심 어긋남
  const [wr, hr, dy] = kind === "hexagon" ? [2, Math.sqrt(3), 0] : [2 * Math.sin((72 * Math.PI) / 180), 1 + Math.cos((36 * Math.PI) / 180), (-1 + Math.cos((36 * Math.PI) / 180)) / 2];
  const t = (rot * Math.PI) / 180;
  return {
    kind,
    cx: center[0] - Math.sin(t) * dy * R,
    cy: center[1] + Math.cos(t) * dy * R,
    w: wr * R,
    h: hr * R,
    rot: rot === step || rot === -step ? 0 : rot,
  };
}

function farthestHalf(V: Pt[], c: Pt): Pt[] {
  const odd = V.filter((_, i) => i % 2);
  const even = V.filter((_, i) => i % 2 === 0);
  const avg = (a: Pt[]) => a.reduce((s, v) => s + dist(v, c), 0) / a.length;
  return avg(odd) > avg(even) ? odd : even;
}

/** 회전 rot(도)인 상자로 본 꼭짓점들의 중심·크기 */
function rotatedExtent(V: Pt[], rot: number) {
  const t = (rot * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  const u = V.map((p) => p[0] * cos + p[1] * sin);
  const v = V.map((p) => -p[0] * sin + p[1] * cos);
  const mu = (Math.min(...u) + Math.max(...u)) / 2;
  const mv = (Math.min(...v) + Math.max(...v)) / 2;
  return { cx: mu * cos - mv * sin, cy: mu * sin + mv * cos, w: Math.max(...u) - Math.min(...u), h: Math.max(...v) - Math.min(...v) };
}

/** 가로·세로에 가까운(±7도) 변은 딱 맞추고, 이웃 변과 만나는 점으로 꼭짓점을 다시 */
function snapEdges(V: Pt[]): Pt[] {
  const n = V.length;
  const lines = V.map((a, i) => {
    const b = V[(i + 1) % n];
    const ang = deg(Math.atan2(b[1] - a[1], b[0] - a[0]));
    const snapped = snapRot(ang, 90, 7);
    const t = (snapped * Math.PI) / 180;
    const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return { p: mid, d: [Math.cos(t), Math.sin(t)] as Pt };
  });
  return V.map((v, i) => {
    const l1 = lines[(i - 1 + n) % n];
    const l2 = lines[i];
    const cross = l1.d[0] * l2.d[1] - l1.d[1] * l2.d[0];
    if (Math.abs(cross) < 0.05) return v;
    const t = ((l2.p[0] - l1.p[0]) * l2.d[1] - (l2.p[1] - l1.p[1]) * l2.d[0]) / cross;
    const x: Pt = [l1.p[0] + l1.d[0] * t, l1.p[1] + l1.d[1] * t];
    // 너무 멀리 가면(거의 평행) 원래 점
    return dist(x, v) > 0.3 * Math.max(...V.map((u) => dist(u, v))) ? v : x;
  });
}

function polygonGuess(V: Pt[]): ShapeGuess {
  const b = bounds(V);
  const w = Math.max(1, b.w);
  const h = Math.max(1, b.h);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  return {
    kind: "polygon",
    cx,
    cy,
    w,
    h,
    rot: 0,
    pts: V.map(([x, y]) => [Math.round(((x - cx) / w) * 10000) / 10000, Math.round(((y - cy) / h) * 10000) / 10000]),
  };
}

// ── 사변형 (v0.62): 네 각이 거의 직각이면 사각형(마름모 포함), 두 쌍이 평행하면 마름모·평행사변형, 한 쌍만이면 사다리꼴 ──

/** 직각으로 보는 각 (±도), 평행으로 보는 각 (도), 가로로 붙이는 기울기 (도) */
const QUAD_RIGHT = 12;
const QUAD_PARALLEL = 10;
const QUAD_LEVEL = 8;

/** 선 방향 (0~180도) */
const lineAngle = (a: Pt, b: Pt) => ((deg(Math.atan2(b[1] - a[1], b[0] - a[0])) % 180) + 180) % 180;
/** 두 선 방향 차이 (0~90도) */
const lineDiff = (a: number, b: number) => {
  const d = Math.abs(a - b) % 180;
  return Math.min(d, 180 - d);
};

/** 두 대각선이 거의 수직(±12°)이고 서로를 거의 반으로 나누면(35~65%) 마름모 — 대충 그린 마름모는 마주 보는 변이 덜 평행해도 */
function isRhombus(V: Pt[]): boolean {
  const [a, b, c, d] = V;
  const d1: Pt = [c[0] - a[0], c[1] - a[1]];
  const d2: Pt = [d[0] - b[0], d[1] - b[1]];
  if (lineDiff(lineAngle(a, c), lineAngle(b, d)) < 90 - 12) return false;
  // 교점에서 각 대각선을 나눈 비율
  const den = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(den) < 1e-9) return false;
  const t = ((b[0] - a[0]) * d2[1] - (b[1] - a[1]) * d2[0]) / den;
  const u = ((b[0] - a[0]) * d1[1] - (b[1] - a[1]) * d1[0]) / den;
  return t > 0.35 && t < 0.65 && u > 0.35 && u < 0.65;
}

function classifyQuad(V: Pt[]): ShapeGuess {
  const angles = V.map((_, i) => angleAt(V, i));
  if (angles.every((a) => Math.abs(a - 90) < QUAD_RIGHT)) return classifyPolygon(V);
  if (isRhombus(V)) return rhombusGuess(V);
  const dir = [0, 1, 2, 3].map((i) => lineAngle(V[i], V[(i + 1) % 4]));
  const d02 = lineDiff(dir[0], dir[2]);
  const d13 = lineDiff(dir[1], dir[3]);
  // 밑변: 가로에 더 가까운 쌍 (평행사변형), 더 평행한 쌍 (사다리꼴)
  const level = (d: number) => lineDiff(d, 0);
  const basePair: 0 | 1 = level(dir[0]) + level(dir[2]) <= level(dir[1]) + level(dir[3]) ? 0 : 1;
  const para = () => parallelGuess(V, basePair, "parallelogram");
  const trap = () => parallelGuess(V, d02 <= d13 ? 0 : 1, "trapezoid");
  if (d02 < QUAD_PARALLEL && d13 < QUAD_PARALLEL) return para();
  // 한 쌍은 평행, 다른 쌍은 조금 덜 평행(20° 안): 평행한 두 변 길이가 비슷하면(20% 안) 대충 그린 평행사변형, 아니면 사다리꼴
  // (쓴 획에 더 가까운 쪽으로 고르면 꼭짓점을 더 자유롭게 두는 사다리꼴이 늘 이긴다)
  if (Math.min(d02, d13) < QUAD_PARALLEL && Math.max(d02, d13) < QUAD_PARALLEL * 2) {
    const i = d02 <= d13 ? 0 : 1;
    const a = dist(V[i], V[i + 1]);
    const b = dist(V[i + 2], V[(i + 3) % 4]);
    return Math.abs(a - b) < 0.2 * Math.max(a, b) ? para() : trap();
  }
  if (Math.min(d02, d13) < QUAD_PARALLEL) return trap();
  return polygonGuess(snapEdges(V));
}

/** 마름모: 두 대각선을 상자 축으로 (기울기 ±8°면 바로) */
function rhombusGuess(V: Pt[]): ShapeGuess {
  const c = centroid(V);
  const d1: Pt = [V[2][0] - V[0][0], V[2][1] - V[0][1]];
  const d2: Pt = [V[3][0] - V[1][0], V[3][1] - V[1][1]];
  let rot = deg(Math.atan2(d1[1], d1[0]));
  let w = Math.hypot(d1[0], d1[1]);
  let h = Math.abs(d2[0] * -Math.sin((rot * Math.PI) / 180) + d2[1] * Math.cos((rot * Math.PI) / 180));
  rot = ((rot % 180) + 180) % 180;
  if (rot > 90) rot -= 180;
  if (rot > 45) {
    rot -= 90;
    [w, h] = [h, w];
  } else if (rot <= -45) {
    rot += 90;
    [w, h] = [h, w];
  }
  if (Math.abs(rot) <= QUAD_LEVEL) rot = 0;
  return { kind: "diamond", cx: c[0], cy: c[1], w, h, rot: rot === -0 ? 0 : rot };
}

/**
 * 평행사변형·사다리꼴: pair(0이면 변 0·2, 1이면 변 1·3)가 평행한 밑변. 밑변 방향(가로 ±8°면 가로)의 틀에서
 * 평행사변형은 두 밑변 길이를 같게, 사다리꼴은 거의 가운데 맞춘 것(밑변의 10% 안)은 좌우 대칭으로, 거의 수직인 옆변(±7°)은 수직으로.
 */
function parallelGuess(V: Pt[], pair: 0 | 1, form: "parallelogram" | "trapezoid"): ShapeGuess {
  const e1: [Pt, Pt] = [V[pair], V[pair + 1]];
  const e2: [Pt, Pt] = [V[pair + 2], V[(pair + 3) % 4]];
  // 두 밑변의 평균 방향 (선 방향이라 같은 쪽을 보게 맞춘다)
  const v1: Pt = [e1[1][0] - e1[0][0], e1[1][1] - e1[0][1]];
  let v2: Pt = [e2[1][0] - e2[0][0], e2[1][1] - e2[0][1]];
  if (v1[0] * v2[0] + v1[1] * v2[1] < 0) v2 = [-v2[0], -v2[1]];
  const l1 = Math.hypot(v1[0], v1[1]) || 1;
  const l2 = Math.hypot(v2[0], v2[1]) || 1;
  let t = Math.atan2(v1[1] / l1 + v2[1] / l2, v1[0] / l1 + v2[0] / l2);
  // 가로에 가까운 쪽으로 (-90, 90]
  let rotDeg = deg(t);
  rotDeg = ((rotDeg % 180) + 180) % 180;
  if (rotDeg > 90) rotDeg -= 180;
  if (Math.abs(rotDeg) <= QUAD_LEVEL) rotDeg = 0;
  t = (rotDeg * Math.PI) / 180;
  const c = centroid(V);
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  const toF = (p: Pt): Pt => [(p[0] - c[0]) * cos + (p[1] - c[1]) * sin, -(p[0] - c[0]) * sin + (p[1] - c[1]) * cos];
  const f1 = e1.map(toF);
  const f2 = e2.map(toF);
  const yOf = (e: Pt[]) => (e[0][1] + e[1][1]) / 2;
  const [top, bot] = yOf(f1) < yOf(f2) ? [f1, f2] : [f2, f1];
  const span = (e: Pt[]) => [Math.min(e[0][0], e[1][0]), Math.max(e[0][0], e[1][0])];
  const [t0, t1] = span(top);
  const [b0, b1] = span(bot);
  const yt = yOf(top);
  const yb = yOf(bot);
  const h = Math.max(1, yb - yt);
  let a = t1 - t0;
  let b = b1 - b0;
  let ct = (t0 + t1) / 2;
  let cb = (b0 + b1) / 2;
  if (form === "parallelogram") {
    a = b = (a + b) / 2;
  } else {
    if (Math.abs(ct - cb) < 0.1 * Math.max(a, b)) ct = cb = (ct + cb) / 2;
    const tol = Math.tan((7 * Math.PI) / 180) * h;
    if (Math.abs(ct - a / 2 - (cb - b / 2)) < tol) ct = cb - b / 2 + a / 2;
    else if (Math.abs(ct + a / 2 - (cb + b / 2)) < tol) ct = cb + b / 2 - a / 2;
  }
  const local: Pt[] = [
    [ct - a / 2, yt],
    [ct + a / 2, yt],
    [cb + b / 2, yb],
    [cb - b / 2, yb],
  ];
  const minX = Math.min(...local.map((p) => p[0]));
  const maxX = Math.max(...local.map((p) => p[0]));
  const W = Math.max(1, maxX - minX);
  const mx = (minX + maxX) / 2;
  const my = (yt + yb) / 2;
  return {
    kind: "polygon",
    cx: c[0] + mx * cos - my * sin,
    cy: c[1] + mx * sin + my * cos,
    w: W,
    h,
    rot: rotDeg === -0 ? 0 : rotDeg,
    pts: local.map(([x, y]) => [Math.round(((x - mx) / W) * 10000) / 10000, Math.round(((y - my) / h) * 10000) / 10000]),
    form,
  };
}

// ── 한 번에 그린 오각별 (v0.62): 뾰족한 꼭짓점 5개를 하나 건너 이은 획 → 별. 안쪽 줄은 별 테두리에서 멀어 그은 줄로 확인 ──

function pentagramGuess(V: Pt[], stroke: Pt[], D: number): ShapeGuess | null {
  const c = centroid(V);
  const g = regularGuess("star", V, c, 5);
  const Rr = V.reduce((s, v) => s + dist(v, c), 0) / 5;
  const tips = Array.from({ length: 5 }, (_, i): Pt => {
    const a = ((g.rot - 90 + 72 * i) * Math.PI) / 180;
    return [c[0] + Math.cos(a) * Rr, c[1] + Math.sin(a) * Rr];
  });
  const lines: Pt[] = [0, 2, 4, 1, 3, 0].map((i) => tips[i]);
  const f = fitStats(stroke, [lines], D);
  if (f.fwdMax > 0.12 || f.fwdMean > 0.045 || f.backMax > 0.15) return null;
  return { ...g, checked: true };
}

// ── 블록 화살표 (v0.62): 꼭짓점 7개, 오목한 두 곳(줄기와 촉이 만나는 곳) 사이에 촉 꼭짓점 3개·꼬리 2개 → 대칭으로 ──

function blockArrowGuess(V: Pt[]): ShapeGuess | null {
  const n = 7;
  let area = 0;
  for (let i = 0; i < n; i++) area += V[i][0] * V[(i + 1) % n][1] - V[(i + 1) % n][0] * V[i][1];
  const sign = Math.sign(area) || 1;
  const reflex: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = V[(i + n - 1) % n];
    const q = V[(i + 1) % n];
    const cr = (V[i][0] - p[0]) * (q[1] - V[i][1]) - (V[i][1] - p[1]) * (q[0] - V[i][0]);
    if (Math.sign(cr) === -sign) reflex.push(i);
  }
  if (reflex.length !== 2) return null;
  const [r1, r2] = reflex;
  // 두 오목한 곳 사이: 한쪽은 3개(촉 날개·끝·날개), 다른 쪽은 2개(꼬리)
  const gap = (r2 - r1 + n) % n;
  let j1: number;
  let j2: number;
  if (gap === 4) [j1, j2] = [r1, r2];
  else if (gap === 3) [j1, j2] = [r2, r1];
  else return null;
  const B1 = V[(j1 + 1) % n];
  const X = V[(j1 + 2) % n];
  const B2 = V[(j1 + 3) % n];
  const T1 = V[(j2 + 1) % n];
  const T2 = V[(j2 + 2) % n];
  const J1 = V[j1];
  const J2 = V[j2];
  const tail: Pt = [(T1[0] + T2[0]) / 2, (T1[1] + T2[1]) / 2];
  let rot = deg(Math.atan2(X[1] - tail[1], X[0] - tail[0]));
  // 가로·세로(±8°)·45°(±5°)면 딱 맞춤
  const s90 = snapRot(rot, 90, 8);
  rot = s90 !== rot ? s90 : snapRot(rot, 45, 5);
  const t = (rot * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  const u = (p: Pt) => (p[0] - tail[0]) * cos + (p[1] - tail[1]) * sin;
  const v = (p: Pt) => -(p[0] - tail[0]) * sin + (p[1] - tail[1]) * cos;
  const uTip = u(X);
  const uTail = (u(T1) + u(T2)) / 2;
  const uJ = (u(J1) + u(J2) + u(B1) + u(B2)) / 4;
  const v0 = (v(B1) + v(B2)) / 2;
  const s = (Math.abs(v(T1) - v(T2)) + Math.abs(v(J1) - v(J2))) / 4;
  const hw = Math.abs(v(B1) - v(B2)) / 2;
  const L = uTip - uTail;
  if (!(L > 0) || hw < s * 1.25 || uJ - uTail < 0.15 * L || uTip - uJ < 0.12 * L) return null;
  const mid = (uTail + uTip) / 2;
  const j = uJ - mid;
  const local: Pt[] = [
    [-L / 2, -s],
    [j, -s],
    [j, -hw],
    [L / 2, 0],
    [j, hw],
    [j, s],
    [-L / 2, s],
  ];
  const H = 2 * hw;
  return {
    kind: "polygon",
    cx: tail[0] + mid * cos - v0 * sin,
    cy: tail[1] + mid * sin + v0 * cos,
    w: L,
    h: H,
    rot,
    pts: local.map(([x, y]) => [Math.round((x / L) * 10000) / 10000, Math.round((y / H) * 10000) / 10000]),
    form: "blockarrow",
  };
}

// ── 하트 (v0.62): 거의 바로 선(±20°) 하트 본에 맞춰 보고, 잘 맞고 타원보다 훨씬 잘 맞을 때만 ──

const HEART_FIT = { score: 0.04, fwdMax: 0.1, backMax: 0.12, vsEllipse: 0.6 };
const HEART_PAGE = { width: 1, height: 1 };

function heartGuess(stroke: Pt[], D: number, ellErr: number): ShapeGuess | null {
  const tried: { g: ShapeGuess; f: FitStats }[] = [];
  const tryRot = (rot: number) => {
    const { cx, cy, w, h } = rotatedExtent(stroke, rot);
    const g: ShapeGuess = { kind: "heart", cx, cy, w, h, rot };
    tried.push({ g, f: fitStats(stroke, shapePathsPx({ kind: "heart", cx, cy, w, h, rot }, HEART_PAGE, 0), D, 60) });
  };
  const bestOf = () => tried.reduce((a, b) => (fitScore(b.f) < fitScore(a.f) ? b : a));
  // 거칠게 (8° 간격) 본 뒤 가장 맞는 곳 양옆 4°
  for (let rot = -16; rot <= 16; rot += 8) tryRot(rot);
  const coarse = bestOf().g.rot;
  tryRot(coarse - 4);
  tryRot(coarse + 4);
  const { g, f } = bestOf();
  if (fitScore(f) > HEART_FIT.score || f.fwdMax > HEART_FIT.fwdMax || f.backMax > HEART_FIT.backMax) return null;
  // 타원 오차(점 → 타원 평균)와 견줌: 하트의 점 → 하트 평균이 타원의 이 배 안
  if (f.fwdMean > ellErr * HEART_FIT.vsEllipse) return null;
  return { ...g, rot: Math.abs(g.rot) <= 8 ? 0 : g.rot };
}

// ── 별 (v0.62): 가운데(넓이 중심)에서의 거리가 다섯 번 뚜렷이 멀어졌다 가까워지는 닫힌 획 ──
// 끝(먼 곳) 다섯이 72° 간격 (덜 닫아 한 끝이 빠지면 넷 + 한 번 144°), 안쪽(가까운 곳)은 끝의 65% 안.
// 길 순서로 끝이 144°씩 돌면 한 번에 하나 건너 그린 오각별 → 그은 줄로 확인, 아니면 테두리 별 → 테두리로 확인(shapeFits)

function areaCentroid(P: Pt[]): Pt | null {
  let a = 0;
  let x = 0;
  let y = 0;
  for (let i = 0; i < P.length; i++) {
    const [x1, y1] = P[i];
    const [x2, y2] = P[(i + 1) % P.length];
    const c = x1 * y2 - x2 * y1;
    a += c;
    x += (x1 + x2) * c;
    y += (y1 + y2) * c;
  }
  return Math.abs(a) < 1e-6 ? null : [x / (3 * a), y / (3 * a)];
}

function starGuess(R: Pt[], stroke: Pt[], D: number): ShapeGuess | null {
  const n = R.length;
  const c = areaCentroid(convexHull(R));
  if (!c) return null;
  const r = R.map((p) => dist(p, c));
  // 고르게 (앞뒤 1점)
  const rs = r.map((v, i) => (r[(i - 1 + n) % n] + 2 * v + r[(i + 1) % n]) / 4);
  const rMax = Math.max(...rs);
  const W = Math.round(n / 14);
  const peaks: number[] = [];
  for (let i = 0; i < n; i++) {
    if (rs[i] < 0.6 * rMax) continue;
    let top = true;
    for (let k = -W; k <= W && top; k++) if (k && rs[((i + k) % n + n) % n] > rs[i]) top = false;
    if (top && !peaks.some((j) => Math.min(Math.abs(j - i), n - Math.abs(j - i)) <= W)) peaks.push(i);
  }
  if (peaks.length < 4 || peaks.length > 5) return null;
  // 끝 사이의 가장 가까운 곳이 끝의 65% 안
  const outer = peaks.map((i) => rs[i]);
  const mOuter = outer.reduce((s, v) => s + v, 0) / outer.length;
  for (let j = 0; j < peaks.length; j++) {
    const a = peaks[j];
    const b = peaks[(j + 1) % peaks.length];
    let lo = Infinity;
    for (let k = a; k !== b; k = (k + 1) % n) lo = Math.min(lo, rs[k]);
    if (lo > 0.65 * Math.min(rs[a], rs[b])) return null;
  }
  if (Math.min(...outer) < 0.75 * mOuter) return null;
  // 끝들의 각도 간격: 72° (±18°), 넷이면 한 번은 144° (±25°)
  const ang = peaks.map((i) => Math.atan2(R[i][1] - c[1], R[i][0] - c[0]));
  const sorted = [...ang].sort((a, b) => a - b);
  const gaps = sorted.map((a, j) => deg((j + 1 < sorted.length ? sorted[j + 1] : sorted[0] + 2 * Math.PI) - a));
  const near = (g: number, t: number, tol: number) => Math.abs(g - t) <= tol;
  if (peaks.length === 5 ? !gaps.every((g) => near(g, 72, 18)) : !(gaps.filter((g) => near(g, 72, 18)).length === 3 && gaps.some((g) => near(g, 144, 25)))) return null;
  // 길 순서로 끝이 도는 각: 144°면 한 번에 하나 건너 그린 오각별
  const steps = ang.slice(1).map((a, j) => {
    let d = deg(a - ang[j]);
    d = ((d % 360) + 360) % 360;
    return Math.min(d, 360 - d);
  });
  const skip = steps.length > 0 && steps.every((d) => near(d, 144, 30));
  // 바깥 반지름·돌림: 끝 방향들의 원형 평균 (5배 해서 72°가 한 바퀴)
  let sx = 0;
  let sy = 0;
  for (const a of ang) {
    sx += Math.cos((a + Math.PI / 2) * 5);
    sy += Math.sin((a + Math.PI / 2) * 5);
  }
  const rot = snapRot(deg(Math.atan2(sy, sx) / 5), 72, 10);
  const Ro = mOuter;
  const tips = Array.from({ length: 5 }, (_, i): Pt => {
    const a = ((rot - 90 + 72 * i) * Math.PI) / 180;
    return [c[0] + Math.cos(a) * Ro, c[1] + Math.sin(a) * Ro];
  });
  const g = regularGuess("star", tips, c, 5);
  if (!skip) return g;
  // 한 번에 그린 오각별: 끝을 하나 건너 이은 줄과 가까워야
  const lines: Pt[] = [0, 2, 4, 1, 3, 0].map((i) => tips[i]);
  const f = fitStats(stroke, [lines], D);
  if (f.fwdMax > 0.12 || f.fwdMean > 0.045 || f.backMax > 0.15) return null;
  return { ...g, checked: true };
}

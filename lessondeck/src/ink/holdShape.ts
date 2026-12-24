import { snapLineEnd } from "./beautify";
import { clearlyCurved, fitArc, recognizeCurve, smoothCurve } from "./curveFit";
import { fairCurve } from "./curveFair";
import { recognizeShape } from "./shapeRecognize";
import { curveSpec, guessToSpec, lineEnds, lineSpec, nearlyStraight, shapeFits } from "./shapes";
import type { ShapeSpec } from "./types";

// 멈춤·자동 도형 보정이 이 획을 무엇으로 바꿀지 (v0.51, SPEC 6장 "도형 보정"): 도형 → 곡선 → (멈춤만) 곧은 선 → 그대로.
// 알아본 모양이 쓴 획과 서로 가까울 때만 (shapeFits). 0.50까지는 도형·곡선이 아니면 무조건 곧은 선이라,
// 흘려 쓰다 0.5초 멈추면 글자가 직선·네모·화살표로 바뀌었다

type P = [number, number];

export type HoldGuess = { type: "shape"; spec: ShapeSpec } | { type: "curve"; spec: ShapeSpec; straight: boolean } | { type: "line" } | null;

/** px: 페이지 px 점, lineW: 펜 굵기 px. line: 곧은 획이면 곧은 선으로 (멈춤 도형 보정) */
export function guessHoldShape(px: P[], page: { width: number; height: number }, lineW: number, line: boolean): HoldGuess {
  const g = recognizeShape(px);
  if (g) {
    let spec = guessToSpec(g, page);
    // 곧은 화살표는 직선 보정처럼 가로·세로·45° 근처면 딱 맞춘다 (v0.62, 붙는 각도는 길이에 따라)
    if (spec.kind === "arrow" && !spec.curve) {
      const [a, b] = lineEnds(spec, page);
      const e = snapLineEnd(a[0], a[1], b[0], b[1], page.width);
      spec = lineSpec("arrow", a, [e.x, e.y], page);
    }
    // 한 번에 그린 오각별·화살표는 알아볼 때 이미 확인했다 (v0.62: 별 테두리와는 안쪽 줄이, 표준 촉과는 크게 그린 촉이 멀다)
    if (g.checked || shapeFits(px, spec, page, lineW)) return { type: "shape", spec };
  } else {
    const c = recognizeCurve(px);
    if (c && (!c.straight || c.kind === "arrow")) {
      const spec = curveSpec(c.kind, c.a, c.b, c.c1, c.c2, page);
      // 휜 화살표는 줄기만 곡선에 가까운지 본다 (v0.62): 촉은 알아볼 때 날개 양쪽·뒤쪽으로 확인했고, 그린 촉이 표준 촉보다
      // 크거나 넓으면 획 전체로는 멀다고 걸렀다
      const fits = c.kind === "arrow" && c.stem ? shapeFits(c.stem, { ...spec, kind: "line" }, page, lineW, true) : shapeFits(px, spec, page, lineW, true);
      if (fits) return { type: "curve", spec, straight: c.straight };
    }
  }
  if (line && nearlyStraight(px)) return { type: "line" };
  return null;
}

/** 멈춘 획을 바꿀 것 (v0.65): 도형·곡선 하나·곧은 선, 또는 쓴 모양 그대로 매끈하게 다듬은 곡선(페이지 px 점) */
export type HoldResult = Exclude<HoldGuess, null> | { type: "smooth"; pts: P[] } | null;

/**
 * 멈춤 도형 보정 (v0.65, SPEC 6장 "도형 보정 — 작은 것도·0.75초"): 알아본 도형·곡선 하나 → 원호 → 다듬은 곡선(v0.71 출렁임마다 베지어)이 줄에서 뚜렷이 벗어나면 그 곡선 →
 * 거의 곧으면 곧은 선(small: 작은 획은 줄 길이의 14%·smallDevPx 안) → 다듬을 수 있는 곡선 → 그대로.
 * 0.64까지는 작은 획(화면 28px 미만)은 곧은 선만, 다듬은 곡선은 없었다.
 * opts.wave: 고르게 출렁인 곡선을 사인 물결로 (v0.71, 기본 켬 — 뗄 때마다 하는 자동 도형은 끈다: 흘려 쓴 m·w가 물결이 되지 않게)
 */
export function holdResult(px: P[], page: { width: number; height: number }, lineW: number, small: boolean, smallDevPx = 2, opts: { wave?: boolean } = {}): HoldResult {
  const g = guessHoldShape(px, page, lineW, false);
  if (g) return g;
  // 원호 (v0.67.2): C · ( 처럼 한쪽으로 고르게 돈 곡선은 원·세워진 타원의 일부로 반듯하게
  const arc = fitArc(px);
  if (arc) return { type: "smooth", pts: arc };
  // 곡선 다듬기 (v0.71): 쓴 대략의 모양대로 출렁임마다 베지어 하나로 반듯하게. 못 하면(작고 촘촘한 물결 등) 0.65처럼 떨림만 걷어 낸 곡선
  const fair = fairCurve(px, undefined, opts);
  const smoothed = fair?.pts ?? smoothCurve(px);
  // 고른 물결은 납작해도(마루 높이가 길이의 6% 안) 곧은 선이 아니다 — 출렁임마다 25° 넘게 돌았고 간격·높이가 고르다
  if (smoothed && (fair?.kind === "wave" || clearlyCurved(smoothed))) return { type: "smooth", pts: smoothed };
  if (small ? nearlyStraight(px, (len) => Math.max(smallDevPx, len * 0.14)) : nearlyStraight(px)) return { type: "line" };
  return smoothed ? { type: "smooth", pts: smoothed } : null;
}

// ── 뗄 때마다 하는 보정이 글씨를 바꾸지 않게 (v0.78, SPEC 6장 "도형 보정 — 하는 때") ──
// 멈추지 않고 뗄 때마다 하므로, 흘려 쓴 ㄹ이 다듬은 곡선으로, 깃 달린 ㅣ가 휜 선으로, ㅏ가 화살표로 바뀌었다.

/** 글씨만 한 획 (화면 px): 이보다 작으면 한쪽으로 뚜렷이 휜 것(괄호·C)·닫힌 도형만 바꾼다 */
const WRITE_PX = 60;
/** 쓰는 중으로 볼 최근 획 수, 그 가운데 크기의 이만큼(배) 안이면 이번 획도 글씨 */
const WRITE_MIN_STROKES = 3;
const WRITE_OF_INK = 2;
/** 한쪽으로 휜 획: 가장 많이 나간 곳이 두 끝 사이의 이만큼(배) 넘게 (깃 달린 ㅣ는 0.15 안쪽) */
const ARC_MIN = 0.18;

/** 최근에 쓴 글씨 획들(화면 px 크기)과 견주어 이번 획(긴 변)도 글씨인지 */
export function writingSize(longSide: number, recent: number[]): boolean {
  if (recent.length < WRITE_MIN_STROKES) return false;
  const s = recent.slice().sort((a, b) => a - b);
  const mid = s[s.length >> 1];
  return mid <= WRITE_PX && longSide <= mid * WRITE_OF_INK;
}

/** 두 끝을 잇는 줄의 한쪽으로만 뚜렷이 휜 획인지 (괄호·C) */
function oneBend(px: P[]): boolean {
  const [ax, ay] = px[0];
  const [bx, by] = px[px.length - 1];
  const l = Math.hypot(bx - ax, by - ay);
  if (l < 1) return false;
  let lo = 0;
  let hi = 0;
  for (const [x, y] of px) {
    const d = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / l;
    lo = Math.min(lo, d);
    hi = Math.max(hi, d);
  }
  const out = Math.max(hi, -lo);
  return out >= ARC_MIN * l && Math.min(hi, -lo) <= 0.15 * out;
}

/** 뗄 때마다: 글씨만 한 획은 괄호·C처럼 한쪽으로 휜 것과 닫힌 도형만 바꾼다 (그 밖은 null — 쓴 그대로) */
export function liftResult(px: P[], result: HoldResult): HoldResult {
  if (!result) return null;
  const xs = px.map((q) => q[0]);
  const ys = px.map((q) => q[1]);
  if (Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) >= WRITE_PX) return result;
  if (result.type === "shape") return result.spec.kind === "arrow" || result.spec.kind === "line" ? null : result;
  return result.type === "line" || oneBend(px) ? result : null;
}

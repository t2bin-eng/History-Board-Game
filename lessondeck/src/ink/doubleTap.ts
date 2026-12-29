// 펜 두 번 톡 → 펜 원형 메뉴 (v0.67, SPEC 6장 "펜 원형 메뉴 — 여는 법") 판단.
// v0.70.1: 콜론(:)·세미콜론(;)을 찍는 두 톡이 메뉴를 부르고 첫 점을 지웠다 → 같은 자리를 좁히고(8px),
// 위아래로 찍은 점과 쓰는 중(그은 획을 뗀 직후)의 톡은 두 번 톡으로 보지 않는다.
// v0.71.1: 확대해서 좁은 칸에 작게 쓰면 콜론 두 점이 5~6px로 붙어 고정 8px 안에 들어왔다 →
// "같은 자리"를 고정 px가 아니라 지금 쓰는 글씨 크기(최근 획의 화면 크기)와 화면에 보이는 점 크기로 정한다.
// v0.77: 확대하지 않은 화면의 작은 글씨는 획 하나하나가 6px(약 1.2mm)도 안 돼 ㅐ·ㅔ·ㅓ의 획 둘이 "톡 둘"로 보였다 →
// 톡은 3.5px(약 0.7mm) 안에서만 — 그보다 길면 짧아도 그은 획이라 "쓰는 중"으로 센다.
// 좌표는 화면 px(clientX·Y)라 확대해도 손으로 찍는 거리 그대로.

/** 한 번 누름: 이 시간(ms) 안에 이만큼(화면 px) 안에서 뗀다 */
export const TAP_MS = 300;
export const TAP_PX = 3.5;
/** 두 번째 톡은 첫 톡을 뗀 뒤 이 시간 안에 */
export const DOUBLE_TAP_MS = 380;
/** 같은 자리로 보는 거리의 한도 (화면 px) — 아주 작게 써도 이만큼은 떨려도 되고(약 0.7mm), 크게 써도 이보다 멀면 다른 자리(약 1.5mm) */
export const SAME_SPOT_MIN_PX = 3.5;
export const SAME_SPOT_MAX_PX = 8;
/** 최근에 쓴 글씨가 없을 때 같은 자리 (화면 px) */
export const SAME_SPOT_DEFAULT_PX = 6;
/** 글씨 크기(최근 획 긴 쪽의 가운데 값, 화면 px)의 이만큼 안이 같은 자리 — 콜론 두 점 사이는 획 크기의 절반을 넘는다 */
export const SAME_SPOT_OF_INK = 0.3;
/** 두 번째 톡이 첫 톡보다 이만큼 넘게 위나 아래(옆으로보다 더)면 위아래로 찍은 점 (: ; — 아래 점부터 찍어도) */
export const STACKED_DY = 4;
/** 그은 획을 뗀 뒤 이 시간 안의 톡은 쓰는 중 (낱말 끝의 콜론 등, v0.71.1 0.7 → 1초: 확대해 작게 쓰면 천천히 쓴다) */
export const WRITING_GAP_MS = 1000;
/** 글씨 크기로 볼 최근 획: 이만큼(개), 이 시간(ms) 안 */
export const INK_SIZE_KEEP = 8;
export const INK_SIZE_MS = 60_000;

export interface FirstTap {
  x: number;
  y: number;
  /** 첫 톡을 뗀 때 (performance.now) */
  t: number;
}

export type DoubleTapVerdict = "menu" | "late" | "far" | "stacked";

/**
 * 같은 자리로 보는 거리 (화면 px).
 * inkPx: 지금 쓰는 글씨 크기 — 최근 획(톡 아닌 것)의 화면 크기(긴 쪽) 가운데 값, 없으면 null.
 * dotPx: 지금 펜 점의 화면 지름(굵기 × 확대) — 두 번째 톡이 첫 점 안에 찍히면 크게 써도 같은 자리.
 * 확대해 좁은 칸에 작게 쓰면 콜론 두 점도 붙으니 그만큼 좁히고, 굵은 펜을 크게 확대하면 점 안은 같은 자리.
 */
export function sameSpotRadius(inkPx: number | null, dotPx: number): number {
  const fromInk = inkPx === null ? SAME_SPOT_DEFAULT_PX : SAME_SPOT_OF_INK * inkPx;
  return Math.min(SAME_SPOT_MAX_PX, Math.max(SAME_SPOT_MIN_PX, fromInk, dotPx / 2));
}

/** 최근 획 크기들(화면 px)의 가운데 값. 없으면 null */
export function inkSize(sizes: number[]): number | null {
  if (!sizes.length) return null;
  const s = sizes.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** 작은 글씨를 쓰는 중인지 (v0.79): 최근 글씨 획이 둘 이상이고 그 가운데 크기가 작은 획 기준(화면 px, 기본 28) 안 */
export function writingSmall(recent: number[], smallPx: number): boolean {
  const size = inkSize(recent);
  return recent.length >= 2 && size !== null && size <= smallPx;
}

/** 두 번째 톡(누른 자리 x·y, 누른 때 startT)이 첫 톡과 함께 펜 메뉴를 부르는가. 아니면 까닭. radius는 sameSpotRadius */
export function doubleTapVerdict(first: FirstTap, x: number, y: number, startT: number, radius = SAME_SPOT_DEFAULT_PX): DoubleTapVerdict {
  if (startT - first.t > DOUBLE_TAP_MS) return "late";
  const dx = x - first.x;
  const dy = y - first.y;
  if (Math.abs(dy) > STACKED_DY && Math.abs(dy) >= Math.abs(dx)) return "stacked";
  if (Math.hypot(dx, dy) > radius) return "far";
  return "menu";
}

/** 이 톡이 쓰는 중에 찍은 점인가: 그은 획(톡 아닌 것)을 뗀 때 lastInkEnd에서 WRITING_GAP_MS 안에 눌렀다 */
export function tapWhileWriting(lastInkEnd: number | null, startT: number): boolean {
  return lastInkEnd !== null && startT - lastInkEnd >= 0 && startT - lastInkEnd <= WRITING_GAP_MS;
}

export const VERDICT_LABEL: Record<Exclude<DoubleTapVerdict, "menu">, string> = {
  late: "늦게 누름",
  far: "다른 자리",
  stacked: "위아래로 찍은 점(: ;)",
};

// 펜 두 번 톡 → 펜 원형 메뉴 (v0.67, SPEC 6장 "펜 원형 메뉴 — 여는 법") 판단.
// v0.70.1: 콜론(:)·세미콜론(;)을 찍는 두 톡이 메뉴를 부르고 첫 점을 지웠다 → 같은 자리를 좁히고(8px),
// 위아래로 찍은 점과 쓰는 중(그은 획을 뗀 직후)의 톡은 두 번 톡으로 보지 않는다.
// 좌표는 화면 px(clientX·Y)라 확대해도 손으로 찍는 거리 그대로.

/** 한 번 누름: 이 시간(ms) 안에 이만큼(화면 px) 안에서 뗀다 */
export const TAP_MS = 300;
export const TAP_PX = 6;
/** 두 번째 톡은 첫 톡을 뗀 뒤 이 시간 안에 */
export const DOUBLE_TAP_MS = 380;
/** 두 번째 톡이 첫 톡에서 이만큼(화면 px, 약 1.5mm) 안 — 0.70까지 18px라 콜론 두 점이 들어왔다 */
export const DOUBLE_TAP_PX = 8;
/** 두 번째 톡이 첫 톡보다 이만큼 넘게 아래(옆으로보다 더 아래)면 위아래로 찍은 점 (: ;) */
export const STACKED_DY = 4;
/** 그은 획을 뗀 뒤 이 시간 안의 톡은 쓰는 중 (낱말 끝의 콜론 등) */
export const WRITING_GAP_MS = 700;

export interface FirstTap {
  x: number;
  y: number;
  /** 첫 톡을 뗀 때 (performance.now) */
  t: number;
}

export type DoubleTapVerdict = "menu" | "late" | "far" | "stacked";

/** 두 번째 톡(누른 자리 x·y, 누른 때 startT)이 첫 톡과 함께 펜 메뉴를 부르는가. 아니면 까닭 */
export function doubleTapVerdict(first: FirstTap, x: number, y: number, startT: number): DoubleTapVerdict {
  if (startT - first.t > DOUBLE_TAP_MS) return "late";
  const dx = x - first.x;
  const dy = y - first.y;
  if (dy > STACKED_DY && dy >= Math.abs(dx)) return "stacked";
  if (Math.hypot(dx, dy) > DOUBLE_TAP_PX) return "far";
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

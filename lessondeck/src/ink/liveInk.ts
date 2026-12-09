import type { PageSize } from "./geometry";
import { unitsToPx } from "./geometry";
import { trimHooks, trimSlips, type TrimLevel } from "./smoothing";
import type { InkPoint, Stroke } from "./types";

// 쓰는 동안 그리는 것과 뗀 뒤 남는 것 (v0.61, SPEC 6장 "깜빡임 없는 필기")
// 삼성노트처럼: 쓰는 동안 이미 그린 잉크가 지워졌다 다시 그려지지 않고(끝이 늘었다 줄지 않고), 펜을 떼도 모양이 그대로.
// - 예측 좌표(getPredictedEvents)는 그리지 않는다: 펜 앞을 미리 그렸다가 틀리면 줄어들어, 쓰는 동안 사라졌다 나타나는
//   잉크의 80%가 여기서 나왔다 (필기 측정 liveStability.test)
// - 쓰는 동안에도 "끝난 획"으로 그린다(perfect-freehand last: true): 끝이 펜 자리까지 오고 둥근 끝도 그대로라, 뗄 때 끝이
//   펜 쪽으로 튀어나오거나 모양이 바뀌지 않는다

/** 쓰는 동안 획 끝에 덧붙여 그릴 점 (저장하지 않음): 떨림으로 거른 마지막 점만 — 획이 펜 끝과 떨어지지 않게 */
export function liveExtra(pending: InkPoint | null): InkPoint[] {
  return pending ? [pending] : [];
}

/** 쓰는 동안 그리는 모양 = 뗀 뒤 모양 (끝난 획으로) */
export const LIVE_LAST = true;

/** 펜을 뗀 뒤 남길 점: 댈 때·뗄 때 갈고리(v0.47.2)·미끄러짐 혹(v0.53)을 자른다. toScreen 배율은 화면 확대 */
export function settlePoints(stroke: Stroke, page: PageSize, zoom: number, trim: TrimLevel = 1): InkPoint[] {
  // 다듬기 끄기 (v0.73, 내 필기에 맞추기): 쓴 그대로
  if (trim === 0) return stroke.points;
  const scr = (q: InkPoint): [number, number] => [q[0] * page.width * zoom, q[1] * page.height * zoom];
  const strong = trim === 2;
  let points = stroke.points;
  if (!stroke.simulatePressure) points = trimHooks(points, scr, strong);
  return trimSlips(points, scr, unitsToPx(stroke.width, page) * zoom, strong);
}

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

// ── 흘려 쓴 글씨는 줄이지 않는다 (v0.78, SPEC 5장 같은 이름) ──
// 갈고리·미끄러짐 혹 자르기가 흘려 쓴 ㅣ의 비스듬한 시작, ㅎ·ㅊ의 윗삐침까지 잘라 모음 윗부분이 사라지고 자음이 작아졌다.

/**
 * 자를 길이의 위 한계 (보통 · 강하게): 화면 펜 굵기의 widths배(min~max px), 굵은 펜은 굵기의 thick배까지(굵기에 묻히는 만큼),
 * 그리고 획 긴 변의 share까지만
 */
const CUT_LIMIT = {
  1: { widths: 1.25, min: 1.5, max: 3, thick: 0.9, share: 0.15 },
  2: { widths: 2, min: 2.5, max: 4.5, thick: 1.25, share: 0.2 },
} as const;
/** 획 길이가 긴 변의 이만큼 넘으면 복잡한 획(흘려 쓴 ㅎ·ㄹ·ㅈ·ㅐ): 강하게여도 보통 한계까지만 자른다 */
const COMPLEX_RATIO = 1.8;
/** 잘라 낸 끝이 줄기 방향으로 이만큼(화면 px) 넘게 더 나가 있었으면 줄기를 그만큼 늘인다 */
const EXTEND_MIN_PX = 0.3;
/** 줄기 방향은 남긴 끝에서 이만큼(화면 px) 떨어진 점까지로 */
const EXTEND_REF_PX = 6;

/** 잘라 낸 점들(cut)이 줄기(kept의 끝 at에서 inward 쪽)를 바깥으로 늘인 방향으로 가장 멀리 나간 자리 — 없으면 null */
function reachBack(kept: InkPoint[], cut: InkPoint[], atEnd: boolean, scr: (q: InkPoint) => [number, number]): InkPoint | null {
  const n = kept.length;
  const e = atEnd ? n - 1 : 0;
  const end = kept[e];
  const [ex, ey] = scr(end);
  let f = -1;
  for (let k = 1; k < n && f < 0; k++) {
    const i = atEnd ? n - 1 - k : k;
    const [x, y] = scr(kept[i]);
    if (Math.hypot(x - ex, y - ey) >= EXTEND_REF_PX) f = i;
  }
  if (f < 0) return null;
  const [fx, fy] = scr(kept[f]);
  const l = Math.hypot(ex - fx, ey - fy);
  const ux = (ex - fx) / l;
  const uy = (ey - fy) / l;
  let far = 0;
  for (const q of cut) {
    const [x, y] = scr(q);
    far = Math.max(far, (x - ex) * ux + (y - ey) * uy);
  }
  if (far < EXTEND_MIN_PX) return null;
  // 줄기 벡터(페이지 좌표)를 화면 길이 비율로 늘인다
  const k = far / l;
  return [end[0] + (end[0] - kept[f][0]) * k, end[1] + (end[1] - kept[f][1]) * k, end[2]];
}

/**
 * 펜을 뗀 뒤 남길 점: 댈 때·뗄 때 갈고리(v0.47.2)·미끄러짐 혹(v0.53)을 자른다. zoom은 화면 확대.
 * v0.78: 굵기에 묻히는 짧은 것만 자르고(CUT_LIMIT), 옆으로 튄 것만 없애 획의 길이는 쓴 그대로 둔다
 * smallWriting (v0.79): 작은 글씨를 쓰는 중 (doubleTap의 writingSmall)
 */
export function settlePoints(stroke: Stroke, page: PageSize, zoom: number, trim: TrimLevel = 1, smallWriting = false): InkPoint[] {
  // 다듬기 끄기 (v0.73, 내 필기에 맞추기): 쓴 그대로
  if (trim === 0) return stroke.points;
  const scr = (q: InkPoint): [number, number] => [q[0] * page.width * zoom, q[1] * page.height * zoom];
  const strong = trim === 2;
  const all = stroke.points;
  const widthPx = unitsToPx(stroke.width, page) * zoom;
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  let len = 0;
  let px = NaN;
  let py = NaN;
  for (const q of all) {
    const [x, y] = scr(q);
    if (!Number.isNaN(px)) len += Math.hypot(x - px, y - py);
    px = x;
    py = y;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const long = Math.max(x1 - x0, y1 - y0);
  const lim = CUT_LIMIT[len > long * COMPLEX_RATIO ? 1 : trim];
  // 작은 글씨를 쓰는 중 (v0.79): 펜 끝의 둥근 자리에 묻히는 만큼(반지름, 강하게는 지름)만
  const cap = smallWriting ? widthPx * (strong ? 1 : 0.5) : Math.max(lim.min, Math.min(lim.max, widthPx * lim.widths), widthPx * lim.thick);
  const maxPx = Math.min(cap, long * lim.share);
  let points = all;
  if (!stroke.simulatePressure) points = trimHooks(points, scr, strong, maxPx);
  points = trimSlips(points, scr, widthPx, strong, maxPx);
  if (points === all) return all;
  const head = all.indexOf(points[0]);
  const tail = all.length - head - points.length;
  const first = head > 0 ? reachBack(points, all.slice(0, head), false, scr) : null;
  const last = tail > 0 ? reachBack(points, all.slice(all.length - tail), true, scr) : null;
  return first || last ? [...(first ? [first] : []), ...points, ...(last ? [last] : [])] : points;
}

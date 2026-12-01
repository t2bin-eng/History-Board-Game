import { guessHoldShape } from "./holdShape";
import { lineEnds, shapePathsPx } from "./shapes";
import type { ShapeSpec } from "./types";

// 두 획으로 그린 화살표 (v0.62, SPEC 6장 "도형 보정 — 두 획 화살표"): 줄기를 긋고 떼었다가 끝에 촉(V, 날개 하나씩)을 그으면,
// 바로 앞 획과 지금 획을 이어 한 번에 그은 화살표처럼 알아본다 — 줄기 + V 촉, 줄기·날개 하나 + 다른 날개, 촉 먼저 + 줄기.
// 바로 앞 획이 화살표이고 반대쪽 끝에 촉을 그으면 양쪽 화살표.

type P = [number, number];
interface Size {
  width: number;
  height: number;
}

/** 앞 획: 쓴 점(페이지 px) 또는 도형(선·화살표) */
export interface PairPrev {
  pts: P[];
  shape?: ShapeSpec;
}

const len = (pts: P[]) => {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return s;
};
const near = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** 두 획을 펜이 지나간 것처럼 촘촘히 이어 붙인다 (사이를 건너뛰면 다듬기가 줄기 끝을 촉 날개 쪽으로 끌어 촉 끝을 잘못 잡았다) */
const joined = (a: P[], b: P[]): P[] => {
  const p = a[a.length - 1];
  const q = b[0];
  const n = Math.floor(near(p, q) / 3);
  const mid: P[] = Array.from({ length: n }, (_, k): P => [p[0] + ((q[0] - p[0]) * (k + 1)) / (n + 1), p[1] + ((q[1] - p[1]) * (k + 1)) / (n + 1)]);
  return [...a, ...mid, ...b];
};
const minTo = (p: P, pts: P[]) => Math.min(...pts.map((q) => near(p, q)));

/** 앞 획의 점: 도형이면 선을 따라 고르게 */
function prevPoints(prev: PairPrev, page: Size): P[] {
  if (!prev.shape) return prev.pts;
  const path = shapePathsPx({ ...prev.shape, kind: "line" }, page, 0)[0] ?? [];
  const out: P[] = [];
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const n = Math.max(1, Math.ceil(near(a, b) / 4));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/**
 * 앞 획 prev와 지금 획 cur(페이지 px)가 함께 화살표면 그 도형 (아니면 null). lineW: 펜 굵기 px.
 * 짧은 쪽이 촉: 긴 쪽(줄기) 길이의 70% 안, 줄기 끝 가까이(줄기 길이의 25% 안)에 있어야.
 */
export function pairArrow(prev: PairPrev, cur: P[], page: Size, lineW: number): ShapeSpec | null {
  if (cur.length < 2) return null;
  const kind = prev.shape?.kind;
  if (kind && kind !== "line" && kind !== "arrow") return null;
  const a = prevPoints(prev, page);
  if (a.length < 2) return null;
  const la = len(a);
  const lc = len(cur);
  // 앞 획이 화살표: 지금 획이 꼬리 쪽 촉이면 양쪽 화살표
  if (kind === "arrow" && prev.shape) {
    const [tail, tip] = lineEnds(prev.shape, page);
    if (lc > 0.7 * la || minTo(tail, cur) > 0.25 * la || minTo(tail, cur) > minTo(tip, cur)) return null;
    // 꼬리 → 촉 방향을 거꾸로 이어 붙여(촉 → 꼬리 + 지금 획) 꼬리 쪽을 가리키는 화살표인지
    const g = guessHoldShape(joined(a.slice().reverse(), cur), page, lineW, false);
    if (!g || g.type === "line" || g.spec.kind !== "arrow") return null;
    const [, newTip] = lineEnds(g.spec, page);
    if (near(newTip, tail) > 0.2 * la) return null;
    return { ...prev.shape, kind: "arrow2" };
  }
  // 줄기·촉 나누기: 짧은 쪽이 촉
  const [shaft, head] = la >= lc ? [a, cur] : [cur, a];
  const ls = Math.max(la, lc);
  if (Math.min(la, lc) > 0.7 * ls) return null;
  // 줄기의 촉 쪽 끝 (촉에 더 가까운 끝)
  const s0 = shaft[0];
  const s1 = shaft[shaft.length - 1];
  const toStart = minTo(s0, head);
  const toEnd = minTo(s1, head);
  if (Math.min(toStart, toEnd) > 0.25 * ls) return null;
  const stem = toEnd <= toStart ? shaft : shaft.slice().reverse();
  const end = stem[stem.length - 1];
  const g = guessHoldShape(joined(stem, head), page, lineW, false);
  if (!g || g.type === "line" || g.spec.kind !== "arrow") return null;
  // 알아본 촉 끝이 줄기 끝 가까이
  const [, tip] = lineEnds(g.spec, page);
  if (near(tip, end) > Math.max(0.2 * ls, 3 * lineW)) return null;
  return g.spec;
}

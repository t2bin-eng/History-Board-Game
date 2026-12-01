import { guessHoldShape } from "./holdShape";
import { isVHead } from "./shapeRecognize";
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
/**
 * 획의 크기: 가장 멀리 떨어진 두 점 사이 (v0.64). 촉은 꺾인 V·ㄴ자라 그은 길이가 크기의 거의 두 배다 —
 * 0.63까지는 그은 길이로 견줘(촉 ≤ 줄기의 70%) 줄기의 35~45%짜리 날개 둘인 큰 촉이 화살표가 되지 않았다
 */
const span = (pts: P[]) => {
  // 양 끝과 가장 먼 점으로 충분하다 (곧은 줄기·V·ㄴ자 촉)
  let m = 0;
  for (const e of [pts[0], pts[pts.length - 1]]) for (const p of pts) m = Math.max(m, near(e, p));
  return m;
};
/** 촉 조각은 줄기 크기의 이만큼 안 (V·ㄴ자 촉의 두 날개 끝 사이 — v0.64.2: 0.8 → 1, 넓게 벌린 V), 그은 길이는 줄기 길이의 이만큼 안 */
const HEAD_SPAN = 1;
const HEAD_LEN = 1.3;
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
 * 실제로 그은 점만으로 날개가 둘인지 (v0.63.1): 이어 붙인 사이 선(펜이 지나가지 않은 곳)과 촉 꼭짓점이 줄기 끝에서 조금 어긋난 것을
 * 날개로 보지 않게. stem은 줄기 획(촉 끝에서 꺾여 날개 하나를 더 그었으면 그것까지), heads는 촉 조각들
 */
function hasTwoWings(stem: P[], heads: P[][], tip: P): boolean {
  let k = 0;
  for (let i = 1; i < stem.length; i++) if (near(stem[0], stem[i]) > near(stem[0], stem[k])) k = i;
  const pts = [...stem.slice(k + 1), ...heads.flat()];
  if (pts.length < 2) return false;
  const reach = Math.max(...pts.map((p) => near(p, tip)));
  // 줄기 쪽 기준점: 촉 끝에서 촉 크기의 두 배 넘게 들어간 줄기 위 점 (휜 줄기는 끝 방향으로)
  let b = k;
  while (b > 0 && near(stem[b], stem[k]) < Math.max(2 * reach, 10)) b--;
  return isVHead(pts, tip, stem[b], reach, 0.5);
}

/** 여러 획을 펜이 지나간 것처럼 차례로 이어 붙인다 */
const joinAll = (parts: P[][]): P[] => parts.slice(1).reduce((acc, p) => joined(acc, p), parts[0]);

/**
 * 앞 획(들) prev와 지금 획 cur(페이지 px)가 함께 화살표면 그 도형 (아니면 null). lineW: 펜 굵기 px.
 * prev는 하나 또는 둘(오래된 것부터, v0.63.1 세 획: 줄기 + 날개 + 날개). 가장 큰 획이 줄기, 나머지는 촉 조각 —
 * 조각마다 크기가 줄기 크기의 80% 안(그은 길이는 130% 안, v0.64), 줄기 끝 가까이(줄기 길이의 25% 안)에 있어야.
 */
export function pairArrow(prevIn: PairPrev | PairPrev[], cur: P[], page: Size, lineW: number, why?: (reason: string) => void): ShapeSpec | null {
  const prevs = Array.isArray(prevIn) ? prevIn : [prevIn];
  const no = (reason: string) => {
    why?.(reason);
    return null;
  };
  if (cur.length < 2 || !prevs.length || prevs.length > 2) return no("획이 모자람");
  for (const p of prevs) {
    const k = p.shape?.kind;
    if (k && k !== "line" && k !== "arrow") return no("앞 획이 도형");
  }
  // 앞 획(맨 앞)이 화살표: 나머지가 꼬리 쪽 촉이면 양쪽 화살표
  const first = prevs[0];
  if (first.shape?.kind === "arrow") {
    const a = prevPoints(first, page);
    const la = len(a);
    const head = [...prevs.slice(1).map((p) => prevPoints(p, page)), cur];
    if (head.some((h) => h.length < 2)) return no("획이 모자람");
    const [tail, tip] = lineEnds(first.shape, page);
    const sa = span(a);
    for (const h of head) if (span(h) > HEAD_SPAN * sa || len(h) > HEAD_LEN * la || minTo(tail, h) > 0.25 * la || minTo(tail, h) > minTo(tip, h)) return no("꼬리 쪽 촉이 아님");
    // 꼬리 → 촉 방향을 거꾸로 이어 붙여(촉 → 꼬리 + 촉 조각) 꼬리 쪽을 가리키는 화살표인지
    const g = guessHoldShape(joinAll([a.slice().reverse(), ...head]), page, lineW, false);
    if (!g || g.type === "line" || g.spec.kind !== "arrow") return no("꼬리 쪽 촉 모양이 아님");
    const [, newTip] = lineEnds(g.spec, page);
    if (near(newTip, tail) > 0.2 * la) return no("꼬리 쪽 촉 끝이 어긋남");
    if (!hasTwoWings(a.slice().reverse(), head, tail)) return no("꼬리 쪽 날개가 둘이 아님");
    return { ...first.shape, kind: "arrow2" };
  }
  if (prevs.some((p) => p.shape?.kind === "arrow")) return no("앞앞 획이 화살표");
  // 줄기·촉 나누기: 가장 큰 획(두 점 사이가 가장 먼)이 줄기, 나머지(그린 차례대로)가 촉 조각 — 그은 길이로 고르면 큰 ㄴ자 촉이 줄기보다 길 때가 있다
  const strokes = [...prevs.map((p) => prevPoints(p, page)), cur];
  if (strokes.some((x) => x.length < 2)) return no("획이 모자람");
  const spans = strokes.map(span);
  const si = spans.indexOf(Math.max(...spans));
  const shaft = strokes[si];
  const ls = len(shaft);
  const heads = strokes.filter((_, i) => i !== si);
  if (heads.some((h) => span(h) > HEAD_SPAN * spans[si] || len(h) > HEAD_LEN * ls)) return no("촉이 줄기보다 큼");
  // 양쪽 화살표를 세 획으로 (v0.64.2, ↕): 줄기 + 한쪽 끝 촉 + 다른 쪽 끝 촉 — 한쪽을 화살표로 만든 뒤 다른 쪽 촉을 꼬리 쪽 촉으로
  if (heads.length === 2) {
    const e0 = shaft[0];
    const e1 = shaft[shaft.length - 1];
    const [h0, h1] = minTo(e0, heads[0]) + minTo(e1, heads[1]) <= minTo(e1, heads[0]) + minTo(e0, heads[1]) ? [heads[0], heads[1]] : [heads[1], heads[0]];
    if (minTo(e0, h0) <= 0.25 * ls && minTo(e1, h1) <= 0.25 * ls && minTo(e1, h0) > 0.5 * ls && minTo(e0, h1) > 0.5 * ls) {
      const one = pairArrow([{ pts: shaft }], h1, page, lineW);
      const both = one && pairArrow([{ pts: [], shape: one }], h0, page, lineW);
      return both ?? no("양쪽 끝 촉으로 보이지 않음");
    }
  }
  // 줄기의 촉 쪽 끝 (촉 조각들에 더 가까운 끝), 조각마다 그 끝 가까이. 줄기에 날개 하나를 이어 그었으면(줄기·날개 + 날개) 촉 끝은 획 끝이 아니라
  // 시작점에서 가장 먼 점(꺾인 곳) — v0.64: 0.63까지는 획 끝(날개 끝)에서만 재어, 날개가 줄기의 25% 넘게 길면 다른 날개가 멀다고 걸렀다
  const farthest = (from: P) => {
    let k = 0;
    for (let i = 1; i < shaft.length; i++) if (near(from, shaft[i]) > near(from, shaft[k])) k = i;
    return shaft[k];
  };
  const s0 = shaft[0];
  const s1 = shaft[shaft.length - 1];
  const reach = (end: P) => Math.max(...heads.map((h) => minTo(end, h)));
  const toStart = Math.min(reach(s0), reach(farthest(s1)));
  const toEnd = Math.min(reach(s1), reach(farthest(s0)));
  if (Math.min(toStart, toEnd) > 0.25 * ls) return no("촉이 줄기 끝에서 멂");
  const stem = toEnd <= toStart ? shaft : shaft.slice().reverse();
  // 알아본 촉 끝이 줄기의 촉 끝(줄기 획에서 시작점에서 가장 먼 점 — 날개 하나를 이어 그었으면 그 꺾인 곳) 가까이, 실제로 그은 날개가 둘
  let k = 0;
  for (let i = 1; i < stem.length; i++) if (near(stem[0], stem[i]) > near(stem[0], stem[k])) k = i;
  // 날개 하나짜리 조각은 촉 끝 쪽에서 시작하게 (v0.64): 날개 끝에서 촉 끝으로 그은 날개 둘을 그대로 이으면 촉 끝에서 끝나
  // 한 번에 그은 화살표처럼 보이지 않았다 — 돌려 이으면 줄기 → 날개 → (되짚어) 날개. 촉 끝을 가운데로 지나는 V 조각은 그대로
  const tipPt = stem[k];
  const wingIn = (h: P[]) => near(h[h.length - 1], tipPt) <= 0.3 * span(h) && near(h[0], tipPt) >= 0.7 * span(h);
  const parts = heads.map((h) => (wingIn(h) ? h.slice().reverse() : h));
  const g = guessHoldShape(joinAll([stem, ...parts]), page, lineW, false);
  if (!g || g.type === "line" || g.spec.kind !== "arrow") return no("이어 보니 화살표 모양이 아님");
  const [, tip] = lineEnds(g.spec, page);
  if (near(tip, stem[k]) > Math.max(0.2 * ls, 3 * lineW)) return no("촉 끝이 줄기 끝과 어긋남");
  if (!hasTwoWings(stem, heads, stem[k])) return no("날개가 둘이 아님");
  return g.spec;
}

import type { InkPoint } from "./types";

// 굵기가 갑자기 바뀌지 않게 · 획 머리·꼬리에 점이 찍히지 않게 (v0.61.1, SPEC 6장 "고른 굵기 변화")
// - 필압을 점 번호가 아니라 획 길이 위에서 고르게 한다: 펜을 대는 순간 꾹 눌렸다 풀리는 필압(몇 표본)이 굵기의 몇 분의 1
//   길이 안에서 굵었다 가늘었다 하면 머리에 둥근 점 + 잘록한 목이 생겼다. 끝 점도 다듬는다(한쪽 이웃만으로).
// - 반지름보다 짧게 되꺾인 끝 꼬리는 뗀다: 앞 글자에서 펜을 옮겨 오며 닿아 조금 갔다 되돌아온 꼬리는 줄기와 겹쳐
//   모양으로는 안 보이고 둥근 끝 옆 혹으로만 보였다.
// - 둥근 끝 안에 숨은 끝 점은 뗀다: 펜이 닿거나 떨어질 때 굵기보다 작게 꺾인 점은 칠해지는 넓이를 바꾸지 않으면서
//   perfect-freehand가 둥근 끝의 방향을 그 짧은 꺾임으로 잡게 해 끝에 홈·혹을 만들었다.

/** 필압 다듬기 폭: 가우스 σ = 펜 굵기(지름, px)의 이만큼, 가는 펜도 이만큼(px)은 */
export const PRESSURE_SIGMA = 1;
export const PRESSURE_SIGMA_MIN_PX = 2;
/** 둥근 끝 안에 든 것으로 볼 여유: 펜 굵기(지름)의 이만큼까지 바깥으로 나와도 (보이는 모양이 이만큼 안에서만 바뀜) */
export const TUCK_TOL = 0.12;

/**
 * 필압을 획 길이 위에서 가우스로 고르게 한다 (자리는 그대로, 새 배열). 무게는 점이 맡은 길이(앞뒤 반씩) —
 * 펜이 거의 멈춘 채 몰린 점들(댈 때 꾹 누름)은 그 짧은 길이만큼만 센다. sigma: px
 */
export function smoothPressureAlong(pts: InkPoint[], sigma: number): InkPoint[] {
  const n = pts.length;
  if (n < 2 || !(sigma > 0)) return pts;
  const s = new Float64Array(n);
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  const ds = new Float64Array(n);
  // 길이가 없는 점도 아주 조금은 센다 (모두 한 자리면 그냥 평균)
  for (let i = 0; i < n; i++) ds[i] = ((i < n - 1 ? s[i + 1] : s[i]) - (i > 0 ? s[i - 1] : s[i])) / 2 + 1e-4;
  const reach = 2.5 * sigma;
  const inv = 1 / (2 * sigma * sigma);
  const out: InkPoint[] = new Array(n);
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < n; i++) {
    while (s[i] - s[lo] > reach) lo++;
    if (hi < i) hi = i;
    while (hi < n - 1 && s[hi + 1] - s[i] <= reach) hi++;
    let sum = 0;
    let sw = 0;
    for (let j = lo; j <= hi; j++) {
      const d = s[j] - s[i];
      const w = Math.exp(-d * d * inv) * ds[j];
      sum += w * pts[j][2];
      sw += w;
    }
    out[i] = [pts[i][0], pts[i][1], sw > 0 ? sum / sw : pts[i][2]];
  }
  return out;
}

/** 되꺾인 꼬리: 펜 굵기(지름)의 이만큼보다 짧고, 줄기와 이만큼(도) 넘게 꺾임 */
export const FOLD_LEN = 0.5;
export const FOLD_DEG = 100;

/**
 * 끝에서 되꺾인 짧은 꼬리를 뗀다 (새 배열, 바뀌지 않으면 같은 배열). size: 펜 굵기(지름, px).
 * 펜이 닿는(떨어지는) 순간 날아오던(날아갈) 쪽으로 반지름보다 짧게 갔다가 줄기로 되돌아온 꼬리는 줄기와 겹쳐 모양으로는
 * 보이지 않고, 둥근 끝 옆으로 삐져나온 점(혹)으로만 보였다. 반지름보다 길거나 덜 꺾인 끝(1의 깃·ㄱ 끝·삐침)은 그대로.
 * 남는 획이 굵기의 2배보다 짧으면(점·짧은 획) 그대로.
 */
export function trimFoldBacks(pts: InkPoint[], size: number): InkPoint[] {
  const n = pts.length;
  if (n < 4 || !(size > 0)) return pts;
  const maxLen = FOLD_LEN * size;
  const cosFold = Math.cos((FOLD_DEG * Math.PI) / 180);
  const dist = (i: number, j: number) => Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
  /** 끝(at(0))에서 안쪽으로 가며 가장 크게 되꺾인 점 (없으면 0) */
  const apex = (at: (m: number) => number): number => {
    let len = 0;
    let best = 0;
    let bestCos = cosFold;
    for (let m = 1; m < n - 1; m++) {
      len += dist(at(m), at(m - 1));
      if (len > maxLen) break;
      let f = -1;
      for (let q = m + 1; q < n; q++) {
        if (dist(at(q), at(m)) >= size) {
          f = q;
          break;
        }
      }
      if (f < 0) break;
      const [ex, ey] = pts[at(0)];
      const [ax, ay] = pts[at(m)];
      const [fx, fy] = pts[at(f)];
      const tl = Math.hypot(ax - ex, ay - ey);
      if (tl < 1e-6) continue;
      // 꼬리(끝 → 꺾인 점)와 줄기(꺾인 점 → 안쪽) 방향
      const c = ((ax - ex) * (fx - ax) + (ay - ey) * (fy - ay)) / (tl * Math.hypot(fx - ax, fy - ay));
      if (c < bestCos) {
        bestCos = c;
        best = m;
      }
    }
    return best;
  };
  const start = apex((m) => m);
  const end = n - 1 - apex((m) => n - 1 - m);
  if (start === 0 && end === n - 1) return pts;
  if (end - start < 2) return pts;
  let rest = 0;
  for (let i = start + 1; i <= end; i++) rest += dist(i, i - 1);
  return rest < 2 * size ? pts : pts.slice(start, end + 1);
}

/**
 * 둥근 끝 안에 숨은 처음·끝 점을 뗀다 (새 배열, 바뀌지 않으면 같은 배열). radius(필압) → 그 점에서의 반지름(px).
 * 처음 점들의 원이 모두 더 안쪽 한 점 k의 원 안에 들면(tol px까지 나와도) k부터 남긴다 — 원들의 합(칠해지는 넓이)은
 * 거의 그대로고, 획이 줄기 방향으로 시작한다. 끝도 같게. 점은 둘 넘게 남긴다.
 */
export function trimTuckedEnds(pts: InkPoint[], radius: (p: number) => number, tol: number): InkPoint[] {
  const n = pts.length;
  if (n < 4) return pts;
  const r = pts.map((q) => radius(q[2]));
  const inside = (i: number, k: number) => Math.hypot(pts[i][0] - pts[k][0], pts[i][1] - pts[k][1]) + r[i] <= r[k] + tol;
  // 시작: 가장 안쪽까지 (k의 원이 앞의 점을 모두 품는 가장 큰 k). 품는 원은 처음 점에서 반지름 두 배 안에서만 찾는다
  const far = (i: number, k: number) => Math.hypot(pts[i][0] - pts[k][0], pts[i][1] - pts[k][1]) > 2 * r[k] + tol;
  let start = 0;
  for (let k = 1; k < n - 2; k++) {
    if (far(0, k)) break;
    let all = true;
    for (let i = 0; i < k && all; i++) all = inside(i, k);
    if (all) start = k;
  }
  let end = n - 1;
  for (let k = n - 2; k > start + 1; k--) {
    if (far(n - 1, k)) break;
    let all = true;
    for (let i = n - 1; i > k && all; i--) all = inside(i, k);
    if (all) end = k;
  }
  return start === 0 && end === n - 1 ? pts : pts.slice(start, end + 1);
}

/** 머리 길이: 펜 굵기(지름)의 이만큼 — 이 안의 필압은 그 뒤 몸통의 가장 센 필압을 넘지 않게 (v0.71.4) */
export const HEAD_LEN = 3;
/** 이보다(펜 굵기의 배) 짧은 획은 점·짧은 획이라 그대로 */
export const HEAD_MIN_STROKE = 2;

/**
 * 획 머리의 필압을 몸통에 맞춘다 (v0.71.4, 새 배열, 바뀌지 않으면 같은 배열). size: 펜 굵기(지름, px).
 * 펜을 대는 순간 꾹 누르거나(필압이 확 올랐다 내려옴) 대고 잠깐 머물며 누르면 처음 굵기의 몇 배 길이까지 필압이 몸통보다 세서,
 * 길이 위에서 고르게 해도(smoothPressureAlong, σ = 굵기) 둥근 머리가 몸통보다 굵은 점으로 남았다 (확대해 쓰면 더 잘 보임).
 * 머리(처음 HEAD_LEN × 굵기, 짧은 획은 길이의 1/3) 필압을 바로 뒤 몸통(머리 길이의 2배)에서 가장 센 필압으로 누른다.
 * 몸통보다 약하게 닿은 머리(가늘게 시작)는 그대로.
 */
export function capHeadPressure(pts: InkPoint[], size: number): InkPoint[] {
  const n = pts.length;
  if (n < 3 || !(size > 0)) return pts;
  const s = new Float64Array(n);
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  const total = s[n - 1];
  if (total < HEAD_MIN_STROKE * size) return pts;
  const head = Math.min(HEAD_LEN * size, total / 3);
  let cap = 0;
  let body = 0;
  for (let i = 0; i < n; i++) {
    if (s[i] <= head) continue;
    if (s[i] > 3 * head) break;
    cap = Math.max(cap, pts[i][2]);
    body++;
  }
  if (!body) return pts;
  let out: InkPoint[] | null = null;
  for (let i = 0; i < n && s[i] <= head; i++) {
    if (pts[i][2] <= cap) continue;
    out ??= pts.slice();
    out[i] = [pts[i][0], pts[i][1], cap];
  }
  return out ?? pts;
}

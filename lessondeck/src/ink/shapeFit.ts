// 닫힌 손그림을 꼭짓점 k개 다각형으로 가장 잘 맞추기 · 후보 도형과 획의 거리 (v0.62, SPEC 6장 "도형 보정 — 더 많은 도형")
// - 꼭짓점 찾기: 고른 간격으로 다시 찍은 점들을 k개 토막의 닫힌 꺾은선으로 나눌 때 점들이 토막에서 벗어난 제곱합이 가장 작은 것
//   (동적 계획법, 모든 시작점). k를 하나 늘려 오차가 크게 줄어드는 곳이 꼭짓점 수다 — 원은 k를 늘려도 고르게 줄어(대략 1/k²)
//   그런 곳이 없어 다각형으로 잘못 보지 않는다. 둥근 모서리·휜 변·떨림에도 꼭짓점 자리가 흔들리지 않는다(모서리 찾기는 놓치거나 더 찾았다).
// - 후보 도형과 획 사이 거리: 획 → 도형(평균·가장 먼), 도형 → 획(평균·가장 먼), 크기(테두리 상자 대각선) 대비

export type Pt = [number, number];

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

export interface PolyFit {
  k: number;
  /** 꼭짓점 (길 순서) */
  V: Pt[];
  /** 점들이 토막에서 벗어난 거리의 제곱 평균의 제곱근 (px) */
  rms: number;
}

/**
 * 닫힌 길 R(고른 간격 점, 마지막 점은 첫 점과 이어짐)을 k = 2..kMax 토막 닫힌 꺾은선으로 가장 잘 맞춘 것들.
 * 꼭짓점은 R의 점 중에서 고른다.
 */
export function bestPolygons(R: Pt[], kMax: number): PolyFit[] {
  const N = R.length;
  // cost[a][len]: a에서 len칸 앞(a+len)까지 한 토막으로 볼 때 사이 점들의 제곱 거리 합
  const cost: Float64Array[] = [];
  for (let a = 0; a < N; a++) {
    const row = new Float64Array(N + 1);
    for (let len = 2; len <= N; len++) {
      const A = R[a];
      const B = R[(a + len) % N];
      let s = 0;
      for (let m = 1; m < len; m++) {
        const d = segDist(R[(a + m) % N], A, B);
        s += d * d;
      }
      row[len] = s;
    }
    cost.push(row);
  }
  const best: { c: number; idx: number[] }[] = Array.from({ length: kMax + 1 }, () => ({ c: Infinity, idx: [] }));
  // 시작점마다 동적 계획법: f[j][i] = 시작점에서 i칸 앞까지 j토막의 가장 작은 합
  const f: Float64Array[] = Array.from({ length: kMax + 1 }, () => new Float64Array(N + 1));
  const from: Int32Array[] = Array.from({ length: kMax + 1 }, () => new Int32Array(N + 1));
  for (let s = 0; s < N; s++) {
    for (let i = 0; i <= N; i++) f[1][i] = i >= 1 ? cost[s][i] : Infinity;
    for (let j = 2; j <= kMax; j++) {
      for (let i = 0; i <= N; i++) {
        let bv = Infinity;
        let bm = -1;
        for (let m = j - 1; m < i; m++) {
          const v = f[j - 1][m] + cost[(s + m) % N][i - m];
          if (v < bv) {
            bv = v;
            bm = m;
          }
        }
        f[j][i] = bv;
        from[j][i] = bm;
      }
    }
    for (let k = 2; k <= kMax; k++) {
      const c = f[k][N];
      if (c < best[k].c) {
        const idx: number[] = [];
        let i = N;
        for (let j = k; j >= 1; j--) {
          const m = j === 1 ? 0 : from[j][i];
          idx.push((s + m) % N);
          i = m;
        }
        best[k] = { c, idx: idx.reverse() };
      }
    }
  }
  const out: PolyFit[] = [];
  for (let k = 2; k <= kMax; k++) {
    const idx = [...best[k].idx].sort((a, b) => a - b);
    out.push({ k, V: idx.map((i) => R[i]), rms: Math.sqrt(best[k].c / N) });
  }
  return out;
}

export interface FitStats {
  /** 획 → 도형 평균·가장 먼 (크기 대비) */
  fwdMean: number;
  fwdMax: number;
  /** 도형 → 획 평균·가장 먼 (크기 대비) */
  backMean: number;
  backMax: number;
}

/** 획 점들(px)과 도형 선들(px) 사이 거리, size(px) 대비. density: 도형 선을 크기의 1/density 간격으로 찍어 획까지 잰다 */
export function fitStats(px: Pt[], paths: Pt[][], size: number, density = 120): FitStats {
  const toPaths = (p: Pt) => {
    let m = Infinity;
    for (const path of paths) for (let i = 1; i < path.length; i++) m = Math.min(m, segDist(p, path[i - 1], path[i]));
    return m;
  };
  const toStroke = (p: Pt) => {
    let m = Infinity;
    for (let i = 1; i < px.length; i++) m = Math.min(m, segDist(p, px[i - 1], px[i]));
    return px.length === 1 ? dist(p, px[0]) : m;
  };
  let fs = 0;
  let fm = 0;
  for (const p of px) {
    const d = toPaths(p);
    fs += d;
    fm = Math.max(fm, d);
  }
  // 도형 선을 고르게 (크기의 1/density 간격)
  const step = Math.max(0.5, size / density);
  let bs = 0;
  let bm = 0;
  let bn = 0;
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1];
      const b = path[i];
      const n = Math.max(1, Math.ceil(dist(a, b) / step));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) {
        const d = toStroke([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
        bs += d;
        bm = Math.max(bm, d);
        bn++;
      }
    }
  }
  const s = size || 1;
  return { fwdMean: fs / px.length / s, fwdMax: fm / s, backMean: bs / Math.max(1, bn) / s, backMax: bm / s };
}

/** 한 값으로: 두 방향 평균의 합 */
export const fitScore = (f: FitStats) => f.fwdMean + f.backMean;

import { toCubicPath } from "./pathCubic";
import type { Stroke } from "./types";

// 모양이 굳은 획 (v1.2, SPEC 5장 "픽셀 지우개로 깎인 획"): 남은 잉크의 고리들을 0~1 비율 좌표 [x0, y0, x1, y1, …]로 갖는다.
// 여기에는 그리기·옮기기·닿음처럼 늘 쓰는 것만 둔다 (다각형 빼기는 지울 때만 불러오는 pixelErase).

interface Size {
  width: number;
  height: number;
}

export type Rings = number[][];

export const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

export function hasRings(s: Stroke): s is Stroke & { rings: Rings } {
  return !!s.rings?.length;
}

/** 고리의 점마다 바꾼다 (0~1 좌표 → 0~1 좌표) */
export function mapRings(rings: Rings, fn: (x: number, y: number) => readonly [number, number]): Rings {
  return rings.map((r) => {
    const out = new Array<number>(r.length);
    for (let i = 0; i + 1 < r.length; i += 2) {
      const [x, y] = fn(r[i], r[i + 1]);
      out[i] = round5(x);
      out[i + 1] = round5(y);
    }
    return out;
  });
}

/** 고리들을 채울 SVG 경로 (페이지 px) */
export function ringsPath(rings: Rings, page: Size): string {
  const f = (n: number) => (Math.round(n * 100) / 100).toString();
  let d = "";
  for (const r of rings) {
    if (r.length < 6) continue;
    for (let i = 0; i + 1 < r.length; i += 2) d += `${i ? "L" : "M"}${f(r[i] * page.width)},${f(r[i + 1] * page.height)}`;
    d += "Z";
  }
  return d;
}

/** 점(0~1 좌표)이 잉크 안에 있는지 (구멍은 밖) */
export function inRings(rings: Rings, x: number, y: number): boolean {
  let inside = false;
  for (const r of rings) {
    const n = r.length;
    for (let i = 0, j = n - 2; i + 1 < n; j = i, i += 2) {
      const yi = r[i + 1];
      const yj = r[j + 1];
      if (yi > y !== yj > y && x < ((r[j] - r[i]) * (y - yi)) / (yj - yi) + r[i]) inside = !inside;
    }
  }
  return inside;
}

/** (x, y)(페이지 px)에서 잉크까지 거리. 안이면 0 */
export function ringsDistance(rings: Rings, x: number, y: number, page: Size): number {
  if (inRings(rings, x / page.width, y / page.height)) return 0;
  let best = Infinity;
  for (const r of rings) {
    const n = r.length;
    for (let i = 0, j = n - 2; i + 1 < n; j = i, i += 2) {
      const ax = r[j] * page.width;
      const ay = r[j + 1] * page.height;
      const dx = r[i] * page.width - ax;
      const dy = r[i + 1] * page.height - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
      best = Math.min(best, Math.hypot(ax + dx * t - x, ay + dy * t - y));
    }
  }
  return best;
}

/**
 * SVG 경로를 다각형들로 편다 (M·L·C·Z로 바꾼 뒤 곡선은 tol px 안에서 곧은 토막으로).
 * 필기 외곽선·도형·캘리그래피 획이 만드는 경로를 모두 읽는다
 */
export function flattenPath(d: string, tol: number): [number, number][][] {
  const out: [number, number][][] = [];
  let ring: [number, number][] = [];
  const push = (x: number, y: number) => {
    const last = ring[ring.length - 1];
    if (!last || last[0] !== x || last[1] !== y) ring.push([x, y]);
  };
  const flush = () => {
    if (ring.length >= 3) out.push(ring);
    ring = [];
  };
  for (const [, cmd, body] of toCubicPath(d).matchAll(/([MLCZ])([^MLCZ]*)/g)) {
    const a = (body.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    if (cmd === "Z") flush();
    else if (cmd === "M") {
      flush();
      push(a[0], a[1]);
    } else if (cmd === "L") for (let i = 0; i + 1 < a.length; i += 2) push(a[i], a[i + 1]);
    else
      for (let i = 0; i + 5 < a.length; i += 6) {
        const [x0, y0] = ring[ring.length - 1] ?? [a[i], a[i + 1]];
        const [x1, y1, x2, y2, x3, y3] = a.slice(i, i + 6);
        // 곡선이 곧은 줄에서 벗어나는 폭: 둘째 차이가 클수록 잘게
        const bend = Math.max(Math.hypot(x0 - 2 * x1 + x2, y0 - 2 * y1 + y2), Math.hypot(x1 - 2 * x2 + x3, y1 - 2 * y2 + y3));
        const n = Math.max(1, Math.min(64, Math.ceil(Math.sqrt((0.75 * bend) / tol))));
        for (let k = 1; k <= n; k++) {
          const t = k / n;
          const u = 1 - t;
          const b0 = u * u * u;
          const b1 = 3 * u * u * t;
          const b2 = 3 * u * t * t;
          const b3 = t * t * t;
          push(b0 * x0 + b1 * x1 + b2 * x2 + b3 * x3, b0 * y0 + b1 * y1 + b2 * y2 + b3 * y3);
        }
      }
  }
  flush();
  return out;
}

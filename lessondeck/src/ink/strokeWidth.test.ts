// 획 머리 점·잘록한 목·굵기 급변 (v0.61.1, SPEC 검증 기록 "획 머리 점·굵기 급변"):
// 사용자 사진('인'의 ㅣ, '식'의 받침 ㄱ, '배'의 ㅂ, '과정과'의 ㄱ) — 획 머리가 둥근 점처럼 굵고 바로 밑이 잘록하거나(열쇠 구멍),
// 머리 한쪽에 홈이 파였다. 240Hz S펜 흉내 입력을 앱과 같은 길(떨림 거르기 → 뗄 때 자르기 → 외곽선)로 그려 0.05px 격자로 칠하고,
// 세로획의 줄마다 칠해진 너비를 잰다. 0.61까지의 그리기(필압을 점 번호 ±3으로 다듬음, 끝 점 그대로)와 견준다.
import { describe, expect, it } from "vitest";
import { freehandOutline, strokeOptions, strokeOutline } from "./geometry";
import { settlePoints } from "./liveInk";
import { keepPoint, SMOOTH_V2, smoothPoints, strokeSigmaUnits, type Dropped } from "./smoothing";
import { capHeadPressure, smoothPressureAlong, trimFoldBacks, trimTuckedEnds } from "./strokeWidth";
import type { InkPoint, Stroke } from "./types";

const page = { width: 1000, height: 1414 };
/** 펜 굵기 6px (페이지 너비 1000에서 width 6) — 사진처럼 글씨 크기에 비해 굵은 펜 */
const W = 6;
type S = { x: number; y: number; p: number };

/** InkCanvas와 같은 길: 떨림 거르기 → 뗄 때 갈고리·미끄러짐 자르기 */
function write(samples: S[], fixed = false): Stroke {
  const pts: InkPoint[] = [[samples[0].x / page.width, samples[0].y / page.height, samples[0].p]];
  let dropped: Dropped | null = null;
  let pending: InkPoint | null = null;
  const scr = (q: InkPoint) => ({ x: q[0] * page.width, y: q[1] * page.height });
  for (const s of samples.slice(1)) {
    const pt: InkPoint = [s.x / page.width, s.y / page.height, s.p];
    const n = pts.length;
    const j = keepPoint(n > 1 ? scr(pts[n - 2]) : null, scr(pts[n - 1]), scr(pt), dropped, 1);
    dropped = j.dropped;
    if (!j.keep) {
      pending = pt;
      continue;
    }
    pending = null;
    pts.push(pt);
  }
  if (pending) pts.push(pending);
  const st: Stroke = { id: "s", tool: "pen", color: "#000", width: W, points: pts, smooth: SMOOTH_V2, smoothSigma: strokeSigmaUnits(2, page.width), ...(fixed ? { fixedWidth: true as const } : {}) };
  st.points = settlePoints(st, page, 1);
  return st;
}

/** 0.61까지의 외곽선: 필압을 점 번호 ±3(끝 점은 그대로)으로 다듬고 끝 점을 모두 그림 */
function legacyOutline(st: Stroke): number[][] {
  const pts = smoothPoints(
    st.points.map(([x, y, p]): InkPoint => [x * page.width, y * page.height, p]),
    2,
    3,
  );
  return freehandOutline(pts, strokeOptions("pen", (st.width * page.width) / 1000, false, true, true, !!st.fixedWidth), true);
}

/** 240Hz 표본 */
function sample(T: number, pos: (t: number) => [number, number], pr: (t: number) => number): S[] {
  const out: S[] = [];
  for (let t = 0; t <= T + 1e-6; t += 1000 / 240) {
    const [x, y] = pos(t);
    out.push({ x, y, p: pr(t) });
  }
  return out;
}

const T = 120;
/** 40px 세로획 (시작·끝 느린 종 모양 속도) */
const down = (t: number): [number, number] => {
  const u = Math.min(1, t / T);
  return [100, 100 + 40 * (u - Math.sin(2 * Math.PI * u) / (2 * Math.PI))];
};
/** 날아오던 방향(오른쪽 위로 v px/ms)으로 tl ms 미끄러지다 아래로 — 앞 글자에서 펜을 옮겨 오며 댄 획 */
const landing =
  (tl: number, v: number) =>
  (t: number): [number, number] => {
    const air = t < tl ? v * (t - (t * t) / (2 * tl)) : (v * tl) / 2;
    const [x, y] = down(t);
    return [x + air * 0.7, y - air * 0.7];
  };

/** 다각형(nonzero)을 칠한 뒤 줄(y)마다 칠해진 [왼쪽, 오른쪽] (없으면 null) */
function rows(poly: number[][], y0: number, y1: number, res = 0.05): ([number, number] | null)[] {
  const out: ([number, number] | null)[] = [];
  for (let y = y0 + res / 2; y < y1; y += res) {
    const xs: [number, number][] = [];
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i];
      const [bx, by] = poly[(i + 1) % poly.length];
      if ((ay <= y && by > y) || (by <= y && ay > y)) xs.push([ax + ((y - ay) / (by - ay)) * (bx - ax), by > ay ? 1 : -1]);
    }
    xs.sort((a, b) => a[0] - b[0]);
    let wind = 0;
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < xs.length - 1; k++) {
      wind += xs[k][1];
      if (!wind) continue;
      lo = Math.min(lo, xs[k][0]);
      hi = Math.max(hi, xs[k + 1][0]);
    }
    out.push(lo < hi ? [lo, hi] : null);
  }
  return out;
}

/**
 * 세로획 머리 모양: 위에서부터 내려가며 왼쪽·오른쪽 가장자리가 한 번 바깥으로 나갔다가 다시 안으로 들어온 만큼(px)의 큰 쪽.
 * 둥근 머리가 고르게 줄기로 이어지면 0 — 머리가 줄기보다 굵은 점(열쇠 구멍)이나 한쪽 홈이면 그만큼.
 */
function headRetreat(poly: number[][]): number {
  const ys = poly.map((q) => q[1]);
  const top = Math.min(...ys);
  const r = rows(poly, top, top + 4 * W).filter((x): x is [number, number] => !!x);
  let minLeft = Infinity;
  let maxRight = -Infinity;
  let worst = 0;
  for (const [lo, hi] of r) {
    minLeft = Math.min(minLeft, lo);
    maxRight = Math.max(maxRight, hi);
    worst = Math.max(worst, lo - minLeft, maxRight - hi);
  }
  return worst;
}

/** 줄기(위아래 끝 굵기 1.5배 안쪽)에서 굵기가 1px 내려가는 동안 가장 크게 바뀐 양 (px) */
function steepest(poly: number[][]): number {
  const ys = poly.map((q) => q[1]);
  const res = 0.05;
  const r = rows(poly, Math.min(...ys) + 1.5 * W, Math.max(...ys) - 1.5 * W, res).map((x) => (x ? x[1] - x[0] : 0));
  const step = Math.round(1 / res);
  let worst = 0;
  for (let i = step; i < r.length; i++) worst = Math.max(worst, Math.abs(r[i] - r[i - step]));
  return worst;
}

const outline = (st: Stroke) => strokeOutline(st, page, true);

describe("획 머리 점·잘록한 목 (v0.61.1)", () => {
  const cases: { name: string; st: Stroke }[] = [
    // 닿는 순간 꾹 눌렸다(0.6) 풀렸다(0.25) 다시 0.5 — '인'의 ㅣ
    { name: "필압 튐", st: write(sample(T, down, (t) => (t < 8 ? 0.6 : t < 25 ? 0.25 : t < 40 ? 0.25 + ((t - 25) / 15) * 0.25 : 0.5))) },
    { name: "필압 크게 튐", st: write(sample(T, down, (t) => (t < 6 ? 0.8 : t < 20 ? 0.35 : t < 35 ? 0.35 + ((t - 20) / 15) * 0.2 : 0.55))) },
    // 앞 글자에서 오른쪽 위로 날아오다 닿아 1px/ms로 12ms 미끄러진 뒤 아래로, 필압 0.15 → 0.5 — '배'의 ㅂ·'과'의 ㄱ
    { name: "댈 때 미끄러짐", st: write(sample(T, landing(12, 1), (t) => Math.min(0.5, 0.15 + (0.35 * t) / 15))) },
    { name: "댈 때 미끄러짐 (고른 굵기)", st: write(sample(T, landing(12, 1), (t) => Math.min(0.5, 0.15 + (0.35 * t) / 15)), true) },
    { name: "댈 때 미끄러짐 (필압 그대로)", st: write(sample(T, landing(12, 1), () => 0.5), true) },
    // 실제 앱(Chromium, CDP 펜)에 저장된 점: 왼쪽 아래에서 1.2px 올라와 꺾여 내려감 — 미끄러짐 자르기(옆 1.35px 넘어야)에 안 걸린 머리
    {
      name: "댈 때 되꺾임 (앱에 남은 머리)",
      st: {
        id: "s",
        tool: "pen",
        color: "#000",
        width: W,
        smooth: SMOOTH_V2,
        points: [[-1.2, 1.2, 0.3], [-0.4, 0.3, 0.4], [0, 1.6, 0.5], ...Array.from({ length: 28 }, (_, i): [number, number, number] => [0, 3.2 + i * 1.6, 0.5])].map(
          ([x, y, p]): InkPoint => [(100 + x) / page.width, (100 + y) / page.height, p],
        ),
      },
    },
  ];

  it("머리가 줄기보다 굵은 점·한쪽 홈이 없다 (0.61까지는 있었음)", () => {
    const lines: string[] = [];
    for (const c of cases) {
      const old = headRetreat(legacyOutline(c.st));
      const now = headRetreat(outline(c.st));
      lines.push(`${c.name}: ${old.toFixed(2)} → ${now.toFixed(2)}px`);
      // 고치기 전에는 굵기의 4% 넘게(0.3~1.1px) 들어갔다 나왔다 (시험이 문제를 잡는지)
      expect(old, c.name).toBeGreaterThan(0.04 * W);
      // 이제 0.61의 3분의 1 아래, 굵기의 8% 안 (필압 튐은 0, 미끄러짐·되꺾임은 남은 첫 점이 줄기에서 0.1~0.4px 옆인 만큼)
      expect(now, c.name).toBeLessThan(old / 3);
      expect(now, c.name).toBeLessThan(0.08 * W);
    }
    console.log(lines.join("\n"));
  });

  it("획 가운데에서 필압이 잠깐 빠져도 굵기가 갑자기 바뀌지 않는다", () => {
    // 표본 4개(17ms) 동안 0.5 → 0.2
    const st = write(sample(T, down, (t) => (t > 55 && t < 72 ? 0.2 : 0.5)));
    const old = steepest(legacyOutline(st));
    const now = steepest(outline(st));
    // 0.61까지 1px에 0.18px, 이제 0.12px (σ = 펜 굵기)
    expect(old).toBeGreaterThan(0.15);
    expect(now).toBeLessThan(old * 0.75);
  });

  it("고른 필압·긴 필압 변화는 그대로", () => {
    // 고른 필압 세로획: 0.61까지와 같은 모양 (넓이 1.5% 안). v0.64 획 길이 다듬기는 끝 가까운 점을 쓴 자리 그대로 두어(점 수로
    // 다듬으면 0.2px 뒤로 당겨졌다) 둥근 끝에 숨은 마지막 점(TUCK_TOL·굵기 안)을 떼면 끝이 그만큼(이 획은 0.57px) 짧아질 수 있다
    const area = (poly: number[][]) => rows(poly, 90, 150, 0.05).reduce((s, x) => s + (x ? x[1] - x[0] : 0) * 0.05, 0);
    const even = write(sample(T, down, () => 0.5));
    expect(Math.abs(area(outline(even)) - area(legacyOutline(even))) / area(legacyOutline(even))).toBeLessThan(0.015);
    // 40px에 걸쳐 0.2 → 0.8: 가운데 굵기는 0.61까지와 0.15px 안
    const ramp = write(sample(T, down, (t) => 0.2 + (0.6 * t) / T));
    const mid = (poly: number[][]) => {
      const r = rows(poly, 119.5, 120.5, 0.05).filter((x): x is [number, number] => !!x);
      return r.reduce((s, x) => s + x[1] - x[0], 0) / r.length;
    };
    expect(Math.abs(mid(outline(ramp)) - mid(legacyOutline(ramp)))).toBeLessThan(0.15);
  });
});

describe("smoothPressureAlong", () => {
  const line = (ps: number[], step = 1): InkPoint[] => ps.map((p, i) => [0, i * step, p]);

  it("고른 필압은 그대로, 끝 점도 다듬는다", () => {
    expect(smoothPressureAlong(line([0.5, 0.5, 0.5, 0.5]), 3).every((q) => Math.abs(q[2] - 0.5) < 1e-9)).toBe(true);
    const out = smoothPressureAlong(line([0.9, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3]), 3);
    expect(out[0][2]).toBeLessThan(0.5);
    expect(out[0][0]).toBe(0);
    expect(out[0][1]).toBe(0);
  });

  it("거의 멈춘 채 몰린 점은 그 짧은 길이만큼만 센다", () => {
    // 첫 자리에 점 10개가 0.05px 안에 몰려 0.9, 그 뒤 1px 간격 0.3
    const pts: InkPoint[] = [];
    for (let i = 0; i < 10; i++) pts.push([0, i * 0.005, 0.9]);
    for (let i = 1; i <= 12; i++) pts.push([0, 0.05 + i, 0.3]);
    const out = smoothPressureAlong(pts, 3);
    // 점 수로 세면 0.6 가까이 남지만, 길이로 세면 줄기 필압(0.3)에 가깝다
    expect(out[10][2]).toBeLessThan(0.4);
    expect(out[0][2]).toBeLessThan(0.45);
  });

  it("길게 바뀌는 필압은 따라간다", () => {
    const ps = Array.from({ length: 101 }, (_, i) => 0.2 + (0.6 * i) / 100);
    const out = smoothPressureAlong(line(ps), 3);
    for (let i = 10; i <= 90; i++) expect(Math.abs(out[i][2] - ps[i])).toBeLessThan(1e-6);
  });
});

describe("trimFoldBacks", () => {
  const down = (from: number, n: number): InkPoint[] => Array.from({ length: n }, (_, i): InkPoint => [0, from + i * 1.6, 0.5]);

  it("반지름보다 짧게 되꺾인 머리는 꺾인 점부터", () => {
    const pts: InkPoint[] = [[-1.2, 1.2, 0.3], [-0.4, 0.3, 0.4], ...down(1.6, 20)];
    expect(trimFoldBacks(pts, 5.4)[0]).toEqual([-0.4, 0.3, 0.4]);
  });

  it("끝에서 되돌아간 짧은 꼬리도 뗀다", () => {
    const body = down(0, 20);
    const last = body[body.length - 1];
    const pts: InkPoint[] = [...body, [last[0] + 0.6, last[1] - 1, 0.5]];
    expect(trimFoldBacks(pts, 5.4)).toEqual(body);
  });

  it("옆으로 꺾인 끝(ㄱ 끝·삐침)·반지름보다 긴 깃(1)·짧은 획은 그대로", () => {
    const side: InkPoint[] = [...down(0, 20), [1.6, 30.4, 0.5], [3.2, 30.4, 0.5]];
    expect(trimFoldBacks(side, 5.4)).toBe(side);
    const flag: InkPoint[] = [[-6, 6, 0.5], [-4, 4, 0.5], [-2, 2, 0.5], [0, 0, 0.5], ...down(1.6, 20)];
    expect(trimFoldBacks(flag, 5.4)).toBe(flag);
    const short: InkPoint[] = [[-1.2, 1.2, 0.5], [-0.4, 0.3, 0.5], ...down(1.6, 5)];
    expect(trimFoldBacks(short, 5.4)).toBe(short);
  });
});

describe("trimTuckedEnds", () => {
  const rad = () => 3;

  it("둥근 끝 안에 숨은 꺾인 점은 뗀다", () => {
    // 처음 점이 줄기 옆 0.4px(반지름 3 안) — 줄기 방향으로 시작
    const pts: InkPoint[] = [[0.4, -0.3, 0.5], [0, 0, 0.5], [0, 1.5, 0.5], [0, 3, 0.5], [0, 4.5, 0.5], [0, 6, 0.5]];
    expect(trimTuckedEnds(pts, rad, 0.7)[0]).toEqual([0, 0, 0.5]);
  });

  it("둥근 끝 밖으로 나온 점(보이는 갈고리·삐침)은 그대로", () => {
    const pts: InkPoint[] = [[3, -2, 0.5], [0, 0, 0.5], [0, 1.5, 0.5], [0, 3, 0.5], [0, 4.5, 0.5], [0, 6, 0.5]];
    expect(trimTuckedEnds(pts, rad, 0.7)).toBe(pts);
  });

  it("곧은 획은 같은 배열, 끝에서 멈칫한 점은 뗀다", () => {
    const straight: InkPoint[] = Array.from({ length: 8 }, (_, i): InkPoint => [0, i * 1.5, 0.5]);
    expect(trimTuckedEnds(straight, rad, 0.7)).toBe(straight);
    const dwell: InkPoint[] = [...straight, [0.3, 10.6, 0.5], [-0.2, 10.4, 0.5]];
    expect(trimTuckedEnds(dwell, rad, 0.7).length).toBe(8);
  });

  it("짧은 획(점)도 점 둘은 남는다", () => {
    const dot: InkPoint[] = [[0, 0, 0.5], [0.2, 0.1, 0.5], [0.4, 0.1, 0.5], [0.5, 0.3, 0.5], [0.7, 0.2, 0.5]];
    expect(trimTuckedEnds(dot, rad, 0.7).length).toBeGreaterThanOrEqual(2);
  });
});

describe("capHeadPressure (v0.71.4)", () => {
  const line = (ps: number[], step = 1): InkPoint[] => ps.map((p, i) => [0, i * step, p]);

  it("댈 때 꾹 누른 머리는 몸통의 가장 센 필압까지만", () => {
    // 굵기 4px: 머리 12px, 몸통 12~36px
    const pts = line([0.95, 0.9, 0.8, 0.7, 0.6, ...Array(40).fill(0.5)]);
    const out = capHeadPressure(pts, 4);
    expect(out.slice(0, 5).map((q) => q[2])).toEqual([0.5, 0.5, 0.5, 0.5, 0.5]);
    expect(out[10]).toBe(pts[10]);
  });

  it("가늘게 시작한 머리·고른 필압·몸통이 더 센 획은 그대로", () => {
    const thin = line([0.05, 0.2, 0.35, ...Array(40).fill(0.5)]);
    expect(capHeadPressure(thin, 4)).toBe(thin);
    const even = line(Array(40).fill(0.5));
    expect(capHeadPressure(even, 4)).toBe(even);
    // 몸통 어딘가(머리 뒤 2배 안)에서 머리만큼 세게 누르면 그 필압은 쓴 그대로
    const strong = line([0.8, 0.7, ...Array(14).fill(0.5), 0.8, ...Array(30).fill(0.5)]);
    expect(capHeadPressure(strong, 4)).toBe(strong);
  });

  it("점·짧은 획(굵기 2배 안)은 그대로, 조금 긴 획은 길이의 1/3이 머리", () => {
    const dot = line([0.9, 0.8, 0.6, 0.5, 0.5, 0.5, 0.5], 1);
    expect(capHeadPressure(dot, 4)).toBe(dot);
    // 길이 12px(굵기 3배): 머리 4px
    const short = line([0.9, 0.8, 0.7, 0.6, 0.55, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5], 1);
    const out = capHeadPressure(short, 4);
    expect(out.slice(0, 5).map((q) => q[2])).toEqual([0.5, 0.5, 0.5, 0.5, 0.5]);
    expect(out[5]).toBe(short[5]);
  });

  it("앱 외곽선: 꾹 눌러 시작한 세로획의 머리가 몸통보다 굵지 않다", () => {
    const st: Stroke = {
      id: "h",
      tool: "pen",
      color: "#000",
      width: W,
      smooth: SMOOTH_V2,
      points: Array.from({ length: 40 }, (_, i): InkPoint => [100 / page.width, (100 + i * 1.5) / page.height, Math.max(0.5, 0.95 - i * 0.09)]),
    };
    const poly = outline(st);
    const width = (y0: number, y1: number) => {
      const r = rows(poly, y0, y1, 0.05).filter((x): x is [number, number] => !!x);
      return Math.max(...r.map((x) => x[1] - x[0]));
    };
    // 머리(처음 굵기 안)의 가장 넓은 곳이 몸통 너비의 3% 안
    expect(width(97, 103) / width(130, 150)).toBeLessThan(1.03);
  });
});

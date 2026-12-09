import { afterEach, describe, expect, it } from "vitest";
import {
  bodyPressure,
  curvePressure,
  forgetHandProfileCache,
  gammaFor,
  HAND_PROFILE_KEY,
  jitterOf,
  levelFor,
  loadHandProfile,
  parseHandProfile,
  pressureGamma,
  previewStroke,
  readHand,
  saveHandProfile,
  type RawSample,
  type RawStroke,
} from "./handProfile";
import { strokeOutline } from "./geometry";
import { strokeSigmaUnits } from "./smoothing";

// vitest는 node 환경: localStorage 흉내
const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: () => null,
  length: 0,
};

afterEach(() => {
  mem.clear();
  forgetHandProfileCache();
});

/** 늘 같은 난수 (mulberry32) */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 정규분포 (Box-Muller) */
function gauss(r: () => number) {
  return Math.sqrt(-2 * Math.log(Math.max(1e-12, r()))) * Math.cos(2 * Math.PI * r());
}

/** 곧은 획: 길이 len px, 점 간격 step px, 진행 방향에 수직으로 σ px 흔들림, 필압은 진행 비율(0~1)의 함수 */
function line(x0: number, y0: number, deg: number, len: number, step: number, pressure: (f: number) => number, sigma = 0, seed = 1, pointerType = "pen"): RawStroke {
  const r = rng(seed);
  const a = (deg * Math.PI) / 180;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const n = Math.round(len / step);
  const samples: RawSample[] = [];
  for (let i = 0; i <= n; i++) {
    const s = i * step;
    const e = sigma ? gauss(r) * sigma : 0;
    samples.push({ x: x0 + ux * s - uy * e, y: y0 + uy * s + ux * e, t: i * 4, p: pressure(i / n) });
  }
  return { pointerType, samples };
}

/** 원 (반지름 R, 점 간격 step) */
function circle(cx: number, cy: number, R: number, step: number, sigma = 0, seed = 1): RawStroke {
  const r = rng(seed);
  const n = Math.round((2 * Math.PI * R) / step);
  const samples: RawSample[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * 2 * Math.PI;
    const rr = R + (sigma ? gauss(r) * sigma : 0);
    samples.push({ x: cx + rr * Math.cos(t), y: cy + rr * Math.sin(t), t: i * 4, p: 0.4 });
  }
  return { pointerType: "pen", samples };
}

/** 대고 꾹(0.9) → 몸통 body → 뗄 때 빠짐(0.05) */
const pressed = (body: number) => (f: number) => (f < 0.08 ? 0.9 : f > 0.92 ? 0.05 : body);

describe("필압 곡선 (v0.72)", () => {
  it("감마 1은 펜이 보낸 그대로, 0~1 밖은 잘라 낸다", () => {
    expect(curvePressure(0.37, 1)).toBe(0.37);
    expect(curvePressure(1.4, 0.5)).toBe(1);
    expect(curvePressure(-0.1, 2)).toBe(0);
  });
  it("몸통 필압 중간값이 0.5가 되는 감마", () => {
    expect(gammaFor(0.25)).toBe(0.5);
    expect(curvePressure(0.25, gammaFor(0.25))).toBeCloseTo(0.5, 5);
    expect(gammaFor(0.2)).toBe(0.43);
    expect(curvePressure(0.2, gammaFor(0.2))).toBeCloseTo(0.5, 2);
    expect(gammaFor(0.6)).toBe(1.36);
  });
  it("0.5 언저리는 1 (바꾸지 않음), 너무 가볍거나 세면 0.3~2.5에서 멈춘다", () => {
    expect(gammaFor(0.5)).toBe(1);
    expect(gammaFor(0.48)).toBe(1);
    expect(gammaFor(0.52)).toBe(1);
    expect(gammaFor(0.05)).toBe(0.3);
    expect(gammaFor(0.85)).toBe(2.5);
    expect(gammaFor(0)).toBe(1);
    expect(gammaFor(1)).toBe(1);
    expect(gammaFor(Number.NaN)).toBe(1);
  });
});

describe("몸통 필압 (v0.72)", () => {
  const strokes = (body: number, k = 8) => Array.from({ length: k }, (_, i) => line(10, 20 + i * 12, 0, 60, 0.5, pressed(body), 0, i + 1));
  it("댈 때 꾹·뗄 때 빠짐은 빼고 몸통만 잰다", () => {
    expect(bodyPressure(strokes(0.3))).toBeCloseTo(0.3, 5);
    expect(bodyPressure(strokes(0.72))).toBeCloseTo(0.72, 5);
  });
  it("펜 획이 6개보다 적거나 짧은 획(점)뿐이면 null", () => {
    expect(bodyPressure(strokes(0.3, 5))).toBeNull();
    const dots = Array.from({ length: 10 }, (_, i) => line(10 + i * 10, 10, 0, 6, 0.3, () => 0.4, 0, i));
    expect(bodyPressure(dots)).toBeNull();
  });
  it("마우스·손가락 획은 세지 않는다", () => {
    const mice = Array.from({ length: 8 }, (_, i) => line(10, 20 + i * 12, 0, 60, 0.5, () => 0.5, 0, i, "mouse"));
    expect(bodyPressure(mice)).toBeNull();
  });
  it("점 수가 아니라 획 길이로 센다: 천천히 쓴 짧은 곳(촘촘한 점)이 길게 쓴 곳을 이기지 않는다", () => {
    // 몸통 앞 1/3은 0.1px 간격으로 세게(0.8), 뒤 2/3는 2px 간격으로 가볍게(0.3) — 점 수로는 세게가 훨씬 많다
    const mixed: RawStroke[] = Array.from({ length: 8 }, (_, k) => {
      const samples: RawSample[] = [];
      let x = 0;
      while (x < 30) samples.push({ x: (x += 0.1), y: k * 10, t: 0, p: 0.8 });
      while (x < 90) samples.push({ x: (x += 2), y: k * 10, t: 0, p: 0.3 });
      return { pointerType: "pen", samples };
    });
    const dense = mixed[0].samples.filter((s) => s.p === 0.8).length;
    expect(dense).toBeGreaterThan(mixed[0].samples.length / 2);
    expect(bodyPressure(mixed)).toBe(0.3);
  });
});

describe("떨림 (v0.72)", () => {
  it("곧은 선에 진행 방향 수직으로 σ 흔들림을 주면 σ 언저리로 잰다", () => {
    for (const sigma of [0.15, 0.3, 0.6]) {
      const ss = Array.from({ length: 6 }, (_, i) => line(10, 10 + i * 20, 15 * i, 80, 0.3, () => 0.5, sigma, 100 + i));
      const j = jitterOf(ss)!;
      expect(j).toBeGreaterThan(sigma * 0.75);
      expect(j).toBeLessThan(sigma * 1.25);
    }
  });
  it("흔들림 없는 곡선(작은 원)은 굽은 만큼을 떨림으로 세지 않는다", () => {
    const ss = [circle(50, 50, 6, 0.3), circle(80, 50, 12, 0.3), circle(120, 50, 25, 0.3)];
    expect(jitterOf(ss)!).toBeLessThan(0.03);
  });
  it("작은 원의 흔들림도 잰다", () => {
    const ss = [circle(50, 50, 8, 0.3, 0.3, 7), circle(90, 50, 10, 0.3, 0.3, 8), circle(140, 50, 14, 0.3, 0.3, 9)];
    const j = jitterOf(ss)!;
    expect(j).toBeGreaterThan(0.22);
    expect(j).toBeLessThan(0.38);
  });
  it("빠르게 그은 듬성한 획(점 간격 2px)뿐이면 잴 수 없다 (null)", () => {
    const ss = Array.from({ length: 10 }, (_, i) => line(10, 10 + i * 20, 0, 120, 2, () => 0.5, 0.5, i));
    expect(jitterOf(ss)).toBeNull();
  });
  it("떨림 → 보정 세기: 떨림의 두 배쯤을 거르는 가장 약한 세기 (끄기는 추천하지 않음)", () => {
    expect(levelFor(0)).toBe(1);
    expect(levelFor(0.2)).toBe(1);
    expect(levelFor(0.4)).toBe(2);
    expect(levelFor(0.7)).toBe(3);
    expect(levelFor(1.3)).toBe(4);
  });
});

describe("읽은 결과 (v0.72)", () => {
  it("가볍게·떨림 적게 쓴 사람: 감마 < 1, 약하게", () => {
    const ss = Array.from({ length: 10 }, (_, i) => line(10, 10 + i * 15, 0, 70, 0.3, pressed(0.22), 0.12, i + 1));
    const r = readHand(ss);
    expect(r.median).toBeCloseTo(0.22, 5);
    expect(r.gamma).toBe(gammaFor(0.22));
    expect(r.gamma).toBeLessThan(1);
    expect(r.level).toBe(1);
    expect(r.penStrokes).toBe(10);
  });
  it("세게·떨림 많이 쓴 사람: 감마 > 1, 강하게 이상", () => {
    const ss = Array.from({ length: 10 }, (_, i) => line(10, 10 + i * 15, 0, 70, 0.3, pressed(0.75), 0.7, i + 1));
    const r = readHand(ss);
    expect(r.gamma).toBeGreaterThan(1);
    expect(r.level).toBeGreaterThanOrEqual(3);
  });
  it("마우스로만 썼으면 필압·떨림을 못 읽는다 (감마 1, 세기 null)", () => {
    const ss = Array.from({ length: 10 }, (_, i) => line(10, 10 + i * 15, 0, 70, 1, () => 0.5, 0, i, "mouse"));
    expect(readHand(ss)).toEqual({ median: null, gamma: 1, jitter: null, level: null, penStrokes: 0 });
  });
});

describe("비교 그림: 원래 입력 → 앱 획 (v0.72)", () => {
  const page = { width: 800, height: 300 };
  const pen = { color: "#222222", width: 3 };
  it("필압 곡선을 지난 필압을 점에 남긴다 (0.2를 감마 0.43으로 → 0.5 언저리)", () => {
    const raw = line(100, 100, 0, 80, 1, () => 0.2);
    const s = previewStroke(raw, "a", pen, page, 0.43, 2, false);
    expect(s.points[5][2]).toBeCloseTo(Math.pow(0.2, 0.43), 4);
    expect(s.points[5][2]).toBeGreaterThan(0.49);
    expect(previewStroke(raw, "a", pen, page, 1, 2, false).points[5][2]).toBe(0.2);
  });
  it("필압 곡선으로 몸통 굵기가 고른 펜 굵기 그대로가 된다", () => {
    const raw = line(100, 100, 0, 120, 1, () => 0.2);
    const widthAt = (gamma: number) => {
      const o = strokeOutline(previewStroke(raw, "a", { ...pen, width: 10 }, page, gamma, 2), page);
      const ys = o.filter(([x]) => Math.abs(x - 160) < 2).map(([, y]) => y);
      return Math.max(...ys) - Math.min(...ys);
    };
    const size = (10 * page.width) / 1000;
    expect(widthAt(1)).toBeLessThan(size * 0.75);
    expect(widthAt(gammaFor(0.2))).toBeGreaterThan(size * 0.95);
    expect(widthAt(gammaFor(0.2))).toBeLessThan(size * 1.05);
  });
  it("세기에 따라 떨림을 거르고 다듬는 폭을 붙인다 (InkCanvas와 같게)", () => {
    const raw = line(100, 100, 0, 30, 0.3, () => 0.5);
    const weak = previewStroke(raw, "a", pen, page, 1, 1, false);
    const strong = previewStroke(raw, "a", pen, page, 1, 4, false);
    expect(strong.points.length).toBeLessThan(weak.points.length);
    expect(weak.smoothSigma).toBe(strokeSigmaUnits(1, page.width));
    expect(strong.smoothSigma).toBe(strokeSigmaUnits(4, page.width));
    expect(strong.smoothR).toBe(7);
    expect(previewStroke(raw, "a", pen, page, 1, 2, false).smoothR).toBeUndefined();
    // 거른 마지막 자리는 남긴다 (획이 펜을 뗀 자리까지)
    expect(strong.points[strong.points.length - 1][0]).toBeCloseTo(130 / page.width, 4);
  });
  it("필압 0을 보낸 점은 앞 점 필압, 마우스는 필압을 흉내 낸다", () => {
    const raw: RawStroke = { pointerType: "pen", samples: [{ x: 10, y: 10, t: 0, p: 0.3 }, { x: 14, y: 10, t: 4, p: 0 }, { x: 18, y: 10, t: 8, p: 0.3 }] };
    expect(previewStroke(raw, "a", pen, page, 0.5, 2, false).points[1][2]).toBeCloseTo(Math.sqrt(0.3), 4);
    const mouse = previewStroke({ ...raw, pointerType: "mouse" }, "a", pen, page, 0.5, 2, false);
    expect(mouse.simulatePressure).toBe(true);
    expect(mouse.points[0][2]).toBe(0.5);
  });
});

describe("필기 프로필 기억 (v0.72, lessondeck.handProfile)", () => {
  it("없으면 감마 1", () => {
    expect(loadHandProfile()).toBeNull();
    expect(pressureGamma()).toBe(1);
  });
  it("저장한 것을 읽고, 지우면 1로", () => {
    saveHandProfile({ v: 1, gamma: 0.62, at: "2026-12-09T00:00:00.000Z", median: 0.33, jitter: 0.2 });
    forgetHandProfileCache();
    expect(loadHandProfile()).toEqual({ v: 1, gamma: 0.62, at: "2026-12-09T00:00:00.000Z", median: 0.33, jitter: 0.2 });
    expect(pressureGamma()).toBe(0.62);
    saveHandProfile(null);
    expect(mem.has(HAND_PROFILE_KEY)).toBe(false);
    expect(pressureGamma()).toBe(1);
  });
  it("모양이 틀리거나 감마가 0.3~2.5 밖이면 버린다", () => {
    expect(parseHandProfile({ v: 2, gamma: 1 })).toBeNull();
    expect(parseHandProfile({ v: 1, gamma: 0.1 })).toBeNull();
    expect(parseHandProfile({ v: 1, gamma: 3 })).toBeNull();
    expect(parseHandProfile({ v: 1, gamma: "0.5" })).toBeNull();
    expect(parseHandProfile({ v: 1, gamma: 0.8, median: 7, jitter: -1 })).toEqual({ v: 1, gamma: 0.8, at: "" });
    mem.set(HAND_PROFILE_KEY, "{망가진");
    expect(loadHandProfile()).toBeNull();
  });
});

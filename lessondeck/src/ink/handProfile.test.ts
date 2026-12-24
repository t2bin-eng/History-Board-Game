import { afterEach, describe, expect, it } from "vitest";
import { abruptLift, BOUNCE_WINDOWS, bounceRelation, type PenLift } from "./bounce";
import {
  bodyPressure,
  curvePressure,
  forgetHandProfileCache,
  gammaFor,
  HAND_PROFILE_KEY,
  handBounce,
  handSummary,
  handTrim,
  jitterOf,
  levelFor,
  loadHandProfile,
  parseHandProfile,
  pressureGamma,
  previewStroke,
  previewStrokes,
  readEnds,
  readHand,
  saveHandProfile,
  type RawSample,
  type RawStroke,
} from "./handProfile";
import { strokeOutline } from "./geometry";
import { settlePoints } from "./liveInk";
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

// ── 2단계 (v0.73): 시작·끝 다듬기 세기, 펜 튐 잇는 시간 ──

/**
 * 머리에 갈고리가 달린 가로획: (x, y + hook)에서 위로 hook px 올라와 꺾여 오른쪽으로 len px.
 * 갈고리 필압 hookP, 몸통 body, 끝 fade점은 힘이 빠짐(뗄 때). 점 간격 1.4px · 4ms
 */
function hooked(x: number, y: number, hook: number, hookP: number, body = 0.5, len = 60, t0 = 0, fade = 3): RawStroke {
  const samples: RawSample[] = [];
  let t = t0;
  const nh = Math.round(hook / 1.4);
  for (let i = 0; i < nh; i++) samples.push({ x, y: y + hook - (i * hook) / nh, t: (t += 4), p: hookP });
  const nb = Math.round(len / 1.4);
  for (let i = 0; i <= nb; i++) samples.push({ x: x + (i * len) / nb, y, t: (t += 4), p: i > nb - fade ? body * (0.5 - 0.15 * (i - (nb - fade))) : body });
  return { pointerType: "pen", samples, up: t + 4 };
}

/** 가로획 (오른쪽으로 0.35px/ms): steady면 끝까지 누르던 힘 그대로(튀어 떨어짐), 아니면 끝 3점 힘이 빠짐 */
function dash(x: number, y: number, len: number, t0: number, steady: boolean): RawStroke {
  const samples: RawSample[] = [];
  const n = Math.round(len / 1.4);
  for (let i = 0; i <= n; i++) samples.push({ x: x + (i * len) / n, y, t: t0 + i * 4, p: !steady && i > n - 3 ? 0.5 * (0.5 - 0.15 * (i - (n - 3))) : 0.5 });
  return { pointerType: "pen", samples, up: t0 + n * 4 + 2 };
}

describe("시작·끝 다듬기 세기 (v0.73)", () => {
  const page = { width: 600, height: 400 };
  const pen = { color: "#222222", width: 3 };
  const st = (raw: RawStroke) => previewStroke(raw, "a", pen, page, 1, 2, false);
  it("굵기 1.8px 펜: 보통은 2.2px 안의 갈고리만, 강하게는 3.6px까지·덜 빠진 필압(0.8배)도 자른다 (v0.78: 0.77까지 6 · 8px)", () => {
    const short = st(hooked(100, 100, 2.1, 0.3));
    expect(settlePoints(short, page, 1, 1).length).toBeLessThan(short.points.length);
    const long = st(hooked(100, 100, 3.5, 0.3));
    expect(settlePoints(long, page, 1, 1)).toBe(long.points);
    const cut = settlePoints(long, page, 1, 2);
    expect(cut.length).toBeLessThan(long.points.length);
    // 꺾인 자리(가로획 시작)부터 남긴다
    expect(cut[0][1] * page.height).toBeCloseTo(100, 0);
    // 더 긴 것은 일부러 쓴 삐침 — 강하게도 그대로
    for (const hook of [5.6, 8.4]) {
      const flick = st(hooked(100, 100, hook, 0.3));
      expect(settlePoints(flick, page, 1, 2)).toBe(flick.points);
    }
  });
  it("강하게도 눌러 쓴(몸통 필압 그대로) 꺾임은 자르지 않는다 — 일부러 꺾은 획", () => {
    const pressedHook = st(hooked(100, 100, 8.4, 0.5));
    expect(settlePoints(pressedHook, page, 1, 2)).toBe(pressedHook.points);
  });
  it("끄기는 쓴 그대로", () => {
    const short = st(hooked(100, 100, 2.1, 0.3));
    expect(settlePoints(short, page, 1, 0)).toBe(short.points);
  });
});

describe("펜 튐 잇는 시간 (v0.73)", () => {
  const lift = (steady: boolean): PenLift => {
    const pts = dash(100, 100, 40, 0, steady).samples.map((q): [number, number, number] => [q.x, q.y, q.p]);
    return { id: "a", raw: pts, t: 1000, end: [140, 100], vel: [0.35, 0], len: 40, style: "s", abrupt: abruptLift(pts) };
  };
  const at = (dt: number): [number, number] => [140 + 0.35 * dt, 100];
  it("뗄 때 힘이 빠졌는지: 끝까지 누르던 힘이면 튀어 떨어진 것", () => {
    const steady = dash(0, 0, 40, 0, true).samples.map((q): [number, number, number] => [q.x, q.y, q.p]);
    const fading = dash(0, 0, 40, 0, false).samples.map((q): [number, number, number] => [q.x, q.y, q.p]);
    expect(abruptLift(steady)).toBe(true);
    expect(abruptLift(fading)).toBe(false);
    // 필압 곡선을 지난 값은 1/γ제곱으로 되돌려 잰다: 펜이 보낸 비율 0.3 → 감마 0.4로 0.62가 되어도 힘이 빠진 것
    const curved = fading.map((p, i, a): [number, number, number] => [p[0], p[1], i === a.length - 1 ? Math.pow(0.15, 0.4) : Math.pow(0.5, 0.4)]);
    expect(curved[curved.length - 1][2] / curved[0][2]).toBeGreaterThan(0.5);
    expect(abruptLift(curved, 0.4)).toBe(false);
  });
  it("기본(0.04초)은 0.72까지 그대로: 힘과 상관없이 40ms 안만 잇는다", () => {
    expect(bounceRelation(lift(false), 1030, at(30), "s", 2)).toBe("join");
    expect(bounceRelation(lift(true), 1070, at(70), "s", 2)).toBeNull();
  });
  it("길게(0.08초)는 70ms 뜬 것을 잇되, 힘이 빠진 채 뗀 획은 잇지 않는다", () => {
    expect(bounceRelation(lift(true), 1070, at(70), "s", 2, BOUNCE_WINDOWS[1])).toBe("join");
    expect(bounceRelation(lift(false), 1070, at(70), "s", 2, BOUNCE_WINDOWS[1])).toBeNull();
    expect(bounceRelation(lift(true), 1100, at(100), "s", 2, BOUNCE_WINDOWS[1])).toBeNull();
    expect(bounceRelation(lift(true), 1100, at(100), "s", 2, BOUNCE_WINDOWS[2])).toBe("join");
  });
  it("닿는 순간 튄 점: 기본 0.15초 · 길게 0.2초 · 더 길게 0.25초", () => {
    const dot: PenLift = { id: "d", raw: [], t: 1000, end: [100, 100], vel: [0, 0], len: 1, style: "s" };
    expect(bounceRelation(dot, 1180, [101, 100], "s", 2)).toBeNull();
    expect(bounceRelation(dot, 1180, [101, 100], "s", 2, BOUNCE_WINDOWS[1])).toBe("dropDot");
    expect(bounceRelation(dot, 1240, [101, 100], "s", 2, BOUNCE_WINDOWS[1])).toBeNull();
    expect(bounceRelation(dot, 1240, [101, 100], "s", 2, BOUNCE_WINDOWS[2])).toBe("dropDot");
  });
});

describe("비교 그림·측정: 갈고리와 펜 튐 (v0.73)", () => {
  const page = { width: 600, height: 400 };
  const pen = { color: "#222222", width: 3 };
  /** 줄마다: 70ms 튄 한 쌍 + 손으로 들어 300ms 뒤 쓴 획 */
  const bouncy = (rows: number) => {
    const out: RawStroke[] = [];
    let t = 0;
    for (let r = 0; r < rows; r++) {
      const y = 50 + r * 30;
      const a = dash(50, y, 40, t, true);
      out.push(a);
      const t2 = a.up! + 70;
      out.push(dash(90 + 0.35 * 72, y, 40, t2, false));
      t = t2 + 600;
    }
    return out;
  };
  const tune = { gamma: 1, level: 2 as const, trim: 1 as const, bounce: 0 as const };
  it("비교 그림도 앱처럼 튄 획을 잇는다 (잇는 시간에 따라)", () => {
    const raws = bouncy(2);
    expect(previewStrokes(raws, pen, page, tune)).toHaveLength(4);
    const joined = previewStrokes(raws, pen, page, { ...tune, bounce: 1 });
    expect(joined).toHaveLength(2);
    // 이은 획은 앞 획 시작에서 뒤 획 끝까지
    expect(joined[0].points[0][0] * page.width).toBeCloseTo(50, 0);
    expect(joined[0].points[joined[0].points.length - 1][0] * page.width).toBeGreaterThan(150);
  });
  it("튄 것을 세어 모두 잇는 가장 짧은 시간을 추천한다", () => {
    const e = readEnds([{ strokes: bouncy(3), page }], pen, 1, 2);
    expect(e.bounces).toBe(3);
    expect(e.bounceMaxMs).toBeGreaterThanOrEqual(70);
    expect(e.bounceMaxMs).toBeLessThanOrEqual(80);
    expect(e.bounce).toBe(1);
  });
  it("갈고리를 보통이 놓치고 강하게가 잡는 획이 많으면 강하게를 추천한다", () => {
    const strokes = Array.from({ length: 10 }, (_, i) => hooked(50, 40 + i * 30, 3.5, 0.3, 0.5, 60, i * 1000));
    const e = readEnds([{ strokes, page }], pen, 1, 2);
    expect(e.hookStrokes).toBe(10);
    expect(e.hookNormal).toBe(0);
    expect(e.hookStrong).toBe(10);
    expect(e.trim).toBe(2);
    expect(e.bounces).toBe(0);
    expect(e.bounce).toBe(0);
  });
  it("깨끗하게 쓴 손은 보통 · 기본", () => {
    const strokes = Array.from({ length: 10 }, (_, i) => line(50, 40 + i * 30, 0, 60, 1.4, pressed(0.5), 0, i + 1));
    strokes.forEach((s, i) => s.samples.forEach((q) => (q.t += i * 1000)));
    const e = readEnds([{ strokes, page }], pen, 1, 2);
    expect(e.hookStrokes).toBe(10);
    expect(e.trim).toBe(1);
    expect(e.bounce).toBe(0);
  });
  it("갈고리를 잴 획이 모자라면 보통", () => {
    const strokes = Array.from({ length: 4 }, (_, i) => hooked(50, 40 + i * 30, 3.5, 0.3, 0.5, 60, i * 1000));
    expect(readEnds([{ strokes, page }], pen, 1, 2).trim).toBe(1);
  });
});

describe("필기 프로필 기억: 다듬기·잇는 시간 (v0.73)", () => {
  it("없으면 보통 · 기본, 저장한 값을 읽는다", () => {
    expect(handTrim()).toBe(1);
    expect(handBounce()).toBe(0);
    saveHandProfile({ v: 1, gamma: 1, at: "", trim: 2, bounce: 1 });
    forgetHandProfileCache();
    expect(handTrim()).toBe(2);
    expect(handBounce()).toBe(1);
  });
  it("모르는 값은 없는 것으로 (보통·기본)", () => {
    expect(parseHandProfile({ v: 1, gamma: 1, trim: 1, bounce: 0 })).toEqual({ v: 1, gamma: 1, at: "" });
    expect(parseHandProfile({ v: 1, gamma: 1, trim: 3, bounce: "1" })).toEqual({ v: 1, gamma: 1, at: "" });
    expect(parseHandProfile({ v: 1, gamma: 1, trim: 0, bounce: 2 })).toEqual({ v: 1, gamma: 1, at: "", trim: 0, bounce: 2 });
  });
  it("설정 창 요약: 기본값과 다른 것만", () => {
    expect(handSummary({ gamma: 1 })).toEqual([]);
    expect(handSummary({ gamma: 1, trim: 2 })).toEqual(["다듬기 강하게"]);
    expect(handSummary({ gamma: 0.7, trim: 0, bounce: 1 })).toEqual(["필압 가볍게 눌러도 굵게", "다듬기 끄기", "튐 잇기 길게"]);
  });
});

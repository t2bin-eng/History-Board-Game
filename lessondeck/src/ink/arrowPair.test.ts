// 화살표 보정 (v0.62, SPEC 검증 기록 "도형 보정 — 더 많은 도형·두 획 화살표"): 한 번에 그린 화살표(되짚은 촉·삼각 촉)와
// 두 획 화살표(줄기 + V 촉, 거꾸로 그은 줄기, 촉 먼저, 줄기+날개 + 날개, 휜 줄기 + 촉, 화살표 + 꼬리 쪽 촉 = 양쪽 화살표)를
// 길이·촉 크기·날개 각·방향·떨림을 바꿔 가며 알아보고, 글씨 두 획(ㅏ · = · + · 줄 옆 ㅅ·< · ㄱ+ㅣ · ㄴ+ㅡ)은 화살표가 되지 않는지 본다.
import { describe, expect, it } from "vitest";
import { pairArrow } from "./arrowPair";
import { handOpen, rng, type Pt } from "./handDrawn.testutil";
import { guessHoldShape } from "./holdShape";
import { lineSpec } from "./shapes";

const page = { width: 1000, height: 1414 };
const one = (pts: Pt[]) => {
  const g = guessHoldShape(pts, page, 2, false);
  return !g || g.type === "line" ? "null" : g.spec.kind;
};
const two = (a: Pt[], b: Pt[]) => pairArrow({ pts: a }, b, page, 2)?.kind ?? "null";

const N = 60;
const res: Record<string, Record<string, number>> = {};
const add = (k: string, v: string) => {
  res[k] ??= {};
  res[k][v] = (res[k][v] ?? 0) + 1;
};
const r = rng(5);
for (let i = 0; i < N; i++) {
  const L = 60 + (r() + 0.5) * 300;
  const hl = L * (0.12 + (r() + 0.5) * 0.2);
  const ha = 20 + (r() + 0.5) * 25;
  const rot = (r() + 0.5) * 360;
  const o = { jitter: 0.5 + (r() + 0.5) * 1.5, bow: (r() + 0.5) * 0.03, seed: i + 1, tilt: rot };
  const o2 = { ...o, seed: i + 501, bow: 0 };
  const c = Math.cos((ha * Math.PI) / 180);
  const s = Math.sin((ha * Math.PI) / 180);
  const tip: Pt = [L / 2, 0];
  const tail: Pt = [-L / 2, 0];
  const w1: Pt = [L / 2 - hl * c, -hl * s * (1 + r() * 0.3)];
  const w2: Pt = [L / 2 - hl * c * (1 + r() * 0.3), hl * s];
  add("한 획: 되짚은 촉", one(handOpen([tail, tip, w1, tip, w2], o)));
  add("한 획: 삼각 촉", one(handOpen([tail, tip, w1, w2, tip], o)));
  add("한 획: 날개 하나 (화살표 아님)", one(handOpen([tail, tip, w1], o)));
  add("두 획: 줄기 + V", two(handOpen([tail, tip], o), handOpen([w1, tip, w2], o2)));
  add("두 획: 거꾸로 그은 줄기 + V", two(handOpen([tip, tail], o), handOpen([w1, tip, w2], o2)));
  add("두 획: V 먼저 + 줄기", two(handOpen([w1, tip, w2], o2), handOpen([tip, tail], o)));
  add("두 획: 줄기·날개 + 날개", two(handOpen([tail, tip, w1], o), handOpen([tip, w2], o2)));
  add("두 획: 줄기·날개 + 거꾸로 날개", two(handOpen([tail, tip, w1], o), handOpen([w2, tip], o2)));
  // 휜 줄기 + 곡선이 끝나는 방향의 촉
  const bend = (r() > 0 ? 1 : -1) * (0.08 + (r() + 0.5) * 0.12) * L;
  const arc = Array.from({ length: 13 }, (_, k): Pt => [-L / 2 + (L * k) / 12, 4 * bend * (k / 12) * (1 - k / 12)]);
  const endDir = Math.atan2((-4 * bend) / L, 1);
  const rv = ([x, y]: Pt): Pt => [L / 2 + (x - L / 2) * Math.cos(endDir) - y * Math.sin(endDir), (x - L / 2) * Math.sin(endDir) + y * Math.cos(endDir)];
  add("두 획: 휜 줄기 + V", two(handOpen(arc, { ...o, bow: 0 }), handOpen([rv(w1), tip, rv(w2)], o2)));
  // 화살표 도형 + 꼬리 쪽 V → 양쪽 화살표
  const t = (rot * Math.PI) / 180;
  const R = ([x, y]: Pt): Pt => [500 + x * Math.cos(t) - y * Math.sin(t), 500 + x * Math.sin(t) + y * Math.cos(t)];
  const tw1: Pt = [-L / 2 + hl * c, -hl * s];
  const tw2: Pt = [-L / 2 + hl * c, hl * s];
  add("두 획: 화살표 + 꼬리 V", pairArrow({ pts: [], shape: lineSpec("arrow", R(tail), R(tip), page) }, handOpen([tw1, tail, tw2], o2), page, 2)?.kind ?? "null");
  // 글씨 두 획
  const q = L / 3;
  add("글씨: ㅏ", two(handOpen([[0, -q], [0, q]], o), handOpen([[0, 0], [q * 0.4, 0]], o2)));
  add("글씨: =", two(handOpen([[-q, -q * 0.2], [q, -q * 0.2]], o), handOpen([[-q, q * 0.2], [q, q * 0.2]], o2)));
  add("글씨: +", two(handOpen([[-q, 0], [q, 0]], o), handOpen([[0, -q], [0, q]], o2)));
  add("글씨: 줄 옆 <", two(handOpen([[-q, 0], [q, 0]], o), handOpen([[q * 1.5, -q * 0.3], [q * 1.1, 0], [q * 1.5, q * 0.3]], o2)));
  add("글씨: 줄 끝 ㅅ", two(handOpen([[-q, 0], [q, 0]], o), handOpen([[q * 0.6, q * 0.5], [q * 0.9, 0], [q * 1.2, q * 0.5]], o2)));
  add("글씨: ㄱ + ㅣ", two(handOpen([[-q, -q], [0, -q], [0, 0]], o), handOpen([[q * 0.5, -q], [q * 0.5, q]], o2)));
  add("글씨: ㄴ + ㅡ", two(handOpen([[-q, -q], [-q, 0], [0, 0]], o), handOpen([[q * 0.2, -q * 0.5], [q, -q * 0.5]], o2)));
}
const count = (k: string, v: string) => res[k]?.[v] ?? 0;

describe("화살표 보정 (v0.62)", () => {
  it("결과표", () => {
    console.log(Object.entries(res).map(([k, v]) => `${k.padEnd(20)} ${Object.entries(v).sort((a, b) => b[1] - a[1]).map(([a, b]) => `${a}:${b}`).join(" ")}`).join("\n"));
  });

  it("한 번에 그린 화살표는 90% 넘게, 날개 하나만이면 화살표가 아니다", () => {
    expect(count("한 획: 되짚은 촉", "arrow")).toBeGreaterThanOrEqual(0.9 * N);
    expect(count("한 획: 삼각 촉", "arrow")).toBeGreaterThanOrEqual(0.9 * N);
    expect(count("한 획: 날개 하나 (화살표 아님)", "arrow")).toBe(0);
  });

  it("두 획 화살표: 줄기 + V(어느 쪽부터든) 95%, 휜 줄기 85%, 날개 따로 75%, 양쪽 화살표 95%", () => {
    for (const k of ["두 획: 줄기 + V", "두 획: 거꾸로 그은 줄기 + V", "두 획: V 먼저 + 줄기"]) expect(count(k, "arrow"), k).toBeGreaterThanOrEqual(0.95 * N);
    expect(count("두 획: 휜 줄기 + V", "arrow")).toBeGreaterThanOrEqual(0.85 * N);
    for (const k of ["두 획: 줄기·날개 + 날개", "두 획: 줄기·날개 + 거꾸로 날개"]) expect(count(k, "arrow"), k).toBeGreaterThanOrEqual(0.75 * N);
    expect(count("두 획: 화살표 + 꼬리 V", "arrow2")).toBeGreaterThanOrEqual(0.95 * N);
  });

  it("글씨 두 획은 화살표가 되지 않는다", () => {
    for (const k of Object.keys(res).filter((k) => k.startsWith("글씨"))) expect(count(k, "null"), k).toBe(N);
  });
});

// ── 현실적인 화살표 (v0.63.1): 긴 줄기에 작은 촉(줄기의 4~18%), 짝짝이 날개(길이 ×0.7~1.3, 각 20~60°), 촉 꼭짓점이
// 줄기 끝에서 어긋남(±3%·2%), 휜 줄기, 세 획(줄기 + 날개 + 날개, 날개를 안쪽·바깥쪽 어느 쪽부터 긋든). 0.63까지는 날개가
// 줄기 길이의 6% 넘게 벌어져야 해 작은 촉의 40%가 그대로였다
describe("현실적인 화살표 (v0.63.1)", () => {
  const M = 80;
  const real: Record<string, Record<string, number>> = {};
  const put = (k: string, v: string) => {
    real[k] ??= {};
    real[k][v] = (real[k][v] ?? 0) + 1;
  };
  const rr = rng(11);
  for (let i = 0; i < M; i++) {
    const L = 60 + (rr() + 0.5) * 340;
    const hs = Math.max(9, L * (0.04 + (rr() + 0.5) * 0.14));
    const a1 = ((20 + (rr() + 0.5) * 40) * Math.PI) / 180;
    const a2 = a1 + (rr() * 20 * Math.PI) / 180;
    const l1 = hs * (0.7 + (rr() + 0.5) * 0.6);
    const l2 = hs * (0.7 + (rr() + 0.5) * 0.6);
    const apex: Pt = [L / 2 + rr() * 0.06 * L, rr() * 0.04 * L];
    const rot = (rr() + 0.5) * 360;
    const o = { jitter: 0.6 + (rr() + 0.5) * 1.4, bow: (rr() + 0.5) * 0.04, seed: i + 1, tilt: rot };
    const o2 = { ...o, seed: i + 701, bow: 0.02 };
    const tip: Pt = [L / 2, 0];
    const tail: Pt = [-L / 2, 0];
    const w1: Pt = [apex[0] - l1 * Math.cos(a1), apex[1] - l1 * Math.sin(a1)];
    const w2: Pt = [apex[0] - l2 * Math.cos(a2), apex[1] + l2 * Math.sin(a2)];
    const g1 = (pts: Pt[]) => {
      const g = guessHoldShape(pts, page, 2.5, false);
      return !g || g.type === "line" ? "null" : g.spec.kind;
    };
    const pair = (prev: Pt[][], cur: Pt[]) => pairArrow(prev.map((pts) => ({ pts })), cur, page, 2.5)?.kind ?? "null";
    put("한 획: 되짚은 촉", g1(handOpen([tail, tip, w1, tip, w2], o)));
    put("한 획: 삼각 촉", g1(handOpen([tail, tip, w1, w2, tip], o)));
    put("두 획: 줄기 + V", pair([handOpen([tail, tip], o)], handOpen([w1, apex, w2], o2)));
    put("두 획: V 먼저", pair([handOpen([w1, apex, w2], o2)], handOpen([tip, tail], o)));
    const wing1 = handOpen(rr() > 0 ? [apex, w1] : [w1, apex], { ...o2, seed: i + 901 });
    const wing2 = handOpen(rr() > 0 ? [apex, w2] : [w2, apex], { ...o2, seed: i + 1301 });
    put("세 획: 줄기 + 날개 + 날개", pair([handOpen([tail, tip], o), wing1], wing2));
    put("세 획: 날개 하나까지는 아님", pair([handOpen([tail, tip], o)], wing1));
    const q = L / 3;
    put("글씨 세 획: ㅈ + ㅡ", pair([handOpen([[-q, -q], [q, -q]], o), handOpen([[0, -q], [-q * 0.8, q * 0.3]], o2)], handOpen([[0, -q * 0.2], [q * 0.8, q * 0.3]], o2)));
    put("글씨 세 획: ㅑ", pair([handOpen([[0, -q], [0, q]], o), handOpen([[0, -q * 0.3], [q * 0.4, -q * 0.3]], o2)], handOpen([[0, q * 0.3], [q * 0.4, q * 0.3]], o2)));
  }
  const got = (k: string, v: string) => real[k]?.[v] ?? 0;

  it("결과표", () => {
    console.log(Object.entries(real).map(([k, v]) => `${k.padEnd(20)} ${Object.entries(v).sort((a, b) => b[1] - a[1]).map(([a, b]) => `${a}:${b}`).join(" ")}`).join("\n"));
  });

  it("작은 촉·짝짝이 날개도 한 획·두 획·세 획 모두 88% 넘게 화살표 (0.63까지 한 획·두 획 약 57%, 세 획은 없음)", () => {
    for (const k of ["한 획: 되짚은 촉", "한 획: 삼각 촉", "두 획: 줄기 + V", "두 획: V 먼저", "세 획: 줄기 + 날개 + 날개"]) expect(got(k, "arrow"), k).toBeGreaterThanOrEqual(0.88 * M);
  });

  it("날개 하나만 그은 때와 글씨 세 획은 화살표가 아니다", () => {
    // 촉 꼭짓점이 줄기 끝에서 반대쪽으로 크게 어긋난 한두 가지는 남는다 (2% 안)
    expect(got("세 획: 날개 하나까지는 아님", "arrow")).toBeLessThanOrEqual(Math.ceil(0.02 * M));
    expect(got("글씨 세 획: ㅈ + ㅡ", "null")).toBe(M);
    expect(got("글씨 세 획: ㅑ", "null")).toBe(M);
  });
});

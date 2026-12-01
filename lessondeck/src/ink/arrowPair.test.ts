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

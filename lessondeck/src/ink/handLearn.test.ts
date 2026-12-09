import { afterEach, describe, expect, it } from "vitest";
import { palmTuning } from "../lib/palmWatch";
import { clearLearn, HAND_LEARN_KEY, LEARN_EVERY, LEARN_KEEP, LEARN_MIN, learnStroke, parseLearn } from "./handLearn";
import { forgetHandProfileCache, gammaFor, handSmall, handSummary, loadHandProfile, onHandProfile, parseHandProfile, saveHandProfile } from "./handProfile";
import type { InkPoint } from "./types";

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
  saveHandProfile(null);
  mem.clear();
});

/** 가로 60px 펜 획 (page 600×400, 점 필압은 필압 곡선 γ를 지난 값 = body^γ) */
const page = { width: 600, height: 400 };
const scr = (q: InkPoint): [number, number] => [q[0] * page.width, q[1] * page.height];
function stroke(body: number, gamma: number): InkPoint[] {
  const pts: InkPoint[] = [];
  for (let i = 0; i <= 40; i++) pts.push([(100 + i * 1.5) / page.width, 100 / page.height, Math.pow(i < 3 ? 0.9 : i > 37 ? 0.05 : body, gamma)]);
  return pts;
}

describe("필기 프로필 3단계 값 (v0.74)", () => {
  it("손바닥 기준·작은 획 기준·평소 필기 맞추기를 읽고, 범위 밖은 버린다", () => {
    expect(parseHandProfile({ v: 1, gamma: 1, palm: { size: 56, young: 150, watch: 450 }, small: 40, learn: true })).toEqual({
      v: 1,
      gamma: 1,
      at: "",
      palm: { size: 56, young: 150, watch: 450 },
      small: 40,
      learn: true,
    });
    expect(parseHandProfile({ v: 1, gamma: 1, palm: { size: 30, young: 150, watch: 450 }, small: 28, learn: 1 })).toEqual({ v: 1, gamma: 1, at: "" });
    expect(parseHandProfile({ v: 1, gamma: 1, palm: { size: 56, young: 150 }, small: 61 })).toEqual({ v: 1, gamma: 1, at: "" });
  });
  it("손바닥 기준은 읽고 저장할 때 입력 판정에 넘어가고, 지우면 기본", () => {
    mem.set("lessondeck.handProfile", JSON.stringify({ v: 1, gamma: 1, palm: { size: 56, young: 150, watch: 450 } }));
    forgetHandProfileCache();
    loadHandProfile();
    expect(palmTuning()).toEqual({ size: 56, young: 150, watch: 450 });
    saveHandProfile(null);
    expect(palmTuning().size).toBe(64);
  });
  it("작은 획 기준: 없으면 28", () => {
    expect(handSmall()).toBe(28);
    saveHandProfile({ v: 1, gamma: 1, at: "", small: 44 });
    expect(handSmall()).toBe(44);
  });
  it("설정 창 요약에 3단계 값", () => {
    expect(handSummary({ gamma: 1, palm: { size: 56, young: 150, watch: 450 }, small: 40, learn: true })).toEqual(["손바닥 56px · 0.45초", "작은 획 40px", "평소 필기로 맞추는 중"]);
  });
  it("프로필이 바뀌면 알린다", () => {
    const seen: (number | null)[] = [];
    const off = onHandProfile((p) => seen.push(p?.gamma ?? null));
    saveHandProfile({ v: 1, gamma: 0.7, at: "" });
    saveHandProfile(null);
    off();
    saveHandProfile({ v: 1, gamma: 0.8, at: "" });
    expect(seen).toEqual([0.7, null]);
  });
});

describe("평소 필기로 조금씩 맞추기 (v0.74)", () => {
  it("켜지 않았으면 아무것도 모으지 않는다", () => {
    saveHandProfile({ v: 1, gamma: 0.58, at: "" });
    for (let i = 0; i < 80; i++) expect(learnStroke(stroke(0.6, 0.58), scr, 0.58)).toBeNull();
    expect(mem.has(HAND_LEARN_KEY)).toBe(false);
  });
  it("몸통 필압(필압 곡선 전)을 모아 40획마다 추천 감마 쪽으로 1/4씩 옮긴다", () => {
    saveHandProfile({ v: 1, gamma: 0.58, at: "", learn: true });
    let changed = 0;
    let g = 0.58;
    for (let i = 1; i <= LEARN_MIN; i++) {
      const next = learnStroke(stroke(0.6, g), scr, g);
      if (next) {
        changed = i;
        g = next.gamma;
      }
    }
    // 60획째(40획 넘고 값 60개)에 처음 맞춘다
    expect(changed).toBe(LEARN_MIN);
    const target = gammaFor(0.6);
    expect(g).toBe(Math.round((0.58 + (target - 0.58) * 0.25) * 100) / 100);
    expect(loadHandProfile()?.median).toBe(0.6);
    expect(loadHandProfile()?.learn).toBe(true);
    // 자리·모양은 모으지 않는다: 숫자 목록과 센 수만
    const saved = JSON.parse(mem.get(HAND_LEARN_KEY)!);
    expect(Object.keys(saved).sort()).toEqual(["n", "p"]);
    expect(saved.p.every((v: number) => v === 0.6)).toBe(true);
    // 다음 40획 뒤 또 옮김 (점점 다가감)
    for (let i = 0; i < LEARN_EVERY; i++) {
      const next = learnStroke(stroke(0.6, g), scr, g);
      if (next) g = next.gamma;
    }
    expect(g).toBeGreaterThan(0.58 + (target - 0.58) * 0.4);
    expect(g).toBeLessThan(target);
  });
  it("추천과 같으면 그대로, 짧은 획은 세지 않는다", () => {
    saveHandProfile({ v: 1, gamma: gammaFor(0.3), at: "", learn: true });
    const g = gammaFor(0.3);
    for (let i = 0; i < 80; i++) expect(learnStroke(stroke(0.3, g), scr, g)).toBeNull();
    clearLearn();
    const short: InkPoint[] = [
      [0.1, 0.1, 0.5],
      [0.101, 0.1, 0.5],
      [0.102, 0.1, 0.5],
    ];
    learnStroke(short, scr, 1);
    expect(mem.has(HAND_LEARN_KEY)).toBe(false);
  });
  it("모은 값은 200개까지, 모양이 틀리면 비운 것으로", () => {
    expect(parseLearn({ p: Array.from({ length: 300 }, () => 0.5), n: 3 }).p).toHaveLength(LEARN_KEEP);
    expect(parseLearn({ p: [0.5, "x", 2, -1], n: 1 })).toEqual({ p: [0.5], n: 1 });
    expect(parseLearn({ p: "x" })).toEqual({ p: [], n: 0 });
    expect(parseLearn(null)).toEqual({ p: [], n: 0 });
  });
});

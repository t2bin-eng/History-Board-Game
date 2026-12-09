import { describe, expect, it } from "vitest";
import { DEFAULT_PALM, palmWatchOf, setPalmTuning, suspectSize } from "../lib/palmWatch";
import { grownAt, palmAt, readPalm, readWritingSize, type TouchTrace } from "./handPalm";
import type { RawStroke } from "./handProfile";

/** 손바닥: from px로 닿아 grow ms 동안 to px까지 커짐 (짧은 쪽은 긴 쪽의 ratio배), 16ms마다 */
function palm(from: number, to: number, grow: number, dur = 600, ratio = 0.8): TouchTrace {
  const pts: [number, number, number][] = [];
  for (let t = 0; t <= dur; t += 16) {
    const s = t >= grow ? to : from + ((to - from) * t) / grow;
    pts.push([t, s, s * ratio]);
  }
  return { dur, pts };
}

/** 손가락: size px로 끌기 */
function finger(size: number, dur = 300): TouchTrace {
  const pts: [number, number, number][] = [];
  for (let t = 0; t <= dur; t += 16) pts.push([t, size, size * 0.8]);
  return { dur, pts };
}

describe("손바닥 기준 고르기 (v0.74)", () => {
  it("손바닥이 된 때·지켜보기 시작한 때 (짧은 쪽이 절반 넘어야)", () => {
    const p = palm(20, 84, 160);
    expect(palmAt(p, 64)).toBe(112);
    expect(grownAt(p, 48)).toBe(80);
    expect(palmAt({ dur: 100, pts: [[0, 70, 30]] }, 64)).toBeNull();
    expect(palmAt({ dur: 100, pts: [[0, 70, 0]] }, 64)).toBe(0);
  });
  it("작은 손바닥: 손가락보다 크면 그 사이로 내린다 (64 → 손바닥 아래 1/4 − 2)", () => {
    const r = readPalm([palm(20, 56, 120), palm(24, 58, 100), palm(22, 60, 140)], [finger(28), finger(32), finger(30)]);
    expect(r.fingerMax).toBe(32);
    expect(r.palms).toBe(3);
    expect(r.tune?.size).toBe(54);
    expect(r.overlap).toBe(false);
  });
  it("큰 손가락: 손가락이 손바닥이 되지 않게 올린다", () => {
    const r = readPalm([palm(30, 110, 150), palm(30, 120, 150)], [finger(66), finger(60)]);
    expect(r.tune?.size).toBe(72);
  });
  it("64px가 손가락과 손바닥 사이면 크기는 그대로 — 손바닥이 늦게 크면 더 오래 지켜본다", () => {
    const r = readPalm([palm(20, 90, 520), palm(20, 90, 540), palm(20, 90, 560)], [finger(30), finger(32)]);
    expect(r.tune?.size).toBe(64);
    // 64px까지 0.34~0.35초 (90%) → 0.45초
    expect(r.growMs).toBe(352);
    expect(r.tune?.watch).toBe(450);
    // 48px까지 0.21~0.22초 → 막 닿은 손도 0.2초(한도)까지
    expect(r.tune?.young).toBe(200);
  });
  it("빠르게 커지는 손바닥 + 작은 손가락이면 기본 그대로 (추천 없음)", () => {
    const r = readPalm([palm(50, 90, 60), palm(52, 92, 50)], [finger(30), finger(30)]);
    expect(r.tune).toBeNull();
  });
  it("겹치면 손가락 쪽 (손가락 스크롤이 막히지 않게)", () => {
    const r = readPalm([palm(20, 60, 100), palm(20, 62, 100)], [finger(64), finger(58)]);
    expect(r.overlap).toBe(true);
    expect(r.tune?.size).toBe(70);
  });
  it("손가락을 못 쟀으면 52px 아래로 내리지 않고 올리지도 않는다", () => {
    expect(readPalm([palm(20, 46, 100), palm(20, 48, 100)], []).tune?.size).toBe(52);
    expect(readPalm([palm(20, 120, 60), palm(20, 130, 60)], []).tune).toBeNull();
  });
  it("잠깐 스친 접촉은 손바닥으로 세지 않고, 아무것도 못 쟀으면 추천 없음", () => {
    const r = readPalm([palm(20, 40, 50, 100), palm(20, 40, 50, 120)], []);
    expect(r.palms).toBe(0);
    expect(r.tune).toBeNull();
    expect(readPalm([], []).tune).toBeNull();
  });
});

describe("맞춘 손바닥 기준으로 지켜보기 (v0.74)", () => {
  it("큰 접촉 기준은 손바닥 크기의 75%, 시간도 맞춘 값", () => {
    expect(suspectSize(DEFAULT_PALM)).toBe(48);
    const t = { size: 56, young: 150, watch: 450 };
    expect(suspectSize(t)).toBe(42);
    expect(palmWatchOf(120, 30, Infinity, t)).toBe("young");
    expect(palmWatchOf(160, 30, Infinity, t)).toBe("go");
    expect(palmWatchOf(400, 44, Infinity, t)).toBe("suspect");
    expect(palmWatchOf(450, 44, Infinity, t)).toBe("go");
  });
  it("setPalmTuning이 기본 판정을 바꾸고 null이면 되돌린다", () => {
    setPalmTuning({ size: 56, young: 150, watch: 450 });
    expect(palmWatchOf(120, 30)).toBe("young");
    setPalmTuning(null);
    expect(palmWatchOf(120, 30)).toBe("go");
  });
});

describe("작은 획 기준 (v0.74)", () => {
  /** 가로·세로 중 긴 쪽 size px인 획 */
  const stroke = (size: number, pointerType = "pen"): RawStroke => ({
    pointerType,
    samples: [
      { x: 0, y: 0, t: 0, p: 0.5 },
      { x: size * 0.6, y: size, t: 10, p: 0.5 },
    ],
  });
  it("보통 크기 글씨는 28px로 충분 (추천 없음)", () => {
    const r = readWritingSize(Array.from({ length: 30 }, (_, i) => stroke(8 + (i % 14))));
    expect(r.common).toBeLessThanOrEqual(21);
    expect(r.small).toBeNull();
  });
  it("크게 쓰는 손: 획 대부분의 1.15배, 60px까지", () => {
    const r = readWritingSize(Array.from({ length: 30 }, (_, i) => stroke(20 + (i % 20))));
    expect(r.common).toBe(35);
    expect(r.small).toBe(40);
    expect(readWritingSize(Array.from({ length: 30 }, () => stroke(80))).small).toBe(60);
  });
  it("점·마우스 획은 세지 않고, 15획이 안 되면 못 잼", () => {
    const r = readWritingSize([...Array.from({ length: 20 }, () => stroke(4)), ...Array.from({ length: 10 }, () => stroke(40)), ...Array.from({ length: 10 }, () => stroke(40, "mouse"))]);
    expect(r.strokes).toBe(10);
    expect(r.common).toBeNull();
  });
});

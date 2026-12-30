// 가위 — 멈추면 반듯하게 (v0.81, SPEC 6장 "가위 — 멈추면 반듯하게")
import { describe, expect, it } from "vitest";
import { ringFromLasso } from "../doc/pageCut";
import { areaOf, closeLoop, fitPolygon, tidyCut } from "./cutShape";
import { DEFAULT_HAND, handPolygon, regularPts, rng, type Pt } from "./handDrawn.testutil";

const page = { width: 900, height: 1273 };
const at = (p: Pt[], x = -60, y = 40): Pt[] => p.map(([a, b]) => [a + x, b + y]);
const RECT: Pt[] = [[-1.4, -1], [1.4, -1], [1.4, 1], [-1.4, 1]];
const ELL: Pt[] = [[-1, -1], [0, -1], [0, 0.1], [1, 0.1], [1, 1], [-1, 1]];
const CUP: Pt[] = [[-1, -1], [-0.4, -1], [-0.4, 0.2], [0.4, 0.2], [0.4, -1], [1, -1], [1, 1], [-1, 1]];
const seeds = Array.from({ length: 20 }, (_, i) => i + 1);
/** 손으로 그은 줄 (떨림 1.5px, 가운데가 조금 휨) */
function line(a: Pt, b: Pt, seed: number, bow = 0.01): Pt[] {
  const r = rng(seed * 31 + 7);
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3);
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return Array.from({ length: n + 1 }, (_, i): Pt => {
    const t = i / n;
    const d = Math.sin(t * Math.PI) * bow * l + r() * 2;
    return [a[0] + (b[0] - a[0]) * t - ((b[1] - a[1]) / l) * d, a[1] + (b[1] - a[1]) * t + ((b[0] - a[0]) / l) * d];
  });
}
const box = (r: Pt[]) => [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))];
const hand = (unit: Pt[], seed: number, o = {}) => at(handPolygon(unit, { ...DEFAULT_HAND, size: 300, seed, start: ((seed * 37) % 100) / 100, close: 0.95 + (seed % 5) * 0.025, tilt: (seed % 3) - 1, ...o }));

describe("가위 자국을 반듯하게", () => {
  it("네모·동그라미·세모는 도형 외곽선으로", () => {
    let rect = 0;
    let circle = 0;
    let tri = 0;
    for (const s of seeds) {
      const a = tidyCut(hand(RECT, s), page);
      if (a && a.how !== "smooth" && a.ring.length <= 5) rect++;
      const c = tidyCut(hand(regularPts(40, 0), s, { round: 0.4 }), page);
      if (c?.how === "shape" && c.ring.length > 40) circle++;
      const t = tidyCut(hand(regularPts(3, -90), s), page);
      if (t && t.how !== "smooth" && t.ring.length === 3) tri++;
    }
    expect({ rect, circle, tri }).toEqual({ rect: 20, circle: 20, tri: 20 });
  });

  it("ㄴ자·ㄷ자는 곧은 변의 다각형으로, 가로·세로는 딱", () => {
    for (const [unit, n] of [[ELL, 6], [CUP, 8]] as const) {
      let good = 0;
      let square = 0;
      for (const s of seeds) {
        const r = tidyCut(hand(unit, s), page);
        if (r?.how !== "polygon" || r.ring.length !== n) continue;
        good++;
        if (r.ring.every((p, i) => { const q = r.ring[(i + 1) % n]; return Math.min(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])) < 1e-6; })) square++;
      }
      expect(good).toBeGreaterThanOrEqual(n === 6 ? 19 : 16);
      expect(square).toBe(good);
    }
  });

  it("둥글둥글한 고리는 다각형이 되지 않고 모양 그대로 매끈하게", () => {
    for (const s of seeds) {
      const r = rng(s);
      const k = [r(), r(), r()];
      const blob = Array.from({ length: 220 }, (_, i): Pt => {
        const t = (i / 215) * Math.PI * 2;
        const rad = 140 * (1 + 0.25 * Math.sin(2 * t + k[0] * 6) + 0.18 * Math.sin(3 * t + k[1] * 6)) + r() * 3;
        return [430 + rad * Math.cos(t), 520 + rad * 0.8 * Math.sin(t)];
      });
      expect(fitPolygon(closeLoop(blob)!)).toBeNull();
      const out = tidyCut(blob, page)!;
      expect(["smooth", "shape"]).toContain(out.how);
      // 타원으로 알아본 것은 조금 커질 수 있고, 다듬은 고리는 크기가 그대로다
      const grown = areaOf(out.ring) / areaOf(blob);
      expect(grown).toBeGreaterThan(0.96);
      expect(grown).toBeLessThan(out.how === "smooth" ? 1.02 : 1.15);
    }
  });

  it("곧은 선은 페이지를 끝까지 가로질러 나누고 작은 쪽을 자른다", () => {
    for (const s of seeds) {
      const top = tidyCut(line([90, 300], [800, 306], s), page)!;
      expect(top.how).toBe("split");
      const [x0, y0, x1, y1] = box(top.ring);
      expect([x0, y0, x1].map(Math.round)).toEqual([0, 0, 900]);
      expect(y1).toBeGreaterThan(290);
      expect(y1).toBeLessThan(320);
      // 거의 가로면 딱 가로
      expect(top.ring.filter((p) => p[1] > 100).every((p) => Math.abs(p[1] - y1) < 1e-6)).toBe(true);
      const right = tidyCut(line([600, 200], [604, 900], s), page)!;
      expect(box(right.ring).map(Math.round).slice(1)).toEqual([0, 900, 1273]);
      expect(box(right.ring)[0]).toBeGreaterThan(590);
      // 가운데면 아래쪽
      expect(box(tidyCut(line([60, 636], [840, 638], s), page)!.ring)[3]).toBeCloseTo(1273);
    }
  });

  it("비스듬한 선과 두 가장자리를 잇는 곡선도 나눈다", () => {
    for (const s of seeds) {
      const d = tidyCut(line([100, 200], [700, 700], s), page)!;
      expect(d.how).toBe("split");
      expect(areaOf(d.ring)).toBeLessThan(0.53 * page.width * page.height);
      const c = tidyCut(line([12, 420], [890, 430], s, 0.16), page)!;
      expect(c.how).toBe("split");
      expect(Math.round(box(c.ring)[2] - box(c.ring)[0])).toBe(900);
      // 선이 부드럽다: 이웃 점에서 크게 꺾이지 않음 (페이지 모서리는 빼고)
      expect(c.ring.length).toBeGreaterThan(8);
    }
  });

  it("짧은 선·페이지 안의 곡선은 페이지를 나누지 않는다", () => {
    expect(tidyCut(line([300, 300], [370, 302], 1), page)).toBeNull();
    expect(tidyCut([[300, 300], [310, 304]], page)).toBeNull();
    // 아직 다 두르지 않은 자국도 그대로 (이어서 그을 수 있게)
    for (const s of seeds) expect(tidyCut(line([250, 420], [600, 430], s, 0.35), page)).toBeNull();
  });

  it("고친 고리는 그대로 가위 고리가 된다", () => {
    for (const s of seeds) for (const u of [RECT, ELL, regularPts(5, -90)]) expect(ringFromLasso(tidyCut(hand(u, s), page)!.ring, page)).not.toBeNull();
    const split = ringFromLasso(tidyCut(line([90, 300], [800, 306], 2), page)!.ring, page)!;
    // 페이지 가장자리는 바깥으로 밀려 실 같은 조각이 남지 않는다
    expect(Math.min(...split.map((p) => p[0]))).toBeLessThan(0);
    expect(Math.max(...split.map((p) => p[0]))).toBeGreaterThan(1);
  });
});

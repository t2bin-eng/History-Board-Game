// 곡선 다듬기 v0.71 (SPEC 6장 "곡선 다듬기", 검증 기록 "곡선 다듬기 v0.71"): 쓴 대략의 모양대로 출렁임마다 베지어 하나,
// 고르게 출렁이면 사인 물결. 0.70까지는 세 번 넘게 출렁이는 물결을 꺾임으로 보고 그대로 두었고(네 번 출렁임 0/36),
// 다듬어도 떨림만 걷어 손 모양(작은 출렁임·짝짝이 마루)이 그대로였다
import { describe, expect, it } from "vitest";
import { fairCurve, resample } from "./curveFair";
import { smoothCurve } from "./curveFit";
import { holdResult } from "./holdShape";
import { handOpen, handPath, rng, type Pt } from "./handDrawn.testutil";

const page = { width: 2000, height: 2000 };

/** 실제 펜처럼 촘촘히 (약 1.2px 간격) */
function dense(pts: Pt[], step = 1.2): Pt[] {
  const out: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/** 휘는 방향이 바뀐 수 (3px 간격, 아주 작은 휨은 빼고) */
function inflections(pts: Pt[]): number {
  const p = resample(pts, 3);
  let n = 0;
  let last = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const v1 = [p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]];
    const v2 = [p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]];
    const t = Math.atan2(v1[0] * v2[1] - v1[1] * v2[0], v1[0] * v2[0] + v1[1] * v2[1]);
    if (Math.abs(t) < 0.004) continue;
    const s = Math.sign(t);
    if (last && s !== last) n++;
    last = s;
  }
  return n;
}

const wave = (humps: number, amp: number) => (t: number): Pt => [humps / 2, amp * Math.sin(humps * Math.PI * t)].map((v, k) => (k ? v : v * t)) as Pt;

/** 손으로 그린 물결 여러 가지: 크기 250·400px, 떨림 0.6·1.2px, 출렁임 0.5~4% */
function hands(f: (t: number) => Pt, each = 2): Pt[][] {
  const out: Pt[][] = [];
  for (const size of [250, 400])
    for (const jitter of [0.6, 1.2])
      for (const wobble of [0.005, 0.02, 0.04])
        for (let seed = 1; seed <= each; seed++) {
          const r = rng(seed * 11 + size);
          out.push(handPath(f, { size, tilt: r() * 40, jitter, wobble, seed }));
        }
  return out;
}

describe("곡선 다듬기 v0.71: 여러 번 출렁이는 곡선", () => {
  it("두~네 번 출렁이는 물결·고리·나선을 멈추면 다듬는다 (0.70은 세 번 50%·네 번 0%)", () => {
    const rate = (f: (t: number) => Pt) => {
      const all = hands(f);
      return all.filter((px) => holdResult(px, page, 3, false)?.type === "smooth").length / all.length;
    };
    const old = (f: (t: number) => Pt) => {
      const all = hands(f);
      return all.filter((px) => smoothCurve(px)).length / all.length;
    };
    expect(rate(wave(4, 0.25))).toBeGreaterThanOrEqual(0.95);
    expect(rate(wave(6, 0.22))).toBeGreaterThanOrEqual(0.85);
    expect(old(wave(6, 0.22))).toBeLessThan(0.75);
    // 네 번 출렁임 (마루가 둥근 것)
    expect(rate(wave(8, 0.25))).toBeGreaterThanOrEqual(0.75);
    expect(old(wave(8, 0.25))).toBeLessThan(0.1);
    const loops = (t: number): Pt => [t * 2 + 0.25 * Math.cos(2 * Math.PI * 3 * t), 0.25 * Math.sin(2 * Math.PI * 3 * t)];
    expect(rate(loops)).toBeGreaterThanOrEqual(0.8);
    const spiral = (t: number): Pt => [(0.2 + 0.8 * t) * Math.cos(3 * Math.PI * t), (0.2 + 0.8 * t) * Math.sin(3 * Math.PI * t)];
    expect(rate(spiral)).toBe(1);
  });

  it("출렁임마다 베지어 하나: 다듬은 곡선은 휘는 방향이 쓴 출렁임만큼만 바뀐다 (손 모양 그대로 다듬던 0.70은 출렁임의 2~3배)", () => {
    const cases: [(t: number) => Pt, number][] = [
      [(t) => [t, 0.22 * Math.sin(2 * Math.PI * t)], 1],
      [wave(4, 0.25), 3],
      [wave(6, 0.22), 5],
      [(t) => [t * 1.5, 0.3 * Math.sin(3 * t) + 0.15 * Math.sin(7 * t + 1)], 2],
    ];
    for (const [f, want] of cases) {
      let n = 0;
      let extra = 0;
      let oldExtra = 0;
      for (const px of hands(f)) {
        const r = fairCurve(px, undefined, { wave: false });
        const o = smoothCurve(px);
        if (!r || !o) continue;
        n++;
        extra += Math.max(0, inflections(r.pts) - want);
        oldExtra += Math.max(0, inflections(o) - want);
      }
      expect(n).toBeGreaterThan(12);
      // 평균 0.5번 안쪽으로 더 (0.70은 출렁임마다 몇 번씩)
      expect(extra / n, `휘는 방향 ${want}번`).toBeLessThan(0.5);
      expect(oldExtra / n).toBeGreaterThan(Math.max(0.4, 2.5 * (extra / n)));
    }
  });

  it("짝짝이로 그린 물결(마루 높이 ±25%·간격 ±20%)은 고른 사인 물결로 — 두 끝은 쓴 끝에서 3px 안", () => {
    // 마루 높이·간격이 들쭉날쭉한 세 번 출렁임
    const amps = [1, 0.75, 1.2, 0.85, 1.1, 0.8];
    const uneven = (t: number): Pt => {
      const x = 3 * t + 0.08 * Math.sin(2 * Math.PI * 3 * t);
      const k = Math.min(5, Math.floor(t * 6));
      return [x, 0.2 * amps[k] * Math.sin(6 * Math.PI * t)];
    };
    let done = 0;
    for (const size of [260, 360])
      for (let seed = 1; seed <= 4; seed++) {
        const px = handPath(uneven, { size, tilt: seed * 17, jitter: 0.6, wobble: 0.004, seed });
        const r = fairCurve(px);
        if (r?.kind !== "wave") continue;
        done++;
        // 마루 높이: 이웃한 마루와 골 사이 높이의 절반 (기울어 잰 축에 흔들리지 않게), 처음·끝 마루(쓴 끝으로 풀어 줌)는 빼고
        const heights = (pts: Pt[]) => {
          const a = pts[0];
          const b = pts[pts.length - 1];
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const v = resample(pts, 2).map((p) => (-(p[0] - a[0]) * (b[1] - a[1]) + (p[1] - a[1]) * (b[0] - a[0])) / L);
          const ext: number[] = [];
          for (let i = 2; i < v.length - 2; i++)
            if ((v[i] > v[i - 1] && v[i] >= v[i + 1] && v[i] > v[i - 2] && v[i] >= v[i + 2]) || (v[i] < v[i - 1] && v[i] <= v[i + 1] && v[i] < v[i - 2] && v[i] <= v[i + 2])) ext.push(v[i]);
          return ext.slice(1).map((x, k) => Math.abs(x - ext[k]) / 2).slice(1, -1);
        };
        const mid = heights(r.pts);
        expect(mid.length).toBeGreaterThanOrEqual(3);
        // 쓴 마루는 0.75~1.2배로 들쭉날쭉 (amps)
        expect(Math.max(...mid) / Math.min(...mid)).toBeLessThan(1.15);
        expect(Math.hypot(r.pts[0][0] - px[0][0], r.pts[0][1] - px[0][1])).toBeLessThan(3);
        const e = px[px.length - 1];
        const b = r.pts[r.pts.length - 1];
        expect(Math.hypot(b[0] - e[0], b[1] - e[1])).toBeLessThan(3);
      }
    expect(done).toBeGreaterThanOrEqual(6);
  });

  it("한쪽 마루만 큰 물결도 축은 가운데로, 납작한 물결(마루 높이가 길이의 4~5%)도 곧은 선이 되지 않는다", () => {
    // 아래 마루 22~26, 위 마루 14~17: 변곡점만으로 축을 잡던 처음 만든 것은 축이 6px 치우쳤다 (위 25 · 아래 13)
    const amps = [22, 15, 26, 17, 24, 14];
    const base: Pt[] = Array.from({ length: 121 }, (_, i) => {
      const t = i / 120;
      const k = Math.min(5, Math.floor(t * 6));
      return [80 + 420 * t + 10 * Math.sin(2 * Math.PI * 3 * t), 150 + amps[k] * Math.sin(6 * Math.PI * t)];
    });
    for (let sd = 1; sd <= 6; sd++) {
      let seed = sd * 7;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
      const px = dense(base, 3).map((p): Pt => [p[0] + rnd(), p[1] + rnd()]);
      const r = fairCurve(px);
      expect(r?.kind).toBe("wave");
      const ys = r!.pts.map((p) => p[1] - 150);
      const ext: number[] = [];
      for (let i = 3; i < ys.length - 3; i++) if (Math.abs(ys[i]) >= Math.abs(ys[i - 3]) && Math.abs(ys[i]) > Math.abs(ys[i + 3]) && Math.abs(ys[i]) >= Math.abs(ys[i - 1]) && Math.abs(ys[i]) > Math.abs(ys[i + 1])) ext.push(ys[i]);
      const down = ext.filter((v) => v > 0);
      const up = ext.filter((v) => v < 0).map((v) => -v);
      // 아래 마루 평균과 위 마루 평균의 차이: 쓴 것 8.7px → 축이 가운데로 (최소제곱으로 맞춘 축은 그린 평균선)
      expect(down.reduce((a, b) => a + b, 0) / down.length - up.reduce((a, b) => a + b, 0) / up.length).toBeLessThan(6.5);
      expect(holdResult(px, page, 3, false)?.type).toBe("smooth");
    }
  });

  it("뗄 때마다 하는 자동 도형(wave: false)은 사인 물결로 바꾸지 않는다 — 흘려 쓴 m·w", () => {
    const px = handPath(wave(6, 0.2), { size: 300, tilt: 5, jitter: 0.5, wobble: 0.003, seed: 2 });
    expect(fairCurve(px)?.kind).toBe("wave");
    expect(fairCurve(px, undefined, { wave: false })?.kind).toBe("bezier");
  });

  it("대고 뗄 때의 짧은 갈고리는 버린다", () => {
    const arc = handPath((t) => [t, 0.3 * Math.sin(Math.PI * t) + 0.1 * Math.sin(3 * Math.PI * t)], { size: 300, tilt: 0, jitter: 0.5, wobble: 0.003, seed: 4 });
    const e = arc[arc.length - 1];
    // 끝 방향: 끝에서 15px 뒤의 점에서 (끝은 느려 점이 몰려 있다)
    const back = [...arc].reverse().find((p) => Math.hypot(p[0] - e[0], p[1] - e[1]) > 15)!;
    const d = [e[0] - back[0], e[1] - back[1]];
    const l = Math.hypot(d[0], d[1]);
    // 끝에서 뒤로 꺾인 7px 갈고리
    const hooked: Pt[] = [...arc, ...[1, 2, 3, 4].map((k): Pt => [e[0] - (d[1] / l) * 1.8 * k - (d[0] / l) * 0.6 * k, e[1] + (d[0] / l) * 1.8 * k - (d[1] / l) * 0.6 * k])];
    const r = fairCurve(hooked);
    expect(r).not.toBeNull();
    // 다듬은 곡선은 갈고리 끝까지 가지 않고 곡선 끝 근처에서 끝난다
    const end = r!.pts[r!.pts.length - 1];
    const tip = hooked[hooked.length - 1];
    expect(Math.hypot(end[0] - e[0], end[1] - e[1])).toBeLessThan(8);
    expect(Math.min(...r!.pts.map((p) => Math.hypot(p[0] - tip[0], p[1] - tip[1])))).toBeGreaterThan(4);
  });
});

describe("곡선 다듬기 v0.71: 글씨·꺾은선은 그대로", () => {
  it("지그재그·ㄱ·Z·ㄹ·Λ·ㄴ (30~280px, 떨림 0.4~1.4px, 촘촘한 점도) 99% 넘게 그대로", () => {
    const r = rng(5);
    let leaked = 0;
    let n = 0;
    for (let i = 0; i < 40; i++) {
      const s = 30 + (r() + 0.5) * 250;
      const jit = 0.4 + (r() + 0.5) * 1.0;
      const zig = handOpen(Array.from({ length: 7 }, (_, k): Pt => [(k * s) / 6, k % 2 ? s * 0.25 : 0]), { jitter: jit, bow: 0.01, seed: i + 1 });
      const shapes = [zig, ...([[[0, 0], [s, 0], [s, s]], [[0, 0], [s, 0], [0, s], [s, s]], [[0, 0], [s, 0], [s, s / 2], [0, s / 2], [0, s], [s, s]], [[0, s], [s * 0.5, 0], [s, s]], [[0, 0], [0, s], [s, s]]] as Pt[][]).map((v) => handOpen(v, { jitter: jit, bow: 0.02, seed: i + 7, tilt: r() * 60 }))];
      for (const g of shapes)
        for (const px of [g, dense(g)]) {
          n++;
          if (fairCurve(px)) leaked++;
        }
    }
    expect(leaked / n).toBeLessThan(0.01);
  });
});

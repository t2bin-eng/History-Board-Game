// 멈춤 도형 보정 — 작은 것도·곡선 다듬기 (v0.65, SPEC 검증 기록 "작은 도형·곡선 다듬기·1초"): 앱과 같은 판정(holdResult)으로
// ① 필기하듯 작게(12~40px) 그린 원·사각형·삼각형·별·화살표·직선·호·~ 가 멈추면 바뀌는지 (0.64까지 화면 28px 미만은 곧은 선만)
// ② 곡선 하나로 맞지 않는 물결·3/4 원·나선은 쓴 모양 그대로 매끈하게 다듬는지, 완만한 호는 곧게 펴지 않고 곡선으로
// ③ 곧은 선·떨린 선은 곧게, 지그재그(글씨)는 그대로
import { describe, expect, it } from "vitest";
import { handCurve, handOpen, handPath, handPolygon, pentagram, regularPts, rng, type Pt } from "./handDrawn.testutil";
import { holdResult } from "./holdShape";

const page = { width: 1000, height: 1414 };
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
function label(px0: Pt[]): string {
  const px = dense(px0);
  const xs = px.map((p) => p[0]);
  const ys = px.map((p) => p[1]);
  const small = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < 28;
  const r = holdResult(px, page, 2.5, small);
  if (!r) return "null";
  if (r.type === "line" || r.type === "smooth") return r.type;
  if (r.type === "curve") return r.straight ? "line" : "curve";
  return r.spec.kind;
}
const C: Record<string, (t: number) => Pt> = {
  arc: (t) => [Math.cos(Math.PI * (0.25 + 0.5 * t)), -Math.sin(Math.PI * (0.25 + 0.5 * t))],
  gentle6: (t) => [t, 0.24 * t * (1 - t)],
  gentle10: (t) => [t, 0.4 * t * (1 - t)],
  tilde: (t) => [t, 0.2 * Math.sin(2 * Math.PI * t)],
  wave2: (t) => [t, 0.12 * Math.sin(4 * Math.PI * t)],
  wave3: (t) => [t, 0.08 * Math.sin(6 * Math.PI * t)],
  threeQuarter: (t) => [Math.cos(1.5 * Math.PI * t), Math.sin(1.5 * Math.PI * t)],
  spiral: (t) => [(0.3 + t) * Math.cos(3 * Math.PI * t), (0.3 + t) * Math.sin(3 * Math.PI * t)],
  straight: (t) => [t, 0.08 * t * (1 - t)],
};

describe("작은 도형도 멈추면 (v0.65)", () => {
  const SIZES = [12, 18, 26, 40];
  const N = 20;
  const table: Record<string, Record<string, number>> = {};
  const put = (k: string, v: string) => {
    table[k] ??= {};
    table[k][v] = (table[k][v] ?? 0) + 1;
  };
  for (const size of SIZES) {
    const r = rng(size * 7);
    for (let i = 0; i < N; i++) {
      const o = { size, round: (r() + 0.5) * 0.2, bow: (r() + 0.5) * 0.03, start: r() + 0.5, close: 0.95 + (r() + 0.5) * 0.1, tilt: (r() + 0.5) * 20 - 10, jitter: 0.3 + (r() + 0.5) * 0.5, wobble: 0.01, seed: i + 1 };
      const tilt = o.tilt * 9;
      const L = size;
      put("원", label(handCurve((t) => [Math.cos(t * 2 * Math.PI), Math.sin(t * 2 * Math.PI)], o)));
      put("사각형", label(handPolygon([[-1, -0.6], [1, -0.6], [1, 0.6], [-1, 0.6]], o)));
      put("삼각형", label(handPolygon(regularPts(3, -90), o)));
      put("별", label(handPolygon(pentagram(), { ...o, round: o.round * 0.3 })));
      put("화살표", label(handOpen([[-L / 2, 0], [L / 2, 0], [L / 2 - L * 0.3, -L * 0.25], [L / 2, 0], [L / 2 - L * 0.3, L * 0.25]], { jitter: o.jitter, bow: 0.01, seed: i + 1, tilt })));
      put("직선", label(handOpen([[-L / 2, 0], [L / 2, 0]], { jitter: o.jitter, bow: 0.02, seed: i + 1, tilt })));
      put("떨린 직선", label(handPath((t) => [t, 0], { size, tilt, jitter: o.jitter + 0.3, wobble: 0.012, seed: i + 1, step: 1.2 })));
      put("호", label(handPath(C.arc, { size, tilt, jitter: o.jitter, wobble: 0.005, seed: i + 1, step: 1.2 })));
      put("~", label(handPath(C.tilde, { size, tilt, jitter: o.jitter, wobble: 0.005, seed: i + 1, step: 1.2 })));
    }
  }
  const hit = (k: string, ...ok: string[]) => ok.reduce((n, v) => n + (table[k]?.[v] ?? 0), 0);
  const M = SIZES.length * N;

  it("결과표", () => {
    console.log(Object.entries(table).map(([k, v]) => `${k.padEnd(8)} ${Object.entries(v).sort((a, b) => b[1] - a[1]).map(([a, b]) => `${a}:${b}`).join(" ")}`).join("\n"));
  });

  it("12~40px 원·화살표·직선·호·~ 는 95% 넘게, 사각형 90%, 삼각형·별 80% 넘게 그 모양으로 (0.64까지 28px 미만은 곧은 선만)", () => {
    expect(hit("원", "ellipse")).toBeGreaterThanOrEqual(0.95 * M);
    expect(hit("사각형", "rect")).toBeGreaterThanOrEqual(0.9 * M);
    expect(hit("별", "star")).toBeGreaterThanOrEqual(0.8 * M);
    expect(hit("삼각형", "triangle", "polygon")).toBeGreaterThanOrEqual(0.8 * M);
    expect(hit("화살표", "arrow")).toBeGreaterThanOrEqual(0.95 * M);
    expect(hit("직선", "line")).toBeGreaterThanOrEqual(0.95 * M);
    expect(hit("떨린 직선", "line")).toBeGreaterThanOrEqual(0.95 * M);
    expect(hit("호", "curve")).toBeGreaterThanOrEqual(0.95 * M);
    expect(hit("~", "curve", "smooth")).toBeGreaterThanOrEqual(0.95 * M);
  });
});

describe("곡선 다듬기 (v0.65)", () => {
  const N = 30;
  const res: Record<string, Record<string, number>> = {};
  for (const name of ["gentle6", "gentle10", "arc", "wave2", "wave3", "threeQuarter", "spiral", "straight"]) {
    const r = rng(name.length * 13);
    for (let i = 0; i < N; i++) {
      const k = label(handPath(C[name], { size: 120 + (r() + 0.5) * 300, tilt: (r() + 0.5) * 360, jitter: 0.5 + (r() + 0.5) * 1.2, wobble: (r() + 0.5) * 0.01, seed: i + 1 }));
      res[name] ??= {};
      res[name][k] = (res[name][k] ?? 0) + 1;
    }
  }
  const got = (k: string, v: string) => res[k]?.[v] ?? 0;

  it("결과표", () => {
    console.log(Object.entries(res).map(([k, v]) => `${k.padEnd(13)} ${JSON.stringify(v)}`).join("\n"));
  });

  it("완만한 호(6%·10%)는 대부분 곧게 펴지 않고 곡선, 물결·3/4 원·나선은 다듬은 곡선, 곧은 선은 곧게", () => {
    // 6%는 손떨림과 가까워 몇은 곧은 선 (0.64까지는 모두 곧은 선)
    expect(got("gentle6", "curve") + got("gentle6", "smooth")).toBeGreaterThanOrEqual(0.8 * N);
    expect(got("gentle10", "curve")).toBe(N);
    expect(got("arc", "curve")).toBe(N);
    expect(got("wave2", "smooth")).toBeGreaterThanOrEqual(0.95 * N);
    // 세 번 출렁이는 물결은 마루가 뾰족해 꺾임으로 보이는 것이 많다 (그대로 남음 — 지그재그와 가리려고)
    expect(got("wave3", "smooth")).toBeGreaterThanOrEqual(0.75 * N);
    expect(got("threeQuarter", "smooth")).toBe(N);
    expect(got("spiral", "smooth")).toBe(N);
    expect(got("straight", "line")).toBe(N);
  });

  it("다듬은 곡선은 들쭉날쭉이 거의 없고(방향 변화 이웃 차 4° 안), 끝은 쓴 자리에서 5px 안", () => {
    const rough = (ps: Pt[]) => {
      const out: Pt[] = [ps[0]];
      let acc = 0;
      for (let i = 1; i < ps.length; i++) {
        acc += Math.hypot(ps[i][0] - ps[i - 1][0], ps[i][1] - ps[i - 1][1]);
        if (acc >= 3) {
          out.push(ps[i]);
          acc = 0;
        }
      }
      const ang = out.slice(1).map((p, i) => Math.atan2(p[1] - out[i][1], p[0] - out[i][0]));
      let s = 0;
      for (let i = 2; i < ang.length; i++) {
        const d1 = Math.atan2(Math.sin(ang[i] - ang[i - 1]), Math.cos(ang[i] - ang[i - 1]));
        const d0 = Math.atan2(Math.sin(ang[i - 1] - ang[i - 2]), Math.cos(ang[i - 1] - ang[i - 2]));
        s += Math.abs(d1 - d0);
      }
      return ((s / Math.max(1, ang.length - 2)) * 180) / Math.PI;
    };
    for (const name of ["wave2", "threeQuarter", "spiral"]) {
      const pts = dense(handPath(C[name], { size: 250, tilt: 20, jitter: 1.2, wobble: 0.005, seed: 3 }));
      const r = holdResult(pts, page, 2.5, false);
      expect(r?.type, name).toBe("smooth");
      if (r?.type !== "smooth") continue;
      expect(rough(pts), name).toBeGreaterThan(20);
      expect(rough(r.pts), name).toBeLessThan(4);
      expect(Math.hypot(r.pts[0][0] - pts[0][0], r.pts[0][1] - pts[0][1]), name).toBeLessThan(5);
      const [e, f] = [r.pts[r.pts.length - 1], pts[pts.length - 1]];
      expect(Math.hypot(e[0] - f[0], e[1] - f[1]), name).toBeLessThan(5);
    }
  });

  it("지그재그·꺾은 글씨(ㄱ·Z·ㄹ)는 다듬지 않는다", () => {
    const r = rng(5);
    for (let i = 0; i < 20; i++) {
      const s = 60 + (r() + 0.5) * 200;
      const zig = handOpen(Array.from({ length: 7 }, (_, k): Pt => [(k * s) / 6, k % 2 ? s * 0.25 : 0]), { jitter: 0.8, bow: 0.01, seed: i + 1 });
      expect(label(zig)).not.toBe("smooth");
      for (const g of [[[0, 0], [s, 0], [s, s]], [[0, 0], [s, 0], [0, s], [s, s]], [[0, 0], [s, 0], [s, s / 2], [0, s / 2], [0, s], [s, s]]] as Pt[][])
        expect(label(handOpen(g, { jitter: 0.8, bow: 0.01, seed: i + 7 }))).not.toBe("smooth");
    }
  });
});

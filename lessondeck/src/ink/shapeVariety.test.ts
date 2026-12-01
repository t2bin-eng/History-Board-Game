// 도형 보정 넓히기 (v0.62, SPEC 검증 기록 "도형 보정 — 더 많은 도형·두 획 화살표"): 손그림 도형(둥근 꼭짓점·휜 변·
// 아무 데서 시작·덜 닫음/지나침·기울기·떨림·크게 출렁임·크기)을 멈춤 도형 보정과 같은 길(guessHoldShape)로 알아보고,
// 도형마다 맞힌 수와 다른 도형이 된 수를 센다. 원이 사각형이 되는 것처럼 엉뚱한 도형으로 바뀌는 것은 거의 없어야 한다(모르면 그대로가 낫다).
import { describe, expect, it } from "vitest";
import { blockArrow, handCurve, handPolygon, heartCurve, pentagram, regularPts, rng, type HandOpts, type Pt } from "./handDrawn.testutil";
import { guessHoldShape } from "./holdShape";
import { recognizeShape } from "./shapeRecognize";

const page = { width: 1000, height: 1414 };

/** 알아본 이름: 도형 종류, 이름 있는 다각형(form), 그 밖 다각형은 poly + 꼭짓점 수, 바꾸지 않으면 null */
function label(pts: Pt[]): string {
  const g = guessHoldShape(pts, page, 2, false);
  if (!g) return "null";
  if (g.type === "line") return "line";
  if (g.type === "curve") return `curve-${g.spec.kind}`;
  const form = recognizeShape(pts)?.form;
  if (form) return form;
  return g.spec.kind === "polygon" ? `poly${g.spec.pts?.length}` : g.spec.kind;
}

const SHAPES: Record<string, { gen: (o: HandOpts) => Pt[]; ok: string[]; tiltRange?: number }> = {
  원: { gen: (o) => handCurve((t) => [Math.cos(t * 2 * Math.PI), Math.sin(t * 2 * Math.PI)], o), ok: ["ellipse"] },
  타원: { gen: (o) => handCurve((t) => [Math.cos(t * 2 * Math.PI), 0.55 * Math.sin(t * 2 * Math.PI)], o), ok: ["ellipse"] },
  사각형: { gen: (o) => handPolygon([[-1, -0.6], [1, -0.6], [1, 0.6], [-1, 0.6]], o), ok: ["rect"] },
  정사각형: { gen: (o) => handPolygon([[-1, -1], [1, -1], [1, 1], [-1, 1]], o), ok: ["rect"] },
  삼각형: { gen: (o) => handPolygon(regularPts(3, -90), o), ok: ["triangle", "poly3"] },
  직각삼각형: { gen: (o) => handPolygon([[-1, -1], [1, 1], [-1, 1]], o), ok: ["rtriangle"] },
  // 아무 방향으로 돌린 직각삼각형 (v0.64): 빗변이 가로이고 꼭대기가 가운데면 이등변삼각형(triangle)으로 — 같은 모양
  "직각삼각형(돌림)": { gen: (o) => handPolygon([[1, -1], [1, 1], [-1, 1]], o), ok: ["rtriangle", "triangle"], tiltRange: 360 },
  마름모: { gen: (o) => handPolygon(regularPts(4, -90).map(([x, y]): Pt => [x * 0.8, y]), o), ok: ["diamond"] },
  오각형: { gen: (o) => handPolygon(regularPts(5, -90), o), ok: ["pentagon", "poly5"] },
  육각형: { gen: (o) => handPolygon(regularPts(6, 0), o), ok: ["hexagon", "poly6"] },
  "별(테두리)": { gen: (o) => handPolygon(regularPts(10, -90, [1, 0.4]), { ...o, round: o.round * 0.3 }), ok: ["star"] },
  "별(한 번에)": { gen: (o) => handPolygon(pentagram(), { ...o, round: o.round * 0.3 }), ok: ["star"] },
  평행사변형: { gen: (o) => handPolygon([[-0.7, -0.6], [1.3, -0.6], [0.7, 0.6], [-1.3, 0.6]], o), ok: ["parallelogram"] },
  사다리꼴: { gen: (o) => handPolygon([[-0.6, -0.6], [0.6, -0.6], [1, 0.6], [-1, 0.6]], o), ok: ["trapezoid"] },
  하트: { gen: (o) => handCurve(heartCurve, o), ok: ["heart"] },
  "블록 화살표": { gen: (o) => handPolygon(blockArrow(), { ...o, round: o.round * 0.4 }), ok: ["blockarrow"], tiltRange: 360 },
};

/** 글씨·낙서: 바뀌면 안 된다 */
const WRITING: Record<string, (o: HandOpts) => Pt[]> = {
  "8": (o) => handCurve((t) => [Math.sin(t * 2 * Math.PI), Math.sin(t * 4 * Math.PI) * 0.5], o),
  "흘림 ㄹ": (o) => handPolygon([[0, 0], [1, 0], [1, 0.5], [0, 0.5], [0, 1], [1, 1], [1, 1.02], [0, 1.02], [0, 0.52], [1, 0.52], [1, 0.02], [0, 0.02]], { ...o, round: 0.05 }),
  "고리 e": (o) => handCurve((t) => [Math.cos(t * 2 * Math.PI) * 0.6 + t * 1.2, Math.sin(t * 2 * Math.PI) * 0.6], o),
};

const N = 40;
function opts(r: () => number, i: number, tiltRange = 24): HandOpts {
  return {
    size: 80 + (r() + 0.5) * 220,
    round: (r() + 0.5) * 0.25,
    bow: (r() + 0.5) * 0.04,
    start: r() + 0.5,
    close: 0.93 + (r() + 0.5) * 0.15,
    tilt: tiltRange >= 360 ? (r() + 0.5) * 360 : (r() + 0.5) * tiltRange - tiltRange / 2,
    jitter: 0.5 + (r() + 0.5) * 2,
    wobble: (r() + 0.5) * 0.025,
    seed: i + 1,
  };
}

describe("손그림 도형 알아보기 (v0.62)", () => {
  const table: Record<string, Record<string, number>> = {};
  for (const [name, s] of Object.entries(SHAPES)) {
    const r = rng(name.length * 131 + name.charCodeAt(0));
    const counts: Record<string, number> = {};
    for (let i = 0; i < N; i++) {
      const l = label(s.gen(opts(r, i, s.tiltRange)));
      counts[l] = (counts[l] ?? 0) + 1;
    }
    table[name] = counts;
  }
  const hit = (name: string) => SHAPES[name].ok.reduce((n, k) => n + (table[name][k] ?? 0), 0);
  const wrong = (name: string) => N - hit(name) - (table[name].null ?? 0);

  it("혼동표", () => {
    console.log(Object.entries(table).map(([k, v]) => `${k.padEnd(8)} ${Object.entries(v).sort((a, b) => b[1] - a[1]).map(([a, b]) => `${a}:${b}`).join(" ")}`).join("\n"));
    // 원·타원은 모두 원, 사각형도 모두 사각형 (원이 사각형이 되지 않는다)
    expect(hit("원")).toBe(N);
    expect(hit("타원")).toBe(N);
    expect(hit("사각형")).toBe(N);
    expect(hit("정사각형")).toBe(N);
  });

  it("새로 알아보는 도형: 별(두 가지)·마름모·오각형·평행사변형·사다리꼴·하트 95% 넘게, 육각형·블록 화살표 85%, 삼각형 80%", () => {
    for (const name of ["별(테두리)", "별(한 번에)", "마름모", "오각형", "평행사변형", "사다리꼴", "하트"]) expect(hit(name), name).toBeGreaterThanOrEqual(0.95 * N);
    for (const name of ["육각형", "블록 화살표"]) expect(hit(name), name).toBeGreaterThanOrEqual(0.85 * N);
    for (const name of ["삼각형", "직각삼각형"]) expect(hit(name), name).toBeGreaterThanOrEqual(0.8 * N);
    // 직각삼각형 (v0.64): 도형 목록의 "직각삼각형"으로
    for (const name of ["직각삼각형", "직각삼각형(돌림)"]) expect(hit(name), name).toBeGreaterThanOrEqual(0.9 * N);
  });

  it("엉뚱한 도형으로 바뀌는 것은 모두 합쳐 1% 안 (모르면 그대로)", () => {
    const total = Object.keys(SHAPES).reduce((n, k) => n + wrong(k), 0);
    expect(total).toBeLessThanOrEqual(Math.ceil(0.01 * N * Object.keys(SHAPES).length));
  });

  it("글씨·낙서(8·흘림 ㄹ·고리)는 바뀌지 않는다", () => {
    for (const [name, gen] of Object.entries(WRITING)) {
      const r = rng(name.length * 77 + 3);
      for (let i = 0; i < N; i++) expect(label(gen(opts(r, i))), name).toBe("null");
    }
  });
});

describe("직각삼각형 (v0.64): 알아본 도형이 그린 꼭짓점에 맞는다 (돌린 방향·뒤집힌 방향 모두)", () => {
  it("직각 꼭짓점이 어디든, 기울어도 꼭짓점 셋이 크기의 8% 안 (둥근 꼭짓점·떨림 — 방향이 틀리면 30% 넘게)", async () => {
    const { shapePathsPx } = await import("./shapes");
    let worst = 0;
    const unit: Pt[][] = [
      [[0, 0], [0, 1], [1.4, 1]],
      [[0, 0], [1.4, 0], [1.4, 1]],
      [[1.4, 0], [0, 1], [1.4, 1]],
      [[0, 0], [1.4, 0], [0, 1]],
    ];
    for (const tri of unit) {
      for (const tilt of [0, 20, -35, 90, 160]) {
        const t = (tilt * Math.PI) / 180;
        const V = tri.map(([x, y]): Pt => [300 + 150 * (x * Math.cos(t) - y * Math.sin(t)), 300 + 150 * (x * Math.sin(t) + y * Math.cos(t))]);
        const g = recognizeShape(handPolygon(V.map(([x, y]): Pt => [x / 150, y / 150]), { size: 210, round: 0.05, bow: 0.005, start: 0.3, close: 1, tilt: 0, jitter: 0.6, wobble: 0.002, seed: 3 }));
        expect(g?.kind, `${JSON.stringify(tri)} ${tilt}°`).toMatch(/rtriangle|triangle/);
        if (g?.kind !== "rtriangle") continue;
        // 손그림은 크기를 긴 쪽 210으로 맞춘다 → 꼭짓점 비교는 모양 둘레가 그린 꼭짓점을 지나는지로
        const path = shapePathsPx({ kind: "rtriangle", cx: g.cx, cy: g.cy, w: g.w, h: g.h, rot: g.rot }, { width: 1, height: 1 }, 0)[0];
        const corners = [path[0], path[1], path[2]];
        const xs = V.map((p) => p[0]);
        const ys = V.map((p) => p[1]);
        const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
        const k = 210 / span;
        const cx0 = (Math.max(...xs) + Math.min(...xs)) / 2;
        const cy0 = (Math.max(...ys) + Math.min(...ys)) / 2;
        const drawn = V.map(([x, y]): Pt => [(x - cx0) * k, (y - cy0) * k]);
        const gx = (Math.max(...corners.map((c) => c[0])) + Math.min(...corners.map((c) => c[0]))) / 2;
        const gy = (Math.max(...corners.map((c) => c[1])) + Math.min(...corners.map((c) => c[1]))) / 2;
        for (const d of drawn) {
          const near = Math.min(...corners.map((c) => Math.hypot(c[0] - gx - d[0], c[1] - gy - d[1])));
          worst = Math.max(worst, near / 210);
          expect(near / 210, `${JSON.stringify(tri)} ${tilt}°`).toBeLessThan(0.08);
        }
      }
    }
    console.log(`직각삼각형 꼭짓점 가장 먼 ${(worst * 100).toFixed(1)}%`);
  });
});

import { describe, expect, it } from "vitest";
import { parseSizes, TOOL_SIZES, type Placed } from "../lib/mathTools";
import { lineSpec, makeShapeStroke } from "../ink/shapes";
import type { ShapeSpec } from "../ink/types";
import { alignTool, dockTool, edgePoint, edgeSpot, hinge, nearEdge, nearPoint, pxPerCm, snapPoints, snapTurn, tiltLabel, toLocal, toolEdges, toWorld, triangle } from "./instruments";

const PAGE = { width: 840, height: 1188 };
const U = 40;
const tool = (patch: Partial<Placed> = {}): Placed => ({ kind: "ruler", x: 10, y: 10, rot: 0, size: 15, ...patch });
const shape = (spec: ShapeSpec) => makeShapeStroke(Math.random().toString(36), spec, { tool: "pen", color: "#111111", width: 2 }, PAGE);
const line = (a: [number, number], b: [number, number]) => shape(lineSpec("line", [a[0] * U, a[1] * U], [b[0] * U, b[1] * U], PAGE));
const circle = (x: number, y: number, r: number) => shape({ kind: "ellipse", cx: (x * U) / PAGE.width, cy: (y * U) / PAGE.height, w: (2 * r * U) / PAGE.width, h: (2 * r * U) / PAGE.width, rot: 0 });

describe("자·삼각자·각도기·컴퍼스", () => {
  it("1cm: 세로 종이는 가로 21cm, 가로 종이는 29.7cm", () => {
    expect(pxPerCm(PAGE)).toBe(40);
    expect(pxPerCm({ width: 1188, height: 840 })).toBeCloseTo(40);
  });
  it("돌린 도구의 안·밖 좌표", () => {
    const t = tool({ rot: 90 });
    expect(toWorld(t, [1, 0])[0]).toBeCloseTo(10);
    expect(toWorld(t, [1, 0])[1]).toBeCloseTo(11);
    const p = toLocal(t, toWorld(t, [2, -3]));
    expect(p[0]).toBeCloseTo(2);
    expect(p[1]).toBeCloseTo(-3);
  });
  it("삼각자의 각과 변, 바깥쪽", () => {
    for (const [kind, size] of [["set45", 12], ["set30", 14]] as const)
      for (const flip of [undefined, true] as const) {
        const t = tool({ kind, size, flip });
        const [a, b, c] = triangle(t);
        const len = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1]);
        expect(len(b, c)).toBeCloseTo(size);
        expect(len(a, b) ** 2 + len(a, c) ** 2).toBeCloseTo(size ** 2);
        expect(len(a, c)).toBeCloseTo(kind === "set30" ? size / 2 : size / Math.SQRT2);
        for (const e of toolEdges(t)) {
          expect(Math.hypot(...e.n)).toBeCloseTo(1);
          // 무게중심(원점)은 모든 변의 안쪽
          expect(e.a[0] * e.n[0] + e.a[1] * e.n[1]).toBeGreaterThan(0);
          expect((e.b[0] - e.a[0]) * e.n[0] + (e.b[1] - e.a[1]) * e.n[1]).toBeCloseTo(0);
        }
      }
  });
  it("변 가까이만 잡고, 눈금 변은 1mm에 붙는다", () => {
    const t = tool();
    expect(nearEdge(t, [0, -0.3], 0.35)).toBe(0);
    expect(nearEdge(t, [0, 1.2], 0.35)).toBeNull();
    expect(nearEdge(t, [0, 2.5], 0.35)).toBe(1);
    const [top] = toolEdges(t);
    expect(edgeSpot(top, [-4.4712, -0.2])).toBeCloseTo(3);
    expect(edgeSpot(top, [-20, 0])).toBe(0);
    expect(edgeSpot(top, [20, 0])).toBe(15);
    expect(edgePoint(top, 3, 0.05)).toEqual([-4.5, -0.05]);
    // 점이 가까우면 점에
    expect(edgeSpot(top, [-4.45, 0], [[-4.53, 0.1]])).toBeCloseTo(2.97);
  });
  it("돌리기는 15°마다 붙고, 기울기는 시계 반대 방향으로 읽는다", () => {
    expect(snapTurn(31.2)).toBe(30);
    expect(snapTurn(37.3)).toBe(37.5);
    expect(snapTurn(181)).toBe(-180);
    expect(tiltLabel(tool({ rot: -30 }))).toBe(30);
    expect(tiltLabel(tool({ rot: 30 }))).toBe(150);
    expect(tiltLabel(tool({ kind: "set45", rot: 30 }))).toBe(-30);
  });
  it("삼각자를 자에 대면 딱 붙는다 (평행선)", () => {
    const ruler = tool({ rot: 30 });
    // 자의 눈금 변(위쪽)에 삼각자의 밑변을 조금 띄우고 2° 비틀어서
    const t = tool({ kind: "set45", size: 12, rot: 32 });
    const [e] = toolEdges(t);
    const mid = toWorld(ruler, [0, -0.2]);
    const base = toWorld(t, [(e.a[0] + e.b[0]) / 2, e.a[1]]);
    const got = dockTool({ ...t, x: t.x + mid[0] - base[0], y: t.y + mid[1] - base[1] }, [ruler])!;
    expect(got.rot).toBeCloseTo(30);
    for (const p of [e.a, e.b]) expect(toLocal(ruler, toWorld(got, p))[1]).toBeCloseTo(0);
    expect(dockTool(tool({ kind: "set45", size: 12, x: 30 }), [ruler])).toBeNull();
  });
  it("점에 맞추기: 하나면 닿게, 둘이면 두 점을 지나게", () => {
    const t = tool();
    const one = alignTool(t, [[8, 9.85]])!;
    expect(one).toMatchObject({ rot: 0, x: 10 });
    expect(one.y).toBeCloseTo(9.85);
    const two = alignTool(t, [[5, 9.9], [14, 10.15]])!;
    for (const p of [[5, 9.9], [14, 10.15]] as [number, number][]) expect(toLocal(two, p)[1]).toBeCloseTo(0);
    expect(alignTool(t, [[8, 7]])).toBeNull();
  });
  it("달라붙을 점: 선 끝, 원의 중심, 두 원이 만나는 점, 콕 찍은 점", () => {
    const dot = { id: "d", tool: "pen" as const, color: "#111111", width: 3, points: [[0.5, 0.5, 0.5], [0.501, 0.5005, 0.5]] as [number, number, number][] };
    const pts = snapPoints([line([4, 10], [10, 10]), circle(4, 10, 6), circle(10, 10, 6), dot], PAGE);
    const has = (x: number, y: number) => expect(nearPoint([x, y], pts, 0.03), `${x},${y}`).not.toBeNull();
    has(4, 10);
    has(10, 10);
    // 정삼각형의 꼭짓점
    has(7, 10 - 3 * Math.sqrt(3));
    has(7, 10 + 3 * Math.sqrt(3));
    has(10.5, 14.85);
    expect(nearPoint([15, 3], pts)).toBeNull();
  });
  it("컴퍼스 꼭지는 반지름이 커질수록 낮아진다", () => {
    expect(hinge(1)[1]).toBeLessThan(hinge(8)[1]);
    expect(hinge(15)[1]).toBeCloseTo(-1.7);
  });
  it("기억한 크기 확인", () => {
    const first = Object.fromEntries(Object.entries(TOOL_SIZES).map(([k, v]) => [k, v[0]]));
    expect(parseSizes(null)).toEqual(first);
    expect(parseSizes("{")).toEqual(first);
    expect(parseSizes('{"ruler": 20, "compass": 99, "protractor": "5"}')).toEqual({ ...first, ruler: 20 });
  });
});

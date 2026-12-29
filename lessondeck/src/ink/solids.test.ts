import { describe, expect, it } from "vitest";
import { eraseStrokeArea } from "./eraser";
import { transformStrokes } from "./selection";
import { defaultShape, dragShape, makeShapeStroke, shapeDistance, shapeName, shapePathsPx, SHAPE_NAMES, type ShapePick } from "./shapes";
import { dashed, hullFaces, solidAspect, solidLines, SOLID_KINDS } from "./solids";
import type { ShapeSpec, Stroke } from "./types";

const PAGE = { width: 1000, height: 1400 };
const style = { tool: "pen" as const, color: "#111111", width: 3 };
const make = (kind: ShapePick) => makeShapeStroke("a", defaultShape(kind, [500, 700], PAGE), style, PAGE) as Stroke & { shape: ShapeSpec };

describe("입체 도형", () => {
  it("모두 상자에 꽉 차고, 가려진 선이 있다", () => {
    for (const { kind } of SOLID_KINDS)
      for (const [w, h] of [[200, 200 * solidAspect(kind)], [120, 300], [300, 120]]) {
        const { front, back } = solidLines(kind, w, h);
        const xs = front.flat().map((p) => p[0]);
        const ys = front.flat().map((p) => p[1]);
        expect(Math.min(...xs), kind).toBeCloseTo(-w / 2, 0);
        expect(Math.max(...xs), kind).toBeCloseTo(w / 2, 0);
        expect(Math.min(...ys), kind).toBeCloseTo(-h / 2, 0);
        expect(Math.max(...ys), kind).toBeCloseTo(h / 2, 0);
        expect(back.length, kind).toBeGreaterThan(0);
        expect([...front, ...back].flat(2).every(Number.isFinite), kind).toBe(true);
      }
  });

  it("다면체의 보이는·가려진 모서리 수 (늘여도 그대로)", () => {
    const edges = { cube: [9, 3], cuboid: [9, 3], prism3: [8, 1], prism5: [10, 5], prism6: [13, 5], pyramid3: [5, 1], pyramid4: [5, 3], pyramid5: [7, 3], pyramid6: [7, 5], frustum3: [8, 1], frustum4: [9, 3], tetra: [5, 1], octa: [8, 4], dodeca: [20, 10], icosa: [18, 12] } as const;
    for (const [kind, [front, back]] of Object.entries(edges))
      for (const h of [80, 200, 420]) {
        const s = solidLines(kind as keyof typeof edges, 200, h);
        expect([s.front.length + s.back.length, kind]).toEqual([front + back, kind]);
        expect([s.front.length, kind, h]).toEqual([front, kind, h]);
      }
  });

  it("면 찾기: 정육면체 6면·모두 네모, 바깥에서 시계 반대 방향", () => {
    const v = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z): [number, number, number] => [x, y, z])));
    const faces = hullFaces(v);
    expect(faces.map((f) => f.length)).toEqual([4, 4, 4, 4, 4, 4]);
    for (const f of faces) {
      const [a, b, c] = f.map((i) => v[i]);
      const u = b.map((x, i) => x - a[i]);
      const w = c.map((x, i) => x - a[i]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      expect(n[0] * a[0] + n[1] * a[1] + n[2] * a[2]).toBeGreaterThan(0);
    }
  });

  it("점선: 두 끝에 선이 있고 끊긴 간격이 고르다", () => {
    const d = dashed([[0, 0], [100, 0]], 9, 9);
    expect(d[0][0]).toEqual([0, 0]);
    expect(d.at(-1)!.at(-1)![0]).toBeCloseTo(100);
    const gaps = d.slice(1).map((s, i) => s[0][0] - d[i].at(-1)![0]);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1e-6);
    expect(gaps[0]).toBeGreaterThan(7);
    expect(dashed([[0, 0], [5, 0]], 9, 9)).toEqual([[[0, 0], [5, 0]]]);
  });

  it("도형 획: 가려진 선은 점선으로, 저장하는 점에는 모서리만, 감추기", () => {
    const s = make("cube");
    expect(shapeName(s.shape)).toBe("정육면체");
    expect(s.points.length).toBe(24);
    const shown = shapePathsPx(s.shape, PAGE, 3);
    expect(shown.length).toBeGreaterThan(9 + 3 * 5);
    expect(shapePathsPx({ ...s.shape, back: "none" }, PAGE, 3).length).toBe(9);
    // 앞면 왼쪽 모서리 위
    expect(shapeDistance(s, 380, 750, PAGE)).toBeLessThan(2);
  });

  it("올가미로 옮기고 키워도 같은 입체", () => {
    const [t] = transformStrokes([make("cone")], [2, 0, 0, 2, 10, 20], PAGE);
    expect(t.shape).toMatchObject({ kind: "solid", solid: "cone" });
    expect(t.shape!.w).toBeCloseTo(0.48);
  });

  it("부분 지우개: 닿은 모서리만 잘리고 없던 선이 생기지 않는다", () => {
    const s = make("cube");
    const lines = shapePathsPx(s.shape, PAGE, 3);
    const [a, b] = lines[0];
    let n = 0;
    const left = eraseStrokeArea(s, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 8, PAGE, () => `n${n++}`)!;
    expect(left.length).toBeGreaterThanOrEqual(lines.length);
    expect(left.every((x) => !x.shape && x.fixedWidth)).toBe(true);
    // 남은 점은 모두 원래 선 위
    for (const q of left.flatMap((x) => x.points)) expect(shapeDistance(s, q[0] * PAGE.width, q[1] * PAGE.height, PAGE)).toBeLessThan(0.5);
    expect(eraseStrokeArea(s, 20, 20, 8, PAGE, () => "x")).toBeNull();
  });
});

describe("끌어 그리기", () => {
  it("구·정육면체·정다면체는 늘어나지 않고, 직육면체·원기둥은 끈 대로", () => {
    for (const k of ["sphere", "cube", "tetra", "octa", "dodeca", "icosa", "hemisphere"] as const) {
      const s = dragShape(k, [100, 100], [200, 400], PAGE);
      expect(s.h / s.w).toBeCloseTo(solidAspect(k));
      expect(s.h * PAGE.width).toBeCloseTo(300);
    }
    for (const k of ["cuboid", "cylinder", "cone", "prism6"] as const) {
      const s = dragShape(k, [100, 100], [200, 400], PAGE);
      expect([s.w * PAGE.width, s.h * PAGE.width].map(Math.round)).toEqual([100, 300]);
    }
  });
});

describe("부채꼴·호", () => {
  it("댄 곳이 중심, 끈 거리가 반지름", () => {
    const s = dragShape("sector", [500, 700], [700, 700], PAGE);
    expect(s).toMatchObject({ kind: "sector", cx: 0.5, cy: 0.5, w: 0.4, h: 0.4, arc: [-30, 60] });
    const [path] = shapePathsPx(s, PAGE, 3);
    expect(path[0]).toEqual([500, 700]);
    expect(Math.max(...path.map((p) => p[0]))).toBeCloseTo(700);
  });

  it("호는 두 반지름 없이", () => {
    const [path] = shapePathsPx({ kind: "arc", cx: 0.5, cy: 0.5, w: 0.2, h: 0.2, rot: 0, arc: [0, -90] }, PAGE, 3);
    expect(path[0]).toEqual([600, 700]);
    expect(path.at(-1)![0]).toBeCloseTo(500);
    expect(path.at(-1)![1]).toBeCloseTo(600);
  });

  it("모든 도형에 이름이 있다", () => expect(Object.values(SHAPE_NAMES).every(Boolean)).toBe(true));
});

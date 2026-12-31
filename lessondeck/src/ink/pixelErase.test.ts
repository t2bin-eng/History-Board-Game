import { describe, expect, it } from "vitest";
import { strokeSide } from "../doc/pageCut";
import { eraseStrokeArea, readEraserMode } from "./eraser";
import { strokeHitsCircle, strokeToSvgPath } from "./geometry";
import { pixelErase } from "./pixelErase";
import { flattenPath, inRings } from "./rings";
import { frameOf, insideRatio, rewidthStrokes, strokesBounds, transformStrokes } from "./selection";
import { shiftStroke, shiftedView } from "./shift";
import { lineSpec, makeShapeStroke } from "./shapes";
import type { InkPoint, Stroke } from "./types";

const page = { width: 800, height: 1000 };
const all = () => true;
const ids = () => {
  let n = 0;
  return () => `n${++n}`;
};
/** y=500px에 가로로 그은 굵기 w px 획 */
const bar = (w: number, over: Partial<Stroke> = {}): Stroke => ({
  id: "a",
  tool: "highlighter",
  color: "#ffd43b",
  width: (w * 1000) / page.width,
  points: Array.from({ length: 61 }, (_, i): InkPoint => [(100 + i * 10) / page.width, 0.5, 0.5]),
  ...over,
});
/** 이 자리(px)에 잉크가 있는지: 그리는 경로 그대로 (nonzero) */
const outlines = new WeakMap<Stroke, [number, number][][]>();
const inkAt = (s: Stroke, x: number, y: number) => {
  let wind = 0;
  if (!outlines.has(s)) outlines.set(s, flattenPath(strokeToSvgPath(s, page), 0.05));
  for (const ring of outlines.get(s)!)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[j];
      const [bx, by] = ring[i];
      const side = (bx - ax) * (y - ay) - (x - ax) * (by - ay);
      if (ay <= y && by > y && side > 0) wind++;
      else if (ay > y && by <= y && side < 0) wind--;
    }
  return wind !== 0;
};
const anyInk = (list: Stroke[], x: number, y: number) => list.some((s) => inkAt(s, x, y));

describe("픽셀 지우개 (v1.2)", () => {
  it("닿지 않으면 null (상자만 겹쳐도)", () => {
    expect(pixelErase([bar(20)], [{ x: 400, y: 530 }], 10, page, all, ids())).toBeNull();
    const diagonal = bar(4, { points: [[0.1, 0.1, 0.5], [0.5, 0.5, 0.5], [0.9, 0.9, 0.5]] });
    expect(pixelErase([diagonal], [{ x: 600, y: 200 }], 20, page, all, ids())).toBeNull();
  });

  it("굵은 획의 위쪽 가장자리만 깎인다: 하나로 이어진 채, 지우개 모양 그대로", () => {
    const s = bar(40);
    // 획은 y 480~520. 지우개 반지름 10을 y=480 줄을 따라 300→500
    const next = pixelErase([s], [{ x: 300, y: 480 }, { x: 400, y: 480 }, { x: 500, y: 480 }], 10, page, all, ids())!;
    expect(next).toHaveLength(1);
    expect(next[0].id).toBe("a");
    expect(next[0].tool).toBe("highlighter");
    for (const x of [295, 350, 400, 450, 505]) {
      expect(inkAt(next[0], x, 485)).toBe(false);
      expect(inkAt(next[0], x, 495)).toBe(true);
    }
    // 지우개 밖은 그대로
    for (const x of [200, 280, 520, 650]) expect(inkAt(next[0], x, 485)).toBe(true);
    // 지운 가장자리: 반지름 10 바로 안·밖
    expect(inkAt(next[0], 400, 489.5)).toBe(false);
    expect(inkAt(next[0], 400, 490.5)).toBe(true);
  });

  it("가로질러 끊으면 획 둘, 큰 조각이 원래 id", () => {
    const next = pixelErase([bar(20)], [{ x: 300, y: 450 }, { x: 300, y: 550 }], 8, page, all, ids())!;
    expect(next.map((s) => s.id)).toEqual(["a", "n1"]);
    expect(anyInk(next, 300, 500)).toBe(false);
    expect(inkAt(next[0], 500, 500)).toBe(true);
    expect(inkAt(next[1], 200, 500)).toBe(true);
    // 저마다의 점: 자기 조각 안의 것
    expect(next[0].points.every(([x]) => x * page.width > 300)).toBe(true);
    expect(next[1].points.every(([x]) => x * page.width < 300)).toBe(true);
  });

  it("가운데를 콕 누르면 구멍", () => {
    const [s, ...rest] = pixelErase([bar(40)], [{ x: 400, y: 500 }], 8, page, all, ids())!;
    expect(rest).toHaveLength(0);
    expect(s.rings).toHaveLength(2);
    expect(inkAt(s, 400, 500)).toBe(false);
    expect(inkAt(s, 400, 512)).toBe(true);
    expect(inRings(s.rings!, 0.5, 0.5)).toBe(false);
    expect(strokeHitsCircle(s, 400, 500, 5, page)).toBe(false);
    expect(strokeHitsCircle(s, 400, 500, 9, page)).toBe(true);
  });

  it("여러 번 깎아도 안 닿은 곳은 그대로이고, 다 지우면 없어진다", () => {
    let list = pixelErase([bar(30)], [{ x: 200, y: 490 }], 6, page, all, ids())!;
    const far = () => list[0].rings!.flat().filter((_, i, a) => i % 2 === 0 && a[i] > 0.6).length;
    const before = far();
    for (let i = 0; i < 10; i++) list = pixelErase(list, [{ x: 205 + i * 5, y: 490 }, { x: 210 + i * 5, y: 490 }], 6, page, all, ids()) ?? list;
    expect(list).toHaveLength(1);
    expect(far()).toBe(before);
    expect(pixelErase(list, [{ x: 50, y: 500 }, { x: 750, y: 500 }], 30, page, all, ids())).toEqual([]);
  });

  it("지울 것만: take가 아닌 획은 그 객체 그대로", () => {
    const pen = bar(4, { id: "p", tool: "pen", color: "#111" });
    const next = pixelErase([bar(20), pen], [{ x: 400, y: 500 }], 14, page, (s) => s.tool === "highlighter", ids())!;
    expect(next).toHaveLength(3);
    expect(next[2]).toBe(pen);
  });

  it("도형은 shape를 떼고 그 선 모양에서", () => {
    const line = makeShapeStroke("s", lineSpec("line", [100, 500], [700, 500], page), { tool: "pen", color: "#111", width: 10 }, page);
    const [s] = pixelErase([line], [{ x: 400, y: 495 }], 5, page, all, ids())!;
    expect(s.shape).toBeUndefined();
    expect(s.fixedWidth).toBe(true);
    expect(inkAt(s, 400, 497)).toBe(false);
    expect(inkAt(s, 400, 502)).toBe(true);
  });

  it("펜 종류마다 지운 곳 밖은 처음 모양 그대로", () => {
    for (const nib of [undefined, "fountain", "calligraphy", "pencil"] as const) {
      const pen = bar(16, { tool: "pen", smooth: 2, smoothSigma: 1, ...(nib ? { nib } : {}), points: Array.from({ length: 80 }, (_, i): InkPoint => [(200 + i * 5) / 800, 0.5 + Math.sin(i / 8) * 0.05, 0.4 + 0.2 * Math.sin(i / 5)]) });
      const next = pixelErase([pen], [{ x: 400, y: 300 }, { x: 400, y: 700 }], 6, page, all, ids())!;
      let same = 0;
      let total = 0;
      for (let x = 190; x < 620; x += 7)
        for (let y = 430; y < 570; y += 3) {
          if (Math.abs(x - 400) < 6.5) continue;
          total++;
          if (inkAt(pen, x, y) === anyInk(next, x, y)) same++;
        }
      expect(same / total).toBeGreaterThan(0.998);
    }
  });
});

describe("깎인 획 다루기", () => {
  const cut = () => pixelErase([bar(40)], [{ x: 300, y: 480 }, { x: 500, y: 480 }], 10, page, all, ids())![0];

  it("옮기기: 모양이 함께 간다 (되돌리면 처음 자리)", () => {
    const moved = shiftStroke(cut(), 0.1, 0.05);
    expect(inkAt(moved, 480, 535)).toBe(false);
    expect(inkAt(moved, 480, 545)).toBe(true);
    const v = shiftedView([cut()], 0.1, 0.2);
    expect(v.strokes[0].rings![0][0]).toBeCloseTo(cut().rings![0][0] - 0.1, 4);
  });

  it("키우기·다른 페이지로: 모양도 같은 배율", () => {
    const [big] = transformStrokes([cut()], [0.5, 0, 0, 0.5, 100, 100], page);
    expect(inkAt(big, 300, 342)).toBe(false);
    expect(inkAt(big, 300, 348)).toBe(true);
    const b0 = strokesBounds([cut()], page, 0)!;
    const b1 = strokesBounds([big], page, 0)!;
    expect(b1.x1 - b1.x0).toBeCloseTo((b0.x1 - b0.x0) / 2, 0);
  });

  it("틀·올가미·굵기", () => {
    const s = cut();
    const f = frameOf([s], page)!;
    expect(f.h).toBeCloseTo(40 + 16, 0);
    expect(insideRatio(s, [[0, 0], [800, 0], [800, 1000], [0, 1000]], page)).toBe(1);
    expect(insideRatio(s, [[0, 0], [90, 0], [90, 1000], [0, 1000]], page)).toBeLessThan(0.5);
    expect(rewidthStrokes([s], 2, page)[0]).toBe(s);
  });

  it("가위: 남은 모양이 있는 쪽으로", () => {
    const right = pixelErase([bar(20)], [{ x: 300, y: 450 }, { x: 300, y: 550 }], 8, page, all, ids())![0];
    const ring: [number, number][] = [[0, 0], [305, 0], [305, 1000], [0, 1000]];
    expect(strokeSide(right, ring, page)).toBe("out");
  });

  it("부분 지우개(가운데 선 자르기)는 이 획을 건너뛴다", () => {
    expect(eraseStrokeArea(cut(), 400, 500, 20, page, ids())).toBeNull();
  });

  it("저장된 지우는 방법 읽기", () => {
    expect(readEraserMode("pixel")).toBe("pixel");
    expect(readEraserMode("area")).toBe("area");
    expect(readEraserMode("??")).toBe("stroke");
  });
});

import { describe, expect, it } from "vitest";
import { layoutBox } from "../doc/textLayout";
import type { Page, TextBox } from "../doc/types";
import { paintBoxes } from "./boxPaint";
import { canvasMeasureFor as measureFor } from "./textMeasure";

// 썸네일·PDF 그리기 (v0.66 기본 맞춤): 화면처럼 문단 마지막 줄이 아니면 오른쪽 끝을 맞춘다
function record(box: TextBox) {
  const texts: { t: string; x: number; y: number; color: string }[] = [];
  let fillStyle = "";
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (_t, k) => (k === "fillText" ? (t: string, x: number, y: number) => texts.push({ t, x, y, color: fillStyle }) : k === "fillStyle" ? fillStyle : () => {}),
    set: (_t, k, v) => {
      if (k === "fillStyle") fillStyle = v as string;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  const page = { id: "p1", kind: "blank", background: "plain", aspect: 1, boxes: [box] } as Page;
  paintBoxes(ctx, page, [page], [], { width: 1000, height: 1000 });
  return texts;
}

describe("썸네일 기본 맞춤 (v0.66)", () => {
  const text = "조선 후기에는 상품 화폐 경제가 발달하면서 사회 변동이 나타났다.\n둘째 문단";
  const box: TextBox = { id: "b", x: 0.1, y: 0.1, w: 0.3, h: 0.5, text, size: 24, color: "#111111", align: "justify" };

  it("문단 마지막 줄이 아니면 마지막 조각이 양쪽 맞춤 폭 끝에서 끝난다", () => {
    const m = measureFor(box);
    const layout = layoutBox(box, text, 1, m);
    expect(layout.lines.length).toBeGreaterThan(2);
    const texts = record(box);
    const rows = new Map<number, typeof texts>();
    for (const t of texts) rows.set(t.y, [...(rows.get(t.y) ?? []), t]);
    const ys = [...rows.keys()].sort((a, b) => a - b);
    expect(ys).toHaveLength(layout.lines.length);
    const left = Math.min(...texts.map((t) => t.x));
    ys.forEach((y, i) => {
      const row = rows.get(y)!;
      // 줄의 글이 빠짐없이 (띄어쓰기만 빼고)
      expect(row.map((r) => r.t).join("").replace(/\s/g, "")).toBe(layout.lines[i].replace(/\s/g, ""));
      const last = row[row.length - 1];
      const end = last.x + m(last.t, layout.size);
      if (!layout.ends[i]) expect(end - left).toBeCloseTo(layout.justifyWidth!, 1);
      else expect(end - left).toBeLessThan(layout.justifyWidth!);
    });
  });

  it("글자 일부 색도 조각마다 그 색으로", () => {
    const texts = record({ ...box, spans: [{ start: 0, end: 2, color: "#e53935" }] });
    expect(texts[0]).toMatchObject({ t: "조선", color: "#e53935" });
    expect(texts[1].color).toBe("#111111");
  });
});

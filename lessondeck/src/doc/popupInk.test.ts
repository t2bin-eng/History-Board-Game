// 크게 본 그림 위 판서 (v0.64): 그림 기준 ↔ 틀 기준
import { describe, expect, it } from "vitest";
import type { Stroke } from "../ink/types";
import { inkToFrame, inkToImage, inkToStore } from "./popupInk";
import type { Sticker } from "./types";

const base: Sticker = { id: "s", asset: "a", x: 0.1, y: 0.1, w: 0.3, popup: { w: 0.07 } };
const IMG = { w: 4000, h: 3000 };
const stroke = (id: string, pts: [number, number][], width = 2): Stroke => ({ id, tool: "pen", color: "#000", width, points: pts.map(([x, y]) => [x, y, 0.5]), smooth: 2, smoothSigma: 1.7 });

describe("팝업 판서 좌표", () => {
  it("자르지 않은 그림: 틀 = 그림 (좌표·굵기 그대로)", () => {
    const s = stroke("a", [[0.25, 0.5], [0.75, 0.5]]);
    const [t] = inkToFrame([s], base, IMG.w, IMG.h);
    expect(t.points).toEqual(s.points);
    expect(t.width).toBe(2);
  });
  it("자른 그림: 보이는 부분 기준으로 옮기고 굵기는 틀 가로 비율로 — 되돌리면 그대로", () => {
    const crop = { x: 0.5, y: 0.25, w: 0.25, h: 0.5 };
    const sticker = { ...base, crop };
    const img = stroke("a", [[0.5, 0.25], [0.625, 0.5], [0.75, 0.75]]);
    const [f] = inkToFrame([img], sticker, IMG.w, IMG.h);
    expect(f.points.map(([x, y]) => [x, y])).toEqual([[0, 0], [0.5, 0.5], [1, 1]]);
    expect(f.width).toBe(8);
    expect(f.smoothSigma).toBe(6.8);
    const [back] = inkToImage([f], sticker, IMG.w, IMG.h);
    expect(back.points).toEqual(img.points);
    expect(back.width).toBe(2);
  });
  it("뒤집은 그림: 틀의 왼쪽 위가 그림의 오른쪽 아래 (보이는 그대로 그림 내용에 붙는다)", () => {
    const sticker = { ...base, flipX: true, flipY: true };
    const [f] = inkToFrame([stroke("a", [[0.1, 0.2], [0.3, 0.4]])], sticker, IMG.w, IMG.h);
    expect(f.points[0][0]).toBeCloseTo(0.9, 5);
    expect(f.points[0][1]).toBeCloseTo(0.8, 5);
  });
  it("작게 자른 그림의 가는 펜도 굵기를 0.3으로 자르지 않는다", () => {
    const sticker = { ...base, crop: { x: 0, y: 0, w: 0.05, h: 0.05 } };
    const [img] = inkToImage([stroke("a", [[0.1, 0.1], [0.9, 0.9]], 2)], sticker, IMG.w, IMG.h);
    expect(img.width).toBe(0.1);
    expect(inkToFrame([img], sticker, IMG.w, IMG.h)[0].width).toBe(2);
  });
  it("그대로인 획은 저장된 값 그대로, 새 획만 바꾼다 (열고 닫아도 반올림이 쌓이지 않게)", () => {
    const sticker = { ...base, crop: { x: 0.1, y: 0.1, w: 0.333333, h: 0.37 } };
    const stored = [stroke("a", [[0.123457, 0.234567], [0.2, 0.3]], 0.7777)];
    const shown = inkToFrame(stored, sticker, IMG.w, IMG.h);
    const origin = new Map(shown.map((t, i) => [t, stored[i]]));
    const drawn = stroke("b", [[0.5, 0.5], [0.6, 0.6]]);
    const out = inkToStore([...shown, drawn], origin, sticker, IMG.w, IMG.h);
    expect(out[0]).toBe(stored[0]);
    expect(out[1].id).toBe("b");
    expect(out[1].points[0][0]).toBeCloseTo(0.1 + 0.5 * 0.333333, 4);
  });
});

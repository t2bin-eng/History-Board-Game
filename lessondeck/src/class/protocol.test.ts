import { describe, expect, it } from "vitest";
import type { InkPoint, Stroke } from "../ink/types";
import { applyInkUpdate, classFit, inkUpdate, liveUpdate, seenRect } from "./protocol";

const st = (id: string, n = 2): Stroke => ({ id, tool: "pen", color: "#000", width: 3, points: Array.from({ length: n }, (_, i): InkPoint => [i / 10, 0.5, 0.5]) }) as Stroke;

describe("교실 화면에 보내는 필기", () => {
  it("바뀐 획만 보내고, 받은 쪽은 순서까지 같은 목록이 된다", () => {
    let list = [st("a"), st("b"), st("c")];
    const known = new Map<string, Stroke>();
    let sent: Map<string, Stroke> | null = null;
    const go = (next: Stroke[]) => {
      const m = inkUpdate("p", sent, next);
      sent = new Map(next.map((s) => [s.id, s]));
      list = next;
      expect(applyInkUpdate(known, structuredClone(m))).toEqual(list);
      return m.add.length;
    };
    expect(go(list)).toBe(3);
    expect(go([...list, st("d")])).toBe(1);
    // 가운데를 지우고, 하나를 고치고, 사이에 끼운다
    expect(go([list[0], { ...list[2], color: "#f00" }, st("e"), list[3]])).toBe(2);
    expect(go(list)).toBe(0);
    expect(go([])).toBe(0);
    expect(known.size).toBe(0);
  });

  it("쓰는 중인 획은 새로 생긴 점만, 모양이 바뀌면 처음부터", () => {
    const s = st("a", 3);
    const extra: InkPoint[] = [[0.9, 0.5, 0.5]];
    const first = liveUpdate(null, s, extra);
    expect(first.msg.from).toBe(0);
    expect(first.msg.pts).toHaveLength(4);
    // 화면은 같은 획에 점을 이어 붙인다
    s.points.push([0.4, 0.5, 0.5], [0.5, 0.5, 0.5]);
    const second = liveUpdate(first.sent, s, []);
    expect([second.msg.from, second.msg.pts.length]).toEqual([3, 2]);
    // 멈춰서 도형이 되면 점이 모두 바뀐다
    const shaped = { ...s, points: s.points.slice(0, 2), shape: { kind: "line" } } as unknown as Stroke;
    expect(liveUpdate(second.sent, shaped, []).msg.from).toBe(0);
    expect(liveUpdate(second.sent, st("b"), []).msg.from).toBe(0);
  });
});

describe("교실 화면에 맞추기", () => {
  it("쪽 전체는 가운데에 가장 크게", () => {
    const f = classFit(1920, 1080, 0.75, null);
    expect(f.width).toBeCloseTo(810);
    expect(f.left).toBeCloseTo((1920 - 810) / 2);
    expect(f.top).toBeCloseTo(0);
  });

  it("교사가 보는 자리가 다 들어가고, 종이 밖의 빈 곳은 보이지 않는다", () => {
    for (const r of [[0.5, 0.5, 0.5, 0.25], [0, 0, 0.3, 0.2], [0.7, 0.9, 0.3, 0.1], [0.2, 0.4, 0.4, 0.4]] as const) {
      const a = 0.75;
      const f = classFit(1920, 1080, a, [...r]);
      const h = f.width / a;
      expect(f.left + r[0] * f.width).toBeGreaterThanOrEqual(-0.5);
      expect(f.left + (r[0] + r[2]) * f.width).toBeLessThanOrEqual(1920.5);
      expect(f.top + r[1] * h).toBeGreaterThanOrEqual(-0.5);
      expect(f.top + (r[1] + r[3]) * h).toBeLessThanOrEqual(1080.5);
      if (f.width > 1920) expect(f.left <= 0.01 && f.left + f.width >= 1919.99).toBe(true);
      if (h > 1080) expect(f.top <= 0.01 && f.top + h >= 1079.99).toBe(true);
    }
  });

  it("보는 자리: 거의 다 보이면 쪽 전체, 확대하면 그 부분", () => {
    const area = { left: 0, top: 50, width: 1000, height: 700 };
    expect(seenRect({ left: 200, top: 52, width: 500, height: 690 }, area)).toBeNull();
    expect(seenRect({ left: -500, top: -650, width: 2000, height: 2800 }, area)).toEqual([0.25, 0.25, 0.5, 0.25]);
    // 화면 밖으로 나간 쪽
    expect(seenRect({ left: 0, top: 900, width: 500, height: 700 }, area)).toBeNull();
  });
});

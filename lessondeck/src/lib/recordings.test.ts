import { describe, expect, it } from "vitest";
import type { Recording } from "../doc/types";
import { clock, durationOf, epochAt, offsetOf, recordingAt, recordingTitle, spanOf } from "./recordings";

// 녹음 구간 ↔ 시각 (v0.63, SPEC 5장 "녹음")
const rec: Recording = { id: "r", asset: "a", title: "t", parts: [[1000, 500], [3000, 200]] };

describe("녹음 구간", () => {
  it("길이·범위", () => {
    expect(durationOf(rec)).toBe(700);
    expect(spanOf(rec)).toEqual([1000, 3200]);
  });

  it("시각 → 녹음 안 자리: 구간 안, 구간 사이(다음 시작), 앞(0), 뒤(끝)", () => {
    expect(offsetOf(rec, 1200)).toBe(200);
    expect(offsetOf(rec, 2000)).toBe(500);
    expect(offsetOf(rec, 3100)).toBe(600);
    expect(offsetOf(rec, 0)).toBe(0);
    expect(offsetOf(rec, 9999)).toBe(700);
  });

  it("녹음 안 자리 → 시각, 되돌리면 같은 자리", () => {
    expect(epochAt(rec, 200)).toBe(1200);
    expect(epochAt(rec, 500)).toBe(1500);
    expect(epochAt(rec, 600)).toBe(3100);
    expect(epochAt(rec, 9999)).toBe(3200);
    for (const o of [0, 123, 499, 501, 650, 700]) expect(offsetOf(rec, epochAt(rec, o))).toBe(o);
  });

  it("시각에 녹음하던 녹음: 여유 안·가장 늦게 시작한 것, 없으면 null", () => {
    const later: Recording = { id: "r2", asset: "b", title: "t2", parts: [[3100, 1000]] };
    expect(recordingAt([rec], 1100)?.id).toBe("r");
    expect(recordingAt([rec, later], 3150)?.id).toBe("r2");
    expect(recordingAt([rec], 50_000)).toBeNull();
  });

  it("시계·이름", () => {
    expect(clock(187_000)).toBe("3:07");
    expect(clock(3_765_000)).toBe("1:02:45");
    expect(recordingTitle(new Date(2026, 11, 1, 14, 5).getTime())).toBe("녹음 12월 1일 오후 2:05");
  });
});

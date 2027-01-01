import { describe, expect, it, vi } from "vitest";
import { buildTimeline, type TimeEvent } from "../doc/timeline";
import { placesLike } from "../doc/places";
import { groupYears } from "../doc/timelineView";
import { LANES_MAX, lanesOf } from "./timelineBits";
import { landPath, project, WORLD_H, WORLD_W } from "./worldMap";

vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });

// 살아 있는 연표를 보이는 쪽 (v1.13, SPEC 6장)
const ev = (y: number, t: string, more: Partial<TimeEvent> = {}): TimeEvent => ({ key: `${y}:${t}`, y, t, r: [], spots: [], ...more });

describe("연표 보이기 (v1.13)", () => {
  it("해마다 묶고, 같은 해의 표시가 다르면 해만 적는다", () => {
    const g = groupYears([ev(-108, "고조선 멸망"), ev(313, "낙랑 축출"), ev(1894, "동학 농민 운동"), ev(1894, "청·일 전쟁", { y2: 1895 }), ev(1919, "3·1 운동")]);
    expect(g.map((x) => [x.label, x.events.length])).toEqual([["기원전 108", 1], ["313", 1], ["1894", 2], ["1919", 1]]);
    // 0년은 없다
    expect(g.map((x) => x.gap)).toEqual([0, 420, 1581, 25]);
    expect(groupYears([ev(1840, "제1차 아편 전쟁", { y2: 1842 })])[0].label).toBe("1840~1842");
    expect(groupYears([])).toEqual([]);
  });

  it("인과 화살표는 겹치는 것끼리 다른 줄로", () => {
    const l = lanesOf([{ key: "긴", a: 0, b: 300 }, { key: "가", a: 0, b: 100 }, { key: "나", a: 200, b: 100 }]);
    expect(l.get("가")).toBe(l.get("나"));
    expect(l.get("긴")).not.toBe(l.get("가"));
    const many = lanesOf(Array.from({ length: 12 }, (_, i) => ({ key: `${i}`, a: i, b: 100 - i })));
    expect(Math.max(...many.values())).toBeLessThan(LANES_MAX);
  });

  it("기기 설정은 아는 값만", async () => {
    const { parseTimePrefs } = await import("./TimelineDialog");
    const first = { all: false, tab: "flow", hide: "", ref: false };
    for (const raw of [null, "", "{", "null", "3", '{"tab":"없는 것","hide":"z","all":1,"ref":"y"}']) expect(parseTimePrefs(raw)).toEqual(first);
    expect(parseTimePrefs('{"all":true,"tab":"map","hide":"y","ref":true}')).toEqual({ all: true, tab: "map", hide: "y", ref: true });
  });

  it("곳 이름 추천과 지도 자리", () => {
    expect(placesLike("난").map((p) => p.name)).toContain("난징");
    expect(placesLike("")).toEqual([]);
    const at = (lon: number, lat: number) => project(lat, lon);
    const [seoul, tokyo, nanjing, london, washington] = [at(127, 37.6), at(139.7, 35.7), at(118.8, 32), at(-0.1, 51.5), at(-77, 38.9)];
    // 태평양을 가운데 둔 지도: 런던 · 난징 · 서울 · 도쿄 · 워싱턴 차례
    const xs = [london, nanjing, seoul, tokyo, washington].map((p) => p.x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    expect(london.y).toBeLessThan(seoul.y);
    for (const p of [seoul, tokyo, nanjing, london, washington]) expect(p.x >= 0 && p.x <= WORLD_W && p.y >= 0 && p.y <= WORLD_H).toBe(true);
    expect(typeof landPath).toBe("function");
  });

  it("빈 문서는 빈 연표", () => {
    const t = buildTimeline([]);
    expect([t.events, t.links]).toEqual([[], []]);
  });
});

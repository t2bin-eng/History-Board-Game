import { describe, expect, it } from "vitest";
import { badPeriods, lessonAt, nextPeriod } from "../lib/timetable";
import { DEFAULT_PERIODS, emptyLibrary, expiredTrash, isPinned, isTrashed, libraryKey, mergeLibrary, parseLibrary, parseTimetable, trashDaysLeft, type Library, type Timetable } from "./folders";

// 폴더 정리 v0.60: 즐겨찾기 고정 · 휴지통 · 수업 시간표 (SPEC 5장 pins · trash · timetable)
const DAY = 86_400_000;

describe("고정·휴지통 (v0.60)", () => {
  it("읽기: 틀린 값은 기본, 없으면 빈 것", () => {
    const lib = parseLibrary({ pins: { a: { on: true, updatedAt: 5 }, b: { on: "yes" }, c: null }, trash: { d: { at: 10, updatedAt: 10 }, e: { at: "x", updatedAt: 3 } } });
    expect(lib.pins).toEqual({ a: { on: true, updatedAt: 5 }, b: { on: false, updatedAt: 0 } });
    expect(lib.trash).toEqual({ d: { at: 10, updatedAt: 10 }, e: { at: null, updatedAt: 3 } });
    expect(isPinned(lib, "a")).toBe(true);
    expect(isTrashed(lib, "d")).toBe(true);
    expect(isTrashed(lib, "e")).toBe(false);
    expect(parseLibrary({}).pins).toEqual({});
  });

  it("합치기: 문서마다 더 최근 것 (되살림·고정 풀기도 전해짐), 순서와 무관", () => {
    const a: Library = { ...emptyLibrary(), pins: { x: { on: true, updatedAt: 1 } }, trash: { y: { at: 5, updatedAt: 5 } } };
    const b: Library = { ...emptyLibrary(), pins: { x: { on: false, updatedAt: 2 } }, trash: { y: { at: null, updatedAt: 9 }, z: { at: 7, updatedAt: 7 } } };
    const m = mergeLibrary(a, b);
    expect(m.pins.x.on).toBe(false);
    expect(m.trash.y.at).toBeNull();
    expect(m.trash.z.at).toBe(7);
    expect(libraryKey(mergeLibrary(b, a))).toBe(libraryKey(m));
  });

  it("키: 새 것이 없으면 0.59까지와 같고, 있으면 바뀐다", () => {
    const lib = emptyLibrary();
    expect(libraryKey(lib)).toBe(JSON.stringify([[], []]));
    expect(libraryKey({ ...lib, pins: { a: { on: true, updatedAt: 1 } } })).not.toBe(libraryKey(lib));
    expect(libraryKey({ ...lib, trash: { a: { at: 1, updatedAt: 1 } } })).not.toBe(libraryKey({ ...lib, trash: { a: { at: null, updatedAt: 1 } } }));
  });

  it("30일 지난 휴지통 · 남은 날", () => {
    const now = 100 * DAY;
    const lib: Library = { ...emptyLibrary(), trash: { old: { at: now - 31 * DAY, updatedAt: 0 }, edge: { at: now - 30 * DAY, updatedAt: 0 }, fresh: { at: now - DAY, updatedAt: 0 }, back: { at: null, updatedAt: 0 } } };
    expect(expiredTrash(lib, now).sort()).toEqual(["edge", "old"]);
    expect(trashDaysLeft(lib.trash.fresh, now)).toBe(29);
    expect(trashDaysLeft(lib.trash.old, now)).toBe(0);
  });
});

describe("수업 시간표 (v0.60)", () => {
  const tt = (slots: Timetable["slots"] = {}): Timetable => ({ periods: { list: DEFAULT_PERIODS, updatedAt: 1 }, slots });
  // 2026-11-30은 월요일
  const at = (h: number, m: number, d = 30) => new Date(2026, 10, d, h, m);

  it("읽기: 틀린 교시·칸 버림, 교시가 다 틀리면 기본 교시, 이름은 40자", () => {
    const t = parseTimetable({
      periods: { list: [{ start: "09:00", end: "08:00" }, { start: "25:00", end: "26:00" }], updatedAt: 3 },
      slots: { "1-1": { label: "  2-3 동아시아사  ", target: { type: "doc", id: "d1" }, updatedAt: 2 }, "6-1": { label: "토" }, "1-2": { target: { type: "web", id: "x" }, updatedAt: 1 }, "2-3": { label: "가".repeat(60) } },
    })!;
    expect(t.periods.list).toEqual(DEFAULT_PERIODS);
    expect(t.slots["1-1"]).toEqual({ label: "2-3 동아시아사", target: { type: "doc", id: "d1" }, updatedAt: 2 });
    expect(t.slots["6-1"]).toBeUndefined();
    expect(t.slots["1-2"]).toEqual({ updatedAt: 1 });
    expect(t.slots["2-3"].label).toHaveLength(40);
    expect(parseTimetable(null)).toBeUndefined();
  });

  it("지금 수업 · 쉬는 시간엔 다음 수업 · 빈 칸 건너뜀 · 주말·끝난 뒤 없음", () => {
    const t = tt({ "1-1": { label: "1반", updatedAt: 1 }, "1-3": { label: "3반", updatedAt: 1 }, "2-2": { label: "화2", updatedAt: 1 } });
    expect(lessonAt(t, at(9, 10))).toMatchObject({ state: "now", day: 1, period: 1 });
    expect(lessonAt(t, at(8, 30))).toMatchObject({ state: "next", period: 1 });
    // 9:55 쉬는 시간, 2교시는 빈 칸 → 3교시
    expect(lessonAt(t, at(9, 55))).toMatchObject({ state: "next", period: 3, slot: { label: "3반" } });
    expect(lessonAt(t, at(11, 49))).toMatchObject({ state: "now", period: 3 });
    expect(lessonAt(t, at(11, 50))).toBeNull();
    expect(lessonAt(t, at(10, 0, 29))).toBeNull(); // 일요일
    expect(lessonAt(t, at(10, 30, 1 + 30))).toMatchObject({ state: "now", day: 2, period: 2 }); // 12월 1일 화요일
    expect(lessonAt(undefined, at(9, 10))).toBeNull();
  });

  it("교시 확인 · 새 교시", () => {
    expect(badPeriods(DEFAULT_PERIODS)).toEqual([]);
    expect(badPeriods([{ start: "09:00", end: "09:50" }, { start: "09:40", end: "10:30" }, { start: "11:00", end: "10:00" }])).toEqual([2, 3]);
    expect(nextPeriod(DEFAULT_PERIODS)).toEqual({ start: "16:50", end: "17:40" });
    expect(nextPeriod([])).toEqual({ start: "09:00", end: "09:50" });
  });
});

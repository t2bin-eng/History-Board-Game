// 홈 캘린더 위젯 (v0.81, SPEC 6장 "캘린더")
import { describe, expect, it } from "vitest";
import { emptyLibrary } from "../store/folders";
import { dayStart, eventsOn, hourRange, monthDays, nowAndNext, parsePrefs, placeDay, plainNote, shownCalendars, targetOf, timeLabel, toEvent, weekStart, type RawEvent } from "./calendar";

// 2026-12-30은 수요일
const at = (h: number, m = 0, d = 30) => new Date(2026, 11, d, h, m).getTime();
const ev = (title: string, begin: number, end: number, more: Partial<RawEvent> = {}) => toEvent({ id: title, calendar: "1", title, begin, end, ...more });
const day = at(0);

describe("일정", () => {
  it("종일 일정: 안드로이드가 주는 UTC 날짜를 이 기기의 같은 날짜로 (하루 밀리지 않음)", () => {
    const e = ev("방학식", Date.UTC(2026, 11, 30), Date.UTC(2026, 11, 31), { allDay: true });
    expect([e.start, e.end]).toEqual([day, dayStart(day, 1)]);
    expect(eventsOn([e], day)).toHaveLength(1);
    expect(eventsOn([e], dayStart(day, 1))).toHaveLength(0);
    expect(eventsOn([e], dayStart(day, -1))).toHaveLength(0);
    expect(timeLabel(e)).toBe("종일");
    expect(timeLabel(ev("연수", Date.UTC(2026, 11, 30), Date.UTC(2027, 0, 2), { allDay: true }))).toBe("종일 (12/30–1/1)");
  });

  it("그날에 걸친 것만: 종일 먼저 · 이른 순 · 자정에 끝난 것은 다음 날에 없음 · 길이 없는 것도", () => {
    const list = [ev("3교시", at(11), at(11, 50)), ev("1교시", at(9), at(9, 50)), ev("밤샘", at(22, 0, 29), at(7)), ev("어제", at(20, 0, 29), at(0)), ev("알림", at(15), at(15)), ev("종일", Date.UTC(2026, 11, 30), Date.UTC(2026, 11, 31), { allDay: true })];
    expect(eventsOn(list, day).map((e) => e.title)).toEqual(["종일", "밤샘", "1교시", "3교시", "알림"]);
    expect(timeLabel(list[0])).toBe("11:00–11:50");
    expect(timeLabel(list[2])).toBe("12/29 22:00–12/30 07:00");
    expect(timeLabel(list[4])).toBe("15:00");
  });

  it("지금 · 다음 (종일은 빼고, 끝나는 순간은 지금이 아님)", () => {
    const list = [ev("1", at(9), at(9, 50)), ev("2", at(10), at(10, 50)), ev("종일", Date.UTC(2026, 11, 30), Date.UTC(2026, 11, 31), { allDay: true })];
    expect(nowAndNext(list, at(9, 10)).now.map((e) => e.title)).toEqual(["1"]);
    expect(nowAndNext(list, at(9, 50))).toMatchObject({ now: [], next: { title: "2" } });
    expect(nowAndNext(list, at(11))).toEqual({ now: [], next: undefined });
  });

  it("제목 없음 · 틀린 색 · 설명의 HTML", () => {
    expect(toEvent({ id: "1", calendar: "1", title: " ", begin: 1, end: 2, color: "red" })).toMatchObject({ title: "(제목 없음)", color: "#4285f4", place: "" });
    expect(plainNote('<b>준비물</b><br>사료 &amp; 지도<ul><li>1번</li><li>2번</li></ul>&lt;끝&gt;')).toBe("준비물\n사료 & 지도1번\n2번\n\n<끝>");
  });
});

describe("주 · 달 보기", () => {
  it("주는 일요일부터, 달은 그 달이 든 주들", () => {
    expect(new Date(weekStart(day)).getDate()).toBe(27);
    const dec = monthDays(day);
    expect(dec).toHaveLength(35);
    expect([new Date(dec[0]).getDate(), new Date(dec[34]).getDate()]).toEqual([29, 2]);
    // 2026년 2월은 일요일에 시작해 네 주
    expect(monthDays(new Date(2026, 1, 10))).toHaveLength(28);
  });

  it("겹치는 일정은 나란히, 이어지는 것은 한 줄에", () => {
    const p = placeDay([ev("가", at(9), at(11)), ev("나", at(9, 30), at(10)), ev("다", at(10), at(10, 30)), ev("라", at(11), at(12))], day);
    expect(p.map((x) => [x.event.title, x.col, x.cols])).toEqual([
      ["가", 0, 2],
      ["나", 1, 2],
      ["다", 1, 2],
      ["라", 0, 1],
    ]);
  });

  it("시각 범위: 보통 8~18시, 이르거나 늦은 일정이 있으면 넓힘, 날을 넘긴 일정은 그날 부분만", () => {
    expect(hourRange([], [day])).toEqual([8, 18]);
    expect(hourRange([ev("아침", at(7, 20), at(8)), ev("밤", at(20), at(1, 0, 31))], [day])).toEqual([7, 24]);
  });
});

describe("보일 캘린더 · 설정", () => {
  const cal = (id: string, google: boolean, visible = true) => ({ id, google, visible, name: id, account: "", color: "" });
  it("구글 캘린더 앱에서 보이는 것만, 직접 고른 것이 먼저", () => {
    const list = [cal("1", true), cal("2", true, false), cal("3", false)];
    expect([...shownCalendars(list, { on: true, picks: {} })]).toEqual(["1"]);
    expect([...shownCalendars(list, { on: true, picks: { 1: false, 2: true, 3: true } })]).toEqual(["2", "3"]);
    // 구글 캘린더가 없으면 다른 캘린더라도
    expect([...shownCalendars([list[2]], { on: true, picks: {} })]).toEqual(["3"]);
  });
  it("틀린 저장값은 기본으로", () => {
    expect(parsePrefs(null)).toEqual({ on: true, picks: {} });
    expect(parsePrefs("{")).toEqual({ on: true, picks: {} });
    expect(parsePrefs('{"on":false,"picks":{"1":true,"2":"x"}}')).toEqual({ on: false, picks: { 1: true } });
  });
});

describe("일정에 이은 문서", () => {
  it("제목으로 잇는다 · 없으면 옛 시간표의 같은 이름 칸 · 푼 것은 옛 시간표로 돌아가지 않음", () => {
    const lib = emptyLibrary();
    lib.timetable = { periods: { list: [], updatedAt: 1 }, slots: { "1-3": { label: "2-3 동아시아사", target: { type: "folder", id: "f1" }, updatedAt: 1 } } };
    expect(targetOf(lib, " 2-3  동아시아사 ")).toEqual({ type: "folder", id: "f1" });
    lib.events = { "2-3 동아시아사": { target: { type: "doc", id: "d1" }, updatedAt: 2 } };
    expect(targetOf(lib, "2-3 동아시아사")).toEqual({ type: "doc", id: "d1" });
    lib.events = { "2-3 동아시아사": { updatedAt: 3 } };
    expect(targetOf(lib, "2-3 동아시아사")).toBeUndefined();
    expect(targetOf(lib, "회의")).toBeUndefined();
  });
});

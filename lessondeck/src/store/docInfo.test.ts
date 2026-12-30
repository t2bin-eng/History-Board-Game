// 문서 정보 (v0.81, SPEC 5장 info · events)
import { describe, expect, it } from "vitest";
import { applyInfo, copiedInfo, infoOf, knownClasses, numberedPages, pageNumber, progressLine, rowForTitle } from "./docInfo";
import { emptyLibrary, hasOrganization, libraryKey, mergeLibrary, parseLibrary, type DocInfo, type Library } from "./folders";

const withInfo = (info: DocInfo): Library => ({ ...emptyLibrary(), info: { d: info } });

describe("문서 정보", () => {
  it("적고 고치기: 바뀐 학반만 새 시각, 뺀 학반은 표시로 남김", () => {
    const a = applyInfo(undefined, { memo: " 3차시 ", rows: [{ name: "2-3", page: "p2", note: "" }, { name: " 2-4 ", note: "" }, { name: "", note: "" }] }, 10)!;
    expect(a).toEqual({ memo: { text: "3차시", updatedAt: 10 }, classes: { "2-3": { page: "p2", at: 10, order: 0, updatedAt: 10 }, "2-4": { order: 1, updatedAt: 10 } } });
    const rows = infoOf(withInfo(a), "d").rows;
    expect(rows).toEqual([{ name: "2-3", note: "", page: "p2", at: 10 }, { name: "2-4", note: "" }]);
    expect(applyInfo(a, { memo: "3차시", rows }, 20)).toBeNull();
    const b = applyInfo(a, { memo: "3차시", rows: [rows[0], { ...rows[1], note: "배경까지" }] }, 20)!;
    expect(b.classes["2-3"].updatedAt).toBe(10);
    expect(b.classes["2-4"]).toEqual({ note: "배경까지", at: 20, order: 1, updatedAt: 20 });
    const c = applyInfo(b, { memo: "", rows: [rows[0]] }, 30)!;
    expect(c.memo).toEqual({ text: "", updatedAt: 30 });
    expect(c.classes["2-4"]).toEqual({ deleted: true, order: 1, updatedAt: 30 });
    expect(infoOf(withInfo(c), "d").rows.map((r) => r.name)).toEqual(["2-3"]);
  });

  it("학반 이름 바꾸기: 진도와 적은 때를 그대로 옮긴다", () => {
    const a: DocInfo = { classes: { "2-3": { page: "p2", at: 5, order: 0, updatedAt: 5 } } };
    const b = applyInfo(a, { memo: "", rows: [{ name: "2-5", page: "p2", note: "", at: 5 }] }, 9)!;
    expect(b.classes).toEqual({ "2-3": { deleted: true, order: 0, updatedAt: 9 }, "2-5": { page: "p2", at: 5, order: 0, updatedAt: 9 } });
  });

  it("합치기: 두 기기에서 다른 반을 고쳐도 둘 다 남고, 순서와 무관", () => {
    const base = applyInfo(undefined, { memo: "", rows: [{ name: "2-3", note: "" }, { name: "2-4", note: "" }] }, 1)!;
    const a = withInfo(applyInfo(base, { memo: "가", rows: [{ name: "2-3", note: "12쪽" }, { name: "2-4", note: "" }] }, 5)!);
    const b = withInfo(applyInfo(base, { memo: "", rows: [{ name: "2-3", note: "" }, { name: "2-4", note: "10쪽" }] }, 6)!);
    b.events = { 회의: { target: { type: "doc", id: "x" }, updatedAt: 3 } };
    const m = mergeLibrary(a, b);
    expect(infoOf(m, "d")).toEqual({ memo: "가", rows: [{ name: "2-3", note: "12쪽", at: 5 }, { name: "2-4", note: "10쪽", at: 6 }] });
    expect(m.events).toEqual(b.events);
    expect(libraryKey(mergeLibrary(b, a))).toBe(libraryKey(m));
    // 저장했다 읽어도 같다
    expect(libraryKey(parseLibrary(JSON.parse(JSON.stringify(m))))).toBe(libraryKey(m));
  });

  it("키: 문서 정보가 없으면 0.80까지와 같다", () => {
    const lib = emptyLibrary();
    const old = libraryKey(lib);
    expect(libraryKey({ ...lib, info: {}, events: {} })).toBe(old);
    expect(libraryKey(withInfo({ classes: {}, memo: { text: "a", updatedAt: 1 } }))).not.toBe(old);
    expect(hasOrganization(withInfo({ classes: {}, memo: { text: "a", updatedAt: 1 } }))).toBe(true);
    expect(mergeLibrary(lib, lib).info).toBeUndefined();
  });

  it("읽기: 틀린 값은 버리고 길이를 자른다", () => {
    const lib = parseLibrary({
      info: { a: { memo: { text: "가".repeat(2000), updatedAt: 1 }, classes: { "  2 -  3  ": { page: 3, note: " 나  다 ", at: "x", order: "1", updatedAt: 2 }, " ": {}, x: null } }, b: { classes: {} }, c: 3 },
      events: { " 2-3  역사 ": { target: { type: "web", id: "x" }, updatedAt: 4 }, "": {} },
    });
    expect(lib.info!.a.memo!.text).toHaveLength(1000);
    expect(lib.info!.a.classes).toEqual({ "2 - 3": { note: "나 다", order: 1, updatedAt: 2 } });
    expect(Object.keys(lib.info!)).toEqual(["a"]);
    expect(lib.events).toEqual({ "2-3 역사": { updatedAt: 4 } });
  });

  it("복제: 메모와 학반 이름만", () => {
    const a = applyInfo(undefined, { memo: "메모", rows: [{ name: "2-3", page: "p", note: "x" }] }, 1)!;
    expect(copiedInfo(a, 7)).toEqual({ memo: { text: "메모", updatedAt: 7 }, classes: { "2-3": { order: 0, updatedAt: 7 } } });
    expect(copiedInfo(undefined, 7)).toBeUndefined();
  });

  it("쪽 번호는 숨긴 쪽을 빼고 센다 · 지운 쪽은 없는 것", () => {
    const pages = numberedPages({ pages: [{ id: "a" }, { id: "b" }, { id: "c" }], hidden: ["b"] });
    expect([pageNumber(pages, "c"), pageNumber(pages, "b"), pageNumber(pages, "z"), pageNumber(pages, undefined)]).toEqual([2, undefined, undefined, undefined]);
    expect(progressLine([{ name: "2-3", page: "c", note: "x" }, { name: "2-4", note: "배경까지" }, { name: "2-5", note: "" }], pages)).toBe("2-3 2쪽 · 2-4 배경까지");
  });

  it("일정 제목에서 학반 찾기: 12-3은 2-3이 아니다, 긴 이름 먼저", () => {
    const rows = ["2-3", "2-13", "3반", "가"].map((name) => ({ name, note: "" }));
    const of = (t: string) => rowForTitle(rows, t)?.name;
    expect([of("2-3 동아시아사"), of("한국사 (2-13)"), of("12-3 한국사"), of("2-33"), of("한국사 3반"), of("한국사 13반"), of("회의")]).toEqual(["2-3", "2-13", undefined, undefined, "3반", undefined, undefined]);
  });

  it("다른 문서에서 쓰는 학반: 많이 쓴 것부터, 이름은 숫자 순", () => {
    const c = { order: 0, updatedAt: 1 };
    const lib: Library = { ...emptyLibrary(), info: { a: { classes: { "2-10": c, "2-3": c, "2-4": { ...c, deleted: true } } }, b: { classes: { "2-10": c, "2-9": c } } } };
    expect(knownClasses(lib, ["a", "b"], ["2-9"])).toEqual(["2-10", "2-3"]);
  });
});

import { describe, expect, it } from "vitest";
import { addWords, markWords, type Words } from "../doc/words";
import { emptyLibrary, hasOrganization, libraryKey, mergeLibrary, parseLibrary, type Library } from "./folders";

const made = (now: number, ...list: string[]): Words => {
  const ws: Words = {};
  addWords(ws, list.map((w) => ({ w, m: `${w}의 뜻`, from: { doc: "d1", page: "p1" } })), now);
  return ws;
};
const lib = (words?: Words): Library => ({ ...emptyLibrary(), ...(words ? { words } : {}) });

describe("영어 단어장 정리 (v1.12)", () => {
  it("없으면 1.11까지와 같은 키, 있으면 다른 키", () => {
    expect(libraryKey(lib({}))).toBe(libraryKey(lib()));
    expect(libraryKey(lib(made(5, "aim")))).not.toBe(libraryKey(lib()));
    const done = made(5, "aim");
    markWords(done, ["aim"], true, 5);
    expect(libraryKey(lib(done))).not.toBe(libraryKey(lib(made(5, "aim"))));
    expect(hasOrganization(lib(made(5, "aim")))).toBe(true);
  });
  it("두 기기에서 담은 말을 합치고, 같은 말은 더 최근 것 하나로", () => {
    const a = made(5, "aim", "treaty");
    const b = made(3, "treaty", "reform");
    markWords(b, ["treaty"], true, 9);
    const m = mergeLibrary(lib(a), lib(b));
    expect(Object.keys(m.words!).sort()).toEqual(["aim", "reform", "treaty"]);
    expect(m.words!.treaty.done).toBe(9);
    expect(libraryKey(mergeLibrary(lib(b), lib(a)))).toBe(libraryKey(m));
  });
  it("지운 말은 되살아나지 않는다", () => {
    const gone: Words = { aim: { w: "", m: "", at: 0, updatedAt: 9, deleted: true } };
    expect(mergeLibrary(lib(made(5, "aim")), lib(gone)).words!.aim.deleted).toBe(true);
  });
  it("저장했다 읽어도 같고, 틀린 것은 버린다", () => {
    const l = lib(made(5, "aim", "In spite of"));
    expect(libraryKey(parseLibrary(JSON.parse(JSON.stringify(l))))).toBe(libraryKey(l));
    expect(parseLibrary({ words: { Aim: { w: "Aim", m: "", at: 1, updatedAt: 1 }, x: 3 } }).words).toBeUndefined();
  });
});

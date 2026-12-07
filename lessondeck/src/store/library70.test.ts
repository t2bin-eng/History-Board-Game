import { describe, expect, it } from "vitest";
import { allTags, cleanTag, cleanTags, editTagList, emptyLibrary, hasOrganization, libraryKey, mergeLibrary, parseLibrary, tagsOf, type Library } from "./folders";

// 태그 (v0.70, SPEC 5장 tags)
describe("태그", () => {
  it("이름 다듬기: 앞 #·빈칸, 사이 빈칸 하나, 20자", () => {
    expect(cleanTag("  #근대  국가 ")).toBe("근대 국가");
    expect(cleanTag("##")).toBe("");
    expect(cleanTag("가".repeat(25))).toBe("가".repeat(20));
    expect(cleanTags(["2학년", " 2학년", "", 3, "#수행", ...Array.from({ length: 20 }, (_, i) => `t${i}`)])).toEqual(["2학년", "수행", ...Array.from({ length: 8 }, (_, i) => `t${i}`)]);
  });

  it("붙이고 떼기: 바뀌지 않으면 null, 10개까지", () => {
    expect(editTagList(["a"], ["b"], [])).toEqual(["a", "b"]);
    expect(editTagList(["a", "b"], [], ["#a"])).toEqual(["b"]);
    expect(editTagList(["a"], ["a"], [])).toBeNull();
    expect(editTagList([], [], ["x"])).toBeNull();
    expect(editTagList(Array.from({ length: 10 }, (_, i) => `t${i}`), ["new"], [])).toBeNull();
  });

  it("읽기: 목록이 아니면 버리고, 다듬는다", () => {
    const lib = parseLibrary({ tags: { d1: { list: [" #가 ", "가", "나"], updatedAt: 5 }, d2: { list: "x" }, d3: null, d4: { list: [], updatedAt: 7 } } });
    expect(lib.tags).toEqual({ d1: { list: ["가", "나"], updatedAt: 5 }, d4: { list: [], updatedAt: 7 } });
    expect(tagsOf(lib, "d1")).toEqual(["가", "나"]);
    expect(tagsOf(lib, "none")).toEqual([]);
    expect(parseLibrary({}).tags).toEqual({});
  });

  it("합치기: 문서마다 최근 것, 순서와 무관", () => {
    const a: Library = { ...emptyLibrary(), tags: { x: { list: ["a"], updatedAt: 1 }, y: { list: [], updatedAt: 9 } } };
    const b: Library = { ...emptyLibrary(), tags: { x: { list: ["b"], updatedAt: 2 }, y: { list: ["old"], updatedAt: 3 }, z: { list: ["z"], updatedAt: 4 } } };
    const ab = mergeLibrary(a, b);
    expect(ab.tags).toEqual({ x: { list: ["b"], updatedAt: 2 }, y: { list: [], updatedAt: 9 }, z: { list: ["z"], updatedAt: 4 } });
    expect(libraryKey(ab)).toBe(libraryKey(mergeLibrary(b, a)));
    // 같은 시각이면 내용 글자 순 (어느 쪽에서 합쳐도 같음)
    const c: Library = { ...emptyLibrary(), tags: { x: { list: ["c"], updatedAt: 2 } } };
    expect(mergeLibrary(b, c).tags?.x).toEqual(mergeLibrary(c, b).tags?.x);
  });

  it("키: 태그가 없으면 0.69까지와 같은 키, 있으면 달라짐 · 정리가 있음", () => {
    const lib: Library = { ...emptyLibrary(), pins: { p: { on: true, updatedAt: 1 } } };
    const before = libraryKey(lib);
    expect(JSON.parse(before)).toHaveLength(6);
    const tagged: Library = { ...lib, tags: { d: { list: ["t"], updatedAt: 1 } } };
    expect(libraryKey(tagged)).not.toBe(before);
    expect(libraryKey({ ...emptyLibrary(), tags: {} })).toBe(libraryKey(emptyLibrary()));
    expect(hasOrganization(emptyLibrary())).toBe(false);
    expect(hasOrganization({ ...emptyLibrary(), tags: { d: { list: [], updatedAt: 1 } } })).toBe(true);
  });

  it("쓰는 태그: 고른 문서들만, 많이 쓴 것부터", () => {
    const lib: Library = {
      ...emptyLibrary(),
      tags: { a: { list: ["역사", "2학년"], updatedAt: 1 }, b: { list: ["2학년"], updatedAt: 1 }, gone: { list: ["버림"], updatedAt: 1 } },
    };
    expect(allTags(lib, ["a", "b"])).toEqual([
      { tag: "2학년", count: 2 },
      { tag: "역사", count: 1 },
    ]);
  });
});

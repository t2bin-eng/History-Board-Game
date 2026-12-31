import { describe, expect, it } from "vitest";
import type { Book } from "../doc/book";
import { emptyLibrary, hasOrganization, libraryKey, mergeLibrary, parseLibrary, type Library } from "./folders";

const book = (id: string, updatedAt: number, more: Partial<Book> = {}): Book => ({ id, name: id, docs: ["d1"], createdAt: 1, updatedAt, ...more });
const lib = (books?: Record<string, Book>): Library => ({ ...emptyLibrary(), ...(books ? { books } : {}) });

describe("단권화 노트 정리 (v1.5)", () => {
  it("없으면 1.4까지와 같은 키, 있으면 다른 키", () => {
    expect(libraryKey(lib({}))).toBe(libraryKey(lib()));
    expect(libraryKey(lib({ a: book("a", 5) }))).not.toBe(libraryKey(lib()));
    expect(libraryKey(lib({ a: book("a", 5, { order: ["s1"] }) }))).not.toBe(libraryKey(lib({ a: book("a", 5) })));
    expect(hasOrganization(lib({ a: book("a", 5) }))).toBe(true);
  });
  it("노트 하나마다 더 최근 것으로 합치고, 어느 쪽에서 합쳐도 같다", () => {
    const a = lib({ x: book("x", 5, { out: ["s1"] }), y: book("y", 9) });
    const b = lib({ x: book("x", 7, { name: "새 이름" }), y: book("y", 3), z: book("z", 1) });
    const m = mergeLibrary(a, b);
    expect(m.books).toEqual({ x: book("x", 7, { name: "새 이름" }), y: book("y", 9), z: book("z", 1) });
    expect(libraryKey(mergeLibrary(b, a))).toBe(libraryKey(m));
  });
  it("지운 것은 되살아나지 않는다", () => {
    const gone: Book = { id: "x", name: "", docs: [], createdAt: 1, updatedAt: 8, deleted: true };
    expect(mergeLibrary(lib({ x: book("x", 5) }), lib({ x: gone })).books!.x.deleted).toBe(true);
  });
  it("저장했다 읽어도 같다", () => {
    const l = lib({ x: book("x", 7, { order: ["s2", "s1"], out: ["s3"], labels: { red: "꼭 나옴" } }) });
    expect(libraryKey(parseLibrary(JSON.parse(JSON.stringify(l))))).toBe(libraryKey(l));
    expect(parseLibrary({ books: { x: 3, y: null } }).books).toBeUndefined();
  });
});

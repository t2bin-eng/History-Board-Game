import { describe, expect, it } from "vitest";
import { wordUnder } from "./book";
import { addWords, cleanMeaning, countWords, editWord, listWords, markWords, parsePaste, parseWord, wordKey, wordsAsTable, WORDS_MAX, type Words } from "./words";

const from = { doc: "d1", page: "p1" };

describe("영어 단어장 (v1.12)", () => {
  it("담기: 뜻과 담은 자리, 적힌 차례대로 위에서부터", () => {
    const ws: Words = {};
    expect(addWords(ws, [{ w: " Treaty ", m: "조약", from }, { w: "reform", m: "개혁" }, { w: "treaty", m: "x" }], 100)).toEqual({ added: ["treaty", "reform"], again: [] });
    expect(ws.treaty).toMatchObject({ w: "Treaty", m: "조약", from, updatedAt: 100 });
    expect(listWords(ws, { done: false, sort: "new" }).map((x) => x.key)).toEqual(["treaty", "reform"]);
  });
  it("이미 있으면 뜻은 그대로, 외운 단어였으면 다시 외울 단어로", () => {
    const ws: Words = {};
    addWords(ws, [{ w: "treaty", m: "내가 적은 뜻" }, { w: "aim", m: "" }], 1);
    markWords(ws, ["treaty"], true, 2);
    expect(addWords(ws, [{ w: "TREATY", m: "조약" }, { w: "aim", m: "목적" }], 3)).toEqual({ added: [], again: ["treaty", "aim"] });
    expect(ws.treaty).toMatchObject({ w: "treaty", m: "내가 적은 뜻", updatedAt: 3 });
    expect(ws.treaty.done).toBeUndefined();
    expect(ws.aim.m).toBe("목적");
    // 바뀐 것이 없으면 고친 때도 그대로
    addWords(ws, [{ w: "aim", m: "겨냥" }], 9);
    expect(ws.aim).toMatchObject({ m: "목적", updatedAt: 3 });
  });
  it("지운 말은 다시 담을 수 있다, 5000개까지", () => {
    const ws: Words = { aim: { w: "", m: "", at: 0, updatedAt: 5, deleted: true } };
    expect(addWords(ws, [{ w: "aim", m: "목적" }], 6).added).toEqual(["aim"]);
    const many: Words = {};
    expect(addWords(many, Array.from({ length: WORDS_MAX + 5 }, (_, i) => ({ w: `w${i}`, m: "" })), 1).added.length).toBe(WORDS_MAX);
    expect(addWords(many, [{ w: "more", m: "" }], 2).added).toEqual([]);
  });
  it("고치기: 낱말을 바꾸면 옮기고 옛 것은 지운 표시, 있는 말로는 못 바꿈", () => {
    const ws: Words = {};
    addWords(ws, [{ w: "treety", m: "조약", from }, { w: "aim", m: "목적" }], 1);
    expect(editWord(ws, "treety", { w: "treaty", m: "조약" }, 2)).toBe("treaty");
    expect(ws.treety).toMatchObject({ deleted: true, updatedAt: 2 });
    expect(ws.treaty).toMatchObject({ w: "treaty", from });
    expect(editWord(ws, "treaty", { w: "Aim", m: "" }, 3)).toBeNull();
    expect(editWord(ws, "treaty", { w: " ", m: "" }, 3)).toBeNull();
    expect(editWord(ws, "treaty", { w: "treaty", m: "조약" }, 4)).toBe("treaty");
    expect(ws.treaty.updatedAt).toBe(2);
  });
  it("외울 단어 ↔ 외운 단어, 문서별로", () => {
    const ws: Words = {};
    addWords(ws, [{ w: "b", m: "", from }, { w: "a", m: "" }, { w: "c", m: "" }], 1);
    expect(markWords(ws, ["a", "b", "a", "zz"], true, 5)).toBe(2);
    expect(countWords(ws)).toEqual({ todo: 1, done: 2 });
    expect(countWords(ws, "d1")).toEqual({ todo: 0, done: 1 });
    expect(listWords(ws, { done: true, sort: "abc" }).map((x) => x.key)).toEqual(["a", "b"]);
    expect(listWords(ws, { done: true, sort: "abc", doc: "d1" }).map((x) => x.key)).toEqual(["b"]);
    markWords(ws, ["a"], false, 6);
    expect(ws.a.done).toBeUndefined();
  });
  it("섞기: 같은 씨앗이면 같은 차례", () => {
    const ws: Words = {};
    addWords(ws, "alpha beta gamma delta epsilon zeta eta theta".split(" ").map((w) => ({ w, m: "" })), 1);
    const mix = (seed: number) => listWords(ws, { done: false, sort: "mix", seed }).map((x) => x.key).join();
    expect(mix(3)).toBe(mix(3));
    expect(new Set([1, 2, 3, 4, 5].map(mix)).size).toBeGreaterThan(3);
  });
  it("엑셀 붙여넣기와 여러 적는 법", () => {
    expect(parsePaste("treaty\t조약\r\n2\treform\tn.\t개혁\n\n개국\topening\n번호\t뜻")).toEqual([
      { w: "treaty", m: "조약" },
      { w: "reform", m: "개혁" },
      { w: "opening", m: "개국" },
    ]);
    expect(parsePaste("1. abandon 버리다, 포기하다\n② take off - 벗다\nin spite of: ~에도 불구하고\nset = [동] 놓다")).toEqual([
      { w: "abandon", m: "버리다, 포기하다" },
      { w: "take off", m: "벗다" },
      { w: "in spite of", m: "~에도 불구하고" },
      { w: "set", m: "[동] 놓다" },
    ]);
    expect(parsePaste("apple, banana / cherry\ndragon\n가나다")).toEqual(["apple", "banana", "cherry", "dragon"].map((w) => ({ w, m: "" })));
  });
  it("망가진 값 다듬기", () => {
    expect(parseWord("aim", { w: "aim", m: 3, at: "x", from: { doc: 1 }, updatedAt: 4 })).toEqual({ w: "aim", m: "", at: 0, updatedAt: 4 });
    expect(parseWord("aim", { w: "other", updatedAt: 1 })).toBeNull();
    expect(parseWord("aim", null)).toBeNull();
    expect(parseWord("aim", { deleted: true, w: "aim", m: "비밀", updatedAt: 2 })).toEqual({ w: "", m: "", at: 0, updatedAt: 2, deleted: true });
    expect(wordKey("  In   Spite Of ")).toBe("in spite of");
    expect(cleanMeaning("가".repeat(500)).length).toBe(200);
  });
  it("엑셀로 내보내기", () => {
    expect(wordsAsTable([{ w: "aim", m: "목적", at: 1, updatedAt: 1 }])).toBe("aim\t목적");
  });
});

describe("쪽의 글자에서 낱말 집기 (v1.12)", () => {
  const run = (text: string, x0: number, x1: number, y = 0.1) => ({ text, x0, x1, y0: y, y1: y + 0.02 });
  it("짚은 자리의 영어 낱말", () => {
    const runs = [run("The Treaty of Ganghwa", 0.1, 0.5), run("강화도 조약 (1876)", 0.1, 0.4, 0.2)];
    expect(wordUnder(runs, 0.11, 0.11)).toBe("The");
    expect(wordUnder(runs, 0.24, 0.11)).toBe("Treaty");
    expect(wordUnder(runs, 0.48, 0.11)).toBe("Ganghwa");
    expect(wordUnder(runs, 0.2, 0.21)).toBe("");
    expect(wordUnder(runs, 0.24, 0.5)).toBe("");
  });
  it("부호는 떼고, 이음표·아포스트로피가 든 말은 통째로", () => {
    expect(wordUnder([run("(well-known)", 0, 1)], 0.5, 0.11)).toBe("well-known");
    expect(wordUnder([run("nation’s", 0, 1)], 0.3, 0.11)).toBe("nation’s");
    expect(wordUnder([run("조약(treaty)은", 0, 1)], 0.6, 0.11)).toBe("treaty");
  });
});

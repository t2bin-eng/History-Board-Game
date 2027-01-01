import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { baseForms, buildDict, byKorean, cleanLookup, englishWords, entryOf, isEnglishTerm, lookup, meaningOf, parseDetail, suggest, wordsInMarks } from "./dict";

const file = (n: string) => readFileSync(new URL(`../../public/dict/${n}`, import.meta.url), "utf8");
const d = buildDict(file("ko.txt"), file("more.txt"), file("forms.txt"));
const first = (w: string) => lookup(d, w)?.entry.groups[0]?.list[0];

describe("영어사전 자료 (v1.12)", () => {
  it("줄이 낱말 차례이고 칸이 온전하다", () => {
    for (const t of [d.main, d.more]) {
      for (let i = 1; i < t.keys.length; i++) if (!(t.keys[i - 1] < t.keys[i])) throw new Error(`${t.keys[i - 1]} ≥ ${t.keys[i]}`);
      expect(t.lines.filter((l) => l.split("\t").length !== 4)).toEqual([]);
    }
    expect(d.main.keys.length).toBeGreaterThan(25000);
    expect(d.main.lines.filter((l) => !/^([nvarpco]:[^;:]+)(;[nvarpco]:[^;:]+)*$/.test(l.split("\t")[3]))).toEqual([]);
  });
  it("출처와 이용 조건을 함께 넣는다", () => {
    const text = file("LICENSE.txt");
    for (const s of ["국립국어원", "creativecommons.org/licenses/by-sa/2.0/kr", "MPL/2.0", "Princeton University", "ipa-dict", "LemmInflect"]) expect(text).toContain(s);
  });
  it("자주 쓰는 낱말의 첫 뜻", () => {
    expect(first("treaty")).toBe("조약");
    expect(first("history")).toBe("역사");
    expect(first("water")).toBe("물");
    expect(first("abandon")).toBe("버리다");
    expect(first("recent")).toBe("최근의");
    expect(first("reform")).toMatch(/개혁/);
    expect(entryOf(d, "treaty")?.ipa).toBe("ˈtriti");
  });
  it("앞토씨·대이름씨 같은 기본 낱말, 형용사는 꾸미는 꼴로", () => {
    for (const [w, m] of [["in", "~ 안에"], ["about", "~에 대하여"], ["he", "그"], ["because", "~ 때문에"], ["important", "중요한"], ["political", "정치적인"], ["heavy", "무거운"]]) expect([w, first(w)]).toEqual([w, m]);
  });
  it("역사·사회 낱말은 적은 그대로", () => {
    for (const [w, m] of [["independence", "독립, 자립, 자주"], ["cold war", "냉전"], ["warlord", "군벌"], ["suffrage", "참정권, 선거권, 투표권"], ["extraterritorial", "치외 법권의"]]) expect([w, meaningOf(entryOf(d, w)!)]).toEqual([w, m]);
  });
  it("묵음 e·겹친 끝 글자·이름: 엉뚱한 짧은 말로 가지 않는다 (v1.14)", () => {
    for (const [q, w] of "rates rate|notes note|sites site|games game|wages wage|hoped hope|hopped hop|hoping hope|stared stare|starred star|planes plane|using use|cured cure|striped stripe|pasted paste|changed change|changes change|themes theme|pines pine|unites unite|bathed bathe|breathed breathe|rolled roll|controlled control|telling tell|posted post|imposed impose|resisted resist|arranged arrange|boxes box|churches church|heroes hero|tried try|visited visit|created create|agreed agree|led lead|sat sit|wider wide".split("|").map((x) => x.split(" "))) expect([q, lookup(d, q)?.entry.w]).toEqual([q, w]);
  });
  it("우리말로 찾기: 하다·한 꼴이 달라도", () => {
    expect(byKorean(d, "중요하다").map((e) => e.w)).toContain("important");
    expect(byKorean(d, "불평등 조약")[0].w).toBe("unequal treaty");
    expect(byKorean(d, "참정권")[0].w).toBe("suffrage");
  });
  it("활용형은 원형으로", () => {
    for (const [a, b] of [["treaties", "treaty"], ["took", "take"], ["stopped", "stop"], ["making", "make"], ["studies", "study"], ["children", "child"], ["labour", "labour"], ["civilisation", "civilization"], ["women", "woman"], ["nations'", "nation"], ["bigger", "big"]])
      expect([a, lookup(d, a)?.entry.w]).toEqual([a, b]);
    expect(lookup(d, "took")).toMatchObject({ from: "took" });
    expect(lookup(d, "treaty")?.from).toBeUndefined();
  });
  it("다른 낱말의 불규칙 활용이기도 하면 알린다", () => {
    expect(lookup(d, "left")).toMatchObject({ entry: { w: "left" }, also: ["leave"] });
    expect(lookup(d, "slowly")?.also).toEqual([]);
  });
  it("문장 부호를 떼고, 없는 말은 null", () => {
    expect(cleanLookup("  “Treaty,” ")).toBe("treaty");
    expect(cleanLookup("U.S.")).toBe("u.s");
    expect(lookup(d, "qwrtzx")).toBeNull();
    expect(lookup(d, " ... ")).toBeNull();
    expect(baseForms(d, "bus")).toEqual([]);
  });
  it("앞부분으로 권하기: 그 말 먼저, 자주 쓰는 것부터", () => {
    expect(suggest(d, "trea").map((e) => e.w).slice(0, 5)).toContain("treaty");
    expect(suggest(d, "run")[0].w).toBe("run");
    expect(suggest(d, "조약")).toEqual([]);
    expect(suggest(d, "a").length).toBe(12);
  });
  it("우리말로 찾기", () => {
    expect(byKorean(d, "조약")[0].w).toBe("treaty");
    expect(byKorean(d, "혁명").slice(0, 3).map((e) => e.w)).toContain("revolution");
    expect(byKorean(d, "침략").slice(0, 6).map((e) => e.w)).toContain("invasion");
    expect(byKorean(d, "treaty")).toEqual([]);
  });
  it("단어장에 적을 뜻", () => {
    expect(meaningOf(entryOf(d, "treaty")!)).toBe("조약, 협정, 협약");
    expect(meaningOf(entryOf(d, "light")!)).toMatch(/^\[명\] .+ \[형\] /);
  });
  it("수업 화면에 비칠 수 없는 말은 없다", () => {
    for (const w of ["fuck", "shit", "porn"]) expect(entryOf(d, w)).toBeNull();
    for (const t of [d.main, d.more]) expect(t.lines.filter((l) => /병신|검둥이|깜둥이|껌둥이|흰둥이|쪽발이|성교하다/.test(l))).toEqual([]);
  });
  it("영어 풀이 파일", () => {
    const line = file("en/t.txt").split("\n").find((l) => l.startsWith("treaty\t"))!;
    const x = parseDetail(line);
    expect(x.senses[0]).toMatchObject({ pos: "n", similar: ["pact", "accord"] });
    expect(x.korean.get("조약")).toContain("국가");
    expect(existsSync(new URL("../../public/dict/en/a.txt", import.meta.url))).toBe(true);
  });
  it("형광펜으로 칠한 글에서 외울 낱말", () => {
    expect(wordsInMarks(d, ["the treaties of the sovereign nations", "imposed", "조약", "Treaty"])).toEqual(["treaty", "sovereign", "nation", "impose"]);
    expect(wordsInMarks(d, ["civil war"])).toEqual(["civil war"]);
  });
  it("글에서 영어 낱말", () => {
    expect(englishWords("The Treaty of Ganghwa (강화도 조약) — the treaty’s aim")).toEqual(["The", "Treaty", "of", "Ganghwa", "treaty's", "aim"]);
    expect(isEnglishTerm("treaty")).toBe(true);
    expect(isEnglishTerm("Industrial Revolution")).toBe(true);
    expect(isEnglishTerm("강화도")).toBe(false);
    expect(isEnglishTerm("This is a long sentence about it")).toBe(false);
  });
});

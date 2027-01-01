import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { PageWord } from "../doc/pickWords";
import { buildDict } from "./dict";
import { dropPick, joinWords, swapPick, sweepWords, tapWord, termOf, type PickState } from "./wordPick";

const file = (n: string) => readFileSync(new URL(`../../public/dict/${n}`, import.meta.url), "utf8");
const ready = existsSync(new URL("../../public/dict/ko.txt", import.meta.url));
const none: PickState = { picks: [], join: null };
const line = (text: string, y = 0.1): PageWord[] => text.split(" ").map((t, i) => ({ text: t, at: [{ x0: i / 10, x1: i / 10 + 0.08, y0: y, y1: y + 0.02 }] }));
const names = (s: PickState) => s.picks.map((p) => p.w);

describe.skipIf(!ready)("본문에서 낱말 고르기", () => {
  const d = buildDict(file("ko.txt"), file("more.txt"), file("forms.txt"));
  it("원형과 뜻으로, 사전에 없으면 적힌 그대로", () => {
    expect(termOf(d, "Treaties").w).toBe("treaty");
    expect(termOf(d, "Treaties").m).toMatch(/조약/);
    expect(termOf(d, "Xyzzyan’s")).toEqual({ w: "Xyzzyan", m: "" });
    expect(termOf(null, "treaties")).toEqual({ w: "treaties", m: "" });
  });
  it("사전에 따로 실린 활용형: 원형이 훨씬 흔하면 원형, 아니면 그대로. 다른 꼴로 바꿀 수 있다", () => {
    for (const [text, w, alt] of [["challenged", "challenge", "challenged"], ["changing", "changing", "change"], ["largest", "large", "largest"], ["meaning", "meaning", "mean"], ["striking", "striking", "strike"], ["ruler", "ruler", undefined], ["interest", "interest", undefined], ["treaties", "treaty", undefined]] as const) expect([text, termOf(d, text).w, termOf(d, text).alt]).toEqual([text, w, alt]);
    const s = tapWord(none, d, "p1", line("striking")[0]);
    const t = swapPick(s, d, "striking");
    expect(t.picks).toMatchObject([{ key: "strike", w: "strike", alt: "striking", spots: s.picks[0].spots }]);
    expect(t.picks[0].m).toMatch(/치다|때리/);
    expect(swapPick(t, d, "strike").picks[0]).toMatchObject({ key: "striking", m: s.picks[0].m });
    expect(swapPick(t, null, "strike")).toBe(t);
    // 꼴을 바꿔도 같은 말: 다른 자리의 striking을 누르면 빠지고, 쓸어도 겹쳐 담기지 않는다
    const other = { ...line("striking")[0], at: [{ x0: 0.5, x1: 0.6, y0: 0.5, y1: 0.52 }] };
    expect(tapWord(t, d, "p1", other).picks).toEqual([]);
    expect(sweepWords(t, d, "p2", [other], true).picks).toHaveLength(1);
  });
  it("톡 = 고르기, 한 번 더 = 빼기 (다른 자리의 같은 말도)", () => {
    const [a, b] = line("treaty treaties");
    const s = tapWord(none, d, "p1", a);
    expect(s.picks).toMatchObject([{ w: "treaty", key: "treaty", pageId: "p1", spots: a.at }]);
    expect(names(tapWord(s, d, "p1", a))).toEqual([]);
    expect(names(tapWord(s, d, "p1", b))).toEqual([]);
    expect(names(tapWord(s, d, "p2", line("reform")[0]))).toEqual(["treaty", "reform"]);
  });
  it("쓸면 아주 쉬운 말은 빼고 모두, 되풀이한 말은 한 번", () => {
    const words = line("the king signed the treaty with the king");
    expect(names(sweepWords(none, d, "p1", words, true))).toEqual(["king", "sign", "treaty"]);
    // 하나만 쓸었으면 쉬운 말도
    expect(names(sweepWords(none, d, "p1", line("with"), true))).toEqual(["with"]);
    expect(sweepWords(none, d, "p1", [], true)).toBe(none);
  });
  it("사전에 있는 이은 말은 한 말로, 앞의 the는 떼고", () => {
    const s = sweepWords(none, d, "p1", line("the Industrial Revolution"), true);
    expect(s.picks.map((p) => [p.key, p.spots.length])).toEqual([["industrial revolution", 2]]);
    expect(s.join).toBeNull();
    // 이어지지 않은 낱말들이면 따로
    expect(names(sweepWords(none, d, "p1", line("Industrial Revolution"), false)).length).toBe(2);
    // 이은 말의 한 낱말을 누르면 빠진다
    expect(names(tapWord(s, d, "p1", line("the Industrial Revolution")[2]))).toEqual([]);
  });
  it("사전에 없는 이은 말은 한 말로 바꿀 수 있다", () => {
    const first = tapWord(none, d, "p1", line("reform", 0.5)[0]);
    const s = sweepWords(first, d, "p1", line("took the reform oath"), true);
    expect(s.join?.text).toBe("took the reform oath");
    expect(names(s)).toContain("oath");
    const one = joinWords(s);
    expect(names(one)).toEqual(["reform", "took the reform oath"]);
    expect(one.join).toBeNull();
    expect(sweepWords(none, d, "p1", line("one two three four five six"), true).join).toBeNull();
    expect(names(dropPick(one, "reform"))).toEqual(["took the reform oath"]);
  });
});

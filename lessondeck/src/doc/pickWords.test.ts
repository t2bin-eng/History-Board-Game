import { describe, expect, it } from "vitest";
import type { TextRun } from "./book";
import { inCut, uncovered, wordAtPoint, wordsAcross, wordsIn, wordsInRuns, type PageWord } from "./pickWords";

/** 글자마다 폭이 같은 글꼴: 글자 하나 = 0.01 */
const mono = (t: string) => t.length;
const run = (text: string, x: number, y: number, h = 0.02): TextRun => ({ text, x0: x, x1: x + text.length * 0.01, y0: y, y1: y + h });
const texts = (w: PageWord[]) => w.map((x) => x.text);

describe("글 속의 영어 낱말", () => {
  it("따옴표·붙임표는 낱말 안에서만", () => {
    expect(wordsIn("The nation's ‘self-rule’ (1919) café – end-").map((w) => w.text)).toEqual(["The", "nation's", "self-rule", "café", "end"]);
    expect(wordsIn("강화도 조약(Treaty를)").map((w) => [w.text, w.start, w.end])).toEqual([["Treaty", 7, 13]]);
  });
  it("줄 끝에서 나뉜 것만 표시", () => {
    expect(wordsIn("self-rule inde-").map((w) => w.cut)).toEqual([false, true]);
    expect(wordsIn("inde\u00ad ").map((w) => w.cut)).toEqual([true]);
    expect(wordsIn("inde - x").map((w) => w.cut)).toEqual([false, false]);
  });
});

describe("PDF 글자 토막 → 낱말 자리", () => {
  it("낱말마다 자리", () => {
    const [a, b] = wordsInRuns([run("The treaty was", 0.1, 0.2)], 0.7, mono).filter((w) => w.text !== "was");
    expect(a.text).toBe("The");
    expect(b.at[0].x0).toBeCloseTo(0.14);
    expect(b.at[0].x1).toBeCloseTo(0.2);
  });
  it("양쪽 맞춤으로 벌어진 줄은 늘어난 만큼을 띄어쓰기에", () => {
    const loose: TextRun = { ...run("the long view", 0.1, 0.3), x1: 0.1 + 0.13 + 0.04 };
    const got = wordsInRuns([run("plain line one", 0.1, 0.2), run("plain line two", 0.1, 0.25), loose], 0.7, mono).slice(-3);
    expect(got.map((w) => [w.text, +w.at[0].x0.toFixed(3), +w.at[0].x1.toFixed(3)])).toEqual([["the", 0.1, 0.13], ["long", 0.16, 0.2], ["view", 0.23, 0.27]]);
  });
  it("한 글자는 뺀다", () => expect(texts(wordsInRuns([run("a I of", 0.1, 0.2)], 0.7, mono))).toEqual(["of"]));
  it("글자 사이를 좁혀 두 토막이 된 낱말은 하나로, 띄어 쓴 것은 따로", () => {
    expect(texts(wordsInRuns([run("Tr", 0.1, 0.2), run("eaty of", 0.1201, 0.2)], 0.7, mono))).toEqual(["Treaty", "of"]);
    expect(texts(wordsInRuns([run("cold", 0.1, 0.2), run("war", 0.15, 0.2)], 0.7, mono))).toEqual(["cold", "war"]);
    expect(texts(wordsInRuns([run("cold", 0.1, 0.2), run("war", 0.14, 0.3)], 0.7, mono))).toEqual(["cold", "war"]);
  });
  it("줄 끝에서 나뉜 낱말을 사전에 있으면 잇는다 (자리는 둘)", () => {
    const known = (w: string) => ["independence", "self-rule", "self", "rule", "well", "known"].includes(w);
    const lines = (a: string, b: string) => wordsInRuns([run(a, 0.5, 0.2), run(b, 0.1, 0.23)], 0.7, mono, known);
    expect(lines("for inde-", "pendence day").map((w) => [w.text, w.at.length])).toEqual([["for", 1], ["independence", 2], ["day", 1]]);
    expect(texts(lines("self-", "rule"))).toEqual(["self-rule"]);
    expect(texts(lines("well-", "known"))).toEqual(["well", "known"]);
    // 모르는 말의 반쪽이면 이어 본다, 다음 줄이 큰 글자로 시작하면 아니다
    expect(texts(lines("Napo-", "leonic"))).toEqual(["Napoleonic"]);
    expect(texts(lines("anti-", "Japanese"))).toEqual(["anti", "Japanese"]);
  });
  it("자른 쪽은 틀의 자리로, 틀 밖과 오려 낸 곳은 뺀다", () => {
    const list = wordsInRuns([run("upper", 0.1, 0.1), run("lower", 0.1, 0.8)], 0.7, mono);
    const got = inCut(list, { frame: { x: 0, y: 0.5, w: 1, h: 0.5 } });
    expect(texts(got)).toEqual(["lower"]);
    expect(got[0].at[0].y0).toBeCloseTo(0.6);
    const full = { x: 0, y: 0, w: 1, h: 1 };
    const top: [number, number][] = [[0, 0], [1, 0], [1, 0.4], [0, 0.4]];
    expect(texts(inCut(list, { frame: full, holes: [top] }))).toEqual(["lower"]);
    expect(texts(inCut(list, { frame: full, keep: [top] }))).toEqual(["upper"]);
    expect(texts(inCut(list, { frame: { ...full, h: 1.5 }, sheet: { ...full, h: 0.5 } }))).toEqual(["upper"]);
    expect(inCut(list, undefined)).toEqual(list);
  });
  it("베일 아래의 낱말은 뺀다", () => {
    const list = wordsInRuns([run("secret answer", 0.1, 0.1)], 0.7, mono);
    expect(texts(uncovered(list, [{ x0: 0.09, x1: 0.165, y0: 0.09, y1: 0.13 }]))).toEqual(["answer"]);
  });
});

describe("누른 낱말 · 쓸고 지나간 낱말", () => {
  const list = wordsInRuns([run("the treaty of peace", 0.1, 0.2), run("second line here", 0.1, 0.23)], 0.7, mono);
  const near = { x: 0.01, y: 0.01 };
  it("살짝 빗나가면 가장 가까운 것, 멀면 없음", () => {
    expect(list[wordAtPoint(list, 0.16, 0.21, near)].text).toBe("treaty");
    expect(list[wordAtPoint(list, 0.16, 0.195, near)].text).toBe("treaty");
    expect(list[wordAtPoint(list, 0.16, 0.226, near)].text).toBe("second");
    expect(wordAtPoint(list, 0.16, 0.15, near)).toBe(-1);
  });
  it("줄을 따라 쓸면 그 줄만", () => {
    expect(wordsAcross(list, { x: 0.15, y: 0.21 }, { x: 0.29, y: 0.212 }).map((i) => list[i].text)).toEqual(["treaty", "of", "peace"]);
    expect(wordsAcross(list, { x: 0.15, y: 0.225 }, { x: 0.29, y: 0.225 })).toEqual([]);
    expect(wordsAcross(list, { x: 0.15, y: 0.21 }, { x: 0.15, y: 0.24 }).map((i) => list[i].text)).toEqual(["treaty", "second"]);
  });
});

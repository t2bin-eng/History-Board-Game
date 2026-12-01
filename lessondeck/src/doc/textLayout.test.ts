import { describe, expect, it } from "vitest";
import { boxChrome, fitSize, heightForSize, justifyShift, justifySpacing, layoutBox, LINE_HEIGHT, textBlockHeight, valignRatio, wrapLines, wrapParagraphs, type Measure } from "./textLayout";
import type { TextBox } from "./types";

// 고정폭: 글자 하나 = 글자 크기만큼
const mono: Measure = (text, size) => [...text].length * size;
const plain = boxChrome({ text: "" });

describe("줄바꿈", () => {
  it("띄어쓰기 단위로 나누고 줄바꿈 문자는 그대로", () => {
    expect(wrapLines("조선 후기 사회 변동", 50, 10, mono)).toEqual(["조선 후기", "사회 변동"]);
    expect(wrapLines("첫 줄\n둘째", 100, 10, mono)).toEqual(["첫 줄", "둘째"]);
  });

  it("단어 하나가 줄보다 길면 글자 단위로 나눈다", () => {
    expect(wrapLines("encykorea", 40, 10, mono)).toEqual(["ency", "kore", "a"]);
  });

  it("문단 맨 앞 들여쓰기는 살리고 줄 끝 공백은 지운다", () => {
    expect(wrapLines("  가나 다라", 50, 10, mono)).toEqual(["  가나", "다라"]);
  });
});

describe("상자에 맞춘 글자 크기", () => {
  it("상자를 넓히면 줄이 줄고 글자가 커진다", () => {
    const narrow = fitSize("조선 후기 사회 변동", 100, 60, plain, mono);
    const wide = fitSize("조선 후기 사회 변동", 400, 60, plain, mono);
    expect(wide).toBeGreaterThan(narrow);
    expect(wrapLines("조선 후기 사회 변동", 400, wide, mono)).toHaveLength(1);
  });

  it("고른 크기에서 글이 상자 안에 다 들어간다", () => {
    const s = fitSize("가나다라마바사 아자차카", 120, 90, plain, mono);
    const lines = wrapLines("가나다라마바사 아자차카", 120, s, mono);
    expect(lines.length * s * LINE_HEIGHT).toBeLessThanOrEqual(90);
    for (const l of lines) expect(mono(l, s)).toBeLessThanOrEqual(120);
    // 조금 더 키우면 넘친다
    const bigger = wrapLines("가나다라마바사 아자차카", 120, s + 1, mono);
    expect(bigger.length * (s + 1) * LINE_HEIGHT > 90 || bigger.some((l) => mono(l, s + 1) > 120)).toBe(true);
  });

  it("링크는 테두리 여백과 아이콘 자리를 빼고 맞춘다", () => {
    const chrome = boxChrome({ link: { type: "url", url: "https://example.com" }, text: "자료" });
    expect(fitSize("자료", 100, 100, chrome, mono)).toBeLessThan(fitSize("자료", 100, 100, plain, mono));
  });
});

describe("상자 배치", () => {
  const base: TextBox = { id: "b", x: 0.1, y: 0.1, text: "", size: 24, color: "#000" };

  it("크기가 없는 상자는 글자 크기 그대로, 페이지 끝에서 줄바꿈", () => {
    const l = layoutBox({ ...base, x: 0.9 }, "가나다라마바사", 1.4, mono);
    expect(l.fitted).toBe(false);
    expect(l.size).toBe(24);
    expect(l.lines).toEqual(["가나다라", "마바사"]);
  });

  it("크기가 있는 상자: 글자는 고른 크기 그대로 (상자를 키워도 커지지 않음, v0.29)", () => {
    const l = layoutBox({ ...base, w: 0.2, h: 0.05 }, "가나", 1.4, mono);
    expect(l.fitted).toBe(true);
    expect(l.size).toBe(24);
    expect(l.lines).toEqual(["가나"]);
    expect(layoutBox({ ...base, w: 0.8, h: 0.5 }, "가나", 1.4, mono).size).toBe(24);
  });

  it("크기가 있는 상자: 고른 크기로 다 안 들어가면 들어가는 크기로 줄임 (세로는 페이지 비율로)", () => {
    const l = layoutBox({ ...base, size: 200, w: 0.2, h: 0.05 }, "가나", 1.4, mono);
    // 가로 200에 두 글자 → 100, 세로 0.05×1000×1.4 = 70 (여유 3% 빼고) → 67.9/1.3
    expect(l.size).toBeCloseTo((70 * 0.97) / LINE_HEIGHT, 0);
    expect(l.lines).toEqual(["가나"]);
  });

  it("세로 맞춤 비율과, 고른 크기에 필요한 상자 높이", () => {
    expect(valignRatio({})).toBe(0.5);
    expect(valignRatio({ valign: "top" })).toBe(0);
    expect(valignRatio({ valign: "bottom" })).toBe(1);
    const box = { ...base, w: 0.1, h: 0.02 };
    // 가로 97에 글자 24 → 한 줄 4자 → "가나다라마바사" 두 줄 → 2×24×1.3 = 62.4 → ÷0.97 ÷(1000×1.4)
    const h = heightForSize(box, "가나다라마바사", 24, 1.4, mono);
    expect(h).toBeCloseTo((2 * 24 * LINE_HEIGHT) / 0.97 / 1400, 3);
    const l = layoutBox({ ...box, h }, "가나다라마바사", 1.4, mono);
    expect(l.size).toBe(24);
    expect(textBlockHeight(l)).toBeCloseTo(2 * 24 * LINE_HEIGHT, 6);
  });
});

describe("기본 맞춤 (v0.66): 이어 쓰기 + 양쪽 맞춤", () => {
  it("한글 낱말은 줄 끝에서 글자 단위로 나눠 남은 자리를 채운다 (영어 낱말은 그대로 다음 줄로)", () => {
    // 한 줄 = 7글자
    expect(wrapLines("조선 후기 사회 변동", 70, 10, mono, true)).toEqual(["조선 후기 사", "회 변동"]);
    expect(wrapLines("조선 후기 사회 변동", 70, 10, mono)).toEqual(["조선 후기", "사회 변동"]);
    expect(wrapLines("ab cd efgh", 60, 10, mono, true)).toEqual(["ab cd", "efgh"]);
  });

  it("남은 자리가 없으면 다음 줄에서 잇고, 긴 낱말은 줄마다 채운다", () => {
    expect(wrapLines("가나다라마 바사아자차카타파하", 60, 10, mono, true)).toEqual(["가나다라마", "바사아자차카", "타파하"]);
  });

  it("줄마다 문단의 마지막 줄인지 알려 준다", () => {
    expect(wrapParagraphs("조선 후기 사회 변동\n끝", 70, 10, mono, true)).toEqual({ lines: ["조선 후기 사", "회 변동", "끝"], ends: [false, true, true] });
  });

  it("양쪽 맞춤 간격: 띄어쓰기마다 나누고, 없으면 글자 사이에. 마지막 줄·들여쓰기는 늘이지 않는다", () => {
    expect(justifySpacing("조선 후기 사", 60, 80, false)).toEqual({ word: 10, letter: 0 });
    expect(justifySpacing("가나다", 30, 50, false)).toEqual({ word: 0, letter: 10 });
    expect(justifySpacing("조선 후기", 50, 80, true)).toEqual({ word: 0, letter: 0 });
    expect(justifySpacing("  가나 다", 60, 70, false)).toEqual({ word: 10, letter: 0 });
    expect(justifySpacing("가나다", 30, 20, false)).toEqual({ word: 0, letter: 0 });
  });

  it("그리는 자리(justifyShift)는 들여쓰기 뒤 띄어쓰기·글자 수만큼 밀린다", () => {
    const sp = { word: 5, letter: 0 };
    expect(justifyShift("  가 나 다", 2, sp)).toBe(0);
    expect(justifyShift("  가 나 다", 4, sp)).toBe(5);
    expect(justifyShift("  가 나 다", 6, sp)).toBe(10);
    expect(justifyShift("가나다", 2, { word: 0, letter: 3 })).toBe(6);
  });

  it("기본 맞춤 상자: 크기가 정해진 상자는 글자 자리 폭, 아니면 가장 긴 줄 폭으로 맞춘다", () => {
    const fixed = layoutBox({ id: "b", x: 0, y: 0, text: "조선 후기 사회 변동", size: 10, color: "#000", w: 0.0722, h: 0.2, align: "justify" }, "조선 후기 사회 변동", 1, mono);
    expect(fixed.lines).toEqual(["조선 후기 사", "회 변동"]);
    expect(fixed.ends).toEqual([false, true]);
    expect(fixed.justifyWidth).toBeCloseTo(0.0722 * 1000 * 0.97);
    const auto = layoutBox({ id: "b", x: 0.94, y: 0, text: "조선 후기 사회 변동", size: 10, color: "#000", align: "justify" }, "조선 후기 사회 변동", 1, mono);
    expect(auto.justifyWidth).toBe(Math.max(...auto.lines.map((l) => mono(l, 10))));
    // 다른 맞춤은 양쪽 맞춤 폭이 없다
    expect(layoutBox({ id: "b", x: 0, y: 0, text: "가", size: 10, color: "#000" }, "가", 1, mono).justifyWidth).toBeUndefined();
  });

  it("글자 크기에 맞춘 상자 높이도 이어 쓰기로 잰다", () => {
    const box: TextBox = { id: "b", x: 0, y: 0, text: "", size: 10, color: "#000", w: 0.0722, h: 0.01, align: "justify" };
    const h = heightForSize(box, "조선 후기 사회 변동", 10, 1, mono);
    expect(h * 1000 * 0.97).toBeCloseTo(2 * 10 * LINE_HEIGHT, 0);
  });
});

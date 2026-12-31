import { describe, expect, it } from "vitest";
import { glyphParts, splitSyllable } from "./hangul";

const jamo = (ch: string) => glyphParts(ch).map((p) => p.jamo + p.role).join(" ");

describe("한글 뼈대", () => {
  it("음절을 초성·모음·받침으로 나눈다", () => {
    expect(splitSyllable("한")).toEqual(["ㅎ", "ㅏ", "ㄴ"]);
    expect(splitSyllable("가")).toEqual(["ㄱ", "ㅏ", ""]);
    expect(splitSyllable("A")).toBeNull();
  });

  it("모음 자리에 따라 초성 자리를 나눈다 (왼쪽 L · 위 T), 겹모음은 두 부분으로", () => {
    expect(jamo("한")).toBe("ㅎL ㅏV ㄴB");
    expect(jamo("국")).toBe("ㄱT ㅜV ㄱB");
    expect(jamo("화")).toBe("ㅎT ㅗV ㅏV");
    expect(jamo("8")).toBe("8S");
    expect(jamo(",")).toBe("");
    expect(jamo(" ")).toBe("");
  });

  it("쓰는 차례가 여럿인 자모는 여러 뼈대를 갖는다 (네 획 ㅂ · 이어 쓴 ㅂ)", () => {
    const b = glyphParts("바")[0];
    const counts = new Set(b.ways.map((w) => w.length));
    expect(counts.has(4)).toBe(true);
    expect(counts.has(1)).toBe(true);
  });
});

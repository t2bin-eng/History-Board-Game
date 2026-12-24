// 도형 보정 "뗄 때마다"가 글씨를 바꾸지 않게 (v0.78): 흘려 쓴 한글을 멈추지 않고 뗐을 때
import { describe, expect, it } from "vitest";
import { boxOf, CURSIVE, glyphPath, keepAll, PAGE, penSamples, setSeed, type P } from "./cursive.testutil";
import { holdResult, liftResult, writingSize } from "./holdShape";

const written = (path: P[], seed: number, v: number): P[] => {
  setSeed(seed);
  return keepAll(penSamples(path, v), 2).map((q) => [q[0] * PAGE.width, q[1] * PAGE.height]);
};
const raw = (px: P[]) => holdResult(px, PAGE, 2, Math.max(...boxOf(px)) < 28, 2, { wave: false });

describe("뗄 때마다 — 글씨는 그대로 (v0.78)", () => {
  it("흘려 쓴 글자(14~50px)는 쓴 그대로 — 0.77은 ㄹ·ㅣ·ㅏ를 곡선·화살표로 바꿨다", () => {
    let n = 0;
    let old = 0;
    let now = 0;
    for (const [name, key] of Object.entries(CURSIVE)) {
      // ㅣ(휨)·ㅣ(날림)은 살짝 휜 선 그 자체
      for (const size of [14, 22, 34, 50])
        for (let k = 0; k < 6; k++) {
          const px = written(glyphPath(key, size), 100 + k * 31 + size, 0.25 + k * 0.15);
          const was = raw(px);
          const is = liftResult(px, was);
          n++;
          // 곧은 선은 뗄 때마다에서는 쓰지 않는다
          if (was && was.type !== "line") old++;
          if (is && is.type !== "line") now++;
          expect(is?.type === "shape" ? name : "", `${name} ${size}`).toBe("");
        }
    }
    expect(old / n).toBeGreaterThan(0.2);
    expect(now / n).toBeLessThan(0.02);
  });

  it("작은 괄호·C는 원호로, 큰 획은 예전처럼", () => {
    const arc = (r: number, from: number, to: number): P[] => Array.from({ length: 60 }, (_, i) => [300 + r * Math.cos(from + ((to - from) * i) / 59), 300 + r * Math.sin(from + ((to - from) * i) / 59)]);
    for (const r of [14, 22]) {
      const px = written(arc(r, -1, 1), 7, 0.2);
      expect(liftResult(px, raw(px))).not.toBeNull();
    }
    const big = written(glyphPath(CURSIVE["ㄹ"], 160), 9, 0.6);
    expect(raw(big)?.type).toBe("smooth");
    expect(liftResult(big, raw(big))).toEqual(raw(big));
  });

  it("글씨를 쓰는 중(최근 획 셋 이상, 가운데 60px 안)이면 두 배 크기까지 글씨로 본다", () => {
    expect(writingSize(30, [20, 24])).toBe(false);
    expect(writingSize(30, [20, 24, 12])).toBe(true);
    expect(writingSize(45, [20, 24, 12])).toBe(false);
    expect(writingSize(80, [90, 100, 110])).toBe(false);
  });
});

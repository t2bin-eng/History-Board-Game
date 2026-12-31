import { describe, expect, it } from "vitest";
import { glyphParts, type P2 } from "./hangul";
import { matchText, readText } from "./handMatch";
import { Hand, WRITERS } from "./handwriter.testutil";

type Ink = ReturnType<Hand["write"]>;
const xy = (ink: Ink) => ink.map((s) => s.map((q): P2 => [q.x, q.y]));

/** 자모마다 맞댄 점이 정말 그 자모의 점인지 (겹침 80% 넘으면 맞음) */
function rightJamo(text: string, ink: Ink): { right: number; all: number } {
  const m = matchText(text, xy(ink));
  const label = ink.map((s) => s.map((): [number, number] => [-9, -9]));
  for (const g of m.glyphs) for (const part of g.parts) for (const q of part.pieces) for (let i = q.from; i <= q.to; i++) label[q.stroke][i] = [part.ch, part.part];
  let right = 0;
  let all = 0;
  [...text].forEach((char, ch) =>
    glyphParts(char).forEach((_, pi) => {
      let inter = 0;
      let union = 0;
      ink.forEach((s, si) =>
        s.forEach((q, i) => {
          // 획과 획을 이은 선은 어느 자모여도 된다
          if (q.part === -1) return;
          const a = q.ch === ch && q.part === pi;
          const b = label[si][i][0] === ch && label[si][i][1] === pi;
          if (a && b) inter++;
          if (a || b) union++;
        }),
      );
      all++;
      if (union && inter / union >= 0.8) right++;
    }),
  );
  return { right, all };
}

describe("따라 쓴 문장 맞대기", () => {
  const TEXTS = ["다람쥐 헌 쳇바퀴에 타고파", "갑신정변(1884)", "흥선 대원군, 병인양요와 척화비"];
  for (const w of WRITERS)
    it(`${w.name}: 자모의 98% 넘게 제자리에`, () => {
      const hand = new Hand(w, 77);
      let right = 0;
      let all = 0;
      for (const t of TEXTS) {
        const r = rightJamo(t, hand.write(t, 900));
        right += r.right;
        all += r.all;
      }
      expect(all).toBeGreaterThan(60);
      expect(right / all).toBeGreaterThan(0.98);
    }, 60000);

  it("두 줄로 쓰고 밑줄을 그어도: 줄을 바꾼 첫 글자를 읽고, 밑줄은 어느 글자에도 넣지 않는다", () => {
    const hand = new Hand(WRITERS[0], 5);
    const text = "갑신정변(1884)";
    const ink = xy(hand.write(text, 300));
    const all = ink.flat();
    const y = Math.max(...all.map((q) => q[1])) + 14;
    ink.push(Array.from({ length: 30 }, (_, i): P2 => [20 + i * 8, y + Math.sin(i)]));
    const m = matchText(text, ink);
    expect(m.extra).toContain(ink.length - 1);
    expect(readText(text, m)).toEqual({ total: 8, good: 8, ok: true });
  }, 60000);

  it("맞게 쓴 문장은 배우고, 다른 글을 쓴 것은 배우지 않는다", () => {
    const card = "다람쥐 헌 쳇바퀴에 타고파";
    for (const w of WRITERS.filter((_, i) => i % 2 === 0)) {
      const hand = new Hand(w, 5);
      const right = readText(card, matchText(card, xy(hand.write(card, 900))));
      expect(right.ok, w.name).toBe(true);
      expect(right.good, w.name).toBeGreaterThanOrEqual(10);
      for (const other of ["세종 훈민정음", "1894년 갑오개혁", "안녕하세요 반갑습니다"]) expect(readText(card, matchText(card, xy(hand.write(other, 900)))).ok, `${w.name}: ${other}`).toBe(false);
    }
  }, 60000);
});

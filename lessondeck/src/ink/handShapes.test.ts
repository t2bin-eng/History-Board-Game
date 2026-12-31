import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { P2 } from "./hangul";
import { matchText } from "./handMatch";
import { absorbStroke, evenPoints, FORM_POINTS, forgetLettersCache, HAND_LETTERS_KEY, isMyLetter, learnLetters, letterSize, loadLetters, longSide, mergeLetters, parseLetters, recognize, saveLetters, tidyStroke, type HandLetters, type Written } from "./handShapes";
import { jamoHabits, jamoObject, joinedJamo } from "./handWords";
import { holdResult, liftResult } from "./holdShape";
import { Hand, WRITERS } from "./handwriter.testutil";

const CARDS = ["다람쥐 헌 쳇바퀴에 타고파", "1919년 3·1 운동, 대한민국 임시 정부", "갑신정변(1884)", "흥선 대원군, 병인양요와 척화비"];
const NOTE = "강화도 조약과 개화 정책";
const PAGE = { width: 1200, height: 1700 };

const xy = (ink: ReturnType<Hand["write"]>) => ink.map((s) => s.map((q): P2 => [q.x, q.y]));
const written = (hand: Hand, texts: string[]): Written[] =>
  texts.map((t) => {
    const strokes = xy(hand.write(t, 900));
    return { match: matchText(t, strokes), strokes };
  });

/** 뗄 때마다 하는 도형 보정이 이 획을 바꾸나 */
const lifted = (p: P2[]) => {
  const long = longSide(p);
  const r = long < 7 ? null : liftResult(p, holdResult(p, PAGE, 3, long < 28, 1.5, { wave: false }));
  return !!r && r.type !== "line";
};

describe("내 글씨 배우기", () => {
  let hand: Hand;
  let list: Written[];
  let mine: HandLetters;
  let note: P2[][];
  beforeAll(() => {
    hand = new Hand(WRITERS[1], 154);
    list = written(hand, CARDS);
    mine = learnLetters(list);
    note = xy(hand.write(NOTE, 900));
  }, 60000);

  it("자모마다 그 사람이 쓴 모양·횟수·획 수를 배운다", () => {
    const h = mine.jamo.find((f) => f.jamo === "ㅎ")!;
    expect(h.n).toBe([...CARDS.join("")].filter((c) => "헌한흥화".includes(c)).length);
    expect(h.s.length).toBe(h.strokes);
    expect(mine.jamo.map((f) => f.jamo)).toEqual(expect.arrayContaining(["ㄱ", "ㄴ", "ㅇ", "ㅏ", "ㅣ", "1", "8", "9"]));
    expect(mine.size).toBeGreaterThan(20);
  });

  it("이어 쓰는 버릇을 말로 한다", () => {
    expect(jamoHabits({ jamo: "ㅎ", n: 5, s: [], strokes: 2, even: 0.9, joined: 4 })).toEqual(["보통 3획인 ㅎ을 2획으로 이어 쓰시네요", "늘 비슷하게 쓰시네요 (고르기 90%)", "옆 자모와 이어 쓰실 때가 많아요 (5번 중 4번)"]);
    expect(jamoHabits({ jamo: "ㅏ", n: 1, s: [], strokes: 2 })).toEqual(["ㅏ는 또박또박 2획으로 쓰시네요"]);
    expect(jamoObject("4")).toBe("4를");
    expect(jamoObject("3")).toBe("3을");
    expect(joinedJamo([{ jamo: "ㅁ", n: 2, s: [], strokes: 1 }, { jamo: "ㄷ", n: 2, s: [], strokes: 2 }])).toEqual(["ㅁ"]);
  });

  it("새로 쓴 글씨를 알아본다 — 배우지 않은 문장에서도", () => {
    const known = note.filter((s) => s.length >= 4 && (recognize(s, mine)?.sure ?? 0) >= 0.75);
    expect(known.length / note.length).toBeGreaterThan(0.85);
  });

  it("뗄 때마다 하는 도형 보정이 글씨를 바꾸지 않는다 (배우기 전에는 다섯에 하나)", () => {
    const wrong = note.filter(lifted);
    expect(wrong.length / note.length).toBeGreaterThan(0.12);
    expect(wrong.filter((s) => !isMyLetter(s, mine)).length / note.length).toBeLessThan(0.05);
  });

  it("크게 그린 도형은 글씨로 보지 않고 다듬지도 않는다", () => {
    const line = (a: P2, b: P2): P2[] => Array.from({ length: 30 }, (_, i): P2 => [a[0] + ((b[0] - a[0]) * i) / 29, a[1] + ((b[1] - a[1]) * i) / 29]);
    const poly = (...c: P2[]) => c.slice(1).flatMap((q, i) => line(c[i], q));
    const shapes: Record<string, P2[]> = {
      동그라미: Array.from({ length: 60 }, (_, i): P2 => [75 * Math.cos((-i / 59) * 2 * Math.PI - 1.4), 70 * Math.sin((-i / 59) * 2 * Math.PI - 1.4)]),
      네모: poly([0, 0], [0, 100], [150, 100], [150, 0], [0, 0]),
      직선: line([0, 0], [160, 5]),
      화살표: poly([0, 0], [150, 0], [115, -25], [150, 0], [115, 25]),
    };
    for (const [name, p] of Object.entries(shapes)) {
      expect(isMyLetter(p, mine), name).toBe(false);
      if (name !== "화살표") expect(tidyStroke(p, mine, 3), name).toBeNull();
    }
  });

  it("다듬기: 점 수는 그대로, 세기의 한계 안에서만, 끄면 그대로", () => {
    let moved = 0;
    for (const s of note) {
      expect(tidyStroke(s, mine, 0)).toBeNull();
      const caps = { 1: 0.07, 2: 0.11, 3: 0.17 } as const;
      for (const level of [1, 2, 3] as const) {
        const r = tidyStroke(s, mine, level);
        if (!r) continue;
        moved++;
        expect(r.points.length).toBe(s.length);
        const far = Math.max(...r.points.map((q, i) => Math.hypot(q[0] - s[i][0], q[1] - s[i][1])));
        expect(far).toBeLessThanOrEqual(longSide(s) * caps[level] + 0.01);
        // 두 끝은 덜 옮긴다 (다음 획과 벌어지지 않게)
        expect(Math.hypot(r.points[0][0] - s[0][0], r.points[0][1] - s[0][1])).toBeLessThanOrEqual(longSide(s) * caps[level] * 0.8 + 0.01);
      }
    }
    expect(moved).toBeGreaterThan(note.length);
  });

  it("다듬으면 이 사람의 고른 모양에 가까워진다: 급하게 쓴 같은 문장", () => {
    // 같은 사람(같은 버릇)이 흔들림만 크게 해서 쓴 것과, 흔들림 없이 쓴 것(뜻한 모양)을 견준다
    const base = { ...WRITERS[1] };
    const steady = new Hand({ ...base }, 154);
    const L = learnLetters(written(steady, CARDS));
    const rush = xy(steady.write(NOTE, 900));
    let before = 0;
    let after = 0;
    for (const s of rush) {
      const r = tidyStroke(s, L, 2);
      const fit = recognize(s, L)?.fit;
      if (!r || !fit) continue;
      const d = (p: readonly P2[]) => evenPoints(p, FORM_POINTS).reduce((t, q, i) => t + Math.hypot(q[0] - fit[i][0], q[1] - fit[i][1]), 0);
      before += d(s);
      after += d(r.points);
    }
    expect(before).toBeGreaterThan(0);
    expect(after).toBeLessThan(before * 0.75);
  }, 60000);

  it("평소 필기: 알아본 획은 평균을 조금 옮기고, 처음 보는 모양은 세 번 되풀이되면 새 본이 된다", () => {
    const L = structuredClone(mine);
    const s = note.find((q) => (recognize(q, L)?.sure ?? 0) > 0.95 && recognize(q, L)!.share > 0.9)!;
    const f = recognize(s, L)!.form;
    const n = f.n;
    expect(absorbStroke(L, s)).toBe(true);
    expect(f.n).toBe(n + 1);
    // 소용돌이는 배운 적이 없다
    const spiral = (k: number): P2[] => Array.from({ length: 60 }, (_, i): P2 => [Math.cos(i / 5) * (4 + i / 2.4) + Math.sin(i * k) * 0.3, Math.sin(i / 5) * (4 + i / 2.4)]);
    const count = L.forms.length;
    expect(recognize(spiral(1), L)).toBeNull();
    absorbStroke(L, spiral(1));
    absorbStroke(L, spiral(2));
    expect(recognize(spiral(3), L)).toBeNull();
    absorbStroke(L, spiral(3));
    expect(L.forms.length).toBe(count + 1);
    expect(recognize(spiral(4), L)?.form.name).toBe("");
  });

  it("더 가르치면 보탠다: 횟수가 늘고, 받침과 초성은 섞이지 않는다", () => {
    const more = learnLetters(written(hand, [CARDS[0]]));
    const all = mergeLetters(mine, more);
    const n = (l: HandLetters, j: string) => l.jamo.find((f) => f.jamo === j)?.n ?? 0;
    expect(n(all, "ㅎ")).toBe(n(mine, "ㅎ") + n(more, "ㅎ"));
    expect(all.forms.length).toBeGreaterThanOrEqual(mine.forms.length);
    expect(all.forms.reduce((t, f) => t + f.n, 0)).toBe(mine.forms.reduce((t, f) => t + f.n, 0) + more.forms.reduce((t, f) => t + f.n, 0));
  }, 60000);

  it("글씨 크기: 최근에 쓴 획이 셋 넘으면 거기서", () => {
    expect(letterSize(mine, [])).toBe(mine.size);
    expect(letterSize(mine, [100, 90, 110, 95, 105])).toBe(110);
  });

  describe("기기에 기억", () => {
    const store = new Map<string, string>();
    afterEach(() => {
      vi.unstubAllGlobals();
      store.clear();
      forgetLettersCache();
    });
    const stub = () => vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });

    it("저장하고 다시 읽는다. 문장·획의 차례는 남지 않는다", () => {
      stub();
      saveLetters(mine);
      forgetLettersCache();
      expect(loadLetters()).toEqual(mine);
      const raw = store.get(HAND_LETTERS_KEY)!;
      expect(raw).not.toMatch(/[가-힣]/);
      expect(raw.length).toBeLessThan(80000);
      saveLetters(null);
      expect(store.has(HAND_LETTERS_KEY)).toBe(false);
      expect(loadLetters()).toBeNull();
    });

    it("어긋난 값은 버린다", () => {
      expect(parseLetters(null)).toBeNull();
      expect(parseLetters({ v: 2, forms: [], jamo: [] })).toBeNull();
      const bad = { ...mine, forms: [...mine.forms, { name: "ㄱL1", n: 2, dev: 0, p: [1, 2, 3] }], size: 9999 };
      const l = parseLetters(JSON.parse(JSON.stringify(bad)))!;
      expect(l.forms.length).toBe(mine.forms.length);
      expect(l.size).toBeUndefined();
    });
  });
});

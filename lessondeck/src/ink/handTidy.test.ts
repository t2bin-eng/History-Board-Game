import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { P2 } from "./hangul";
import { flushLetters, learnShape } from "./handLearn";
import { matchText } from "./handMatch";
import { forgetHandProfileCache, handSummary, handTidy, parseHandProfile, previewStrokes, saveHandProfile, tidyPoints, type RawStroke } from "./handProfile";
import { forgetLettersCache, HAND_LETTERS_KEY, learnLetters, loadLetters, saveLetters, type HandLetters } from "./handShapes";
import { Hand, WRITERS } from "./handwriter.testutil";
import type { InkPoint } from "./types";

// 배운 글씨를 앱 획에 쓰기 (v1.7): 필기 프로필의 세기 · 0~1 좌표 다듬기 · 평소 필기로 더 배우기

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: () => null,
  length: 0,
};

const TEXTS = ["다람쥐 헌 쳇바퀴에 타고파", "흥선 대원군, 병인양요와 척화비"];
let mine: HandLetters;
let note: P2[][];
beforeAll(() => {
  const hand = new Hand(WRITERS[1], 154);
  const xy = (t: string) => hand.write(t, 900).map((s) => s.map((q): P2 => [q.x, q.y]));
  mine = learnLetters(
    TEXTS.map((t) => {
      const strokes = xy(t);
      return { match: matchText(t, strokes), strokes };
    }),
  );
  note = xy("대한 화친");
}, 60000);

afterEach(() => {
  vi.useRealTimers();
  flushLetters();
  mem.clear();
  forgetHandProfileCache();
  forgetLettersCache();
});

describe("내 글씨로 다듬기 (앱 획)", () => {
  it("필기 프로필에 세기를 두고, 어긋난 값은 끔", () => {
    expect(parseHandProfile({ v: 1, gamma: 1, tidy: 2 })).toEqual({ v: 1, gamma: 1, at: "", tidy: 2 });
    expect(parseHandProfile({ v: 1, gamma: 1, tidy: 0 })).toEqual({ v: 1, gamma: 1, at: "" });
    expect(parseHandProfile({ v: 1, gamma: 1, tidy: 4 })).toEqual({ v: 1, gamma: 1, at: "" });
    expect(handSummary({ gamma: 1, tidy: 3, learn: true })).toEqual(["내 글씨로 다듬기 강하게", "평소 필기로 맞추는 중"]);
    expect(handTidy()).toBe(0);
    saveHandProfile({ v: 1, gamma: 1, at: "", tidy: 1 });
    expect(handTidy()).toBe(1);
  });

  it("0~1 좌표 획: 점 수·필압은 그대로, 모르는 획은 받은 배열 그대로", () => {
    const pts = (s: P2[]): InkPoint[] => s.map(([x, y], i) => [x / 1000, y / 1400, 0.3 + (i % 5) / 10]);
    let moved = 0;
    for (const s of note) {
      const a = pts(s);
      const b = tidyPoints(a, mine, 2, 1000, 1400);
      expect(b.length).toBe(a.length);
      expect(b.map((q) => q[2])).toEqual(a.map((q) => q[2]));
      if (b !== a) moved++;
    }
    expect(moved).toBeGreaterThan(3);
    const zigzag = pts(Array.from({ length: 40 }, (_, i): P2 => [100 + i * 2, 100 + (i % 8 < 4 ? i % 4 : 4 - (i % 4)) * 9]));
    expect(tidyPoints(zigzag, mine, 3, 1000, 1400)).toBe(zigzag);
  });

  it("견주는 그림에도 같게: 끄면 쓴 그대로", () => {
    const raws: RawStroke[] = note.map((s, k) => ({ pointerType: "pen", samples: s.map(([x, y], i) => ({ x, y, t: k * 2000 + i * 8, p: 0.5 })) }));
    const tune = { gamma: 1, level: 2, trim: 1, bounce: 0 } as const;
    const pen = { color: "#000", width: 3 };
    const page = { width: 900, height: 400 };
    const plain = previewStrokes(raws, pen, page, tune);
    expect(previewStrokes(raws, pen, page, { ...tune, tidy: 0, letters: mine })).toEqual(plain);
    expect(previewStrokes(raws, pen, page, { ...tune, tidy: 2, letters: mine })).not.toEqual(plain);
  });
});

describe("평소 필기로 글씨 모양도 더 배우기", () => {
  const recent = [40, 45, 50, 42];
  const total = (l: HandLetters | null) => l!.forms.reduce((n, f) => n + f.n, 0);

  it("맞추기를 켜고 글씨를 쓰는 중일 때만, 3초 쉬면 저장한다", () => {
    vi.useFakeTimers();
    saveLetters(structuredClone(mine));
    const before = total(mine);
    // 꺼져 있으면 배우지 않는다
    expect(note.some((s) => learnShape(s, recent))).toBe(false);
    saveHandProfile({ v: 1, gamma: 1, at: "", learn: true });
    // 최근에 쓴 글씨가 적으면 그림일 수 있다
    expect(note.some((s) => learnShape(s, [40]))).toBe(false);
    // 글씨보다 훨씬 큰 획도
    expect(learnShape(note[0].map(([x, y]): P2 => [x * 8, y * 8]), recent)).toBe(false);
    const n = note.filter((s) => learnShape(s, recent)).length;
    expect(n).toBeGreaterThan(note.length / 2);
    expect(total(JSON.parse(mem.get(HAND_LETTERS_KEY)!))).toBe(before);
    vi.advanceTimersByTime(3100);
    expect(total(JSON.parse(mem.get(HAND_LETTERS_KEY)!))).toBe(before + n);
  });

  it("그사이 배운 글씨를 지웠으면 되살리지 않는다", () => {
    vi.useFakeTimers();
    saveLetters(structuredClone(mine));
    saveHandProfile({ v: 1, gamma: 1, at: "", learn: true });
    expect(note.some((s) => learnShape(s, recent))).toBe(true);
    saveLetters(null);
    vi.advanceTimersByTime(3100);
    expect(loadLetters()).toBeNull();
    expect(mem.has(HAND_LETTERS_KEY)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { applyInk, emptyHistory, type InkAction, type InkBook } from "../ink/history";
import { recolorStrokes, transformStrokes } from "../ink/selection";
import type { InkPoint, Stroke } from "../ink/types";
import { clearSpot } from "../lib/scratchPad";
import { joinTwins, liveTwins, markPlan, regroupTwins, remark, settleTwins, twinCopy, twinPlaces, twinTransform, untwinAll, type TwinSide } from "./twins";

const A4 = { width: 1000, height: 1414 };
const WIDE = { width: 1000, height: 562 };
const sizes: Record<string, typeof A4> = { a: A4, b: A4, c: WIDE, d: A4 };
const pages = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
const side = (ink: InkBook, sz = sizes): TwinSide => ({ pages, ink, size: (id) => sz[id] });

let serial = 0;
/** 가로 1000 좌표로 획 하나 */
function pen(x: number, y: number, w = 30, h = 24, size = A4, extra: Partial<Stroke> = {}): Stroke {
  const points: InkPoint[] = [0, 0.25, 0.5, 0.75, 1].map((t): InkPoint => [(x + w * t) / size.width, (y + h * Math.sin(t * 5 + w)) / size.height, 0.5]);
  return { id: `s${++serial}`, tool: "pen", color: "#111111", width: 3, points, ...extra };
}
const book = (ink: Record<string, Stroke[]>): InkBook => Object.fromEntries(pages.map((p) => [p.id, { ...emptyHistory, present: ink[p.id] ?? [] }]));

/** a의 획들을 분신으로 만들어 to 쪽마다 둔다 */
function spread(start: InkBook, ids: string[], to: string[]): InkBook {
  const plan = markPlan(start.a.present, new Set(ids), new Map())!;
  let b: InkBook = { ...start, a: remark(start.a, (s) => (plan.marks.has(s.id) ? { ...s, twin: plan.marks.get(s.id)! } : s)) };
  const src = twinPlaces(b.a.present).get(plan.at)!.strokes;
  for (const id of to) {
    const m = twinTransform(src, A4, sizes[id], [], clearSpot);
    b = applyInk(b, id, { type: "commit", strokes: [...b[id].present, ...twinCopy(src, m, A4, sizes[id])] });
  }
  return settleTwins(side(start), side(b)).ink;
}
const act = (b: InkBook, id: string, action: InkAction) => settleTwins(side(b), side(applyInk(b, id, action))).ink;
const edit = (b: InkBook, id: string, f: (l: Stroke[]) => Stroke[]) => {
  const now = b[id].present;
  return act(b, id, { type: "commit", strokes: joinTwins(now, f(now), sizes[id], liveTwins(pages, b)) });
};
const only = (b: InkBook, id: string, i = 0) => [...twinPlaces(b[id].present).values()][i].strokes;

/** 자리마다의 내용을 첫 획 기준으로 고르게 해서 견준다 */
function content(list: Stroke[], size: typeof A4, k: number) {
  const sorted = [...list].sort((x, y) => x.twin!.n.localeCompare(y.twin!.n));
  const o = sorted[0].points[0];
  return sorted.map((s) => [s.twin!.n, s.color, +(s.width / k).toFixed(1), ...s.points.flatMap(([x, y]) => [((x - o[0]) * size.width) / k, ((y - o[1]) * size.height) / k])] as (string | number)[]);
}
function expectSame(b: InkBook, k: Record<string, number> = {}) {
  for (const spots of liveTwins(pages, b).values()) {
    const [first, ...rest] = spots.map((s) => ({ ...s, c: content(twinPlaces(b[s.pageId].present).get(s.at)!.strokes, sizes[s.pageId], k[s.pageId] ?? 1) }));
    for (const r of rest) {
      expect(r.c.length).toBe(first.c.length);
      r.c.forEach((row, i) =>
        row.forEach((v, j) => {
          if (typeof v === "string") expect(v).toBe(first.c[i][j]);
          else expect(Math.abs(v - (first.c[i][j] as number))).toBeLessThan(0.6);
        }),
      );
    }
  }
}

const start = () => {
  const words = [pen(100, 200), pen(140, 205), pen(180, 200, 50)];
  const other = pen(600, 900);
  return { words, other, b: book({ a: [...words, other], b: [pen(500, 60)] }) };
};

describe("필기 분신", () => {
  it("고른 획만 표시하고, 다른 쪽에 같은 크기로 둔다", () => {
    const { words, b } = start();
    const t = spread(b, words.map((s) => s.id), ["b", "c"]);
    expect(t.a.past).toHaveLength(0);
    expect(t.a.present.filter((s) => s.twin)).toHaveLength(3);
    expect([...liveTwins(pages, t).values()][0].map((s) => s.pageId)).toEqual(["a", "b", "c"]);
    expect(t.b.past).toHaveLength(1);
    expectSame(t);
  });

  it("한 곳에서 쓰고 지우고 칠한 것이 모두에 번지고, 되돌려도 함께 되돌아간다", () => {
    const { words, b } = start();
    let t = spread(b, words.map((s) => s.id), ["b", "c"]);
    t = edit(t, "b", (l) => [...l, pen(240, 202)]);
    expect(only(t, "a")).toHaveLength(4);
    expect(only(t, "c")).toHaveLength(4);
    expectSame(t);
    t = edit(t, "a", (l) => l.filter((s) => s.id !== words[1].id));
    expect(only(t, "b")).toHaveLength(3);
    expectSame(t);
    t = edit(t, "a", (l) => l.map((s) => (s.twin ? recolorStrokes([s], "#d6336c", A4)[0] : s)));
    expect(only(t, "c").every((s) => s.color === "#d6336c")).toBe(true);
    // a에서 되돌리면 b·c도
    t = act(t, "a", { type: "undo" });
    expect(only(t, "c").every((s) => s.color === "#111111")).toBe(true);
    t = act(t, "a", { type: "undo" });
    expect(only(t, "b")).toHaveLength(4);
    expectSame(t);
    t = act(t, "a", { type: "redo" });
    expect(only(t, "b")).toHaveLength(3);
    expectSame(t);
    // 분신이 아닌 획은 그대로
    expect(t.b.present.filter((s) => !s.twin)).toHaveLength(1);
  });

  it("다른 쪽에서 되돌려도 옛 모양이 번지지 않는다", () => {
    const { words, b } = start();
    let t = spread(b, words.map((s) => s.id), ["b"]);
    t = edit(t, "b", (l) => [...l, pen(700, 1200)]);
    t = edit(t, "a", (l) => l.filter((s) => s.id !== words[0].id));
    t = act(t, "b", { type: "undo" });
    expect(t.b.present.filter((s) => !s.twin)).toHaveLength(1);
    expect(only(t, "a")).toHaveLength(2);
    expect(only(t, "b")).toHaveLength(2);
    // 두기를 되돌리면 그 자리만 없어진다
    t = act(t, "b", { type: "undo" });
    expect(twinPlaces(t.b.present).size).toBe(0);
    expect(only(t, "a")).toHaveLength(2);
    // 다시 실행하면 새 모양으로
    t = act(t, "b", { type: "redo" });
    expect(only(t, "b")).toHaveLength(2);
    expectSame(t);
  });

  it("통째로 옮기고 키운 것은 그 자리만, 그 뒤 고치면 배율을 맞춰 번진다", () => {
    const { words, b } = start();
    let t = spread(b, words.map((s) => s.id), ["b"]);
    const before = t.a.present;
    t = edit(t, "b", (l) => l.map((s) => (s.twin ? transformStrokes([s], [2, 0, 0, 2, 150, 300], A4)[0] : s)));
    expect(t.a.present).toBe(before);
    t = edit(t, "a", (l) => [...l, pen(236, 200)]);
    expect(only(t, "b")).toHaveLength(4);
    expect(only(t, "b")[3].width).toBeCloseTo(6, 1);
    expectSame(t, { b: 2 });
    // 큰 쪽에서 한 획만 옮겨도 작은 쪽에
    t = edit(t, "b", (l) => l.map((s) => (s.id === only(t, "b")[1].id ? transformStrokes([s], [1, 0, 0, 1, 10, 30], A4)[0] : s)));
    expectSame(t, { b: 2 });
    expect(only(t, "a")[1].points[0][1] * 1414).toBeCloseTo(words[1].points[0][1] * 1414 + 15, 0);
  });

  it("둘레 가까이 쓴 획만 든다. 살아 있지 않은 묶음에는 들지 않는다", () => {
    const { words, b } = start();
    let t = spread(b, words.map((s) => s.id), ["b"]);
    t = edit(t, "a", (l) => [...l, pen(100, 330), pen(420, 200)]);
    expect(only(t, "a")).toHaveLength(3);
    // 옆 낱말의 첫 획은 들고, 같은 곳에서 시작해 멀리 가는 연결선은 들지 않는다
    t = edit(t, "a", (l) => [...l, pen(258, 200, 45), pen(330, 205, 260, 4)]);
    expect(only(t, "a")).toHaveLength(4);
    t = act(t, "a", { type: "undo" });
    t = act(t, "b", { type: "undo" });
    t = edit(t, "a", (l) => [...l, pen(236, 200)]);
    expect(only(t, "a")).toHaveLength(3);
  });

  it("다 지운 자리만 없어지고, 멀리 옮긴 획은 그 자리에서만 빠진다", () => {
    const { words, b } = start();
    let t = spread(b, words.map((s) => s.id), ["b", "c"]);
    t = edit(t, "a", (l) => l.map((s) => (s.id === words[2].id ? transformStrokes([s], [1, 0, 0, 1, 300, 500], A4)[0] : s)));
    expect(only(t, "a")).toHaveLength(2);
    expect(only(t, "b")).toHaveLength(3);
    // 갈라진 뒤에도 나머지는 함께 고쳐진다
    t = edit(t, "a", (l) => l.filter((s) => s.id !== words[0].id));
    expect(only(t, "b").map((s) => s.twin!.n)).toEqual([words[1].id, words[2].id]);
    t = act(t, "b", { type: "clear" });
    expect(twinPlaces(t.b.present).size).toBe(0);
    expect(only(t, "c")).toHaveLength(2);
  });

  it("지우개로 나뉜 조각도 번지고 이름이 겹치지 않는다", () => {
    const { words, b } = start();
    let t = spread(b, words.map((s) => s.id), ["b"]);
    t = edit(t, "a", (l) => l.flatMap((s) => (s.id === words[2].id ? [{ ...s, points: s.points.slice(0, 2) }, { ...s, id: "piece", points: s.points.slice(3) }] : [s])));
    expect(only(t, "b")).toHaveLength(4);
    expect(new Set(only(t, "b").map((s) => s.twin!.n)).size).toBe(4);
    expect(new Set(only(t, "a").map((s) => s.twin!.n)).size).toBe(4);
    expectSame(t);
  });

  it("같은 쪽의 두 자리도 함께 고쳐지고 되돌아간다", () => {
    const { words, b } = start();
    const plan = markPlan(b.a.present, new Set(words.map((s) => s.id)), new Map())!;
    let t: InkBook = { ...b, a: remark(b.a, (s) => (plan.marks.has(s.id) ? { ...s, twin: plan.marks.get(s.id)! } : s)) };
    const src = twinPlaces(t.a.present).get(plan.at)!.strokes;
    t = act(t, "a", { type: "commit", strokes: [...t.a.present, ...twinCopy(src, [1, 0, 0, 1, 0, 400], A4, A4)] });
    t = edit(t, "a", (l) => [...l, pen(236, 602)]);
    expect(only(t, "a", 0)).toHaveLength(4);
    expect(only(t, "a", 1)).toHaveLength(4);
    expectSame(t);
    t = act(t, "a", { type: "undo" });
    expect(only(t, "a", 0)).toHaveLength(3);
    expect(only(t, "a", 1)).toHaveLength(3);
    expect(new Set(t.a.present.map((s) => s.id)).size).toBe(t.a.present.length);
  });

  it("레이어와 접힌 묶음은 자리마다. 감춘 레이어에 쓴 획은 그 레이어로", () => {
    const { words, b } = start();
    let t = spread(b, words.map((s) => s.id), ["b"]);
    t = edit(t, "b", (l) => l.map((s) => (s.twin ? { ...s, layer: 3, fold: "fd1" } : s)));
    expect(only(t, "a").every((s) => s.layer === undefined && s.fold === undefined)).toBe(true);
    t = edit(t, "a", (l) => [...l, pen(236, 200)]);
    expect(only(t, "b")[3]).toMatchObject({ layer: 3, fold: "fd1" });
    t = edit(t, "a", (l) => [...l, pen(270, 200, 30, 24, A4, { layer: 5 })]);
    expect(only(t, "b")[4].layer).toBe(5);
    expect(only(t, "a").every((s) => s.fold === undefined)).toBe(true);
  });

  it("가위로 가운데를 자르면 양쪽 다 보통 필기, 통째로 옮겨 가면 분신 그대로", () => {
    const { words, b } = start();
    const t = spread(b, words.map((s) => s.id), ["b"]);
    const [w0, ...rest] = only(t, "a");
    const cut: InkBook = { ...applyInk(t, "a", { type: "commit", strokes: t.a.present.filter((s) => s !== w0) }), d: { ...emptyHistory, present: [w0] } };
    const torn = settleTwins(side({ ...t, d: { ...emptyHistory } }), side(cut)).ink;
    expect(rest.length).toBe(2);
    expect(torn.a.present.some((s) => s.twin)).toBe(false);
    expect(torn.d.present.some((s) => s.twin)).toBe(false);
    expect(only(torn, "b")).toHaveLength(3);
    const all = only(t, "a");
    const moved: InkBook = { ...applyInk(t, "a", { type: "commit", strokes: t.a.present.filter((s) => !s.twin) }), d: { ...emptyHistory, present: all } };
    const kept = settleTwins(side({ ...t, d: { ...emptyHistory } }), side(moved)).ink;
    expect(only(kept, "d")).toHaveLength(3);
    expect(only(kept, "b")).toHaveLength(3);
  });

  it("쪽을 복제하면 사본은 보통 필기", () => {
    const { words, b } = start();
    const t = spread(b, words.map((s) => s.id), ["b"]);
    const copied: InkBook = { ...t, d: { ...emptyHistory, present: t.a.present } };
    const { d: _d, ...before } = t;
    const res = settleTwins(side(before), side(copied)).ink;
    expect(res.d.present.some((s) => s.twin)).toBe(false);
    expect(res.d.present).toHaveLength(4);
    expect(only(res, "a")).toHaveLength(3);
  });

  it("쪽을 늘려 좌표가 한꺼번에 바뀌어도 번지지 않는다", () => {
    const { words, b } = start();
    const t = spread(b, words.map((s) => s.id), ["b"]);
    // 가로를 1.5배로 늘림: 가로 1000 좌표에서 모두 1/1.5로
    const grown = { ...sizes, a: { width: 1000, height: 1414 / 1.5 } };
    const next = applyInk(t, "a", { type: "commit", strokes: transformStrokes(t.a.present, [1, 0, 0, 1, 0, 0], { width: 1000 / 1.5, height: 1414 / 1.5 }, grown.a) });
    const res = settleTwins(side(t), side(next, grown));
    expect(res.pages).toEqual([]);
    expect(res.ink.b).toBe(t.b);
  });

  it("도형으로 바뀐 획은 표시를 되찾고, 복사본과 합친 문서는 섞이지 않는다", () => {
    const { words, b } = start();
    let t = spread(b, words.map((s) => s.id), ["b"]);
    t = edit(t, "a", (l) => l.map((s) => (s.id === words[0].id ? { id: s.id, tool: "pen", color: s.color, width: 5, points: s.points } : s)));
    expect(only(t, "b")[0].width).toBeCloseTo(5, 1);
    expect(untwinAll(t.a.present).some((s) => s.twin)).toBe(false);
    const ids = new Map<string, string>();
    const x = regroupTwins(t.a.present, ids);
    const y = regroupTwins(t.b.present, ids);
    expect(x.find((s) => s.twin)!.twin!.g).toBe(y.find((s) => s.twin)!.twin!.g);
    expect(x.find((s) => s.twin)!.twin!.g).not.toBe(only(t, "a")[0].twin!.g);
  });

  it("새 자리: 비면 같은 자리, 겹치면 빈 곳, 넘치면 줄여서 안으로", () => {
    const low = [pen(100, 1200, 200, 60)];
    const same = twinTransform(low, A4, A4, [], clearSpot);
    expect(same).toEqual([1, 0, 0, 1, 0, 0]);
    const wide = twinTransform(low, A4, WIDE, [], clearSpot);
    const [p] = transformStrokes(low, wide, A4, WIDE);
    expect(p.points.every(([, y]) => y > 0 && y < 1)).toBe(true);
    const busy = twinTransform(low, A4, A4, [{ x0: 0, y0: 1000, x1: 1000, y1: 1414 }], clearSpot);
    const [q] = transformStrokes(low, busy, A4, A4);
    expect(q.points.every(([, y]) => y * 1414 < 1000)).toBe(true);
    const tall = [pen(100, 100, 40, 40), pen(100, 1300, 40, 40)];
    expect(twinTransform(tall, A4, WIDE, [], clearSpot)[0]).toBeLessThan(0.5);
  });

  it("아무렇게나 고치고 되돌려도 살아 있는 자리는 늘 같은 내용이다", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pick = <T,>(l: T[]): T => l[Math.floor(rnd() * l.length)];
    for (let round = 0; round < 25; round++) {
      const { words, b } = start();
      let t = spread(b, words.map((s) => s.id), ["b", "c", "d"]);
      const k: Record<string, number> = {};
      for (let i = 0; i < 40; i++) {
        const id = pick(["a", "b", "c", "d"]);
        const place = [...twinPlaces(t[id].present).values()][0];
        const what = rnd();
        if (what < 0.25) t = act(t, id, { type: "undo" });
        else if (what < 0.35) t = act(t, id, { type: "redo" });
        else if (!place) continue;
        else if (what < 0.6) {
          const last = pick(place.strokes);
          const [x, y] = last.points[last.points.length - 1];
          t = edit(t, id, (l) => [...l, pen(x * 1000 + 4, y * sizes[id].height, 18, 8, sizes[id])]);
        } else if (what < 0.72 && place.strokes.length > 2) {
          const s = pick(place.strokes);
          t = edit(t, id, (l) => l.filter((x) => x !== s));
        } else if (what < 0.82) {
          const s = pick(place.strokes);
          const color = pick(["#ff0000", "#00aa00", "#0000ff"]);
          t = edit(t, id, (l) => l.map((x) => (x === s ? { ...x, color } : x)));
        } else if (what < 0.9) {
          const s = pick(place.strokes);
          t = edit(t, id, (l) => l.map((x) => (x === s ? transformStrokes([x], [1, 0, 0, 1, 12, -6], sizes[id])[0] : x)));
        } else {
          const [dx, dy] = [rnd() * 60 - 30, rnd() * 40 - 20];
          t = edit(t, id, (l) => l.map((x) => (x.twin ? transformStrokes([x], [1, 0, 0, 1, dx, dy], sizes[id])[0] : x)));
        }
        expectSame(t, k);
      }
    }
  });
});

import { describe, expect, it } from "vitest";
import type { Frame } from "../doc/pageCut";
import { buildHistory, diffInk, drawTime, erasedAt, LEAD, makeAxis, MAX_GAP, partOf, posAt, realAt, SKIP_GAP, stepAt, strokesAt, whenLabel, withMarks, type InkEvent } from "./inkLog";
import type { Stroke } from "./types";

const FULL: Frame = { x: 0, y: 0, w: 1, h: 1 };
const st = (id: string, over: Partial<Stroke> = {}): Stroke => ({ id, tool: "pen", color: "#111", width: 2, points: [[0.1, 0.1, 0.5], [0.2, 0.1, 0.5], [0.3, 0.1, 0.5]], ...over });
const same = (list: Stroke[]) => list;

/** 목록들을 차례로 거친 기록 */
function play(states: Stroke[][], t0 = 1000, gap = 1000) {
  const log: InkEvent[] = [];
  for (let i = 1; i < states.length; i++) {
    const e = diffInk(states[i - 1], states[i], t0 + i * gap);
    if (e) log.push(e);
  }
  return log;
}

describe("필기 과정 기록 (v1.3)", () => {
  const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => st(id));
  const b2 = { ...b, color: "#c92a2a" };

  it("쓴 획은 id만, 지운 획은 통째로", () => {
    expect(diffInk([a], [a, b], 5)).toEqual({ t: 5, a: ["b"] });
    expect(diffInk([a, b], [a], 6)).toEqual({ t: 6, d: [[1, b]] });
    expect(diffInk([a, b], [a, b2], 7)).toEqual({ t: 7, a: ["b"], d: [[1, b]] });
    expect(diffInk([a, b], [a, b], 8)).toBeNull();
  });

  it("거꾸로 되짚어 모든 때를 그대로 되살린다 (순서까지)", () => {
    const states = [[a], [a, b], [a, b, c], [a, c], [a, c, d], [c, d], [c, d, b], [c, b2], [b2]];
    // b를 지웠다가 다시(실행 취소처럼) 맨 뒤에
    const log = play(states);
    const h = buildHistory(log, states[states.length - 1], FULL, same);
    states.forEach((s, i) => expect(strokesAt(h, i - 1)).toEqual(s));
    expect(h.steps.map((x) => [x.add, x.del])).toEqual([[1, 0], [1, 0], [0, 1], [1, 0], [0, 1], [1, 0], [1, 2], [0, 1]]);
  });

  it("아무렇게나 쓰고 지우고 고쳐도 같다", () => {
    let seed = 7;
    const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let round = 0; round < 30; round++) {
      let n = 0;
      let cur: Stroke[] = [];
      const states = [cur];
      for (let i = 0; i < 40; i++) {
        const r = rand();
        if (r < 0.6 || !cur.length) cur = [...cur, st(`s${n++}`)];
        else if (r < 0.8) cur = cur.filter(() => rand() > 0.4);
        else if (r < 0.9) cur = cur.map((s) => (rand() < 0.5 ? { ...s, width: s.width + 1 } : s));
        else cur = cur.flatMap((s) => (rand() < 0.3 ? [{ ...s }, st(`s${n++}`)] : [s]));
        states.push(cur);
      }
      const log: InkEvent[] = [];
      const at = states.map((s, i) => {
        const e = i ? diffInk(states[i - 1], s, i) : null;
        if (e) log.push(e);
        return log.length - 1;
      });
      const h = buildHistory(log, cur, FULL, same);
      states.forEach((s, i) => expect(strokesAt(h, at[i])).toEqual(s));
    }
  });

  it("지운 필기: 고친 것·되살린 것은 빼고, 같은 획은 한 번만", () => {
    const states = [[], [a], [a, b], [a, b2], [a], [a, c], [], [a]];
    const h = buildHistory(play(states), states[states.length - 1], FULL, same);
    expect(erasedAt(h, 1)).toEqual([]);
    expect(erasedAt(h, 2)).toEqual([]);
    expect(erasedAt(h, 3)).toEqual([b2]);
    expect(erasedAt(h, 5).map((s) => s.id).sort()).toEqual(["a", "b", "c"]);
    expect(erasedAt(h, 6).map((s) => s.id).sort()).toEqual(["b", "c"]);
  });

  it("페이지 틀이 바뀌면 옛 획을 옮겨서, 같은 획은 그대로", () => {
    const grown: Frame = { x: 0, y: 0, w: 1, h: 2 };
    const moved = { ...a, points: a.points.map(([x, y, p]) => [x, y / 2, p] as [number, number, number]) };
    const log = [diffInk([a, b], [a], 1)!, diffInk([a], [moved], 2, FULL, grown)!];
    expect(log[1]).toEqual({ t: 2, f: [0, 0, 1, 1] });
    const froms: Frame[] = [];
    const h = buildHistory(log, [moved], grown, (list, from) => (froms.push(from), list.map((s) => ({ ...s, color: "옮김" }))));
    expect(froms).toEqual([FULL]);
    expect(strokesAt(h, -1).map((s) => [s.id, s.color])).toEqual([["a", "#111"], ["b", "옮김"]]);
    expect(strokesAt(h, 1)).toEqual([moved]);
  });

  it("기록이 앞이 잘렸거나 지금 필기와 어긋나도 탈이 없다", () => {
    const log = play([[a], [a, b], [a, b, c], [a, c]]);
    expect(strokesAt(buildHistory(log.slice(2), [a, c], FULL, same), -1)).toEqual([a, b, c]);
    // 다른 기기에서 다 지우고 d를 쓴 것을 받은 때
    const h = buildHistory(log, [d], FULL, same);
    expect(strokesAt(h, 2)).toEqual([d]);
    expect(strokesAt(h, -1).map((s) => s.id)).toContain("d");
  });

  it("녹음 중에 쓴 옛 획은 그 시각에 쓴 것으로", () => {
    const r1 = st("r1", { t: 100 });
    const r2 = st("r2", { t: 200 });
    const h = buildHistory([{ t: 900, a: ["b"] }], [a, r2, r1, b], FULL, same);
    expect(h.steps.map((x) => x.t)).toEqual([100, 200, 900]);
    expect(strokesAt(h, -1)).toEqual([a]);
    expect(strokesAt(h, 0)).toEqual([a, r1]);
  });
});

describe("시간 막대", () => {
  it("녹음의 시작·끝을 끼워도 필기는 그대로", () => {
    const [a, b] = [st("a"), st("b")];
    const log = withMarks(play([[], [a], [a, b]]), [1500, 2500, 9000]);
    expect(log.map((e) => e.t)).toEqual([1500, 2000, 2500, 3000, 9000]);
    const h = buildHistory(log, [a, b], FULL, same);
    expect([-1, 0, 1, 2, 3, 4].map((k) => strokesAt(h, k).length)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  const t = [0, 500, 10_000, 4_000_000].map((v) => 1_000_000 + v);
  it("공백 건너뛰기: 긴 쉼만 줄인다", () => {
    const ax = makeAxis(t, true);
    expect(ax.pos).toEqual([LEAD, LEAD + 500, LEAD + 500 + SKIP_GAP, LEAD + 500 + 2 * SKIP_GAP]);
    expect(makeAxis(t, false).pos).toEqual([LEAD, LEAD + 500, LEAD + 10_000, LEAD + 10_000 + MAX_GAP]);
    // 녹음한 동안은 그대로
    expect(makeAxis(t, true, (_, b) => b <= t[2]).pos[2]).toBe(LEAD + 10_000);
    expect(makeAxis(t, true, () => true).pos[3]).toBe(LEAD + 4_000_000);
    expect(makeAxis([], true)).toEqual({ pos: [], length: LEAD, t: [] });
  });
  it("재생 시간 ↔ 몇 번째 ↔ 실제 시각", () => {
    const ax = makeAxis(t, true);
    expect([0, LEAD, LEAD + 499, LEAD + 500, ax.length, ax.length + 99].map((p) => stepAt(ax, p))).toEqual([-1, 0, 0, 1, 3, 3]);
    expect(realAt(ax, LEAD + 200)).toBe(t[0] + 200);
    expect(realAt(ax, 0)).toBe(t[0] - LEAD);
    // 줄인 쉼에서는 다음 일 바로 앞의 시각
    expect(realAt(ax, ax.pos[2] - 300)).toBe(t[2] - 300);
    expect(realAt(ax, ax.length)).toBe(t[3]);
    for (const p of [LEAD, LEAD + 200, ax.pos[2] - 300, ax.length]) expect(posAt(ax, realAt(ax, p))).toBeCloseTo(p, 6);
    // 쉬는 한가운데의 시각은 쉼의 처음에
    expect(posAt(ax, t[2] + 1_000_000)).toBe(ax.pos[2]);
  });
  it("긋는 모습: 앞부분만, 도형은 한 번에", () => {
    expect(partOf(st("a"), 0.6)!.points).toHaveLength(2);
    expect(partOf(st("a"), 0.1)).toBeNull();
    expect(partOf(st("a", { rings: [[0, 0, 1, 0, 1, 1]] }), 0.9)).toBeNull();
    expect(drawTime(st("a"), 0.7, 1000)).toBeCloseTo(320, 0);
    expect(drawTime(st("a"), 0.7, 100)).toBeCloseTo(90, 5);
  });
  it("시각 이름", () => {
    const now = new Date(2026, 11, 31, 15, 0).getTime();
    expect(whenLabel(new Date(2026, 11, 31, 14, 5).getTime(), now)).toBe("오후 2:05");
    expect(whenLabel(new Date(2026, 11, 3, 0, 5).getTime(), now)).toBe("12월 3일 오전 12:05");
    expect(whenLabel(new Date(2025, 0, 3, 12, 5).getTime(), now)).toBe("2025년 1월 3일 오후 12:05");
  });
});

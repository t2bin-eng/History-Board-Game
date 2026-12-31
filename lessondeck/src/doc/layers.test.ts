import { describe, expect, it } from "vitest";
import type { Stroke } from "../ink/types";
import {
  ALL_LAYERS,
  boxToLayer,
  classHidden,
  fullAction,
  hidesLayer,
  joinHidden,
  layerCounts,
  layerOf,
  maskOf,
  pastedLayer,
  readClassLayers,
  shownPage,
  toLayer,
  usesLayers,
  visibleStrokes,
  withLayer,
  writingLayer,
} from "./layers";
import type { Page } from "./types";

const st = (id: string, layer?: number): Stroke => ({ id, tool: "pen", color: "#000000", width: 3, points: [[0.1, 0.1, 0.5]], ...(layer ? { layer } : {}) });
const ids = (list: Stroke[]) => list.map((s) => s.id).join("");
const HIDE3 = maskOf([3]);

describe("레이어 값", () => {
  it("없거나 모르는 값은 기본 판서", () => {
    expect(layerOf({})).toBe(1);
    expect(layerOf({ layer: 1 })).toBe(1);
    expect(layerOf({ layer: 9 })).toBe(1);
    expect(layerOf({ layer: 4 })).toBe(4);
  });
  it("기본 판서로 옮기면 값을 지우고, 이미 거기면 그대로", () => {
    const a = st("a", 3);
    expect("layer" in toLayer(a, 1)).toBe(false);
    expect(toLayer(a, 3)).toBe(a);
    expect(toLayer(a, 5)).toEqual({ ...a, layer: 5 });
  });
  it("교실 화면에 보일 레이어: 없으면 기본 판서만, 빈 목록은 원본만", () => {
    expect(readClassLayers(undefined)).toEqual([1]);
    expect(readClassLayers([])).toEqual([]);
    expect(readClassLayers([4, 1, 7, "x"])).toEqual([1, 4]);
  });
  it("정답 공개는 정답 레이어만 연다", () => {
    const h = classHidden([1], false);
    expect([1, 2, 3, 4, 5].map((n) => hidesLayer(h, n as 1))).toEqual([false, true, true, true, true]);
    expect([1, 2, 3, 4, 5].map((n) => hidesLayer(classHidden([1], true), n as 1))).toEqual([false, true, false, true, true]);
  });
  it("감춘 레이어에는 쓰지 않는다", () => {
    expect(writingLayer(3, 0)).toBe(3);
    expect(writingLayer(3, HIDE3)).toBe(1);
    expect(writingLayer(3, maskOf([1, 3]))).toBe(2);
    expect(writingLayer(3, ALL_LAYERS)).toBe(3);
    expect(withLayer(withLayer(0, 3, true), 3, false)).toBe(0);
  });
});

describe("감춘 획", () => {
  const all = [st("a", 3), st("b"), st("c", 3), st("d", 3), st("e"), st("f", 3)];
  it("보이는 획만, 같은 배열이면 같은 결과", () => {
    const v = visibleStrokes(all, HIDE3);
    expect(ids(v)).toBe("be");
    expect(visibleStrokes(all, HIDE3)).toBe(v);
    expect(visibleStrokes(all, 0)).toBe(all);
    expect(visibleStrokes(all, maskOf([5]))).toBe(all);
  });
  it("고치지 않은 결과를 돌려놓으면 원래 순서 그대로 (펜 두 번 톡의 거두기가 앞 기록과 같아야 한다)", () => {
    expect(ids(joinHidden(all, [...visibleStrokes(all, HIDE3)], HIDE3))).toBe("abcdef");
  });
  it("새 획은 뒤에, 지운 획 뒤에 있던 감춘 획은 그 앞 획 뒤로", () => {
    expect(ids(joinHidden(all, [st("b"), st("e"), st("g")], HIDE3))).toBe("abcdefg");
    expect(ids(joinHidden(all, [st("b")], HIDE3))).toBe("abcdf");
    expect(ids(joinHidden(all, [st("e")], HIDE3))).toBe("acdef");
  });
  it("모두 지워도 감춘 획은 남고, 차례를 바꿔도 하나씩만", () => {
    expect(ids(joinHidden(all, [], HIDE3))).toBe("acdf");
    expect(ids(joinHidden(all, [st("e"), st("b")], HIDE3))).toBe("aefbcd");
  });
  it("보이는 획을 감춘 레이어로 옮기면 그대로 두 번 들어가지 않는다", () => {
    expect(ids(joinHidden(all, [st("b", 3), st("e")], HIDE3))).toBe("abcdef");
    expect(joinHidden(all, all, 0)).toBe(all);
  });
});

describe("감춘 글상자·스티커", () => {
  const page = {
    id: "p1",
    kind: "blank",
    background: "plain",
    boxes: [
      { id: "b1", x: 0, y: 0, text: "문제", size: 20, color: "#000" },
      { id: "b2", x: 0, y: 0, text: "답", size: 20, color: "#000", layer: 3 },
      { id: "v1", x: 0, y: 0, w: 0.1, h: 0.1, text: "", size: 20, color: "#000", veil: { color: "#a00" }, layer: 3 },
    ],
    stickers: [{ id: "s1", asset: "i", x: 0, y: 0, w: 0.1, layer: 3 }],
    arrows: [
      { id: "a1", from: "b1", at: [0.5, 0.5], color: "#000" },
      { id: "a2", from: "b1", to: "b2", color: "#000" },
      { id: "a3", from: "s1", at: [0.5, 0.5], color: "#000" },
    ],
  } as unknown as Page;
  it("베일은 늘 보이고, 화살표는 두 끝이 다 보일 때만", () => {
    const p = shownPage(page, HIDE3);
    expect(p.boxes?.map((b) => b.id)).toEqual(["b1", "v1"]);
    expect(p.stickers).toEqual([]);
    expect(p.arrows?.map((a) => a.id)).toEqual(["a1"]);
    expect(shownPage(page, HIDE3)).toBe(p);
    expect(shownPage(page, 0)).toBe(page);
    expect(shownPage(page, maskOf([2]))).toBe(page);
  });
  it("레이어마다 든 것 세기 · 다른 레이어를 쓰는 문서인지", () => {
    expect(layerCounts(page, [st("a"), st("b", 5)])).toEqual({ 1: 2, 2: 0, 3: 2, 4: 0, 5: 1 });
    expect(usesLayers([page], () => [])).toBe(true);
    const plain = { ...page, boxes: page.boxes!.filter((b) => b.id !== "b2"), stickers: [] } as Page;
    expect(usesLayers([plain], () => [st("a")])).toBe(false);
    expect(usesLayers([plain], () => [st("a", 2)])).toBe(true);
  });
  it("글상자 옮기기: 베일은 그대로", () => {
    const pages = boxToLayer([page], "p1", "b2", 1);
    expect("layer" in pages[0].boxes![1]).toBe(false);
    expect(boxToLayer([page], "p1", "v1", 2)[0]).toBe(page);
  });
});

describe("고치기를 온 필기로", () => {
  const s = (id: string, layer?: number) => ({ id, tool: "pen", color: "#000", width: 3, points: [[0, 0, 0.5]], ...(layer ? { layer } : {}) }) as unknown as Stroke;
  const hidden = maskOf([3, 5]);

  it("감춘 획은 지우기·모두 지우기에도 제자리에 남는다", () => {
    const prev = [s("a"), s("x", 3), s("b", 2), s("y", 5)];
    const erased = fullAction(prev, { type: "commit", strokes: [prev[2]] }, hidden);
    expect(erased.type === "commit" && erased.strokes.map((q) => q.id)).toEqual(["x", "b", "y"]);
    const cleared = fullAction(prev, { type: "clear" }, hidden);
    expect(cleared.type === "commit" && cleared.strokes.map((q) => q.id)).toEqual(["x", "y"]);
    const only = fullAction(prev, { type: "clear" }, 0, 2);
    expect(only.type === "commit" && only.strokes.map((q) => q.id)).toEqual(["a", "x", "y"]);
  });

  it("감춘 것이 없으면 아무것도 바꾸지 않고, 실행 취소는 그대로", () => {
    const clear = { type: "clear" } as const;
    expect(fullAction([s("a")], clear, 0)).toBe(clear);
    const undo = { type: "undo" } as const;
    expect(fullAction([s("a")], undo, hidden)).toBe(undo);
  });

  it("붙여 넣기: 기본 판서와 감춘 레이어의 것은 지금 레이어로", () => {
    expect(layerOf(pastedLayer(s("a"), 2, hidden))).toBe(2);
    expect(layerOf(pastedLayer(s("a", 3), 1, hidden))).toBe(1);
    expect(layerOf(pastedLayer(s("a", 4), 1, hidden))).toBe(4);
  });
});

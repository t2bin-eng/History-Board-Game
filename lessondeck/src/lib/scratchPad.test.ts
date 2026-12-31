import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Stroke } from "../ink/types";
import { addSheet, clearSpot, closePad, dropSheet, openPad, PAD_KEY, PAD_MAX_SHEETS, padInk, padPrefs, padState, padUsed, padWidth, parsePadPrefs, setPadPrefs, sheetSize, turnPad } from "./scratchPad";

const stroke = (id: string): Stroke => ({ id, tool: "pen", color: "#111111", width: 3, points: [[0.1, 0.1, 0.5], [0.2, 0.1, 0.5]] });
const write = (id: string) => padInk(padState().sheets[padState().at].id, { type: "commit", strokes: [...padState().sheets[padState().at].ink.present, stroke(id)] });
const ids = () => padState().sheets.map((s) => s.ink.present.map((x) => x.id).join(""));

const kept = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });

beforeEach(() => {
  // 비어 있는 한 장으로
  while (padState().sheets.length > 1 || padUsed(padState())) dropSheet();
  closePad();
});

describe("임시 연습장 (v1.8)", () => {
  it("닫았다 열어도 쓴 것이 남고, 종이 크기는 처음 정한 그대로", () => {
    openPad({ width: 1200, height: 700 });
    const size = padState().size!;
    write("a");
    closePad();
    openPad({ width: 700, height: 1200 });
    expect(padState()).toMatchObject({ open: true, size });
    expect(ids()).toEqual(["a"]);
  });

  it("쓴 것은 어디에도 저장하지 않는다 (기기에는 폭·바탕·손잡이만)", () => {
    write("secret");
    setPadPrefs({ w: 500, paper: "lined" });
    expect([...kept.keys()]).toEqual([PAD_KEY]);
    expect([...kept.values()].join()).not.toContain("secret");
    expect(JSON.parse(localStorage.getItem(PAD_KEY)!)).toEqual({ w: 500, paper: "lined", tab: true });
    expect(padPrefs().paper).toBe("lined");
  });

  it("실행 취소·다시 실행은 장마다", () => {
    write("a");
    write("b");
    addSheet();
    write("c");
    const [one] = padState().sheets;
    padInk(one.id, { type: "undo" });
    expect(ids()).toEqual(["a", "c"]);
    padInk(one.id, { type: "redo" });
    expect(ids()).toEqual(["ab", "c"]);
  });

  it("빈 장에서는 새 장을 만들지 않고, 정한 수까지만", () => {
    expect(addSheet()).toBe(false);
    for (let i = 0; i < 20; i++) {
      write("x");
      addSheet();
    }
    expect(padState().sheets).toHaveLength(PAD_MAX_SHEETS);
    turnPad(-5);
    expect(padState().at).toBe(0);
    turnPad(99);
    expect(padState().at).toBe(PAD_MAX_SHEETS - 1);
  });

  it("버린 장은 되돌리면 제자리로, 그사이 쓴 것은 그대로", () => {
    write("a");
    addSheet();
    write("b");
    addSheet();
    write("c");
    turnPad(1);
    const back = dropSheet();
    expect(ids()).toEqual(["a", "c"]);
    write("d");
    back();
    expect(ids()).toEqual(["a", "b", "cd"]);
    expect(padState().at).toBe(1);
  });

  it("하나뿐인 장을 버리면 빈 장, 되돌리면 빈 장은 사라진다", () => {
    write("a");
    const back = dropSheet();
    expect(ids()).toEqual([""]);
    back();
    expect(ids()).toEqual(["a"]);
  });

  it("폭은 본문이 조금 보이게, 잘못 적힌 설정은 기본값으로", () => {
    expect(padWidth(420, 1200)).toBe(420);
    expect(padWidth(420, 400)).toBe(344);
    expect(padWidth(100, 1200)).toBe(260);
    expect(sheetSize({ width: 800, height: 1280 })).toEqual({ width: 1100, height: 1280 });
    for (const raw of [null, "", "{", '{"w":"넓게","paper":"종이"}', '{"w":-3}']) expect(parsePadPrefs(raw)).toEqual({ w: 420, paper: "grid", tab: true });
    expect(parsePadPrefs('{"w":300,"paper":"plain","tab":false}')).toEqual({ w: 300, paper: "plain", tab: false });
  });

  it("본문에 넣을 자리: 비어 있으면 가운데, 글씨가 있으면 비켜서", () => {
    const area = { x0: 100, y0: 50, x1: 700, y1: 650 };
    expect(clearSpot(200, 100, area, [])).toEqual({ x: 300, y: 300 });
    const taken = [{ x0: 250, y0: 280, x1: 550, y1: 420 }];
    const at = clearSpot(200, 100, area, taken);
    expect(at.x + 200 < 250 || at.x > 550 || at.y + 100 < 280 || at.y > 420).toBe(true);
    expect(at.x).toBeGreaterThanOrEqual(100);
    expect(at.y + 100).toBeLessThanOrEqual(650);
    // 꽉 차 있으면 가장 덜 겹치는 곳, 영역보다 커도 안에서 시작
    expect(clearSpot(200, 100, area, [area])).toEqual({ x: 300, y: 300 });
    expect(clearSpot(900, 100, area, []).x).toBe(100);
  });
});

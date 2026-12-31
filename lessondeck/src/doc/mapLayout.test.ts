import { describe, expect, it } from "vitest";
import { rng } from "../ink/handwriter.testutil";
import { emptyHistory, type InkBook } from "../ink/history";
import type { Stroke } from "../ink/types";
import { buildMapPage } from "../view/mapPage";
import { layoutMap, linkEnds, type Placed } from "./mapLayout";
import { joinMaps, pageMap, type ConceptMap, type MapEdge, type MapNode } from "./mindmap";
import { liveTwins, settleTwins } from "./twins";
import type { DocState, Page } from "./types";

const node = (key: string, x: number, y: number, w = 120, h = 40, pageId = "p1"): MapNode => ({ key, kind: "ink", spots: [{ pageId, box: { x0: x, y0: y, x1: x + w, y1: y + h }, ids: [key] }] });
const edge = (a: string, b: string, more: Partial<MapEdge> = {}): MapEdge => ({ id: `${a}-${b}`, ids: [`${a}-${b}`], color: "#111111", a, b, toA: false, toB: true, pageId: "p1", ...more });
const clear = (at: ReadonlyMap<string, Placed>, gap = 20) => {
  const l = [...at.values()];
  return l.every((a, i) => l.slice(i + 1).every((b) => Math.abs(a.x - b.x) >= (a.w + b.w) / 2 + gap || Math.abs(a.y - b.y) >= (a.h + b.h) / 2 + gap));
};

describe("개념 관계도 배치", () => {
  it("한 쪽의 관계도는 쓴 자리 그대로 둔다", () => {
    const m: ConceptMap = { nodes: [node("a", 100, 100), node("b", 600, 120), node("c", 300, 500)], edges: [edge("a", "b"), edge("a", "c")] };
    const at = layoutMap(m);
    const [a, b, c] = ["a", "b", "c"].map((k) => at.get(k)!);
    expect([b.x - a.x, b.y - a.y, c.x - a.x, c.y - a.y]).toEqual([500, 20, 200, 400]);
  });

  it("겹치지 않게 벌리고, 따로인 묶음은 나란히 놓는다 (여러 모양)", () => {
    const { next } = rng(5);
    for (let round = 0; round < 60; round++) {
      const nodes = Array.from({ length: 3 + Math.floor(next() * 22) }, (_, i) => node(`n${i}`, next() * 800, next() * 1200, 30 + next() * 500, 20 + next() * 160, `p${1 + (i % 3)}`));
      const edges = nodes.slice(1).flatMap((n, i) => (next() < 0.7 ? [edge(nodes[Math.floor(next() * (i + 1))].key, n.key)] : []));
      const on = new Set(edges.flatMap((e) => [e.a, e.b]));
      const m = { nodes: nodes.filter((n) => on.has(n.key)), edges };
      const at = layoutMap(m, {}, ["p1", "p2", "p3"]);
      expect(at.size).toBe(m.nodes.length);
      expect([...at.values()].every((p) => Number.isFinite(p.x + p.y))).toBe(true);
      expect(clear(at, 15)).toBe(true);
    }
  });

  it("다른 쪽의 관계는 함께 있는 분신에 이어 붙인다", () => {
    const hinge: MapNode = { key: "tw", kind: "ink", spots: [...node("a1", 100, 100).spots, ...node("a2", 400, 900, 120, 40, "p2").spots] };
    const m: ConceptMap = { nodes: [hinge, node("b", 500, 100), node("c", 400, 600, 120, 40, "p2")], edges: [edge("tw", "b"), edge("tw", "c", { pageId: "p2" })] };
    const at = layoutMap(m, {}, ["p1", "p2"]);
    const [h, c] = [at.get("tw")!, at.get("c")!];
    expect([c.x - h.x, c.y - h.y]).toEqual([0, -300]);
    expect(clear(at)).toBe(true);
  });

  it("옮겨 둔 것은 그 자리에, 새로 생긴 것은 이어진 것 곁에", () => {
    const m: ConceptMap = { nodes: [node("a", 100, 100), node("b", 500, 100), node("c", 100, 300), node("x", 0, 0), node("y", 300, 0)], edges: [edge("a", "b"), edge("a", "c"), edge("x", "y")] };
    const at = layoutMap(m, { a: [1000, 50], b: [1100, 400] });
    expect([at.get("a")!.x, at.get("a")!.y, at.get("b")!.x, at.get("b")!.y]).toEqual([1000, 50, 1100, 400]);
    expect([at.get("c")!.x, at.get("c")!.y]).toEqual([1000, 250]);
    expect(at.get("x")!.y).toBeGreaterThan(420);
    expect(clear(at)).toBe(true);
  });

  it("선은 두 카드의 테두리에서 테두리로", () => {
    expect(linkEnds({ x: 0, y: 0, w: 100, h: 40 }, { x: 300, y: 0, w: 60, h: 40 }, 5)!.map((p) => p.map(Math.round))).toEqual([
      [55, 0],
      [265, 0],
    ]);
    expect(linkEnds({ x: 0, y: 0, w: 100, h: 40 }, { x: 60, y: 0, w: 60, h: 40 })).toBeNull();
  });
});

describe("관계도를 새 쪽으로", () => {
  const H = 1000 / (210 / 297);
  const pen = (id: string, pts: [number, number][]): Stroke => ({ id, tool: "pen", color: "#c92a2a", width: 3, points: pts.map(([x, y]) => [x / 1000, y / H, 0.5]) });
  const wave = (id: string, x: number, y: number) => pen(id, Array.from({ length: 24 }, (_, i): [number, number] => [x + i * 4, y + Math.sin(i / 2) * 11]));
  const line = (id: string, x0: number, y0: number, x1: number, y1: number) => pen(id, Array.from({ length: 21 }, (_, i): [number, number] => [x0 + ((x1 - x0) * i) / 20, y0 + ((y1 - y0) * i) / 20]));
  const page = (id: string, more: Partial<Page> = {}) => ({ id, kind: "blank", background: "plain", aspect: 210 / 297, ...more }) as Page;
  const size = { width: 1000, height: H };
  const itemsOf = (p: Page) => (p.boxes ?? []).map((b) => ({ id: b.id, kind: "box" as const, box: { x0: b.x * 1000, y0: (b.y * 1000) / ((p as { aspect: number }).aspect), x1: (b.x + b.w!) * 1000, y1: ((b.y + b.h!) * 1000) / (p as { aspect: number }).aspect } }));
  const scan = (d: DocState, ink: InkBook) => joinMaps(d.pages.map((p) => pageMap({ page: p, strokes: ink[p.id]?.present ?? [], size: { width: 1000, height: 1000 / (p as { aspect: number }).aspect }, items: itemsOf(p) })));

  it("필기는 분신으로, 글상자는 사본으로 — 다시 훑어도 같은 관계도이고 한 곳을 고치면 함께 고쳐진다", () => {
    const boxes = [{ id: "bx", x: 0.6, y: 0.5, w: 0.2, h: 0.05, text: "결과", size: 24, color: "#111111" }];
    const doc: DocState = { id: "d", title: "", assets: {}, hidden: [], pages: [page("p1", { boxes }), page("p2")] };
    const ink: InkBook = { p1: { ...emptyHistory, present: [wave("a", 100, 200), wave("b", 600, 220), line("l1", 206, 202, 590, 218), line("l2", 650, 245, 690, 0.5 * H - 10)] } };
    const m = scan(doc, ink);
    expect([m.nodes.length, m.edges.length]).toEqual([3, 2]);
    const made = buildMapPage(doc, ink, m, layoutMap(m))!;
    expect(made.page.boxes).toHaveLength(1);
    expect(made.page.map).toEqual({ [made.page.boxes![0].id]: "bx" });
    expect(made.strokes.filter((s) => s.shape)).toHaveLength(2);
    expect(made.strokes.every((s) => s.points.every(([x, y]) => x > 0 && x < 1 && y > 0 && y < 1))).toBe(true);
    const next: DocState = { ...doc, pages: [doc.pages[0], made.page, doc.pages[1]] };
    const book: InkBook = { ...made.ink, [made.page.id]: { ...emptyHistory, present: made.strokes } };
    expect(liveTwins(next.pages, book).size).toBe(2);
    const again = scan(next, book);
    expect([again.nodes.length, again.edges.length]).toEqual([3, 2]);
    expect(again.nodes.every((n) => n.spots.length === 2)).toBe(true);
    expect([...made.renamed.keys()].sort()).toEqual(["a", "b"]);
    expect(again.nodes.map((n) => n.key).sort()).toEqual(["bx", ...made.renamed.values()].sort());
    // 새 쪽의 낱말을 지우면 원래 쪽은 그대로, 원래 쪽에서 고치면 새 쪽도
    const p1 = book.p1.present.map((s) => (s.id === "a" ? { ...s, color: "#1864ab" } : s));
    const sizeOf = (id: string) => (id === made.page.id ? { width: 1000, height: 1000 / (made.page as { aspect: number }).aspect } : size);
    const settled = settleTwins({ pages: next.pages, ink: book, size: sizeOf }, { pages: next.pages, ink: { ...book, p1: { ...book.p1, present: p1 } }, size: sizeOf });
    expect(settled.pages).toEqual([made.page.id]);
    expect(settled.ink[made.page.id].present.some((s) => s.color === "#1864ab")).toBe(true);
  });
});

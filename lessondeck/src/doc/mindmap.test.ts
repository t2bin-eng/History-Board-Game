import { describe, expect, it } from "vitest";
import { Hand, WRITERS, type Writer } from "../ink/handwriter.testutil";
import { lineSpec, makeShapeStroke } from "../ink/shapes";
import type { Stroke } from "../ink/types";
import { joinMaps, maybeLink, pageMap, type ConceptMap, type PageParts } from "./mindmap";
import type { Page } from "./types";

const A4 = { width: 1000, height: 1414 };
const page = (id = "p1", more: Partial<Page> = {}): Page => ({ id, kind: "blank", background: "plain", aspect: 1000 / 1414, ...more }) as Page;
type P = [number, number];

/** 가상 필자가 한 쪽에 쓴다 */
class Sheet {
  strokes: Stroke[] = [];
  hand: Hand;
  private n = 0;
  constructor(
    w: Writer,
    seed: number,
    readonly letter = 34,
    private tag = "s",
  ) {
    this.hand = new Hand(w, seed);
  }
  pen(pts: P[], more: Partial<Stroke> = {}): Stroke {
    const s: Stroke = { id: `${this.tag}${++this.n}`, tool: "pen", color: "#111111", width: 3, points: pts.map(([x, y]) => [x / A4.width, y / A4.height, 0.5]), ...more };
    this.strokes.push(s);
    return s;
  }
  /** 왼쪽 위 (x, y)에 글씨를 쓰고 그 둘레를 돌려준다 */
  word(text: string, x: number, y: number, wrap = Infinity) {
    const k = this.letter / this.hand.w.size;
    const out = this.hand.write(text, wrap === Infinity ? Infinity : wrap / k, 0, 0).map((s) => s.map((p): P => [x + p.x * k, y + p.y * k]));
    const ids = out.map((s) => this.pen(s).id);
    const all = out.flat();
    const xs = all.map((p) => p[0]);
    const ys = all.map((p) => p[1]);
    return { ids, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  }
  /** 손으로 그은 선: 살짝 휘고 떨린다. head: 한 붓 촉 · 따로 그린 V · 날개 둘 */
  link([x0, y0]: P, [x1, y1]: P, head: "none" | "one" | "vee" | "barbs" = "none", bow = 0.04) {
    const r = this.hand.r;
    const l = Math.hypot(x1 - x0, y1 - y0);
    const b = r.gauss() * bow;
    const n = Math.max(8, Math.round(l / 5));
    const pts = Array.from({ length: n + 1 }, (_, i): P => {
      const t = i / n;
      const h = 4 * t * (1 - t) * b;
      return [x0 + (x1 - x0) * t - (y1 - y0) * h + r.gauss() * 0.3, y0 + (y1 - y0) * t + (x1 - x0) * h + r.gauss() * 0.3];
    });
    const a = Math.atan2(y0 - y1, x0 - x1);
    const wing = (d: number): P => {
      const q = 15 + r.next() * 8;
      return [x1 + Math.cos(a + d) * q, y1 + Math.sin(a + d) * q];
    };
    const [u, v] = [wing(0.45 + r.next() * 0.25), wing(-0.45 - r.next() * 0.25)];
    const tip: P = [x1, y1];
    const s = this.pen(head === "one" ? [...pts, ...mix(tip, u), ...mix(u, tip), ...mix(tip, v)] : pts);
    if (head === "vee") this.pen([...mix(u, tip), ...mix(tip, v)]);
    if (head === "barbs") {
      this.pen(mix(tip, u));
      this.pen(mix(tip, v));
    }
    return s;
  }
  parts(more: Partial<PageParts> = {}): PageParts {
    return { page: page(), strokes: this.strokes, size: A4, items: [], ...more };
  }
  map(more: Partial<PageParts> = {}): ConceptMap {
    return pageMap(this.parts(more));
  }
}
const mix = (a: P, b: P): P[] => [0, 0.25, 0.5, 0.75, 1].map((t): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
const owner = (m: ConceptMap, key: string) => m.nodes.find((n) => n.key === key)!.spots[0].ids;

type R = { x0: number; y0: number; x1: number; y1: number };
/** 두 글씨의 둘레에서 gap만큼 띄운 두 점 */
function ends(a: R, b: R, gap: number): [P, P] {
  const c = (r: R): P => [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
  const edge = (r: R, [tx, ty]: P): P => {
    const [cx, cy] = c(r);
    const [dx, dy] = [tx - cx, ty - cy];
    const l = Math.hypot(dx, dy);
    const k = Math.min((r.x1 - r.x0) / 2 / (Math.abs(dx) || 1e-9), (r.y1 - r.y0) / 2 / (Math.abs(dy) || 1e-9));
    return [cx + dx * k + (dx / l) * gap, cy + dy * k + (dy / l) * gap];
  };
  return [edge(a, c(b)), edge(b, c(a))];
}

const WORDS = ["아편 전쟁", "난징 조약", "홍콩 할양", "양무운동", "청일 전쟁", "신해혁명", "강화도 조약", "갑신정변"];

describe("선 연결 마인드맵", () => {
  it("여러 필자의 관계도에서 이은 것을 찾는다 (촉 있는 것·없는 것, 크고 작은 글씨)", () => {
    let made = 0;
    let hit = 0;
    let extra = 0;
    let heads = 0;
    let headsOk = 0;
    const miss: string[] = [];
    for (const [wi, w] of WRITERS.entries())
      for (const letter of [22, 32, 46])
        for (let seed = 1; seed <= 4; seed++) {
          const sh = new Sheet(w, seed * 31 + wi, letter);
          const r = sh.hand.r;
          const mid = sh.word(WORDS[0], 400, 640);
          const around = [
            [90, 280],
            [660, 250],
            [60, 700],
            [720, 760],
            [120, 1080],
            [640, 1120],
          ].map(([x, y], i) => sh.word(WORDS[i + 1], x + r.next() * 40, y + r.next() * 40));
          const want: { id: string; a: string[]; b: string[]; head: boolean }[] = [];
          around.forEach((o, i) => {
            const head = (["none", "one", "vee", "barbs"] as const)[(i + seed) % 4];
            const [p, q] = ends(mid, o, 3 + r.next() * 12);
            want.push({ id: sh.link(p, q, head).id, a: mid.ids, b: o.ids, head: head !== "none" });
          });
          const m = sh.map();
          for (const x of want) {
            made++;
            const e = m.edges.find((y) => y.id === x.id);
            const good = e && [e.a, e.b].every((k) => owner(m, k).some((id) => x.a.includes(id) || x.b.includes(id))) && owner(m, e.a).some((id) => x.a.includes(id)) !== owner(m, e.b).some((id) => x.a.includes(id));
            if (!good) {
              miss.push(`${w.name} ${letter} #${seed}`);
              continue;
            }
            hit++;
            if (x.head) heads++;
            const toOuter = owner(m, e.a).some((id) => x.a.includes(id)) ? e.toB && !e.toA : e.toA && !e.toB;
            if (x.head && toOuter) headsOk++;
            if (!x.head && (e.toA || e.toB)) extra++;
          }
          extra += m.edges.filter((e) => !want.some((x) => x.id === e.id)).length;
        }
    expect({ made, hit, extra, heads, headsOk, miss }).toEqual({ made, hit: made, extra: 0, heads, headsOk: heads, miss: [] });
  });

  it("보통 필기(밑줄·취소선·표·괄호·동그라미)에서는 관계를 만들지 않는다", () => {
    const bad: string[] = [];
    let sheets = 0;
    for (const [wi, w] of WRITERS.entries())
      for (const letter of [22, 34]) {
        for (let seed = 1; seed <= 3; seed++) {
          const sh = new Sheet(w, seed * 17 + wi, letter);
          const r = sh.hand.r;
          const lines = ["아편 전쟁의 배경과 결과", "청의 무역 흑자가 이어졌다", "난징 조약으로 홍콩을 넘겼다", "1842년 다섯 항구를 열었다", "양무운동은 기술만 배우려 했다"].map((t, i) => sh.word(t, 80, 140 + i * letter * 2.1));
          const u = lines[0];
          sh.link([u.x0, u.y1 + 5], [u.x1, u.y1 + 7]);
          const s = lines[1];
          sh.link([s.x0 + 20, (s.y0 + s.y1) / 2], [s.x0 + 190, (s.y0 + s.y1) / 2 + 3]);
          // 낱말 하나에 동그라미
          const c = sh.word("중요", 100, 700);
          const [cx, cy] = [(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2];
          sh.pen(Array.from({ length: 40 }, (_, i): P => [cx + Math.cos(i / 6) * ((c.x1 - c.x0) / 2 + 14), cy + Math.sin(i / 6) * ((c.y1 - c.y0) / 2 + 14)]));
          // 표
          for (let i = 0; i < 4; i++) sh.link([80, 860 + i * 70], [720, 860 + i * 70 + r.gauss()], "none", 0.004);
          for (let i = 0; i < 4; i++) sh.link([80 + i * 213, 860], [80 + i * 213, 1070], "none", 0.004);
          for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) sh.word(["조약", "배상", "개항"][(i + j) % 3], 95 + i * 213, 872 + j * 70);
          // 옆 여백 괄호
          sh.pen(Array.from({ length: 20 }, (_, i): P => [640 + Math.sin((i / 19) * Math.PI) * 14, 140 + (i / 19) * 180]));
          sheets++;
          const m = sh.map();
          if (m.edges.length) bad.push(`${w.name} ${letter} #${seed}: ${m.edges.length}`);
        }
      }
    expect({ sheets, bad }).toEqual({ sheets, bad: [] });
  });

  it("멈춰서 반듯해진 화살표·양쪽 화살표도 잇는다", () => {
    const sh = new Sheet(WRITERS[1], 5);
    const [a, b, c] = [sh.word("원인", 100, 200), sh.word("전개", 500, 200), sh.word("결과", 500, 600)];
    const shape = (kind: "arrow" | "arrow2" | "line", from: R, to: R) => {
      const [p, q] = ends(from, to, 8);
      const s = makeShapeStroke(`shape-${kind}`, lineSpec(kind, p, q, A4), { tool: "pen", color: "#111111", width: 3 }, A4);
      sh.strokes.push(s);
      return s.id;
    };
    shape("arrow", a, b);
    shape("arrow2", b, c);
    const m = sh.map();
    expect(m.nodes).toHaveLength(3);
    const e1 = m.edges.find((e) => e.id === "shape-arrow")!;
    expect([owner(m, e1.a)[0], e1.toA, e1.toB]).toEqual([a.ids[0], false, true]);
    expect(m.edges.find((e) => e.id === "shape-arrow2")).toMatchObject({ toA: true, toB: true });
  });

  it("바로 옆에 쓴 두 낱말도 짧은 선으로 이으면 갈라 본다", () => {
    let ok = 0;
    for (const [i, w] of WRITERS.entries()) {
      const sh = new Sheet(w, 40 + i, 30);
      const a = sh.word("청", 200, 300);
      const b = sh.word("영국", a.x1 + 60, 300);
      sh.link([a.x1 + 2, 315], [b.x0 - 2, 317], "none", 0.01);
      const m = sh.map();
      if (m.edges.length === 1 && owner(m, m.edges[0].a).every((id) => a.ids.includes(id) || b.ids.includes(id))) ok++;
    }
    expect(ok).toBeGreaterThanOrEqual(5);
  });

  it("동그라미·네모로 두른 낱말 사이의 선, 글상자 화살표와 섞인 것", () => {
    const sh = new Sheet(WRITERS[0], 9);
    const ring = (r: R) => {
      const [cx, cy, rx, ry] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, (r.x1 - r.x0) / 2 + 22, (r.y1 - r.y0) / 2 + 18];
      sh.pen(Array.from({ length: 48 }, (_, i): P => [cx + Math.cos(i / 7.4) * rx, cy + Math.sin(i / 7.4) * ry]));
      return { x0: cx - rx, y0: cy - ry, x1: cx + rx, y1: cy + ry };
    };
    const a = ring(sh.word("열강", 120, 300));
    const b = ring(sh.word("청", 620, 340));
    sh.link([a.x1 + 2, (a.y0 + a.y1) / 2], [b.x0 - 1, (b.y0 + b.y1) / 2], "vee");
    const items: PageParts["items"] = [
      { id: "b1", kind: "box", box: { x0: 100, y0: 800, x1: 300, y1: 860 } },
      { id: "b2", kind: "box", box: { x0: 600, y0: 800, x1: 800, y1: 860 } },
    ];
    // 필기와 글상자를 선으로, 글상자끼리는 글상자 화살표로
    const s = sh.link([(a.x0 + a.x1) / 2, a.y1 + 4], [200, 792]);
    const m = sh.map({ items, page: page("p1", { arrows: [{ id: "w1", from: "b1", to: "b2", color: "#111111" }] }) });
    expect(m.nodes.map((n) => n.kind).sort()).toEqual(["box", "box", "ink", "ink"]);
    expect(m.edges).toHaveLength(3);
    expect(m.edges.find((e) => e.id === s.id)).toMatchObject({ toA: false, toB: false });
    expect(m.edges.find((e) => e.id === "w1")).toMatchObject({ a: "b1", b: "b2", toB: true });
  });

  it("분신은 쪽이 달라도 한 개념이고, 뺀 선은 나오지 않는다", () => {
    const one = new Sheet(WRITERS[1], 3, 34, "x");
    const two = new Sheet(WRITERS[1], 4, 34, "y");
    const mark = (sh: Sheet, ids: string[], at: string) => (sh.strokes = sh.strokes.map((s) => (ids.includes(s.id) ? { ...s, twin: { g: "tw1", at, n: s.id } } : s)));
    const [a, b] = [one.word("아편 전쟁", 100, 200), one.word("난징 조약", 600, 500)];
    const l1 = one.link(...ends(a, b, 8), "vee");
    mark(one, a.ids, "at1");
    const [c, d] = [two.word("아편 전쟁", 300, 200), two.word("중화사상", 300, 700)];
    two.link(...ends(d, c, 8), "one");
    mark(two, c.ids, "at2");
    const maps = [one.map(), pageMap({ ...two.parts(), page: page("p2") })];
    const all = joinMaps(maps);
    expect(all.nodes).toHaveLength(3);
    expect(all.nodes.find((n) => n.key === "tw1")!.spots.map((s) => s.pageId)).toEqual(["p1", "p2"]);
    expect(all.edges).toHaveLength(2);
    const less = joinMaps(maps, new Set([l1.id]));
    expect(less.edges).toHaveLength(1);
    expect(less.nodes).toHaveLength(2);
  });

  it("긴 곧은 획만 잇는 선일 수 있다", () => {
    const sh = new Sheet(WRITERS[0], 1);
    expect(maybeLink(sh.link([100, 100], [300, 160]), A4)).toBe(true);
    expect(maybeLink(sh.pen([[100, 100], [118, 100]]), A4)).toBe(false);
    expect(maybeLink(sh.pen(Array.from({ length: 40 }, (_, i): P => [200 + Math.cos(i / 6) * 60, 200 + Math.sin(i / 6) * 60])), A4)).toBe(false);
    expect(maybeLink({ ...sh.link([100, 100], [300, 160]), tool: "highlighter" }, A4)).toBe(false);
  });

  it("필기가 많은 쪽도 빨리 훑는다", () => {
    const sh = new Sheet(WRITERS[1], 2, 20);
    for (let i = 0; i < 40; i++) sh.word("아편 전쟁의 배경과 결과를 정리하고 난징 조약을 비교한다", 60, 60 + i * 33);
    sh.link([700, 100], [900, 900]);
    const t = performance.now();
    sh.map();
    expect(sh.strokes.length).toBeGreaterThan(1500);
    expect(performance.now() - t).toBeLessThan(400);
  });
});

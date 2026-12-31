import type { ConceptMap, MapNode } from "./mindmap";
import type { Box } from "./twins";

// 개념 관계도의 배치 (v1.9, SPEC 6장 "개념 관계도"): 쪽에 쓴 자리를 되도록 그대로 두고, 여러 쪽에 걸친 것은 분신을 이음매로 붙인다.
// 좌표는 쪽과 같은 크기 (쪽 가로 = 1000)

export interface Placed {
  /** 카드의 가운데 */
  x: number;
  y: number;
  /** 카드 크기 (여백 포함) */
  w: number;
  h: number;
  /** 쪽에서 줄인 비율 */
  k: number;
}
type Pt = [number, number];

export const CARD_PAD = 13;
const MAX_W = 320;
const MAX_H = 190;
/** 카드 사이 · 선으로 이은 카드 사이 */
const GAP = 24;
const LINK_GAP = 74;

export function cardSize(b: Box): { w: number; h: number; k: number } {
  const [w, h] = [Math.max(8, b.x1 - b.x0), Math.max(8, b.y1 - b.y0)];
  const k = Math.min(1, MAX_W / w, MAX_H / h);
  return { w: w * k + CARD_PAD * 2, h: h * k + CARD_PAD * 2, k };
}
const mid = (b: Box): Pt => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];

/** pins: 사람이 옮겨 둔 자리 · pageOrder: 문서의 쪽 순서 */
export function layoutMap(map: ConceptMap, pins: Record<string, Pt> = {}, pageOrder: readonly string[] = []): Map<string, Placed> {
  const out = new Map<string, Placed>();
  const byKey = new Map(map.nodes.map((n) => [n.key, n]));
  const linked = new Map<string, Set<string>>(map.nodes.map((n) => [n.key, new Set()]));
  for (const e of map.edges) {
    linked.get(e.a)?.add(e.b);
    linked.get(e.b)?.add(e.a);
  }
  const order = new Map(pageOrder.map((id, i) => [id, i]));
  const card = (n: MapNode, [x, y]: Pt): Placed => ({ x, y, ...cardSize(n.spots[0].box) });

  // 이어진 덩어리들끼리
  const left = new Set(map.nodes.map((n) => n.key));
  const groups: MapNode[][] = [];
  for (const n of map.nodes) {
    if (!left.delete(n.key)) continue;
    const g = [n];
    for (const x of g) for (const k of linked.get(x.key)!) if (left.delete(k)) g.push(byKey.get(k)!);
    groups.push(g);
  }

  const free: Map<string, Placed>[] = [];
  for (const g of groups) {
    const pinned = g.filter((n) => pins[n.key]);
    const at = seed(g, order, card);
    if (!pinned.length) {
      spread(at, linked, new Set());
      free.push(at);
      continue;
    }
    // 옮겨 둔 것은 그 자리에, 새로 생긴 것은 이어진 것 곁에 원래 방향으로
    const seeds = new Map([...at].map(([k, p]): [string, Pt] => [k, [p.x, p.y]]));
    const done = new Map<string, Placed>();
    for (const n of pinned) done.set(n.key, card(n, pins[n.key]));
    for (const key of done.keys())
      for (const k of linked.get(key)!) {
        if (done.has(k)) continue;
        const [s, t, p] = [seeds.get(key)!, seeds.get(k)!, done.get(key)!];
        done.set(k, card(byKey.get(k)!, [p.x + t[0] - s[0], p.y + t[1] - s[1]]));
      }
    for (const [k, p] of done) out.set(k, p);
  }
  if (out.size) spread(out, linked, new Set([...out.keys()].filter((k) => pins[k])));

  // 옮긴 적 없는 묶음은 줄줄이 (앞 쪽의 것부터)
  const boxes = free.map((g) => ({ g, b: around(g.values())! }));
  const area = boxes.reduce((t, { b }) => t + (b.x1 - b.x0 + 100) * (b.y1 - b.y0 + 100), 0);
  const width = Math.max(1100, Math.sqrt(area) * 1.3, ...boxes.map(({ b }) => b.x1 - b.x0));
  const base = around(out.values());
  let [x, y, row] = [base?.x0 ?? 0, base ? base.y1 + 110 : 0, 0];
  const x0 = x;
  for (const { g, b } of boxes) {
    const [w, h] = [b.x1 - b.x0, b.y1 - b.y0];
    if (x > x0 && x + w > x0 + width) [x, y, row] = [x0, y + row + 100, 0];
    for (const [k, p] of g) out.set(k, { ...p, x: p.x - b.x0 + x, y: p.y - b.y0 + y });
    x += w + 100;
    row = Math.max(row, h);
  }
  return out;
}

/** 카드들을 두르는 네모 */
export function around(list: Iterable<Placed>): Box | null {
  let b: Box | null = null;
  for (const p of list) {
    const c = { x0: p.x - p.w / 2, y0: p.y - p.h / 2, x1: p.x + p.w / 2, y1: p.y + p.h / 2 };
    b = b ? { x0: Math.min(b.x0, c.x0), y0: Math.min(b.y0, c.y0), x1: Math.max(b.x1, c.x1), y1: Math.max(b.y1, c.y1) } : c;
  }
  return b;
}

const overlap = (a: Placed, b: Placed, gap: number): [number, number] | null => {
  const dx = (a.w + b.w) / 2 + gap - Math.abs(a.x - b.x);
  const dy = (a.h + b.h) / 2 + gap - Math.abs(a.y - b.y);
  return dx > 0 && dy > 0 ? [dx, dy] : null;
};

/** 처음 자리: 덩어리가 가장 많은 쪽을 그대로 놓고, 다른 쪽은 함께 있는 분신에 맞대되 덜 겹치게 뒤집거나 벌린다 */
function seed(g: MapNode[], order: Map<string, number>, card: (n: MapNode, p: Pt) => Placed): Map<string, Placed> {
  const at = new Map<string, Placed>();
  const pages = new Map<string, { n: MapNode; p: Pt }[]>();
  for (const n of g)
    for (const s of n.spots) {
      const list = pages.get(s.pageId) ?? [];
      if (!list.some((x) => x.n === n)) list.push({ n, p: mid(s.box) });
      pages.set(s.pageId, list);
    }
  const rest = [...pages].sort((a, b) => b[1].length - a[1].length || (order.get(a[0]) ?? 0) - (order.get(b[0]) ?? 0)).map(([, l]) => l);
  while (rest.length) {
    const i = at.size ? rest.findIndex((l) => l.some((x) => at.has(x.n.key))) : 0;
    const list = rest.splice(Math.max(0, i), 1)[0];
    const hinge = list.find((x) => at.has(x.n.key));
    const fresh = list.filter((x) => !at.has(x.n.key));
    if (!hinge) {
      for (const x of fresh) at.set(x.n.key, card(x.n, x.p));
      continue;
    }
    const h = at.get(hinge.n.key)!;
    let best: Placed[] = [];
    let least = Infinity;
    for (const s of [1, 1.4, 1.9])
      for (const [sx, sy] of [
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ]) {
        const cards = fresh.map((x) => card(x.n, [h.x + (x.p[0] - hinge.p[0]) * sx * s, h.y + (x.p[1] - hinge.p[1]) * sy * s]));
        let cost = (s - 1) * 900 + (sx < 0 ? 300 : 0) + (sy < 0 ? 300 : 0);
        for (const c of cards)
          for (const o of at.values()) {
            const d = overlap(c, o, GAP);
            if (d) cost += 1500 + d[0] * d[1];
          }
        if (cost < least) [least, best] = [cost, cards];
      }
    fresh.forEach((x, j) => at.set(x.n.key, best[j]));
  }
  return at;
}

/** 겹친 카드를 덜 겹친 방향으로 민다. fixed는 움직이지 않는다 */
function spread(at: Map<string, Placed>, linked: Map<string, Set<string>>, fixed: ReadonlySet<string>) {
  const keys = [...at.keys()];
  for (let round = 0; round < 80; round++) {
    let moved = false;
    for (let i = 0; i < keys.length; i++)
      for (let j = i + 1; j < keys.length; j++) {
        const [a, b] = [at.get(keys[i])!, at.get(keys[j])!];
        const [fa, fb] = [fixed.has(keys[i]), fixed.has(keys[j])];
        if (fa && fb) continue;
        const tie = linked.get(keys[i])!.has(keys[j]);
        const d = overlap(a, b, tie ? LINK_GAP : GAP);
        if (!d) continue;
        moved = true;
        const flat = d[0] < d[1];
        const push = (flat ? d[0] : d[1]) + 0.5;
        const dir = flat ? (a.x <= b.x ? 1 : -1) : a.y <= b.y ? 1 : -1;
        const [ka, kb] = fa ? [0, 1] : fb ? [1, 0] : [0.5, 0.5];
        at.set(keys[i], flat ? { ...a, x: a.x - dir * push * ka } : { ...a, y: a.y - dir * push * ka });
        at.set(keys[j], flat ? { ...b, x: b.x + dir * push * kb } : { ...b, y: b.y + dir * push * kb });
      }
    if (!moved) break;
  }
}

/** 두 카드의 가운데를 이은 선이 테두리를 만나는 두 점 (gap만큼 띄운다). 너무 가까우면 null */
export function linkEnds(a: Pick<Placed, "x" | "y" | "w" | "h">, b: Pick<Placed, "x" | "y" | "w" | "h">, gap = 0): [Pt, Pt] | null {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const l = Math.hypot(dx, dy);
  if (l < 1) return null;
  const out = (p: { w: number; h: number }) => Math.min(p.w / 2 / Math.max(1e-6, Math.abs(dx)), p.h / 2 / Math.max(1e-6, Math.abs(dy))) + gap / l;
  const [ta, tb] = [out(a), out(b)];
  if (ta + tb >= 0.96) return null;
  return [
    [a.x + dx * ta, a.y + dy * ta],
    [b.x - dx * tb, b.y - dy * tb],
  ];
}

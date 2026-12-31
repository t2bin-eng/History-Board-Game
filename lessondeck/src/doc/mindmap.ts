import type { PageSize } from "../ink/geometry";
import { isHighlighter } from "../ink/inkPaint";
import { curveMid, hasShape, isLineShape, lineEnds } from "../ink/shapes";
import type { Stroke } from "../ink/types";
import { arrowColor, arrowsOf } from "./arrows";
import type { Box } from "./twins";
import type { Page } from "./types";

// 선 연결 마인드맵 (v1.9, SPEC 5장 "선 연결 마인드맵"): 필기에서 덩어리와 그 사이를 이은 선을 찾아 개념 관계도를 만든다.
// 관계는 저장하지 않고 볼 때마다 찾는다. 길이는 모두 "가로 1000"인 쪽 좌표

export type NodeKind = "ink" | "box" | "art";
export interface MapSpot {
  pageId: string;
  /** 쪽 좌표 (가로 1000) */
  box: Box;
  /** 든 획·글상자·스티커의 id */
  ids: string[];
}
export interface MapNode {
  /** 분신이면 묶음 id, 아니면 첫 획(글상자·스티커)의 id */
  key: string;
  kind: NodeKind;
  /** 있는 곳들 (분신은 여러 쪽) */
  spots: MapSpot[];
}
export interface MapEdge {
  /** 선 획 또는 글상자 화살표의 id */
  id: string;
  /** 같은 둘을 이은 선 모두 */
  ids: string[];
  color: string;
  a: string;
  b: string;
  /** 화살촉: b 쪽, a 쪽 */
  toB: boolean;
  toA: boolean;
  pageId: string;
}
export interface ConceptMap {
  nodes: MapNode[];
  edges: MapEdge[];
}

type Pt = [number, number];
interface Ink {
  s: Stroke;
  i: number;
  pts: Pt[];
  box: Box;
  reach: number;
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const boxOf = (pts: readonly Pt[]): Box => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
};
const joinBox = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
const gapTo = (b: Box, [x, y]: Pt) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
function segDist(p: Pt, a: Pt, b: Pt): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2, 0, 1) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
const inkDist = (ink: Ink, p: Pt) => {
  if (ink.pts.length === 1) return dist(ink.pts[0], p);
  let best = Infinity;
  for (let i = 1; i < ink.pts.length; i++) best = Math.min(best, segDist(p, ink.pts[i - 1], ink.pts[i]));
  return best;
};

/** 이보다 짧은 선은 잇는 선으로 보지 않는다 */
const MIN_LINE = 45;
/** 덩어리 둘레에서 이만큼 안이면 "바로 곁" */
const BESIDE = 18;

interface Line {
  ink: Ink;
  from: Pt;
  to: Pt;
  /** 선의 가운데 토막 (덩어리 위를 지나는 밑줄·취소선을 가리려고) */
  mid: Pt[];
  headTo: boolean;
  headFrom: boolean;
}

/** 잇는 선이 될 만한 획: 도형 선·화살표, 또는 한 번에 거의 곧게(조금 휘어도) 그은 긴 획. 끝에 꺾어 그린 촉도 본다 */
function lineOf(ink: Ink, min: number, size: PageSize): Line | null {
  const { s, pts } = ink;
  if (pts.length < 2 || s.rings) return null;
  if (hasShape(s)) {
    if (!isLineShape(s.shape.kind)) return null;
    // 화살표 도형의 점에는 촉도 들어 있어, 선의 양 끝을 도형에서 구한다
    const [from, to] = lineEnds(s.shape, size) as [Pt, Pt];
    if (dist(from, to) < min) return null;
    return { ink, from, to, mid: s.shape.curve ? [curveMid(s.shape, size) as Pt] : spread(from, to), headTo: s.shape.kind !== "line", headFrom: s.shape.kind === "arrow2" };
  }
  const from = pts[0];
  let far = 0;
  let chord = 0;
  pts.forEach((p, i) => {
    const d = dist(from, p);
    if (d > chord) [chord, far] = [d, i];
  });
  if (chord < min) return null;
  const path = (a: number, b: number) => {
    let l = 0;
    for (let i = a + 1; i <= b; i++) l += dist(pts[i - 1], pts[i]);
    return l;
  };
  const main = path(0, far);
  if (main > chord * 1.3) return null;
  // 가장 먼 곳에서 되돌아온 꼬리는 한 붓으로 그린 촉
  const tail = path(far, pts.length - 1);
  if (tail > 130 || pts.slice(far).some((p) => dist(p, pts[far]) > Math.min(42, chord * 0.45))) return null;
  const n = far + 1;
  return { ink, from, to: pts[far], mid: pts.slice(Math.floor(n * 0.3), Math.ceil(n * 0.7) + 1), headTo: tail > 9, headFrom: false };
}
const spread = (a: Pt, b: Pt): Pt[] => [0.3, 0.4, 0.5, 0.6, 0.7].map((t): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);

/** 표·모눈의 줄 빼기: 가로나 세로로 반듯하고, 직각인 다른 줄 둘 이상과 만난다 */
function noRules(lines: Line[]): Line[] {
  const dir = (l: Line) => {
    const [dx, dy] = [Math.abs(l.to[0] - l.from[0]), Math.abs(l.to[1] - l.from[1])];
    return dy < dx * 0.12 ? "h" : dx < dy * 0.12 ? "v" : "";
  };
  const meets = (a: Line, b: Line) => {
    const m = 8;
    const [p, q] = [boxOf([a.from, a.to]), boxOf([b.from, b.to])];
    return p.x0 - m <= q.x1 && q.x0 - m <= p.x1 && p.y0 - m <= q.y1 && q.y0 - m <= p.y1;
  };
  const dirs = lines.map(dir);
  return lines.filter((l, i) => !dirs[i] || lines.filter((k, j) => dirs[j] && dirs[j] !== dirs[i] && meets(l, k)).length < 2);
}

/** 선 끝에 따로 그린 촉인가: 끝점에 닿고, 모두 선 쪽으로 물러나 있다 (선 끝에 새로 쓰기 시작한 글씨와 가린다) */
function isHead(h: Ink, end: Pt, other: Pt): boolean {
  if (h.reach > 48 || h.reach < 4) return false;
  if (inkDist(h, end) > 9) return false;
  const l = dist(end, other) || 1;
  const [ux, uy] = [(other[0] - end[0]) / l, (other[1] - end[1]) / l];
  let back = 0;
  for (const [x, y] of h.pts) {
    const along = (x - end[0]) * ux + (y - end[1]) * uy;
    const side = Math.abs((x - end[0]) * -uy + (y - end[1]) * ux);
    if (along < -7 || side > 34 || side > Math.max(9, along * 2.2 + 9)) return false;
    back = Math.max(back, along);
  }
  return back > 4;
}

/** 가까운 획끼리 묶는다. 옆으로는 낱말 사이, 아래로는 줄 사이만큼 떨어져도 한 덩어리 */
function group(inks: Ink[], gx: number, gy: number): Ink[][] {
  const list = [...inks].sort((a, b) => a.box.x0 - b.box.x0);
  const up = list.map((_, i) => i);
  const root = (i: number): number => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  for (let i = 0; i < list.length; i++) {
    const a = list[i].box;
    for (let j = i + 1; j < list.length && list[j].box.x0 <= a.x1 + gx; j++) {
      const b = list[j].box;
      if (Math.max(a.y0 - b.y1, b.y0 - a.y1) <= gy) up[root(j)] = root(i);
    }
  }
  const out = new Map<number, Ink[]>();
  list.forEach((ink, i) => {
    const r = root(i);
    const g = out.get(r);
    if (g) g.push(ink);
    else out.set(r, [ink]);
  });
  return [...out.values()];
}

interface Blob {
  kind: NodeKind;
  id: string;
  box: Box;
  inks: Ink[];
}
const blobOf = (inks: Ink[]): Blob => {
  const sorted = [...inks].sort((a, b) => a.i - b.i);
  return { kind: "ink", id: sorted[0].s.id, inks: sorted, box: sorted.map((k) => k.box).reduce(joinBox) };
};
/** 점에서 덩어리까지: 글상자·그림은 틀, 필기는 획까지. 틀 안이면 살짝만 떨어진 것으로 */
const blobDist = (b: Blob, p: Pt): number => {
  const d = gapTo(b.box, p);
  if (b.kind !== "ink") return d;
  if (d > 60) return d;
  const near = b.inks.reduce((t, k) => Math.min(t, gapTo(k.box, p) < t ? inkDist(k, p) : t), Infinity);
  return d === 0 ? Math.min(near, 6) : near;
};
const inside = (b: Box, [x, y]: Pt, m = 0) => x >= b.x0 - m && x <= b.x1 + m && y >= b.y0 - m && y <= b.y1 + m;

export interface PageParts {
  page: Page;
  /** 지금 보이는 필기 */
  strokes: readonly Stroke[];
  size: PageSize;
  /** 글상자·그림 스티커의 자리 (베일·기능 스티커는 빼고) */
  items: readonly { id: string; kind: "box" | "art"; box: Box }[];
}

/** 새로 쓴 이 획이 잇는 선일 수 있는가 (쓸 때마다 온 쪽을 훑지 않으려고) */
export function maybeLink(s: Stroke, size: PageSize): boolean {
  if (isHighlighter(s)) return false;
  return !!lineOf(inkOf(s, 0, size), MIN_LINE, size);
}

function inkOf(s: Stroke, i: number, size: PageSize): Ink {
  const pts = s.points.map(([x, y]): Pt => [x * 1000, y * size.height]);
  const box = boxOf(pts);
  return { s, i, pts, box, reach: Math.max(box.x1 - box.x0, box.y1 - box.y0) };
}

/** 한 쪽에서 덩어리와 관계를 찾는다. 관계가 없는 덩어리는 나오지 않는다 */
export function pageMap({ page, strokes, size, items }: PageParts): ConceptMap {
  const none: ConceptMap = { nodes: [], edges: [] };
  const inks = strokes.flatMap((s, i) => (isHighlighter(s) || !s.points.length ? [] : [inkOf(s, i, size)]));
  const sizes = inks.map((k) => k.reach).filter((r) => r > 3 && r < 200).sort((a, b) => a - b);
  // 글씨 한 획의 크기: 큰 글씨면 덩어리도 넉넉하게
  const h = sizes[Math.floor(sizes.length / 2)] ?? 16;
  // 글자의 긴 획(ㅣ·ㅡ)보다 뚜렷이 길어야 손으로 그은 선
  const tall = sizes[Math.floor(sizes.length * 0.85)] ?? 0;
  const min = Math.max(MIN_LINE, h * 1.5, Math.min(tall * 1.2, 80));
  const lines = noRules(inks.flatMap((k) => lineOf(k, hasShape(k.s) ? MIN_LINE : min, size) ?? []));
  const arrows = arrowsOf(page);
  if (!lines.length && !arrows.length) return none;

  // 선 끝에 따로 그린 촉 (선 바로 뒤에 쓴 몇 획 가운데)
  const heads = new Set<Ink>();
  for (const l of lines) {
    if (hasShape(l.ink.s)) continue;
    const at = inks.indexOf(l.ink);
    for (const k of inks.slice(at + 1, at + 5)) {
      if (isHead(k, l.to, l.from)) l.headTo = true;
      else if (isHead(k, l.from, l.to)) l.headFrom = true;
      else continue;
      heads.add(k);
    }
  }
  const lineInks = new Set(lines.map((l) => l.ink));
  // 쪽을 거의 다 두른 테두리는 덩어리로 묶지 않는다
  const words = inks.filter((k) => !heads.has(k) && !lineInks.has(k) && !(k.box.x1 - k.box.x0 > 620 && k.box.y1 - k.box.y0 > 320));
  const gx = clamp(h * 1.6, 18, 36);
  const gy = clamp(h, 10, 22);
  let blobs: Blob[] = [...items.map((it): Blob => ({ kind: it.kind, id: it.id, box: it.box, inks: [] })), ...group(words, gx, gy).map(blobOf)];
  const reach = clamp(h * 1.6, 24, 48);
  const nearest = (p: Pt, among = blobs) => {
    let best: Blob | null = null;
    let d = reach;
    for (const b of among) {
      const x = gapTo(b.box, p) > d ? Infinity : blobDist(b, p);
      if (x < d) [best, d] = [b, x];
    }
    return best;
  };
  /** 선이 덩어리 위(취소선)나 바로 곁(밑줄·칸을 나눈 줄)을 나란히 지나면 잇는 선이 아니다 */
  const crosses = (l: Line, bs: Blob[]) => {
    if (l.mid.filter((p) => bs.some((b) => inside(b.box, p, 3))).length > l.mid.length * 0.5) return true;
    const [w, h] = [Math.abs(l.to[0] - l.from[0]), Math.abs(l.to[1] - l.from[1])];
    if (Math.min(w, h) > Math.max(w, h) * 0.2) return false;
    const flat = w > h;
    const along = Array.from({ length: 21 }, (_, i): Pt => [l.from[0] + ((l.to[0] - l.from[0]) * i) / 20, l.from[1] + ((l.to[1] - l.from[1]) * i) / 20]);
    const near = ({ box: b }: Blob, [x, y]: Pt) => (flat ? x >= b.x0 && x <= b.x1 && y > b.y0 - BESIDE && y < b.y1 + BESIDE : y >= b.y0 && y <= b.y1 && x > b.x0 - BESIDE && x < b.x1 + BESIDE);
    return along.filter((p) => bs.some((b) => near(b, p))).length > along.length * 0.42;
  };

  const found: { id: string; color: string; a: Blob; b: Blob; toA: boolean; toB: boolean; from: Pt; to: Pt; line?: Ink }[] = [];
  for (const l of lines) {
    let [a, b] = [nearest(l.from), nearest(l.to)];
    if (a && a === b && a.kind === "ink" && a.inks.length > 1) {
      // 가까이 쓴 두 낱말을 짧은 선으로 이은 것: 촘촘히 다시 묶어 본다
      const parts = group(a.inks, gx * 0.45, gy * 0.5).map(blobOf);
      const [pa, pb] = [nearest(l.from, parts), nearest(l.to, parts)];
      if (pa && pb && pa !== pb && !crosses(l, [pa, pb])) {
        const [sa, sb] = [side(parts, pa, pb), side(parts, pb, pa)];
        blobs = [...blobs.filter((x) => x !== a), sa, sb];
        // 앞서 이 덩어리에 이은 선은 더 가까운 쪽으로
        for (const f of found) {
          if (f.a === a) f.a = blobDist(sa, f.from) <= blobDist(sb, f.from) ? sa : sb;
          if (f.b === a) f.b = blobDist(sa, f.to) <= blobDist(sb, f.to) ? sa : sb;
        }
        [a, b] = [sa, sb];
      }
    }
    if (!a || !b || a === b || crosses(l, [a, b])) continue;
    found.push({ id: l.ink.s.id, color: l.ink.s.color, a, b, toB: l.headTo, toA: l.headFrom, from: l.from, to: l.to, line: l.ink });
  }
  for (const w of arrows) {
    const a = blobs.find((x) => x.id === w.from);
    const b = w.to ? blobs.find((x) => x.id === w.to) : w.at && nearest([w.at[0] * 1000, w.at[1] * size.height]);
    if (!a || !b || a === b) continue;
    found.push({ id: w.id, color: arrowColor(w.color), a, b, toB: w.both || !w.rev, toA: !!w.both || !!w.rev, from: [a.box.x0, a.box.y0], to: [b.box.x0, b.box.y0] });
  }
  if (!found.length) return none;

  // 잇는 선이 되지 못한 선(밑줄 등)은 닿은 덩어리의 필기로
  const used = new Set(found.map((f) => f.line));
  for (const l of lines) {
    if (used.has(l.ink)) continue;
    const home = blobs.find((b) => b.kind === "ink" && l.ink.box.x0 < b.box.x1 + 12 && l.ink.box.x1 > b.box.x0 - 12 && l.ink.box.y0 < b.box.y1 + 14 && l.ink.box.y1 > b.box.y0 - 14);
    if (home && l.ink.reach < (home.box.x1 - home.box.x0) * 1.6 + 40) {
      home.inks.push(l.ink);
      home.box = joinBox(home.box, l.ink.box);
    }
  }
  const nodes = new Map<string, MapNode>();
  const keyOf = (b: Blob) => (b.kind === "ink" ? (twinOf(b.inks) ?? b.id) : (page.map?.[b.id] ?? b.id));
  for (const f of found)
    for (const b of [f.a, f.b]) {
      const key = keyOf(b);
      const spot: MapSpot = { pageId: page.id, box: b.box, ids: b.kind === "ink" ? b.inks.map((k) => k.s.id) : [b.id] };
      const n = nodes.get(key);
      if (!n) nodes.set(key, { key, kind: b.kind, spots: [spot] });
      else if (!n.spots.some((s) => s.ids[0] === spot.ids[0])) n.spots.push(spot);
    }
  const edges = found.flatMap((f): MapEdge[] => {
    const [a, b] = [keyOf(f.a), keyOf(f.b)];
    return a === b ? [] : [{ id: f.id, ids: [f.id], color: f.color, a, b, toA: f.toA, toB: f.toB, pageId: page.id }];
  });
  return tidy({ nodes: [...nodes.values()], edges });
}

/** 나눈 조각들을 두 낱말 쪽으로 가른다 */
function side(parts: Blob[], mine: Blob, other: Blob): Blob {
  const mid = (b: Blob): Pt => [(b.box.x0 + b.box.x1) / 2, (b.box.y0 + b.box.y1) / 2];
  const gap = (a: Box, b: Box) => Math.hypot(Math.max(a.x0 - b.x1, 0, b.x0 - a.x1), Math.max(a.y0 - b.y1, 0, b.y0 - a.y1));
  const near = parts.filter((p) => {
    if (p === mine) return true;
    if (p === other) return false;
    const [m, o] = [gap(p.box, mine.box), gap(p.box, other.box)];
    return m < o || (m === o && dist(mid(p), mid(mine)) < dist(mid(p), mid(other)));
  });
  return blobOf(near.flatMap((p) => p.inks));
}

/** 거의 모두 같은 분신이면 그 묶음 (다른 쪽의 분신과 한 개념) */
function twinOf(inks: Ink[]): string | null {
  const count = new Map<string, number>();
  for (const k of inks) if (k.s.twin) count.set(k.s.twin.g, (count.get(k.s.twin.g) ?? 0) + 1);
  for (const [g, n] of count) if (n >= inks.length * 0.6) return g;
  return null;
}

/** 같은 둘을 이은 선이 여럿이면 하나로 (촉은 합친다), 관계가 없어진 덩어리는 뺀다 */
function tidy(m: ConceptMap): ConceptMap {
  const pairs = new Map<string, MapEdge>();
  for (const e of m.edges) {
    const flip = e.a > e.b;
    const id = flip ? `${e.b} ${e.a}` : `${e.a} ${e.b}`;
    const had = pairs.get(id);
    if (!had) pairs.set(id, { ...e });
    else {
      had.ids = [...had.ids, ...e.ids];
      const same = had.a === e.a;
      had.toA ||= same ? e.toA : e.toB;
      had.toB ||= same ? e.toB : e.toA;
    }
  }
  const edges = [...pairs.values()];
  const on = new Set(edges.flatMap((e) => [e.a, e.b]));
  return { nodes: m.nodes.filter((n) => on.has(n.key)), edges };
}

/** 여러 쪽을 한 관계도로: 분신은 하나로 합친다. cut: 관계도에서 뺀 선 */
export function joinMaps(maps: readonly ConceptMap[], cut: ReadonlySet<string> = new Set()): ConceptMap {
  const nodes = new Map<string, MapNode>();
  for (const m of maps)
    for (const n of m.nodes) {
      const had = nodes.get(n.key);
      if (had) had.spots.push(...n.spots);
      else nodes.set(n.key, { ...n, spots: [...n.spots] });
    }
  return tidy({ nodes: [...nodes.values()], edges: maps.flatMap((m) => m.edges.filter((e) => !cut.has(e.id))) });
}

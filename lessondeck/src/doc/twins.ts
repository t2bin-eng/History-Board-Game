import type { PageSize } from "../ink/geometry";
import type { InkBook, InkHistory } from "../ink/history";
import { strokesBounds, transformStrokes, type Affine } from "../ink/selection";
import type { Stroke, TwinMark } from "../ink/types";
import { newId } from "./types";

// 필기 분신 (v1.9, SPEC 5장 "필기 분신"): 같은 필기를 여러 쪽에 두고 한 곳을 고치면 모두 고친다.
// 획은 쪽마다 진짜로 들어 있고 표시(Stroke.twin)만 붙는다. 고친 뒤 앞뒤를 견주어(settleTwins) 다른 자리에 옮겨 적는다.
// 여기서 크기는 모두 "가로 1000"인 쪽 좌표다

export interface TwinPlace {
  g: string;
  at: string;
  strokes: Stroke[];
}

const NONE: ReadonlyMap<string, TwinPlace> = new Map();
const placeCache = new WeakMap<Stroke[], ReadonlyMap<string, TwinPlace>>();

/** 이 필기 안의 자리들 (at → 획들) */
export function twinPlaces(strokes: Stroke[] | undefined): ReadonlyMap<string, TwinPlace> {
  if (!strokes?.length) return NONE;
  const known = placeCache.get(strokes);
  if (known) return known;
  let out: Map<string, TwinPlace> | null = null;
  for (const s of strokes) {
    if (!s.twin) continue;
    const p = (out ??= new Map()).get(s.twin.at);
    if (p) p.strokes.push(s);
    else out.set(s.twin.at, { g: s.twin.g, at: s.twin.at, strokes: [s] });
  }
  const res = out ?? NONE;
  placeCache.set(strokes, res);
  return res;
}

export interface TwinSpot {
  pageId: string;
  at: string;
}

/** 두 곳 이상에 살아 있는 묶음: g → 자리들 (쪽 순서) */
export function liveTwins(pages: readonly { id: string }[], ink: InkBook): Map<string, TwinSpot[]> {
  const all = new Map<string, TwinSpot[]>();
  for (const { id } of pages)
    for (const p of twinPlaces(ink[id]?.present).values()) {
      const list = all.get(p.g);
      if (list) list.push({ pageId: id, at: p.at });
      else all.set(p.g, [{ pageId: id, at: p.at }]);
    }
  for (const [g, list] of all) if (list.length < 2) all.delete(g);
  return all;
}

/** 분신 표시를 뗀 획 */
export function untwin(s: Stroke): Stroke {
  if (!s.twin) return s;
  const { twin: _twin, ...rest } = s;
  return rest;
}
export const untwinAll = (list: Stroke[]): Stroke[] => (list.some((s) => s.twin) ? list.map(untwin) : list);

/** 묶음 id를 새로 (문서 합치기: 같은 문서의 사본끼리 섞이지 않게) */
export function regroupTwins(list: Stroke[], ids: Map<string, string>): Stroke[] {
  if (!list.some((s) => s.twin)) return list;
  const fresh = (id: string) => {
    let next = ids.get(id);
    if (!next) ids.set(id, (next = newId("tw")));
    return next;
  };
  return list.map((s) => (s.twin ? { ...s, twin: { ...s.twin, g: fresh(s.twin.g) } } : s));
}

// ── 자리끼리 견주기 ─────────────────────────────────────

interface Sim {
  k: number;
  tx: number;
  ty: number;
}
type Pts = [number, number][];
const SAMPLES = 16;

const ptsCache = new WeakMap<Stroke, { h: number; pts: Pts; reach: number }>();
function ptsOf(s: Stroke, size: PageSize): { pts: Pts; reach: number } {
  const known = ptsCache.get(s);
  if (known && known.h === size.height) return known;
  const step = Math.max(1, (s.points.length - 1) / (SAMPLES - 1));
  const pts: Pts = [];
  for (let i = 0; i < Math.min(SAMPLES, s.points.length); i++) {
    const [x, y] = s.points[Math.round(i * step)] ?? s.points[s.points.length - 1];
    pts.push([x * size.width, y * size.height]);
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const out = { h: size.height, pts, reach: Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) };
  ptsCache.set(s, out);
  return out;
}

/** 돌리지 않고 배율 하나와 옮긴 거리로 a를 b에 맞춘다 */
function similarity(a: Pts, b: Pts, fallback: number): Sim {
  const n = a.length;
  const mean = (p: Pts, i: 0 | 1) => p.reduce((t, q) => t + q[i], 0) / n;
  const [ax, ay, bx, by] = [mean(a, 0), mean(a, 1), mean(b, 0), mean(b, 1)];
  let va = 0;
  let ab = 0;
  for (let i = 0; i < n; i++) {
    va += (a[i][0] - ax) ** 2 + (a[i][1] - ay) ** 2;
    ab += (a[i][0] - ax) * (b[i][0] - bx) + (a[i][1] - ay) * (b[i][1] - by);
  }
  // 점처럼 작은 획은 굵기 비율로
  const k = va > n * 4 ? ab / va : fallback;
  return { k, tx: bx - k * ax, ty: by - k * ay };
}
const missBy = (m: Sim, a: Pts, b: Pts) => a.reduce((t, [x, y], i) => Math.max(t, Math.hypot(m.k * x + m.tx - b[i][0], m.k * y + m.ty - b[i][1])), 0);
/** 짝 획이 이만큼 안에서 겹치면 같은 모양 (소수 다섯째 자리로 적은 오차 + 배율을 어림한 오차) */
const SAME = 0.35;
const NEAR = 1.2;

interface Pair {
  a: Pts;
  b: Pts;
  reach: number;
  ratio: number;
}
function pairsOf(from: Stroke[], fromSize: PageSize, to: Stroke[], toSize: PageSize): Pair[] {
  const byName = new Map(from.map((s) => [s.twin!.n, s]));
  return to.flatMap((b): Pair[] => {
    const a = byName.get(b.twin!.n);
    if (!a || a.points.length !== b.points.length) return [];
    const pa = ptsOf(a, fromSize);
    return [{ a: pa.pts, b: ptsOf(b, toSize).pts, reach: pa.reach, ratio: b.width / a.width }];
  });
}

/** 짝 획들로 from 자리 → to 자리의 배율과 거리를 구한다. 모양이 바뀐 짝은 빼고 셈한다 */
function fitPairs(pairs: Pair[]): { sim: Sim; all: boolean } | null {
  const good = pairs.map((p) => ({ p, m: similarity(p.a, p.b, p.ratio) })).filter(({ p, m }) => m.k > 0.02 && missBy(m, p.a, p.b) < SAME);
  if (!good.length) return null;
  good.sort((x, y) => y.p.reach - x.p.reach);
  // 획 몇 개만 따로 옮겨졌을 수 있으니, 가장 많은 획이 따르는 것으로
  let best = good[0].m;
  let most = 0;
  for (const { m } of good.slice(0, 6)) {
    const votes = good.filter(({ p }) => missBy(m, p.a, p.b) < NEAR).length;
    if (votes > most) [best, most] = [m, votes];
  }
  const agree = good.filter(({ p }) => missBy(best, p.a, p.b) < NEAR);
  const sim = similarity(
    agree.flatMap(({ p }) => p.a),
    agree.flatMap(({ p }) => p.b),
    agree[0].p.ratio,
  );
  if (Math.abs(sim.k - 1) < 0.0015) {
    const one = agree.flatMap(({ p }) => p.a.map(([x, y], i): [number, number] => [p.b[i][0] - x, p.b[i][1] - y]));
    sim.k = 1;
    sim.tx = one.reduce((t, d) => t + d[0], 0) / one.length;
    sim.ty = one.reduce((t, d) => t + d[1], 0) / one.length;
  }
  return { sim, all: agree.length === pairs.length };
}

const boundsOf = (list: Stroke[], size: PageSize) => strokesBounds(list, size, 0);

function fitPlaces(from: Stroke[], fromSize: PageSize, to: Stroke[], toSize: PageSize): Sim {
  const fit = fitPairs(pairsOf(from, fromSize, to, toSize));
  if (fit) return fit.sim;
  // 짝이 하나도 맞지 않으면(모두 바뀐 기록) 둘레로 어림한다
  const a = boundsOf(from, fromSize)!;
  const b = boundsOf(to, toSize)!;
  const k = Math.min(20, Math.max(0.05, (b.x1 - b.x0 + b.y1 - b.y0) / Math.max(1, a.x1 - a.x0 + a.y1 - a.y0)));
  return { k, tx: b.x0 - k * a.x0, ty: b.y0 - k * a.y0 };
}

/** 묶음 표시·레이어·접기·쓴 시각 말고 획 자체가 같은가 (모양은 배율까지 견준다) */
function sameLook(a: Stroke, b: Stroke, k = 1): boolean {
  return (
    a.color === b.color &&
    a.tool === b.tool &&
    a.nib === b.nib &&
    a.opacity === b.opacity &&
    a.fixedWidth === b.fixedWidth &&
    a.shape?.kind === b.shape?.kind &&
    a.shape?.head === b.shape?.head &&
    (a.shape?.curve ?? 0) === (b.shape?.curve ?? 0) &&
    a.rings?.length === b.rings?.length &&
    Math.abs(b.width - a.width * k) <= 0.02 + a.width * k * 0.01
  );
}
function sameInk(a: Stroke, b: Stroke, size: PageSize): boolean {
  if (a === b) return true;
  if (!sameLook(a, b) || a.points.length !== b.points.length) return false;
  if (a.rings && JSON.stringify(a.rings) !== JSON.stringify(b.rings)) return false;
  return a.points === b.points || missBy({ k: 1, tx: 0, ty: 0 }, ptsOf(a, size).pts, ptsOf(b, size).pts) < 0.02;
}

/** 획들이 통째로 옮겨지거나 같은 비율로 커졌을 뿐인가 */
function movedWhole(was: Stroke[], now: Stroke[], size0: PageSize, size1: PageSize): boolean {
  if (was.length !== now.length) return false;
  const pairs = pairsOf(was, size0, now, size1);
  if (pairs.length !== was.length) return false;
  const fit = fitPairs(pairs);
  if (!fit?.all) return false;
  const byName = new Map(was.map((s) => [s.twin!.n, s]));
  return now.every((s) => sameLook(byName.get(s.twin!.n)!, s, fit.sim.k));
}

// ── 고친 것 옮겨 적기 ───────────────────────────────────

export interface TwinSide {
  pages: readonly { id: string }[];
  ink: InkBook;
  /** 쪽의 크기 (가로 1000) */
  size: (pageId: string) => PageSize;
}

/** 이보다 멀리(가로 1000 기준) 옮긴 획은 그 자리에서만 보통 필기가 된다 */
const LEAVE = 60;

interface Edit {
  removed: Set<string>;
  changed: Map<string, Stroke>;
  added: Stroke[];
}

const common = <T,>(list: T[]): T | undefined => {
  const n = new Map<T, number>();
  let top: T | undefined;
  for (const v of list) {
    n.set(v, (n.get(v) ?? 0) + 1);
    if (top === undefined || n.get(v)! > n.get(top)!) top = v;
  }
  return top;
};
const withField = <K extends "layer" | "fold">(s: Stroke, key: K, value: Stroke[K] | undefined): Stroke => {
  if (s[key] === value) return s;
  const next = { ...s, [key]: value };
  if (value === undefined) delete next[key];
  return next;
};

/** 두 짝 이름이 겹치면(지우개로 나뉜 조각) 새 이름으로. 원래 획(같은 id)이 이름을 지킨다 */
function rename(list: Stroke[], was: Stroke[]): Map<string, Stroke> {
  const owner = new Map(was.map((s) => [s.twin!.n, s.id]));
  const byName = new Map<string, Stroke[]>();
  for (const s of list) (byName.get(s.twin!.n) ?? byName.set(s.twin!.n, []).get(s.twin!.n)!).push(s);
  const out = new Map<string, Stroke>();
  for (const [n, same] of byName) {
    if (same.length < 2) continue;
    const keep = same.find((s) => s.id === owner.get(n)) ?? same[0];
    for (const s of same) if (s !== keep) out.set(s.id, { ...s, twin: { ...s.twin!, n: newId("n") } });
  }
  return out;
}

/** 이 쪽의 기록 전부에 나오는 그 묶음의 자리들 */
function placesInHistory(h: InkHistory | undefined, g: string): string[] {
  const out = new Set<string>();
  if (h) for (const list of [h.present, ...h.past, ...h.future]) for (const p of twinPlaces(list).values()) if (p.g === g) out.add(p.at);
  return [...out];
}

const mapPresent = (book: InkBook, pageId: string, f: (s: Stroke) => Stroke): InkBook => {
  const h = book[pageId];
  return { ...book, [pageId]: { ...h, present: h.present.map(f) } };
};
const sameList = (a: Stroke[], b: Stroke[]) => a === b || (a.length === b.length && a.every((s, i) => s === b[i]));

/**
 * 필기가 바뀐 쪽의 분신을 다른 자리에 옮겨 적는다. 바꿀 것이 없으면 next.ink 그대로.
 * 다른 자리의 실행 취소 기록 안에 있는 분신도 함께 바꾼다 (거기서 되돌려도 옛 모양이 살아나지 않게)
 */
export function settleTwins(prev: TwinSide, next: TwinSide): { ink: InkBook; pages: string[] } {
  let book = next.ink;
  const touched = new Set<string>();
  // 쪽 복제·붙여넣기·가위로 복사: 같은 자리 표시가 다른 쪽에 그대로 있는데 새로 나타난 것은 보통 필기로.
  // 가위로 잘라 옮긴 것(원래 자리에서 빠진 것)은 아래에서 다룬다
  for (const { id } of next.pages) {
    const now = book[id]?.present;
    const was = prev.ink[id]?.present;
    if (now === was) continue;
    for (const at of twinPlaces(now).keys()) {
      if (twinPlaces(was).has(at)) continue;
      const origin = next.pages.find((p) => p.id !== id && twinPlaces(book[p.id]?.present).has(at));
      if (!origin || twinPlaces(book[origin.id].present).get(at)!.strokes.length < (twinPlaces(prev.ink[origin.id]?.present).get(at)?.strokes.length ?? 0)) continue;
      book = mapPresent(book, id, (s) => (s.twin?.at === at ? untwin(s) : s));
    }
  }
  const changedPages = next.pages.filter(({ id }) => prev.ink[id] && next.ink[id] && prev.ink[id].present !== next.ink[id].present && twinPlaces(prev.ink[id].present).size > 0);
  for (const { id } of changedPages) {
    for (const [at, before] of twinPlaces(prev.ink[id].present)) {
      const was = before.strokes;
      let now = twinPlaces(book[id].present).get(at)?.strokes;
      // 자리가 통째로 없어진 것은 그 자리만
      if (!now || sameList(was, now)) continue;
      // 되돌려서 지금은 없어도 다시 실행하면 나올 자리까지 (기록 안의 자리)
      const others = next.pages.flatMap((p) => placesInHistory(book[p.id], before.g).flatMap((x): TwinSpot[] => (p.id === id && x === at ? [] : [{ pageId: p.id, at: x }])));
      if (!others.length) continue;
      const names = rename(now, was);
      if (names.size) {
        book = mapPresent(book, id, (s) => names.get(s.id) ?? s);
        now = twinPlaces(book[id].present).get(at)!.strokes;
      }
      const has = new Set(now.map((s) => s.twin!.n));
      const lost = was.filter((s) => !has.has(s.twin!.n));
      // 가위로 자른 쪽: 없어진 획이 같은 자리 표시로 새 쪽에 가 있으면 양쪽 다 보통 필기로
      const torn = lost.length ? next.pages.find((p) => p.id !== id && twinPlaces(book[p.id]?.present).has(at) && !twinPlaces(prev.ink[p.id]?.present).has(at)) : undefined;
      if (torn) {
        for (const pid of [id, torn.id]) book = mapPresent(book, pid, (s) => (s.twin?.at === at ? untwin(s) : s));
        continue;
      }
      const [size0, size1] = [prev.size(id), next.size(id)];
      if (movedWhole(was, now, size0, size1)) continue;

      const byName = new Map(was.map((s) => [s.twin!.n, s]));
      const edit: Edit = { removed: new Set(lost.map((s) => s.twin!.n)), changed: new Map(), added: [] };
      for (const s of now) {
        const old = byName.get(s.twin!.n);
        if (!old) edit.added.push(s);
        else if (!sameInk(old, s, size1)) edit.changed.set(s.twin!.n, s);
      }
      // 멀리 옮긴 획은 여기서만 빠지고 다른 자리에는 그대로 남는다
      const home = boundsOf(was, size0)!;
      const gone = new Set<string>();
      if (edit.changed.size < now.length)
        for (const [n, s] of edit.changed) {
          const b = boundsOf([s], size1)!;
          const [cx, cy] = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
          if (cx < home.x0 - LEAVE || cx > home.x1 + LEAVE || cy < home.y0 - LEAVE || cy > home.y1 + LEAVE) gone.add(n);
        }
      if (gone.size) {
        for (const n of gone) edit.changed.delete(n);
        book = mapPresent(book, id, (s) => (s.twin?.at === at && gone.has(s.twin.n) ? untwin(s) : s));
      }
      if (!edit.removed.size && !edit.changed.size && !edit.added.length) continue;

      const mainLayer = common(was.map((s) => s.layer));
      const write = scribe({ was, size0, size1, edit, mainLayer });
      for (const pageId of new Set(others.map((o) => o.pageId))) {
        const ats = others.filter((o) => o.pageId === pageId).map((o) => o.at);
        const size = next.size(pageId);
        const h = rewrite(book[pageId], (list) => ats.reduce((l, a) => write(l, a, size), list));
        if (h === book[pageId]) continue;
        book = { ...book, [pageId]: h };
        touched.add(pageId);
      }
    }
  }
  return { ink: book, pages: [...touched] };
}

/** 기록 전부(지난 것·지금·앞의 것)를 고치고, 그래서 똑같아진 단계는 뺀다 */
function rewrite(h: InkHistory, f: (list: Stroke[]) => Stroke[]): InkHistory {
  const present = f(h.present);
  const past = h.past.map(f);
  const future = h.future.map(f);
  if (present === h.present && past.every((l, i) => l === h.past[i]) && future.every((l, i) => l === h.future[i])) return h;
  const line = [...past, present];
  return {
    past: past.filter((l, i) => !sameList(l, line[i + 1])),
    present,
    future: future.filter((l, i) => !sameList(l, i ? future[i - 1] : present)),
  };
}

/** 고친 것(edit)을 어떤 목록의 어떤 자리에 적는 함수. 같은 획은 기록마다 같은 것으로 적는다 */
function scribe({ was, size0, size1, edit, mainLayer }: { was: Stroke[]; size0: PageSize; size1: PageSize; edit: Edit; mainLayer: number | undefined }) {
  const made = new Map<string, Stroke>();
  const ids = new Map<string, string>();
  return (list: Stroke[], at: string, size: PageSize): Stroke[] => {
    const place = twinPlaces(list).get(at);
    if (!place) return list;
    const { k, tx, ty } = fitPlaces(was, size0, place.strokes, size);
    const m: Affine = [k, 0, 0, k, tx, ty];
    const layer = common(place.strokes.map((s) => s.layer));
    const fold = common(place.strokes.map((s) => s.fold));
    const write = (s: Stroke, old?: Stroke): Stroke => {
      const n = s.twin!.n;
      const id = old?.id ?? ids.get(`${at} ${n}`) ?? newId("s");
      ids.set(`${at} ${n}`, id);
      const wantLayer = old ? old.layer : s.layer === mainLayer ? layer : s.layer;
      const wantFold = old ? old.fold : fold;
      const key = `${at} ${n} ${id} ${k.toFixed(5)} ${tx.toFixed(3)} ${ty.toFixed(3)} ${wantLayer} ${wantFold}`;
      let out = made.get(key);
      if (!out) {
        const [moved] = transformStrokes([s], m, size1, size);
        const twin: TwinMark = { g: s.twin!.g, at, n };
        made.set(key, (out = withField(withField({ ...moved, id, twin }, "layer", wantLayer), "fold", wantFold)));
      }
      return out;
    };
    const out: Stroke[] = [];
    let end = 0;
    let known = 0;
    for (const s of list) {
      if (s.twin?.at !== at) {
        out.push(s);
        continue;
      }
      const n = s.twin.n;
      if (edit.added.some((a) => a.twin!.n === n)) known++;
      if (!edit.removed.has(n)) {
        const to = edit.changed.get(n);
        out.push(to ? write(to, s) : s);
      }
      end = out.length;
    }
    if (known < edit.added.length) {
      const have = new Set(place.strokes.map((s) => s.twin!.n));
      out.splice(end, 0, ...edit.added.filter((s) => !have.has(s.twin!.n)).map((s) => write(s)));
    }
    return sameList(out, list) ? list : out;
  };
}

// ── 새 획 넣기 · 두기 · 풀기 ─────────────────────────────

/** 새 획이 분신에 드는 둘레 (가로 1000 기준). 옆으로 이어 쓰기 쉽게 옆이 넓다 */
export const TWIN_PAD = { x: 34, y: 14 };
const JOIN_SHARE = 0.5;
/** 옆으로 이어 쓴 획: 줄 높이 안에서 시작해 이만큼(가로 1000 기준)을 넘지 않는 것. 더 긴 것은 다른 곳으로 가는 연결선이다 */
const SIDE_MAX = 70;

export interface TwinArea {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** 분신의 둘레 (쪽 0~1) */
export function twinArea(strokes: Stroke[], size: PageSize, pad = TWIN_PAD): TwinArea | null {
  const b = boundsOf(strokes, size);
  return b && { x0: (b.x0 - pad.x) / size.width, y0: (b.y0 - pad.y) / size.height, x1: (b.x1 + pad.x) / size.width, y1: (b.y1 + pad.y) / size.height };
}

/**
 * 쓰기 전(prev)과 견주어 새로 쓴 획이 살아 있는 분신 둘레 안이면 그 분신에.
 * 고치면서 표시를 잃은 획(도형으로 바뀐 것)은 되붙인다. 바뀔 것이 없으면 next 그대로
 */
export function joinTwins(prev: Stroke[], next: Stroke[], size: PageSize, live: { has: (g: string) => boolean }): Stroke[] {
  const places = twinPlaces(prev);
  if (!places.size) return next;
  const had = new Map(prev.map((s) => [s.id, s]));
  const areas = [...places.values()].flatMap((p) => (live.has(p.g) ? [{ p, a: twinArea(p.strokes, size)! }] : []));
  let changed = false;
  const out = next.map((s) => {
    if (s.twin) return s;
    const old = had.get(s.id);
    if (old) {
      if (!old.twin) return s;
      changed = true;
      return { ...s, twin: old.twin };
    }
    let best: TwinPlace | null = null;
    let most = JOIN_SHARE;
    const xs = s.points.map((p) => p[0]);
    const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
    for (const { p, a } of areas) {
      const inLine = s.points.filter(([, y]) => y >= a.y0 && y <= a.y1).length / s.points.length;
      const beside = inLine >= 0.6 && x0 <= a.x1 && x1 >= a.x0 && (x1 - x0) * size.width <= SIDE_MAX;
      const share = beside ? inLine : s.points.filter(([x, y]) => x >= a.x0 && x <= a.x1 && y >= a.y0 && y <= a.y1).length / s.points.length;
      if (share >= most && (!best || share > most)) [best, most] = [p, share];
    }
    if (!best) return s;
    changed = true;
    return { ...s, twin: { g: best.g, at: best.at, n: s.id } };
  });
  return changed ? out : next;
}

/** 획의 표시를 기록 전부에서 바꾼다 (실행 취소 단계를 만들지 않게). mark는 바꿀 것이 없으면 받은 획을 그대로 돌려준다 */
export function remark(h: InkHistory, mark: (s: Stroke) => Stroke): InkHistory {
  const made = new Map<Stroke, Stroke>();
  const f = (list: Stroke[]) => {
    let changed = false;
    const out = list.map((s) => {
      let to = made.get(s);
      if (!to) made.set(s, (to = mark(s)));
      if (to !== s) changed = true;
      return to;
    });
    return changed ? out : list;
  };
  return { past: h.past.map(f), present: f(h.present), future: h.future.map(f) };
}

export interface MarkPlan {
  g: string;
  at: string;
  /** 표시를 새로 붙일 획 id → 표시 */
  marks: Map<string, TwinMark>;
}

/** 고른 획을 분신으로: 이미 분신인 획이 섞여 있으면 그 분신에 나머지를 넣고, 아니면 새 묶음 */
export function markPlan(all: Stroke[], ids: ReadonlySet<string>, live: { has: (g: string) => boolean }): MarkPlan | null {
  const picked = all.filter((s) => ids.has(s.id));
  if (!picked.length) return null;
  const known = common(picked.flatMap((s) => (s.twin && live.has(s.twin.g) ? [s.twin.at] : [])));
  const mark = known !== undefined ? picked.find((s) => s.twin?.at === known)!.twin! : { g: newId("tw"), at: newId("at") };
  const marks = new Map<string, TwinMark>();
  for (const s of picked) if (s.twin?.at !== mark.at) marks.set(s.id, { g: mark.g, at: mark.at, n: s.id });
  return { g: mark.g, at: mark.at, marks };
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * 다른 쪽에 둘 자리 (가로 1000 좌표의 변환): 되도록 같은 자리에 같은 크기로, 넘치면 줄이거나 안으로 밀고,
 * 이미 있는 것과 겹치면 빈 곳으로 (spot: 빈 자리 찾기)
 */
export function twinTransform(
  strokes: Stroke[],
  from: PageSize,
  to: PageSize,
  taken: readonly Box[],
  spot: (w: number, h: number, area: Box, taken: readonly Box[]) => { x: number; y: number },
  scale = 1,
): Affine {
  const b = boundsOf(strokes, from)!;
  const edge = 14;
  const [bw, bh] = [Math.max(1, b.x1 - b.x0), Math.max(1, b.y1 - b.y0)];
  const k = Math.min(scale, (to.width - edge * 2) / bw, (to.height - edge * 2) / bh);
  const [w, h] = [bw * k, bh * k];
  const inside = (v: number, len: number, max: number) => Math.min(max - edge - len, Math.max(edge, v));
  let x = inside(b.x0 * k, w, to.width);
  let y = inside(b.y0 * k, h, to.height);
  const gap = 8;
  if (taken.some((t) => t.x1 > x - gap && t.x0 < x + w + gap && t.y1 > y - gap && t.y0 < y + h + gap)) ({ x, y } = spot(w, h, { x0: edge, y0: edge, x1: to.width - edge, y1: to.height - edge }, taken));
  return [k, 0, 0, k, x - b.x0 * k, y - b.y0 * k];
}

/** 새 자리의 획들. 레이어는 그대로, 접힌 묶음은 잇지 않는다 */
export function twinCopy(strokes: Stroke[], m: Affine, from: PageSize, to: PageSize): Stroke[] {
  const at = newId("at");
  return transformStrokes(strokes, m, from, to).map((s) => withField({ ...s, id: newId("s"), twin: { ...s.twin!, at } }, "fold", undefined));
}

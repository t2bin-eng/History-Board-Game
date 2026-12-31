import type { Frame } from "../doc/pageCut";
import type { Stroke } from "./types";

// 필기 과정 기록과 시간 막대 (v1.3 필기 타임머신, SPEC 5장 "필기 과정 기록"): 순수 계산만 (저장은 store/inkLogStore).
// 살아 있는 획은 id만 적고 없어진 획만 통째로 적어, 그때의 모습은 지금 필기에서 거꾸로 되짚어 만든다.

export interface InkEvent {
  /** 바뀐 시각 (에포크 ms) */
  t: number;
  /** 새로 생긴 획 id */
  a?: string[];
  /** 없어진 획: [바뀌기 전 목록에서의 순서, 획] */
  d?: [number, Stroke][];
  /** 이 일로 페이지 틀이 바뀌었으면 바뀌기 전 틀 [x, y, w, h] */
  f?: [number, number, number, number];
}

const sameFrame = (a: Frame, b: Frame) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.w - b.w) + Math.abs(a.h - b.h) < 1e-7;

/** 앞뒤 획 목록을 견줘 적을 일 하나 (달라진 것이 없으면 null) */
export function diffInk(prev: Stroke[], next: Stroke[], t: number, before?: Frame, after?: Frame): InkEvent | null {
  const moved = !!before && !!after && !sameFrame(before, after);
  const was = new Map(prev.map((s) => [s.id, s]));
  const now = new Map(next.map((s) => [s.id, s]));
  // 틀이 바뀌면 모든 획의 좌표가 새로 적힌다: 같은 id면 그대로인 것으로
  const kept = (a: Stroke | undefined, b: Stroke | undefined) => !!a && !!b && (moved || a === b);
  const a = next.filter((s) => !kept(was.get(s.id), s)).map((s) => s.id);
  const d: [number, Stroke][] = [];
  prev.forEach((s, i) => {
    if (!kept(s, now.get(s.id))) d.push([i, s]);
  });
  if (!a.length && !d.length && !moved) return null;
  return { t, ...(a.length ? { a } : {}), ...(d.length ? { d } : {}), ...(moved ? { f: [before!.x, before!.y, before!.w, before!.h] } : {}) };
}

/** 획 하나의 한 모습: born번째 일로 생겨 gone번째 일로 없어졌다 */
export interface InkVersion {
  s: Stroke;
  /** -1이면 기록보다 먼저 있던 것 */
  born: number;
  /** 지금도 있으면 Infinity */
  gone: number;
  /** 고쳐서 바뀐 것 (지운 것이 아니라 같은 획의 다음 모습이 있음) */
  changed?: boolean;
}

export interface InkHistoryView {
  /** 그리는 순서대로 */
  versions: InkVersion[];
  /** 일마다: 시각 · 쓴 획 수 · 지운 획 수 */
  steps: { t: number; add: number; del: number }[];
}

/**
 * 기록 + 지금 필기 → 모든 모습. remap은 옛 틀에서 적힌 획을 지금 틀의 자리로 옮긴다.
 * 기록과 지금 필기가 어긋나 있어도(다른 기기에서 고친 것을 받은 때 등) 되는 데까지 맞춘다
 */
export function buildHistory(log: InkEvent[], present: Stroke[], frame: Frame, remap: (list: Stroke[], from: Frame) => Stroke[]): InkHistoryView {
  const events = withRecorded(log, present);
  const versions: InkVersion[] = present.map((s) => ({ s, born: -1, gone: Infinity }));
  /** 되짚는 중인 때에 살아 있는 것 (versions의 순서를 따른다) */
  let alive = versions.slice();
  let at = frame;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.f) at = { x: e.f[0], y: e.f[1], w: e.f[2], h: e.f[3] };
    if (e.a) {
      const ids = new Set(e.a);
      alive = alive.filter((v) => {
        if (!ids.has(v.s.id)) return true;
        v.born = i;
        return false;
      });
    }
    if (e.d) {
      const again = new Set(e.a);
      const list = sameFrame(at, frame) ? e.d.map(([, s]) => s) : remap(e.d.map(([, s]) => s), at);
      const have = new Set(alive.map((v) => v.s.id));
      e.d.forEach(([order], k) => {
        const s = list[k];
        if (!s || have.has(s.id)) return;
        const v: InkVersion = { s, born: -1, gone: i, ...(again.has(s.id) ? { changed: true } : {}) };
        const next = alive[order];
        alive.splice(Math.min(order, alive.length), 0, v);
        versions.splice(next ? versions.indexOf(next) : versions.length, 0, v);
      });
    }
  }
  return { versions, steps: events.map((e) => ({ t: e.t, add: e.a?.length ?? 0, del: e.d?.length ?? 0 })) };
}

/** 기록에는 없지만 녹음 중에 써서 시각(t)이 있는 획을 그 시각의 일로 */
function withRecorded(log: InkEvent[], present: Stroke[]): InkEvent[] {
  const born = new Set(log.flatMap((e) => e.a ?? []));
  const extra = new Map<string, number>();
  for (const s of [...present, ...log.flatMap((e) => (e.d ?? []).map(([, s]) => s))]) if (typeof s.t === "number" && !born.has(s.id)) extra.set(s.id, s.t);
  // 기록이 시작된 뒤의 시각이면 앞뒤가 어긋나므로 넣지 않는다
  const first = log[0]?.t ?? Infinity;
  const early = [...extra].filter(([, t]) => t < first).map(([id, t]): InkEvent => ({ t, a: [id] }));
  return early.length ? [...early.sort((a, b) => a.t - b.t), ...log] : log;
}

/** 기록 사이에 아무것도 바뀌지 않는 때를 끼운다 (녹음의 시작·끝: 쓰기 전·다 쓴 뒤의 말도 들리게) */
export function withMarks(log: InkEvent[], marks: number[]): InkEvent[] {
  return marks.length ? [...log, ...marks.map((t): InkEvent => ({ t }))].sort((a, b) => a.t - b.t) : log;
}

/** k번째 일까지 지난 때의 필기 (-1 = 처음) */
export function strokesAt(h: InkHistoryView, k: number): Stroke[] {
  return h.versions.filter((v) => v.born <= k && v.gone > k).map((v) => v.s);
}

/** k번째 일까지 지운 획 (고쳐서 바뀐 것·그때 살아 있는 id는 빼고, 같은 획은 마지막 모습 하나) */
export function erasedAt(h: InkHistoryView, k: number): Stroke[] {
  const live = new Set(strokesAt(h, k).map((s) => s.id));
  const last = new Map<string, InkVersion>();
  for (const v of h.versions) {
    if (v.changed || v.gone > k || live.has(v.s.id)) continue;
    const prev = last.get(v.s.id);
    if (!prev || prev.gone < v.gone) last.set(v.s.id, v);
  }
  return h.versions.filter((v) => last.get(v.s.id) === v).map((v) => v.s);
}

// ── 재생 축: 일들의 시각을 재생 시간(ms)으로 (쉬는 시간을 줄인다) ──

export interface Axis {
  /** 일마다 재생 시간 */
  pos: number[];
  /** 전체 길이 */
  length: number;
  t: number[];
}

/** 처음 일 앞의 여유 */
export const LEAD = 600;
/** 공백 건너뛰기: 이보다 긴 쉬는 시간은 이만큼으로 */
export const SKIP_GAP = 1200;
/** 건너뛰지 않아도 이만큼까지만 (녹음한 동안은 그대로) */
export const MAX_GAP = 60_000;

/** keep(a, b)가 참인 사이는 쉬는 시간을 줄이지 않는다 (녹음을 함께 들을 때) */
export function makeAxis(times: number[], skip: boolean, keep?: (a: number, b: number) => boolean): Axis {
  const pos: number[] = [];
  let at = LEAD;
  times.forEach((t, i) => {
    if (i) {
      const gap = Math.max(0, t - times[i - 1]);
      at += keep?.(times[i - 1], t) ? gap : Math.min(gap, skip ? SKIP_GAP : MAX_GAP);
    }
    pos.push(at);
  });
  return { pos, length: at, t: times };
}

/** 재생 시간 p까지 지난 마지막 일 (-1 = 아직 없음) */
export function stepAt(ax: Axis, p: number): number {
  let lo = 0;
  let hi = ax.pos.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ax.pos[mid] <= p + 1e-6) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** 재생 시간 → 실제 시각. 줄인 쉬는 시간은 다음 일에 붙여 센다 (쉬고 나서 쓰기 시작하는 대목부터 보이게) */
export function realAt(ax: Axis, p: number): number {
  if (!ax.t.length) return 0;
  const k = stepAt(ax, p);
  if (k >= ax.t.length - 1) return ax.t[ax.t.length - 1];
  const next = ax.t[k + 1] - (ax.pos[k + 1] - p);
  return k < 0 ? next : Math.max(ax.t[k], next);
}

/** 실제 시각 → 재생 시간 */
export function posAt(ax: Axis, t: number): number {
  const n = ax.t.length;
  if (!n || t <= ax.t[0]) return Math.max(0, n ? LEAD - (ax.t[0] - t) : 0);
  if (t >= ax.t[n - 1]) return ax.length;
  let k = 0;
  while (k < n - 1 && ax.t[k + 1] <= t) k++;
  return Math.max(ax.pos[k], ax.pos[k + 1] - (ax.t[k + 1] - t));
}

/** 획 하나를 긋는 데 걸린 것으로 볼 시간 (ms): 길이(페이지 가로 = 1)와 앞 일과의 사이에서 어림한다 */
export function drawTime(s: Stroke, aspect: number, room: number): number {
  let len = 0;
  for (let i = 1; i < s.points.length; i++) len += Math.hypot(s.points[i][0] - s.points[i - 1][0], (s.points[i][1] - s.points[i - 1][1]) / aspect);
  return Math.max(0, Math.min(room * 0.9, Math.max(140, len * 1600)));
}

/** 획의 앞부분만 (긋는 중인 모습). 도형·깎인 획은 다 그은 뒤에 한 번에 나오게 null */
export function partOf(s: Stroke, f: number): Stroke | null {
  if (s.shape || s.rings || s.points.length < 3) return null;
  const n = Math.ceil(s.points.length * f);
  return n < 2 ? null : { ...s, points: s.points.slice(0, n) };
}

/** 막대에 적을 시각: 오늘이면 "오후 2:31", 아니면 "12월 3일 오후 2:31" */
export function whenLabel(t: number, now = Date.now()): string {
  const d = new Date(t);
  const n = new Date(now);
  const time = `${d.getHours() < 12 ? "오전" : "오후"} ${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (d.toDateString() === n.toDateString()) return time;
  return `${d.getFullYear() === n.getFullYear() ? "" : `${d.getFullYear()}년 `}${d.getMonth() + 1}월 ${d.getDate()}일 ${time}`;
}

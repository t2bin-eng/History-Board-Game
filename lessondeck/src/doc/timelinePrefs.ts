import type { Area } from "./stickerFn";
import type { Region } from "./timelineRef";

// 연표에서 손댄 것 (v1.13, SPEC 5장 "살아 있는 연표"): 문서에 적는 것은 이것뿐이다. 찾는 일은 doc/timeline.
// 저장소가 늘 읽는 파일이라 참고 자료(timelineRef)를 끌어오지 않는다

const REGION_IDS: readonly Region[] = ["kr", "cn", "jp", "as", "eu", "am", "af"];

/** 때. 기원전은 음수 */
export interface When {
  y: number;
  y2?: number;
  m?: number;
  d?: number;
}

/** 직접 넣은 사건 */
export interface OwnEvent extends When {
  id: string;
  t: string;
  r?: Region[];
  p?: string;
  page?: string;
  area?: Area;
}
/** 찾은 사건을 고친 것 (y2·m·d는 0, p는 ""이면 없앰) */
export type EventFix = Partial<When> & { t?: string; r?: Region[]; p?: string };
export interface TimelinePrefs {
  own?: OwnEvent[];
  fix?: Record<string, EventFix>;
  out?: string[];
  /** 원인 → 결과 */
  links?: [string, string][];
}

export const TITLE_MAX = 40;
const YEAR_MIN = -5000;
const YEAR_MAX = 2100;
export const okYear = (y: unknown): y is number => typeof y === "number" && Number.isInteger(y) && y !== 0 && y >= YEAR_MIN && y <= YEAR_MAX;
export const cleanTitle = (s: string) => s.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, TITLE_MAX).trim();

// ── 손댄 것 고치기 ──

const some = <T,>(list: T[] | undefined) => (list?.length ? list : undefined);
/** 빈 것은 적지 않는다 */
export function tidyPrefs(p: TimelinePrefs): TimelinePrefs | undefined {
  const fix = p.fix && Object.keys(p.fix).length ? p.fix : undefined;
  const next: TimelinePrefs = { ...(some(p.own) ? { own: p.own } : {}), ...(fix ? { fix } : {}), ...(some(p.out) ? { out: p.out } : {}), ...(some(p.links) ? { links: p.links } : {}) };
  return Object.keys(next).length ? next : undefined;
}
export const ownKey = (id: string) => `own:${id}`;
export const withOut = (p: TimelinePrefs, key: string, out: boolean): TimelinePrefs => ({ ...p, out: out ? [...new Set([...(p.out ?? []), key])] : p.out?.filter((k) => k !== key) });
export const withFix = (p: TimelinePrefs, key: string, fix: EventFix): TimelinePrefs => ({ ...p, fix: { ...p.fix, [key]: { ...p.fix?.[key], ...fix } } });
export const withOwn = (p: TimelinePrefs, e: OwnEvent): TimelinePrefs => ({ ...p, own: p.own?.some((o) => o.id === e.id) ? p.own.map((o) => (o.id === e.id ? e : o)) : [...(p.own ?? []), e] });
/** 직접 넣은 것 지우기 (이어 둔 것도) */
export const dropOwn = (p: TimelinePrefs, id: string): TimelinePrefs => ({ ...p, own: p.own?.filter((o) => o.id !== id), links: p.links?.filter((l) => !l.includes(ownKey(id))) });
export function withLink(p: TimelinePrefs, from: string, to: string, on: boolean): TimelinePrefs {
  // 거꾸로 이은 것이 있으면 바꾼다
  const rest = (p.links ?? []).filter(([a, b]) => !(a === from && b === to) && !(on && a === to && b === from));
  return { ...p, links: on ? [...rest, [from, to]] : rest };
}

/** 저장된 값 읽기: 틀린 것은 버린다 */
export function readTimeline(raw: unknown): TimelinePrefs | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const v = raw as { own?: unknown; fix?: unknown; out?: unknown; links?: unknown };
  const num = (x: unknown, ok: (n: number) => boolean) => (typeof x === "number" && Number.isInteger(x) && ok(x) ? x : undefined);
  const regions = (x: unknown) => (Array.isArray(x) ? REGION_IDS.filter((r) => x.includes(r)).sort((a, b) => x.indexOf(a) - x.indexOf(b)).slice(0, 3) : undefined);
  const own = (Array.isArray(v.own) ? v.own : []).flatMap((o): OwnEvent[] => {
    if (!o || typeof o.id !== "string" || !okYear(o.y) || typeof o.t !== "string" || !cleanTitle(o.t)) return [];
    const y2 = num(o.y2, (n) => okYear(n) && n > o.y);
    const m = num(o.m, (n) => n >= 1 && n <= 12);
    const d = m ? num(o.d, (n) => n >= 1 && n <= 31) : undefined;
    const r = regions(o.r);
    const a = o.area as Partial<Area> | undefined;
    const area = a && [a.x, a.y, a.w, a.h].every((n) => typeof n === "number" && Number.isFinite(n)) && a.w! > 0 && a.h! > 0 ? { x: a.x!, y: a.y!, w: a.w!, h: a.h! } : undefined;
    return [{ id: o.id, y: o.y, ...(y2 ? { y2 } : {}), ...(m ? { m } : {}), ...(d ? { d } : {}), t: cleanTitle(o.t), ...(r?.length ? { r } : {}), ...(typeof o.p === "string" && o.p ? { p: o.p } : {}), ...(typeof o.page === "string" ? { page: o.page } : {}), ...(area && typeof o.page === "string" ? { area } : {}) }];
  });
  const fix: Record<string, EventFix> = {};
  for (const [k, f] of Object.entries((v.fix && typeof v.fix === "object" ? v.fix : {}) as Record<string, Record<string, unknown>>)) {
    if (!f || typeof f !== "object") continue;
    const y = okYear(f.y) ? f.y : undefined;
    const y2 = num(f.y2, (n) => n === 0 || okYear(n));
    const m = num(f.m, (n) => n >= 0 && n <= 12);
    const d = num(f.d, (n) => n >= 0 && n <= 31);
    const t = typeof f.t === "string" ? cleanTitle(f.t) : "";
    const r = regions(f.r);
    const one: EventFix = { ...(y !== undefined ? { y } : {}), ...(y2 !== undefined ? { y2 } : {}), ...(m !== undefined ? { m } : {}), ...(d !== undefined ? { d } : {}), ...(t ? { t } : {}), ...(r ? { r } : {}), ...(typeof f.p === "string" ? { p: f.p } : {}) };
    if (Object.keys(one).length) fix[k] = one;
  }
  const out = (Array.isArray(v.out) ? v.out : []).filter((k): k is string => typeof k === "string");
  const links = (Array.isArray(v.links) ? v.links : []).filter((l): l is [string, string] => Array.isArray(l) && l.length === 2 && l.every((k) => typeof k === "string") && l[0] !== l[1]);
  return tidyPrefs({ own, fix, out, links });
}

/** 저장된 문서에서 연표에 손댄 것만 (틀린 값은 버리고, 없으면 빈 것) */
export function timelineOf(m: { timeline?: unknown }): { timeline?: TimelinePrefs } {
  const timeline = readTimeline(m.timeline);
  return timeline ? { timeline } : {};
}

/** 다른 문서로 옮길 때 (합치기·복제): 직접 넣은 것의 id를 새로, 쪽 id는 바뀐 대로 */
export function moveTimeline(p: TimelinePrefs | undefined, pageOf: (id: string) => string | undefined, newId: () => string): TimelinePrefs | undefined {
  if (!p) return undefined;
  const keys = new Map<string, string>();
  const own = p.own?.map((o) => {
    const id = newId();
    keys.set(ownKey(o.id), ownKey(id));
    const page = o.page && pageOf(o.page);
    const { page: _p, area, ...rest } = o;
    return { ...rest, id, ...(page ? { page, ...(area ? { area } : {}) } : {}) };
  });
  return tidyPrefs({ ...p, own, links: p.links?.map(([a, b]) => [keys.get(a) ?? a, keys.get(b) ?? b]) });
}
export function joinTimeline(a: TimelinePrefs | undefined, b: TimelinePrefs | undefined): TimelinePrefs | undefined {
  if (!a || !b) return a ?? b;
  return tidyPrefs({ own: [...(a.own ?? []), ...(b.own ?? [])], fix: { ...b.fix, ...a.fix }, out: [...new Set([...(a.out ?? []), ...(b.out ?? [])])], links: [...(a.links ?? []), ...(b.links ?? [])] });
}

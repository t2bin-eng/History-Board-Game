import type { EventLink, Library } from "../store/folders";
import { eventKey } from "../store/folders";

// 홈 캘린더 위젯 (v0.81, SPEC 6장 "캘린더"): 날짜·일정 계산만. 일정은 저장하지 않고 볼 때마다 기기 캘린더에서 읽는다 (calendarSource)

/** 기기의 캘린더 하나 (안드로이드 CalendarContract.Calendars) */
export interface DeviceCalendar {
  id: string;
  name: string;
  account: string;
  /** 구글 계정 캘린더 */
  google: boolean;
  /** "#rrggbb" */
  color: string;
  /** 구글 캘린더 앱에서 보이게 해 둔 것 */
  visible: boolean;
}

/** 기기가 주는 일정 (되풀이는 이미 풀려 있음, CalendarContract.Instances) */
export interface RawEvent {
  id: string;
  calendar: string;
  title?: string;
  place?: string;
  note?: string;
  begin: number;
  end: number;
  allDay?: boolean;
  color?: string;
}

export interface CalEvent {
  /** 되풀이까지 가르는 키 */
  key: string;
  id: string;
  calendar: string;
  title: string;
  place: string;
  note: string;
  color: string;
  /** 이 기기 시각 (ms). 종일이면 그날 0시부터 */
  start: number;
  /** 끝 (들어가지 않음) */
  end: number;
  allDay: boolean;
}

export const DAY_NAMES = ["일", "월", "화", "수", "목", "금", "토"];
export const NO_TITLE = "(제목 없음)";
const DAY = 86_400_000;
const DEFAULT_COLOR = "#4285f4";

/** 그날 0시. n일 뒤 (서머타임이 있는 곳에서도 날짜로 셈) */
export function dayStart(t: number | Date, n = 0): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
}

/** 그 주의 일요일 0시 */
export const weekStart = (t: number | Date) => dayStart(t, -new Date(t).getDay());
export const daysFrom = (start: number, n: number) => Array.from({ length: n }, (_, i) => dayStart(start, i));

/** 달력 칸: 그 달이 든 주들 (일요일부터, 4~6주) */
export function monthDays(t: number | Date): number[] {
  const d = new Date(t);
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  return daysFrom(weekStart(first), Math.ceil((first.getDay() + last.getDate()) / 7) * 7);
}

/** 구글 캘린더 설명은 HTML일 수 있다 → 글만 */
export function plainNote(raw: string): string {
  return raw
    .replace(/<br\s*\/?>|<\/(p|div|li|ul|ol)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function toEvent(r: RawEvent): CalEvent {
  // 종일 일정은 안드로이드가 UTC 0시로 준다 → 같은 날짜의 이 기기 0시로 (우리나라에서 하루 밀리지 않게)
  const local = (ms: number) => {
    const d = new Date(ms);
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).getTime();
  };
  const allDay = !!r.allDay;
  const start = allDay ? local(r.begin) : r.begin;
  const end = allDay ? Math.max(local(r.end), dayStart(start, 1)) : Math.max(r.end, r.begin);
  return {
    key: `${r.id}@${r.begin}`,
    id: r.id,
    calendar: r.calendar,
    title: r.title?.trim() || NO_TITLE,
    place: r.place?.trim() ?? "",
    note: plainNote(r.note ?? ""),
    color: /^#[0-9a-f]{6}$/i.test(r.color ?? "") ? r.color! : DEFAULT_COLOR,
    start,
    end,
    allDay,
  };
}

const order = (a: CalEvent, b: CalEvent) => Number(b.allDay) - Number(a.allDay) || a.start - b.start || b.end - a.end || a.title.localeCompare(b.title, "ko");

/** 그날에 걸친 일정 (종일 먼저, 이른 순) */
export function eventsOn(events: readonly CalEvent[], day: number): CalEvent[] {
  const next = dayStart(day, 1);
  return events.filter((e) => e.start < next && (e.end > day || (e.start === e.end && e.start >= day))).sort(order);
}

/** 지금 하는 일정 · 오늘 다음 일정 (시각이 있는 것만) */
export function nowAndNext(events: readonly CalEvent[], now: number): { now: CalEvent[]; next: CalEvent | undefined } {
  const today = eventsOn(events, dayStart(now)).filter((e) => !e.allDay);
  return { now: today.filter((e) => e.start <= now && e.end > now), next: today.find((e) => e.start > now) };
}

/** 하루 칸에 나란히 놓기: 겹치는 일정끼리 줄을 나눈다. col/cols로 가로 자리 */
export function placeDay(events: readonly CalEvent[], day: number): { event: CalEvent; from: number; to: number; col: number; cols: number }[] {
  const next = dayStart(day, 1);
  const list = eventsOn(events, day)
    .filter((e) => !e.allDay)
    // 칸에 보이는 시각 (분). 아주 짧은 일정도 30분 높이로
    .map((event) => {
      const from = (Math.max(event.start, day) - day) / 60_000;
      return { event, from, to: Math.max((Math.min(event.end, next) - day) / 60_000, from + 30), col: 0, cols: 1 };
    });
  let group: typeof list = [];
  let until = -1;
  const close = () => {
    const cols = Math.max(1, ...group.map((g) => g.col + 1));
    for (const g of group) g.cols = cols;
    group = [];
  };
  for (const it of list) {
    if (it.from >= until) close();
    const ends: number[] = [];
    for (const g of group) ends[g.col] = Math.max(ends[g.col] ?? 0, g.to);
    let col = 0;
    while ((ends[col] ?? 0) > it.from) col++;
    it.col = col;
    group.push(it);
    until = group.length === 1 ? it.to : Math.max(until, it.to);
  }
  close();
  return list;
}

/** 주 보기에 그릴 시각 범위 (시): 보통 8~18시, 이르거나 늦은 일정이 있으면 넓힌다 */
export function hourRange(events: readonly CalEvent[], days: readonly number[]): [number, number] {
  let lo = 8;
  let hi = 18;
  for (const d of days)
    for (const p of placeDay(events, d)) {
      lo = Math.min(lo, Math.floor(p.from / 60));
      hi = Math.max(hi, Math.ceil(p.to / 60));
    }
  return [Math.max(0, lo), Math.min(24, hi)];
}

// ── 글자 ──

const two = (n: number) => String(n).padStart(2, "0");
export const clock = (t: number) => `${two(new Date(t).getHours())}:${two(new Date(t).getMinutes())}`;
export const dateLabel = (t: number) => `${new Date(t).getMonth() + 1}월 ${new Date(t).getDate()}일 ${DAY_NAMES[new Date(t).getDay()]}요일`;
const shortDate = (t: number) => `${new Date(t).getMonth() + 1}/${new Date(t).getDate()}`;

/** 줄에 보일 시각: "종일" · "09:00–09:50" · 날을 넘기면 날짜도 */
export function timeLabel(e: CalEvent): string {
  if (e.allDay) {
    const last = dayStart(e.end, -1);
    return last > e.start ? `종일 (${shortDate(e.start)}–${shortDate(last)})` : "종일";
  }
  if (e.start === e.end) return clock(e.start);
  return dayStart(e.start) === dayStart(e.end - 1) ? `${clock(e.start)}–${clock(e.end)}` : `${shortDate(e.start)} ${clock(e.start)}–${shortDate(e.end)} ${clock(e.end)}`;
}

// ── 보일 캘린더 · 설정 (기기마다, SPEC 5장 lessondeck.calendar) ──

export interface CalendarPrefs {
  on: boolean;
  /** 직접 고른 캘린더만 */
  picks: Record<string, boolean>;
}

export const CALENDAR_KEY = "lessondeck.calendar";

export function parsePrefs(raw: string | null): CalendarPrefs {
  const out: CalendarPrefs = { on: true, picks: {} };
  try {
    const r = JSON.parse(raw ?? "null") as Partial<CalendarPrefs> | null;
    if (r?.on === false) out.on = false;
    for (const [id, v] of Object.entries(r?.picks ?? {})) if (typeof v === "boolean") out.picks[id] = v;
  } catch {
    // 틀린 값은 기본으로
  }
  return out;
}

/** 보일 캘린더 번호 */
export function shownCalendars(list: readonly DeviceCalendar[], prefs: CalendarPrefs): Set<string> {
  const anyGoogle = list.some((c) => c.google);
  return new Set(list.filter((c) => prefs.picks[c.id] ?? (c.visible && (c.google || !anyGoogle))).map((c) => c.id));
}

// ── 일정 ↔ 문서 (SPEC 5장 events) ──

/** 이 제목의 일정이 여는 문서·폴더: 이은 것, 없으면 0.80까지의 시간표에서 이름이 같은 칸 */
export function targetOf(lib: Library, title: string): EventLink["target"] {
  const key = eventKey(title);
  const link = lib.events?.[key];
  if (link) return link.target;
  for (const slot of Object.values(lib.timetable?.slots ?? {})) if (slot.target && slot.label && eventKey(slot.label) === key) return slot.target;
  return undefined;
}

/** 앞뒤로 넉넉히 읽을 범위 (종일 일정은 UTC라 하루 더) */
export const queryRange = (from: number, to: number): [number, number] => [from - DAY, to + DAY];

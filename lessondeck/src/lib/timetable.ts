import type { Period, Timetable, TimetableSlot } from "../store/folders";

// 수업 시간표 (v0.60, SPEC 5장 timetable · 6장 "수업 시간표"): 지금·다음 수업 고르기

export const DAY_NAMES = ["월", "화", "수", "목", "금"];

export const slotKey = (day: number, period: number) => `${day}-${period}`;

/** "HH:MM" → 하루의 분 */
export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** 칸에 무엇이 있나 (이름이나 연결) */
export const slotFilled = (s: TimetableSlot | undefined): s is TimetableSlot => !!s && (!!s.label || !!s.target);

export interface Lesson {
  /** now: 지금 이 교시 · next: 오늘 다음 수업 */
  state: "now" | "next";
  /** 1(월)~5(금) */
  day: number;
  /** 1~ */
  period: number;
  time: Period;
  slot: TimetableSlot;
}

/**
 * 오늘 지금 수업, 없으면 오늘 남은 다음 수업 (빈 칸은 건너뜀). 주말·수업이 끝난 뒤·시간표가 없으면 null.
 * 교시 사이 쉬는 시간에는 다음 수업을 보인다
 */
export function lessonAt(tt: Timetable | undefined, date: Date): Lesson | null {
  if (!tt) return null;
  const day = date.getDay();
  if (day < 1 || day > 5) return null;
  const mins = date.getHours() * 60 + date.getMinutes();
  const list = tt.periods.list;
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const end = minutesOf(p.end);
    if (mins >= end) continue;
    const slot = tt.slots[slotKey(day, i + 1)];
    if (!slotFilled(slot)) continue;
    return { state: mins >= minutesOf(p.start) ? "now" : "next", day, period: i + 1, time: p, slot };
  }
  return null;
}

/** 교시 시간이 맞나: 시작 < 끝, 앞 교시 끝 ≤ 다음 교시 시작. 틀린 교시 번호(1~) 목록 */
export function badPeriods(list: Period[]): number[] {
  const bad: number[] = [];
  list.forEach((p, i) => {
    const prev = list[i - 1];
    if (minutesOf(p.start) >= minutesOf(p.end) || (prev && minutesOf(prev.end) > minutesOf(p.start))) bad.push(i + 1);
  });
  return bad;
}

/** 새 교시: 마지막 교시 끝 10분 뒤부터 50분 (하루를 넘기지 않게) */
export function nextPeriod(list: Period[]): Period {
  const last = list[list.length - 1];
  const start = Math.min(last ? minutesOf(last.end) + 10 : 9 * 60, 23 * 60);
  const end = Math.min(start + 50, 23 * 60 + 59);
  const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return { start: fmt(start), end: fmt(end) };
}

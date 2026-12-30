import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CALENDAR_KEY, parsePrefs, queryRange, shownCalendars, toEvent, type CalendarPrefs, type CalEvent, type DeviceCalendar, type RawEvent } from "./calendar";
import { isNativeApp } from "./platform";

// 기기 캘린더 읽기 (v0.81, SPEC 6장 "캘린더"): 태블릿에 동기화된 구글 캘린더를 안드로이드 캘린더 저장소에서 읽는다 (CalendarPlugin.java).
// 구글 로그인·Google Cloud 설정이 따로 필요 없고 인터넷 없이도 보인다. 읽기만 하고, 새 일정·고치기는 구글 캘린더 앱을 연다

type Permission = "granted" | "denied" | "prompt" | "prompt-with-rationale";

interface CalendarPlugin {
  checkPermissions(): Promise<{ calendar: Permission }>;
  requestPermissions(): Promise<{ calendar: Permission }>;
  calendars(): Promise<{ list: DeviceCalendar[] }>;
  events(options: { from: number; to: number }): Promise<{ list: RawEvent[] }>;
  /** 구글 캘린더 앱(없으면 기기 캘린더)에서: 일정 하나 · 새 일정 · 그날 */
  open(options: { id?: string; begin?: number; end?: number; create?: boolean }): Promise<void>;
  /** 구글 서버에서 지금 받아 오라고 안드로이드에 부탁 */
  sync(): Promise<void>;
  appSettings(): Promise<void>;
  addListener(name: "changed", fn: () => void): Promise<PluginListenerHandle>;
}

const Native = registerPlugin<CalendarPlugin>("DeviceCalendar");

/** 안드로이드 앱에서만 (브라우저는 기기 캘린더를 읽을 수 없다) */
export const calendarAvailable = isNativeApp;

export const openCalendarApp = (options: Parameters<CalendarPlugin["open"]>[0]) => Native.open(options);
export const openAppSettings = () => Native.appSettings();

// ── 설정 ──

let prefs: CalendarPrefs | null = null;
const prefSubs = new Set<() => void>();

function loadPrefs(): CalendarPrefs {
  if (!prefs) {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(CALENDAR_KEY);
    } catch {
      // 저장소를 못 쓰면 기본
    }
    prefs = parsePrefs(raw);
  }
  return prefs;
}

export function setCalendarPrefs(patch: Partial<CalendarPrefs>) {
  prefs = { ...loadPrefs(), ...patch };
  try {
    localStorage.setItem(CALENDAR_KEY, JSON.stringify(prefs));
  } catch {
    // 이번에 켜 둔 동안만
  }
  for (const fn of prefSubs) fn();
}

export function useCalendarPrefs(): CalendarPrefs {
  return useSyncExternalStore((fn) => {
    prefSubs.add(fn);
    return () => prefSubs.delete(fn);
  }, loadPrefs);
}

// ── 읽기 ──

export type CalendarState = "loading" | "ask" | "blocked" | "empty" | "ready" | "error";

export interface CalendarData {
  state: CalendarState;
  calendars: DeviceCalendar[];
  /** 보일 캘린더의 일정만 */
  events: CalEvent[];
  connect: () => Promise<void>;
  refresh: () => Promise<void>;
  refreshing: boolean;
}

/** 이만큼마다 다시 읽는다 (바뀌면 안드로이드가 알려 주지만 놓칠 수 있어) */
const REREAD_MS = 5 * 60_000;

/** from~to의 일정. 구글 캘린더에서 바뀌거나 앱으로 돌아오면 다시 읽는다 */
export function useCalendar(from: number, to: number, active: boolean): CalendarData {
  const p = useCalendarPrefs();
  const [state, setState] = useState<CalendarState>("loading");
  const [calendars, setCalendars] = useState<DeviceCalendar[]>([]);
  const [raw, setRaw] = useState<CalEvent[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const range = useRef([from, to] as const);
  range.current = [from, to];
  /** 늦게 온 옛 답은 버린다 */
  const turn = useRef(0);

  const read = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const { calendar } = await Native.checkPermissions();
      if (mine !== turn.current) return;
      if (calendar !== "granted") return setState(calendar === "denied" ? "blocked" : "ask");
      const [a, b] = queryRange(...range.current);
      const [cals, evs] = await Promise.all([Native.calendars(), Native.events({ from: a, to: b })]);
      if (mine !== turn.current) return;
      setCalendars(cals.list);
      setRaw(evs.list.map(toEvent));
      setState(cals.list.length ? "ready" : "empty");
    } catch {
      if (mine === turn.current) setState("error");
    }
  }, []);

  useEffect(() => {
    if (active) void read();
  }, [active, read, from, to]);

  useEffect(() => {
    if (!active) return;
    let wait = 0;
    const soon = () => {
      clearTimeout(wait);
      wait = window.setTimeout(() => void read(), 400);
    };
    const back = () => document.visibilityState === "visible" && soon();
    const listener = Native.addListener("changed", soon);
    listener.catch(() => undefined);
    document.addEventListener("visibilitychange", back);
    const tick = window.setInterval(back, REREAD_MS);
    return () => {
      clearTimeout(wait);
      clearInterval(tick);
      document.removeEventListener("visibilitychange", back);
      void listener.then((h) => h.remove()).catch(() => undefined);
    };
  }, [active, read]);

  const events = useMemo(() => {
    const shown = shownCalendars(calendars, p);
    return raw.filter((e) => shown.has(e.calendar));
  }, [raw, calendars, p]);

  const connect = useCallback(async () => {
    try {
      const { calendar } = await Native.requestPermissions();
      if (calendar === "granted") {
        setState("loading");
        await read();
      } else setState(calendar === "denied" ? "blocked" : "ask");
    } catch {
      setState("error");
    }
  }, [read]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Native.sync();
      // 새로 받은 것은 "changed"로 오지만, 바뀐 것이 없어도 눌렀음을 보이게 잠깐 기다렸다 읽는다
      await new Promise((r) => setTimeout(r, 1500));
      await read();
    } finally {
      setRefreshing(false);
    }
  }, [read]);

  return { state, calendars, events, connect, refresh, refreshing };
}

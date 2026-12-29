import { useSyncExternalStore } from "react";

// 수업 도구 (v0.79, SPEC 5장 `lessondeck.classTools`): 타이머 · 초시계 · 번호 뽑기.
// 시계는 화면(이어 보기 ↔ 강의 모드)을 옮기거나 다른 문서를 열어도 이어지게 여기 둔다. 흐른 시간은 벽시계로 재서 화면이 꺼졌다 켜져도 맞다.

export type ClassTab = "timer" | "stopwatch" | "picker";

export interface ClassPrefs {
  tab: ClassTab;
  /** 타이머 처음 시간 (분) */
  minutes: number;
  /** 끝 번호 */
  max: number;
  /** 한 번에 뽑을 수 */
  count: number;
  /** 뺄 번호 (결번·결석) */
  skip: number[];
  /** 뽑은 번호도 다시 뽑기 */
  again: boolean;
}

export const DEFAULT_PREFS: ClassPrefs = { tab: "timer", minutes: 5, max: 30, count: 1, skip: [], again: false };
export const MAX_NUMBER = 99;
export const MAX_COUNT = 10;
export const MAX_MINUTES = 180;
const PREFS_KEY = "lessondeck.classTools";

const int = (v: unknown, min: number, max: number, fallback: number) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : fallback);

/** 저장된 값을 하나하나 확인한다 (틀린 값만 처음 값) */
export function parsePrefs(raw: string | null): ClassPrefs {
  let v: Partial<ClassPrefs> = {};
  try {
    const p: unknown = JSON.parse(raw ?? "null");
    if (p && typeof p === "object") v = p as Partial<ClassPrefs>;
  } catch {
    // 읽을 수 없으면 처음 값
  }
  const d = DEFAULT_PREFS;
  const max = int(v.max, 2, MAX_NUMBER, d.max);
  return {
    tab: v.tab === "stopwatch" || v.tab === "picker" ? v.tab : "timer",
    minutes: typeof v.minutes === "number" && v.minutes >= 0.5 && v.minutes <= MAX_MINUTES ? v.minutes : d.minutes,
    max,
    count: int(v.count, 1, MAX_COUNT, d.count),
    skip: Array.isArray(v.skip) ? [...new Set(v.skip.filter((n) => int(n, 1, max, 0) > 0))].sort((a, b) => a - b) : [],
    again: v.again === true,
  };
}

export function loadPrefs(): ClassPrefs {
  try {
    return parsePrefs(localStorage.getItem(PREFS_KEY));
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(p: ClassPrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    // 저장이 막혀 있어도 이번에는 그대로 쓴다
  }
}

// ── 시계 ──

export interface Clock {
  /** 흐르기 시작한 시각 (멈춰 있으면 null) */
  startedAt: number | null;
  /** 그 전까지 흐른 시간 (ms) */
  spent: number;
  /** 잴 시간 (ms, 초시계는 null) */
  total: number | null;
}

export const newClock = (total: number | null): Clock => ({ startedAt: null, spent: 0, total });
export const elapsed = (c: Clock, now: number) => c.spent + (c.startedAt === null ? 0 : Math.max(0, now - c.startedAt));
/** 남은 시간 (타이머) */
export const remaining = (c: Clock, now: number) => Math.max(0, (c.total ?? 0) - elapsed(c, now));
export const isDone = (c: Clock, now: number) => c.total !== null && elapsed(c, now) >= c.total;
export const start = (c: Clock, now: number): Clock => (c.startedAt !== null || isDone(c, now) ? c : { ...c, startedAt: now });
export const pause = (c: Clock, now: number): Clock => ({ ...c, spent: elapsed(c, now), startedAt: null });
/** 시간 더하기 (끝난 뒤에는 그만큼만 새로) */
export function addTime(c: Clock, ms: number, now: number): Clock {
  if (c.total === null) return c;
  if (isDone(c, now)) return { startedAt: null, spent: 0, total: ms };
  return { ...c, total: Math.min(MAX_MINUTES * 60_000, c.total + ms) };
}

/** 남은 시간은 올림(5:00에서 시작해 0:00에 끝), 흐른 시간은 내림. 한 시간부터는 1:02:03 */
export function clockText(ms: number, up: boolean): string {
  const s = up ? Math.floor(ms / 1000) : Math.ceil(ms / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

// ── 번호 뽑기 ──

/** 0 ≤ 값 < n 의 고른 무작위 (나머지 치우침 없이) */
export function randomBelow(n: number, next: () => number = () => crypto.getRandomValues(new Uint32Array(1))[0]): number {
  const limit = Math.floor(2 ** 32 / n) * n;
  for (;;) {
    const v = next();
    if (v < limit) return v % n;
  }
}

/** 아직 뽑을 수 있는 번호 */
export function pool(p: ClassPrefs, drawn: number[]): number[] {
  const out = new Set([...p.skip, ...(p.again ? [] : drawn)]);
  return Array.from({ length: p.max }, (_, i) => i + 1).filter((n) => !out.has(n));
}

/** 번호 뽑기: 남은 것이 모자라면 남은 만큼만. 한 번에 뽑는 것끼리는 늘 다르다 */
export function draw(p: ClassPrefs, drawn: number[], below: (n: number) => number = randomBelow): number[] {
  const left = pool(p, drawn);
  const out: number[] = [];
  while (out.length < p.count && left.length) out.push(left.splice(below(left.length), 1)[0]);
  return out;
}

/** "3, 7 12" → [3, 7, 12] (범위 밖·글자는 버림) */
export function parseSkip(text: string, max: number): number[] {
  const list = (text.match(/\d+/g) ?? []).map(Number).filter((n) => n >= 1 && n <= max);
  return [...new Set(list)].sort((a, b) => a - b);
}

// ── 앱에 하나 있는 시계와 뽑은 번호 ──

interface Store {
  open: boolean;
  /** 작은 알약으로 줄임 */
  small: boolean;
  timer: Clock;
  watch: Clock;
  drawn: number[];
  /** 방금 뽑은 것 */
  last: number[];
}

let state: Store = { open: false, small: false, timer: newClock(loadPrefs().minutes * 60_000), watch: newClock(null), drawn: [], last: [] };
const subs = new Set<() => void>();
let endTimer: ReturnType<typeof setTimeout> | undefined;

export function setClassTools(patch: Partial<Store>) {
  state = { ...state, ...patch };
  if (patch.timer) armEnd();
  subs.forEach((f) => f());
}

export const classTools = () => state;
export const useClassTools = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => state,
  );

/** 타이머가 끝나는 때에 소리와 함께 멈춘다 (창이 다시 그려지는 것과 상관없이) */
function armEnd() {
  clearTimeout(endTimer);
  const t = state.timer;
  if (t.startedAt === null || t.total === null) return;
  endTimer = setTimeout(() => {
    const now = Date.now();
    if (!isDone(state.timer, now)) {
      armEnd();
      return;
    }
    setClassTools({ timer: pause(state.timer, now), open: true });
    chime();
  }, remaining(t, Date.now()) + 20);
}

let audio: AudioContext | null = null;
/** 소리는 누른 순간에 켜 두어야 나중에 난다 (브라우저 규칙) → 시작 단추에서 부른다 */
export function readySound() {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
  } catch {
    audio = null;
  }
}

/** 끝 알림: 부드러운 세 음을 두 번 */
function chime() {
  if (!audio) return;
  const t0 = audio.currentTime + 0.05;
  [0, 1].forEach((round) =>
    [659.25, 783.99, 1046.5].forEach((f, i) => {
      const at = t0 + round * 1.1 + i * 0.22;
      const osc = audio!.createOscillator();
      const gain = audio!.createGain();
      osc.type = "sine";
      osc.frequency.value = f;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.32, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.7);
      osc.connect(gain).connect(audio!.destination);
      osc.start(at);
      osc.stop(at + 0.75);
    }),
  );
}

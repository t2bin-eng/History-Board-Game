import { registerPlugin } from "@capacitor/core";
import { useSyncExternalStore } from "react";
import type { PageSize } from "../ink/geometry";
import { emptyHistory, inkReducer, type InkAction, type InkHistory } from "../ink/history";
import { isNativeApp } from "./platform";

// 임시 연습장 (v1.8, SPEC 6장 "임시 연습장"): 장들과 창 상태. 쓴 것은 앱이 켜져 있는 동안만 이 메모리에 있고 어디에도 저장하지 않는다.
// 기기에 적는 것은 창의 폭·바탕·손잡이를 보일지뿐 (lessondeck.scratch)

export type PadPaper = "plain" | "grid" | "lined";
export const PAD_PAPERS: { id: PadPaper; label: string }[] = [
  { id: "plain", label: "무지" },
  { id: "grid", label: "모눈" },
  { id: "lined", label: "줄" },
];

export interface PadPrefs {
  /** 창의 폭 (px) */
  w: number;
  paper: PadPaper;
  /** 화면 오른쪽 가장자리의 손잡이를 보일지 */
  tab: boolean;
}

export interface Sheet {
  id: number;
  ink: InkHistory;
}

export interface PadState {
  open: boolean;
  /** 종이 크기 (px). 처음 열 때 정해 폭을 바꿔도 글씨 크기가 그대로 */
  size: PageSize | null;
  sheets: Sheet[];
  at: number;
}

export const PAD_MIN_W = 260;
export const PAD_MAX_SHEETS = 9;
export const PAD_KEY = "lessondeck.scratch";
const DEFAULTS: PadPrefs = { w: 420, paper: "grid", tab: true };

export function parsePadPrefs(raw: string | null): PadPrefs {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<PadPrefs> | null;
    return {
      w: typeof v?.w === "number" && v.w >= PAD_MIN_W && v.w <= 4000 ? Math.round(v.w) : DEFAULTS.w,
      paper: PAD_PAPERS.some((p) => p.id === v?.paper) ? v!.paper! : DEFAULTS.paper,
      tab: v?.tab !== false,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

/** 창의 폭: 영역에 맞게 (본문이 조금은 보이게) */
export const padWidth = (w: number, area: number): number => Math.round(Math.max(Math.min(PAD_MIN_W, area - 56), Math.min(w, area - 56)));

/** 종이 크기: 폭을 가장 넓힌 만큼 × 화면의 긴 쪽 (화면을 돌려도 모자라지 않게) */
export const sheetSize = (area: PageSize): PageSize => {
  const long = Math.max(area.width, area.height);
  return { width: Math.round(Math.min(1100, Math.max(PAD_MIN_W, long - 56))), height: Math.round(long) };
};

// 손잡이 자리에서 끄는 것을 안드로이드가 "뒤로 가기"로 가져가지 않게 (EdgePlugin.java)
interface EdgeGrip {
  set(rect: { left: number; top: number; right: number; bottom: number }): Promise<void>;
}
const Edge = registerPlugin<EdgeGrip>("EdgeGrip");
export function holdEdge(rect: { left: number; top: number; right: number; bottom: number } | null): void {
  if (!isNativeApp) return;
  const { left, top, right, bottom } = rect ?? { left: 0, top: 0, right: 0, bottom: 0 };
  Edge.set({ left, top, right, bottom }).catch(() => undefined);
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/**
 * 본문에 넣을 자리: 보이는 곳(area) 안에서 가운데에 가깝고 이미 있는 것(taken)과 덜 겹치는 왼쪽 위 (w × h).
 * 모두 겹치면 가장 덜 겹치는 곳
 */
export function clearSpot(w: number, h: number, area: Box, taken: readonly Box[], gap = 8): { x: number; y: number } {
  const roomX = Math.max(0, area.x1 - area.x0 - w);
  const roomY = Math.max(0, area.y1 - area.y0 - h);
  const steps = 12;
  let best = { x: area.x0 + roomX / 2, y: area.y0 + roomY / 2 };
  let bestScore = Infinity;
  for (let i = 0; i <= steps; i++)
    for (let j = 0; j <= steps; j++) {
      const x = area.x0 + (roomX * i) / steps;
      const y = area.y0 + (roomY * j) / steps;
      let over = 0;
      for (const t of taken) {
        const ox = Math.min(x + w, t.x1) - Math.max(x, t.x0);
        const oy = Math.min(y + h, t.y1) - Math.max(y, t.y0);
        // 바짝 붙는 것(gap 안)도 겹침으로, 가는 선도 세게 1px은 더한다
        if (ox > -gap && oy > -gap) over += 1 + (Math.max(0, ox) + 1) * (Math.max(0, oy) + 1);
      }
      const far = Math.hypot(i - steps / 2, j - steps / 2) / steps;
      const score = over + far;
      if (score < bestScore - 1e-9) {
        bestScore = score;
        best = { x, y };
      }
    }
  return best;
}

let nextId = 1;
const blank = (): Sheet => ({ id: nextId++, ink: emptyHistory });
let state: PadState = { open: false, size: null, sheets: [blank()], at: 0 };
const listeners = new Set<() => void>();
function set(patch: Partial<PadState>) {
  state = { ...state, ...patch };
  for (const f of listeners) f();
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export const padState = (): PadState => state;
export function usePad(): PadState {
  return useSyncExternalStore(subscribe, padState);
}

let prefs: PadPrefs | null = null;
export const padPrefs = (): PadPrefs => (prefs ??= parsePadPrefs(localStorage.getItem(PAD_KEY)));
export function setPadPrefs(patch: Partial<PadPrefs>) {
  prefs = { ...padPrefs(), ...patch };
  localStorage.setItem(PAD_KEY, JSON.stringify(prefs));
  for (const f of listeners) f();
}
export function usePadPrefs(): PadPrefs {
  return useSyncExternalStore(subscribe, padPrefs);
}

export const openPad = (area: PageSize) => set({ open: true, size: state.size ?? sheetSize(area) });
export const closePad = () => set({ open: false });
export const padUsed = (s: PadState): boolean => s.sheets.some((x) => x.ink.present.length > 0);

const patchSheet = (id: number, f: (h: InkHistory) => InkHistory) => set({ sheets: state.sheets.map((s) => (s.id === id ? { ...s, ink: f(s.ink) } : s)) });
export const padInk = (id: number, action: InkAction) => patchSheet(id, (h) => inkReducer(h, action));
export const turnPad = (at: number) => set({ at: Math.min(state.sheets.length - 1, Math.max(0, at)) });

/** 새 장: 지금 장 뒤에. 지금 장이 비어 있거나 더 만들 수 없으면 만들지 않는다 */
export function addSheet(): boolean {
  if (state.sheets.length >= PAD_MAX_SHEETS || !state.sheets[state.at].ink.present.length) return false;
  const sheets = [...state.sheets];
  sheets.splice(state.at + 1, 0, blank());
  set({ sheets, at: state.at + 1 });
  return true;
}

/** 지금 장을 버린다. 되돌리는 함수를 돌려준다 */
export function dropSheet(): () => void {
  const { sheets, at } = state;
  const gone = sheets[at];
  const left = sheets.filter((s) => s !== gone);
  if (!left.length) left.push(blank());
  set({ sheets: left, at: Math.min(at, left.length - 1) });
  return () => {
    // 그사이 바뀐 장들은 그대로 두고 버린 장만 제자리에
    const now = state.sheets.filter((s) => s.ink.present.length || s.ink.past.length);
    const i = Math.min(at, now.length);
    set({ sheets: [...now.slice(0, i), gone, ...now.slice(i)], at: i });
  };
}

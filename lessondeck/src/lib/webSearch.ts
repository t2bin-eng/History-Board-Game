import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { useSyncExternalStore } from "react";
import { isNativeApp } from "./platform";

// 팝업 검색창 (v1.0, SPEC 6장 "팝업 검색창"): 검색 서비스·주소 만들기·창 상태, 안드로이드의 따로 된 웹뷰(SearchViewPlugin)

export type EngineId = "google" | "image" | "naver" | "wiki" | "youtube" | "dict" | "en";

/** url이 없는 것(영어사전, v1.12)은 앱에 든 자료에서 찾아 창 안에 바로 보인다 */
export const ENGINES: { id: EngineId; label: string; url?: (q: string) => string }[] = [
  // 수업 화면에 비치므로 세이프서치를 켠 채로
  { id: "google", label: "구글", url: (q) => `https://www.google.com/search?q=${q}&hl=ko&safe=active` },
  { id: "image", label: "이미지", url: (q) => `https://www.google.com/search?q=${q}&hl=ko&safe=active&udm=2` },
  { id: "naver", label: "네이버", url: (q) => `https://search.naver.com/search.naver?query=${q}` },
  { id: "wiki", label: "위키백과", url: (q) => `https://ko.wikipedia.org/w/index.php?search=${q}` },
  { id: "youtube", label: "유튜브", url: (q) => `https://www.youtube.com/results?search_query=${q}` },
  { id: "dict", label: "국어사전", url: (q) => `https://ko.dict.naver.com/#/search?query=${q}` },
  { id: "en", label: "영어사전" },
];

/** 찾을 말이 길면 앞부분만 (글상자의 글로 찾을 때) */
export const QUERY_MAX = 120;

export function cleanQuery(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > QUERY_MAX ? t.slice(0, QUERY_MAX).trim() : t;
}

/** 찾을 말 → 열 주소. 주소(https://…)면 그 주소, 빈 말이면 null */
export function searchUrl(engine: EngineId, text: string): string | null {
  const raw = text.trim();
  if (/^https?:\/\/\S+$/i.test(raw)) {
    try {
      return new URL(raw).href;
    } catch {
      return null;
    }
  }
  const q = cleanQuery(raw);
  if (!q) return null;
  const url = (ENGINES.find((e) => e.id === engine) ?? ENGINES[0]).url;
  return url ? url(encodeURIComponent(q)) : null;
}

// ── 기기 설정 (고른 서비스 · 창 크기) ──
export interface SearchPrefs {
  engine: EngineId;
  w: number;
  h: number;
}

const KEY = "lessondeck.search";
export const MIN_W = 300;
export const MIN_H = 280;
export const DEFAULT_PREFS: SearchPrefs = { engine: "google", w: 460, h: 620 };

export function parsePrefs(raw: string | null): SearchPrefs {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<SearchPrefs> | null;
    const size = (n: unknown, min: number, fallback: number) => (typeof n === "number" && Number.isFinite(n) ? Math.max(min, Math.min(4000, Math.round(n))) : fallback);
    return {
      engine: ENGINES.some((e) => e.id === v?.engine) ? v!.engine! : DEFAULT_PREFS.engine,
      w: size(v?.w, MIN_W, DEFAULT_PREFS.w),
      h: size(v?.h, MIN_H, DEFAULT_PREFS.h),
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function loadPrefs(): SearchPrefs {
  try {
    return parsePrefs(localStorage.getItem(KEY));
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(p: SearchPrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // 저장소를 못 쓰면 이번에만
  }
}

// ── 창 상태 (앱을 켜 둔 동안만. 찾은 말은 저장하지 않는다) ──
export interface SearchState {
  open: boolean;
  query: string;
  /** 바로 찾아 달라는 부탁 (열 때마다 늘어남) */
  ask: number;
  /** 이번 부탁만 이 서비스로 (없으면 마지막에 고른 것) */
  engine?: EngineId;
}

let state: SearchState = { open: false, query: "", ask: 0 };
const listeners = new Set<() => void>();

export function setSearch(patch: Partial<SearchState>): void {
  state = { ...state, ...patch };
  listeners.forEach((f) => f());
}

/** 검색창 열기. 말을 주면 바로 찾는다 */
export function openSearch(query?: string, engine?: EngineId): void {
  const q = query ? cleanQuery(query) : "";
  setSearch(q ? { open: true, query: q, ask: state.ask + 1, engine } : { open: true });
}

let taken = 0;

/** 아직 찾지 않은 부탁이 있으면 한 번만 true (창을 다시 열었다고 지난 말을 또 찾지 않게) */
export function takeAsk(): boolean {
  if (taken === state.ask) return false;
  taken = state.ask;
  return true;
}

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

export function useSearch(): SearchState {
  return useSyncExternalStore(subscribe, () => state);
}

// ── 결과를 보이는 웹뷰 (안드로이드 앱) ──
export interface ViewRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewState {
  url: string;
  title: string;
  back: boolean;
  loading: boolean;
  /** 열지 못한 까닭 (안드로이드 웹뷰 오류 번호), 없으면 0 */
  error: number;
}

interface SearchViewPlugin {
  /** 웹뷰를 자리에 놓고 주소를 연다 */
  open(options: ViewRect & { url: string }): Promise<void>;
  /** 자리·보임 바꾸기 */
  place(options: ViewRect & { visible: boolean }): Promise<void>;
  back(): Promise<void>;
  reload(): Promise<void>;
  /** 웹뷰를 없앤다 */
  close(): Promise<void>;
  addListener(name: "state", fn: (s: ViewState) => void): Promise<PluginListenerHandle>;
}

export const SearchView = registerPlugin<SearchViewPlugin>("SearchView");

/** 결과를 앱 안에 겹쳐 보일 수 있는지 (안드로이드 앱) */
export const embedsResults = isNativeApp;

/** 웹 버전: 작은 새 창에. 팝업이 막히면 false */
export function openPopup(url: string): boolean {
  const w = Math.min(560, screen.availWidth);
  const h = Math.min(820, screen.availHeight);
  const popup = window.open("", "_blank", `popup,width=${w},height=${h},left=${Math.max(0, screen.availWidth - w - 24)},top=${Math.max(0, Math.round((screen.availHeight - h) / 3))}`);
  if (!popup) return false;
  // 연 사이트가 레슨덱 화면을 다른 곳으로 보내지 못하게 끊은 뒤에 간다 (그래서 다음 검색은 새 창에 열린다)
  popup.opener = null;
  popup.location.href = url;
  return true;
}

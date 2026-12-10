import { useSyncExternalStore } from "react";

// 테마 (v0.49, SPEC 5장 `lessondeck.theme` · 6장 "테마"): 기기마다 고르는 화면 꾸밈 — 색(styles.css의 :root 토큰)·그림·아이콘.
// 문서 데이터와는 상관없다(고른 표지 그림은 테마와 상관없이 그 그림).

export type ThemeId = "apricot" | "water-lily";

export interface ThemeInfo {
  id: ThemeId;
  name: string;
  desc: string;
  /** 고르기 창의 색 칩 (바탕 · 윤곽 · 포인트 · 그 밖의 색) */
  swatches: string[];
  /** 고르기 창의 그림 (그 테마의 표지 그림) */
  preview: string;
}

export const THEMES: readonly ThemeInfo[] = [
  {
    id: "apricot",
    name: "살구빛 공책",
    desc: "크림 종이에 먹색 윤곽, 살구 주황 포인트",
    swatches: ["#faf8f5", "#28231f", "#f18349", "#fce6d7", "#9c3d15"],
    preview: "covers/apricot-sunrise",
  },
  {
    id: "water-lily",
    name: "수련 정원",
    desc: "모네의 연못과 정원 — 이끼·물빛·수련 분홍",
    swatches: ["#f6f5ea", "#253d36", "#487268", "#557982", "#a26470", "#d9d8ea", "#ddbe7b"],
    preview: "covers/water-lilies",
  },
];

export const DEFAULT_THEME: ThemeId = "apricot";
const KEY = "lessondeck.theme";

function isTheme(v: unknown): v is ThemeId {
  return THEMES.some((t) => t.id === v);
}

function load(): ThemeId {
  try {
    const v = localStorage.getItem(KEY);
    return isTheme(v) ? v : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

let current: ThemeId = typeof localStorage === "undefined" ? DEFAULT_THEME : load();
const listeners = new Set<() => void>();

export function getTheme(): ThemeId {
  return current;
}

export function themeInfo(id: ThemeId = current): ThemeInfo {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

/** 브라우저 주소 막대·작업 전환 화면 색 (앱 바탕) — 밝게 · 어둡게 (v0.76) */
const META_COLORS: Record<ThemeId, Record<ShownMode, string>> = {
  apricot: { light: "#faf8f5", dark: "#1b1714" },
  "water-lily": { light: "#f6f5ea", dark: "#121a18" },
};

// ── 화면 밝기 (v0.76, SPEC 5장 `lessondeck.colorMode` · 6장 "화면 꾸밈") ──
// 테마와 따로: 기기 설정 따라(기본) · 밝게 · 어둡게. 어둡게는 메뉴·막대·대화창·홈만 — 페이지(종이·필기)는 그대로.

export type ColorMode = "system" | "light" | "dark";
export type ShownMode = "light" | "dark";

export const COLOR_MODES: readonly { id: ColorMode; name: string }[] = [
  { id: "system", name: "기기 설정 따라" },
  { id: "light", name: "밝게" },
  { id: "dark", name: "어둡게" },
];

const MODE_KEY = "lessondeck.colorMode";

/** 저장된 값 → 화면 밝기 (모르는 값이면 기기 설정 따라) */
export function parseColorMode(v: unknown): ColorMode {
  return v === "light" || v === "dark" ? v : "system";
}

/** 실제로 보일 밝기: 기기 설정 따라는 기기가 어두운 화면인지로 */
export function shownMode(mode: ColorMode, systemDark: boolean): ShownMode {
  if (mode === "system") return systemDark ? "dark" : "light";
  return mode;
}

function loadMode(): ColorMode {
  try {
    return parseColorMode(localStorage.getItem(MODE_KEY));
  } catch {
    return "system";
  }
}

let mode: ColorMode = typeof localStorage === "undefined" ? "system" : loadMode();
const darkQuery: MediaQueryList | null =
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

export function getColorMode(): ColorMode {
  return mode;
}

/** 지금 화면에 보이는 밝기 */
export function getShownMode(): ShownMode {
  return shownMode(mode, !!darkQuery?.matches);
}

/** 화면에 반영: <html data-theme="…" data-mode="light|dark"> (CSS 토큰이 이 값으로 바뀐다) */
export function applyTheme(): void {
  if (typeof document === "undefined") return;
  const shown = getShownMode();
  const root = document.documentElement;
  root.dataset.theme = current;
  root.dataset.mode = shown;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", META_COLORS[current][shown]);
}

export function setColorMode(m: ColorMode): void {
  const next = parseColorMode(m);
  if (next === mode) return;
  mode = next;
  try {
    if (next === "system") localStorage.removeItem(MODE_KEY);
    else localStorage.setItem(MODE_KEY, next);
  } catch {
    // 저장할 수 없으면 이번에만
  }
  applyTheme();
  for (const fn of listeners) fn();
}

// 기기 설정 따라: 기기가 밝게/어둡게를 바꾸면 바로 따라간다
darkQuery?.addEventListener?.("change", () => {
  if (mode !== "system") return;
  applyTheme();
  for (const fn of listeners) fn();
});

/** 캔버스에 그릴 테마 색 (CSS 토큰 값, 예: cssToken("--accent-text") → "#9c3d15") */
export function cssToken(name: string): string {
  if (typeof document === "undefined") return "";
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function setTheme(id: ThemeId): void {
  if (!isTheme(id) || id === current) return;
  current = id;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // 저장할 수 없으면 이번에만
  }
  applyTheme();
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** 지금 테마 (바뀌면 다시 그림) */
export function useTheme(): ThemeId {
  return useSyncExternalStore(subscribe, getTheme, getTheme);
}

/** 고른 화면 밝기 (바뀌면 다시 그림) */
export function useColorMode(): ColorMode {
  return useSyncExternalStore(subscribe, getColorMode, getColorMode);
}

/** 지금 보이는 밝기 (기기 설정이 바뀌어도 다시 그림) */
export function useShownMode(): ShownMode {
  return useSyncExternalStore(subscribe, getShownMode, getShownMode);
}

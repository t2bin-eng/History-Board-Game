import { useSyncExternalStore } from "react";
import { pageNumberLabel } from "../doc/boxes";
import type { DocRecord } from "../store/db";

// 홈 설정·최근 작업 (v0.59, SPEC 5장 기기 설정 lessondeck.homeMenu · lessondeck.recentOpened)

export type HomeMenuStyle = "carousel" | "cards";

export const HOME_MENU_KEY = "lessondeck.homeMenu";
export const RECENT_OPENED_KEY = "lessondeck.recentOpened";
/** 연 시각을 남길 문서 수 */
const OPENED_KEEP = 30;
/** 홈 "최근 작업"에 보일 문서 수 */
export const RECENT_COUNT = 5;

const listeners = new Set<() => void>();

function readMenu(): HomeMenuStyle {
  try {
    return localStorage.getItem(HOME_MENU_KEY) === "cards" ? "cards" : "carousel";
  } catch {
    return "carousel";
  }
}

let menuStyle: HomeMenuStyle = readMenu();

export function setHomeMenuStyle(style: HomeMenuStyle) {
  menuStyle = style;
  try {
    localStorage.setItem(HOME_MENU_KEY, style);
  } catch {
    // 기억하지 못해도 이번에는 그 모양
  }
  for (const fn of listeners) fn();
}

/** 홈 새 문서 메뉴 모양 (설정 창에서 바꾸면 바로) */
export function useHomeMenuStyle(): HomeMenuStyle {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => menuStyle,
  );
}

/** 이 기기에서 문서를 연 시각 {docId: ms} */
export function loadOpened(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_OPENED_KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === "number" && Number.isFinite(v))) as Record<string, number>;
  } catch {
    return {};
  }
}

/** 연 시각 더하기 (가장 최근 OPENED_KEEP개만) */
export function withOpened(opened: Record<string, number>, docId: string, at: number): Record<string, number> {
  const next = { ...opened, [docId]: at };
  const keep = Object.entries(next)
    .sort((a, b) => b[1] - a[1])
    .slice(0, OPENED_KEEP);
  return Object.fromEntries(keep);
}

export function recordOpened(docId: string, at = Date.now()) {
  try {
    localStorage.setItem(RECENT_OPENED_KEY, JSON.stringify(withOpened(loadOpened(), docId, at)));
  } catch {
    // 기억하지 못해도 고친 시각으로 줄 선다
  }
}

/** 최근 작업한 시각: 고친 때와 이 기기에서 연 때 중 나중 */
export const workedAt = (doc: Pick<DocRecord, "id" | "updatedAt">, opened: Record<string, number>) => Math.max(doc.updatedAt, opened[doc.id] ?? 0);

/** 홈 "최근 작업": 최근 작업한 순으로 n개 */
export function recentDocs<T extends Pick<DocRecord, "id" | "updatedAt">>(docs: T[], opened: Record<string, number>, n = RECENT_COUNT): T[] {
  return [...docs].sort((a, b) => workedAt(b, opened) - workedAt(a, opened)).slice(0, n);
}

/** 그 문서에서 마지막으로 본 페이지 ("12쪽"), 첫 페이지거나 모르면 null */
export function lastPageLabel(doc: DocRecord): string | null {
  try {
    const id = localStorage.getItem(`lessondeck.lastPage.${doc.id}`);
    if (!id) return null;
    const label = pageNumberLabel(doc.manifest.pages, doc.manifest.hidden ?? [], id);
    return label && label !== "1쪽" ? label : null;
  } catch {
    return null;
  }
}

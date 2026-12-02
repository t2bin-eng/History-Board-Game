import { useSyncExternalStore } from "react";

// 문서 탭 (v0.67, SPEC 5장 기기 설정 lessondeck.docTabs · 6장 "문서 탭"):
// 편집 화면 위에 열어 둔 문서들을 탭으로 두고 눌러 오간다. 이 기기에만 기억한다.

export const DOC_TABS_KEY = "lessondeck.docTabs";
/** 탭은 많아야 이만큼 (넘치면 지금 문서가 아닌 맨 왼쪽 탭을 뺀다) */
export const MAX_TABS = 10;

/** 저장된 값 읽기: 문자열 id 배열만, 겹치면 한 번, 많아야 MAX_TABS개 */
export function parseTabs(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const v of raw) if (typeof v === "string" && v && !out.includes(v)) out.push(v);
  return out.slice(-MAX_TABS);
}

/** 문서를 열면: 탭에 없으면 맨 오른쪽에 (넘치면 이 문서가 아닌 맨 왼쪽 탭을 뺌) */
export function addTab(tabs: string[], id: string): string[] {
  if (tabs.includes(id)) return tabs;
  const next = [...tabs, id];
  while (next.length > MAX_TABS) next.splice(next.findIndex((t) => t !== id), 1);
  return next;
}

/**
 * 탭 닫기: 닫은 뒤 목록과 다음에 볼 문서. 지금 문서의 탭을 닫으면 오른쪽 탭(없으면 왼쪽), 탭이 남지 않으면 null(홈).
 * 다른 탭을 닫으면 지금 문서 그대로
 */
export function closeTab(tabs: string[], id: string, current: string): { tabs: string[]; next: string | null } {
  const i = tabs.indexOf(id);
  if (i < 0) return { tabs, next: current };
  const rest = tabs.filter((t) => t !== id);
  if (id !== current) return { tabs: rest, next: current };
  return { tabs: rest, next: rest[i] ?? rest[i - 1] ?? null };
}

/** 없어진 문서(지움·휴지통)의 탭을 뺀다 */
export function pruneTabs(tabs: string[], alive: (id: string) => boolean): string[] {
  const rest = tabs.filter(alive);
  return rest.length === tabs.length ? tabs : rest;
}

function read(): string[] {
  try {
    return parseTabs(JSON.parse(localStorage.getItem(DOC_TABS_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

let tabs: string[] = read();
const listeners = new Set<() => void>();

export function loadTabs(): string[] {
  return tabs;
}

export function saveTabs(next: string[]) {
  if (next === tabs) return;
  tabs = next;
  try {
    localStorage.setItem(DOC_TABS_KEY, JSON.stringify(next));
  } catch {
    // 기억하지 못해도 이번 실행 동안은 탭이 있다
  }
  for (const fn of listeners) fn();
}

/** 문서를 열 때 (App) */
export function openTab(id: string) {
  saveTabs(addTab(tabs, id));
}

export function useDocTabs(): string[] {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => tabs,
  );
}

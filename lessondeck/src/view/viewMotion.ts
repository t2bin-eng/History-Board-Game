// 화면(확대·이동)이 멈춘 때를 알린다 (v0.50): 확대한 필기·PDF를 보이는 자리만 선명하게 다시 그리는 데 쓴다.
// 이어 보기·한 장씩 보기가 화면을 옮길 때마다 viewMoved()를 부르고, 마지막으로 부른 뒤 SETTLE_MS가 지나면 알린다.
//
// 핀치 깜빡임 (v0.76.2): 두 손가락으로 확대하는 동안 손가락을 잠깐 멈추면 멈춤 알림이 나가, 아직 바뀌기 전 배율로 선명한 창
// (필기 큰 캔버스 넷 · PDF 조각)을 손가락이 닿은 채 다시 만들었다. 손을 떼면 0.22초 뒤 멈춤 알림으로 지난 배율로 한 번,
// 0.25초 뒤 바뀐 배율로 또 한 번 — 짧은 사이에 두 번 다시 그려 화면이 깜빡였다.
// 그래서 확대 중(holdViewSettle)과 바뀐 배율로 다시 그리기 전(setZoomPending)에는 멈춤 알림을 미루고, 다시 그린 뒤(zoomRendered) 한 번만 알린다.

import { useSyncExternalStore } from "react";

const SETTLE_MS = 220;
/** 확대 중 미루기가 풀리지 않아도(뗌을 놓침 등) 이만큼 지나면 다시 알린다 (ms, 한 번의 핀치보다 넉넉히) */
export const HOLD_MAX_MS = 20000;
const subs = new Set<() => void>();
/** 지금 확대 배율과 멈춘 뒤의 배율 (v0.55: 손잡이를 작은 틀에 맞게) */
let zoomNow = 1;
let zoomSettled = 1;
const zoomSubs = new Set<() => void>();
const moveSubs = new Set<() => void>();
const holdSubs = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
/** 두 손가락 확대 중 (그 시각, 아니면 null) */
let heldSince: number | null = null;
/** 바뀐 확대 배율로 다시 그리기를 기다리는 중 (그 시각, 아니면 null) */
let pendingSince: number | null = null;

function waiting(since: number | null): boolean {
  return since !== null && performance.now() - since < HOLD_MAX_MS;
}

/** 멈춤 알림: 확대 중이거나 바뀐 배율로 다시 그리기 전이면 미룬다 (풀릴 때 알림) */
function settle(): void {
  if (waiting(heldSince) || waiting(pendingSince)) return;
  heldSince = null;
  pendingSince = null;
  if (zoomSettled !== zoomNow) {
    zoomSettled = zoomNow;
    for (const fn of zoomSubs) fn();
  }
  for (const fn of subs) fn();
}

export function viewMoved(): void {
  for (const fn of moveSubs) fn();
  clearTimeout(timer);
  timer = setTimeout(settle, SETTLE_MS);
}

export function onViewSettled(fn: () => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}

/** 화면이 옮겨질 때마다 바로 (v0.51.1: 페이지에 붙은 막대를 화면 기준으로 다시 놓기) */
export function onViewMove(fn: () => void): () => void {
  moveSubs.add(fn);
  return () => moveSubs.delete(fn);
}

/** 두 손가락 확대가 시작될 때 (v0.76.2: 그리던 선명한 창을 멈춰 손가락을 따라가는 데 힘을 쓰게) */
export function onViewHold(fn: () => void): () => void {
  holdSubs.add(fn);
  return () => holdSubs.delete(fn);
}

/**
 * 두 손가락 확대 중 (v0.76.2): 켜 있는 동안은 손가락을 멈춰도 멈춤을 알리지 않는다.
 * 끄면(손가락을 다 뗌) 보통처럼 SETTLE_MS 뒤에 알린다 — 배율이 바뀌었으면 setZoomPending이 다시 그린 뒤로 미룬다
 */
export function holdViewSettle(on: boolean): void {
  if (on) {
    if (heldSince !== null) return;
    heldSince = performance.now();
    for (const fn of holdSubs) fn();
    return;
  }
  if (heldSince === null) return;
  heldSince = null;
  clearTimeout(timer);
  timer = setTimeout(settle, SETTLE_MS);
}

/**
 * 확대 배율을 바꿔 다시 그리기 전 (v0.76.2): 켜면 멈춤 알림을 미룬다.
 * 끄면(다시 그리지 않고 그만둠·원래 크기로 바로 바꿈) 보통처럼 SETTLE_MS 뒤에 알린다 — 그사이 React가 바뀐 배율로 그린다
 */
export function setZoomPending(on: boolean): void {
  if (on) {
    pendingSince = performance.now();
    return;
  }
  if (pendingSince === null) return;
  pendingSince = null;
  clearTimeout(timer);
  timer = setTimeout(settle, SETTLE_MS);
}

/**
 * 바뀐 확대 배율로 다 그렸다 (v0.76.2, flushSync로 그린 바로 뒤): 미루던 멈춤 알림을 지금 한 번.
 * 같은 배율로 반올림돼 다시 그리지 않았어도 알린다 — 그때 보이는 자리로 선명한 창을 맞춘다
 */
export function zoomRendered(): void {
  pendingSince = null;
  settle();
}

/** 이 확대 배율이면 필기·PDF를 몇 배로 그리나 (이어 보기): 원래 크기면 1, 아니면 0.25 단위 */
export function renderZoomFor(z: number): number {
  return Math.abs(z - 1) < 0.01 ? 1 : Math.round(z * 4) / 4;
}

/** 화면을 옮길 때 지금 배율을 알린다 (이어 보기·한 장씩 보기) */
export function setViewZoom(z: number): void {
  zoomNow = z;
}

/** 확대·이동이 멈춘 뒤의 배율 — 바뀌면 다시 그린다 (v0.55) */
export function useSettledZoom(): number {
  return useSyncExternalStore(
    (fn) => {
      zoomSubs.add(fn);
      return () => zoomSubs.delete(fn);
    },
    () => zoomSettled,
    () => 1,
  );
}

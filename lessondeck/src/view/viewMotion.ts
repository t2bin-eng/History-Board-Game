// 화면(확대·이동)이 멈춘 때를 알린다 (v0.50): 확대한 필기·PDF를 보이는 자리만 선명하게 다시 그리는 데 쓴다.
// 이어 보기·한 장씩 보기가 화면을 옮길 때마다 viewMoved()를 부르고, 마지막으로 부른 뒤 SETTLE_MS가 지나면 알린다.

import { useSyncExternalStore } from "react";

const SETTLE_MS = 220;
const subs = new Set<() => void>();
/** 지금 확대 배율과 멈춘 뒤의 배율 (v0.55: 손잡이를 작은 틀에 맞게) */
let zoomNow = 1;
let zoomSettled = 1;
const zoomSubs = new Set<() => void>();
const moveSubs = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

export function viewMoved(): void {
  for (const fn of moveSubs) fn();
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (zoomSettled !== zoomNow) {
      zoomSettled = zoomNow;
      for (const fn of zoomSubs) fn();
    }
    for (const fn of subs) fn();
  }, SETTLE_MS);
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

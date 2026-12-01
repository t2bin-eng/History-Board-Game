import { useSyncExternalStore } from "react";

// 녹음 재생과 필기 (v0.63, SPEC 6장 "녹음"): 재생하는 동안 그 자리보다 나중에 쓴 필기는 흐리게(fadeAfter, 에포크 ms),
// "필기 눌러 듣기"를 켜면 필기를 누를 때 그 획의 시각을 재생 창에 알린다. 필기층(InkCanvas)마다 이것을 본다.

export interface ReplayState {
  /** 이 시각보다 나중에 쓴(t가 큰) 획은 흐리게. null이면 모두 보통 */
  fadeAfter: number | null;
  /** 필기 눌러 듣기 */
  listen: boolean;
}

let state: ReplayState = { fadeAfter: null, listen: false };
const listeners = new Set<() => void>();
let onTap: ((t: number | null) => void) | null = null;

export const replayState = () => state;

export function setReplay(patch: Partial<ReplayState>) {
  const next = { ...state, ...patch };
  if (next.fadeAfter === state.fadeAfter && next.listen === state.listen) return;
  state = next;
  for (const fn of listeners) fn();
}

export function subscribeReplay(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useReplay(): ReplayState {
  return useSyncExternalStore(subscribeReplay, () => state);
}

/** 재생 창이 필기 누름을 받는다 (t: 누른 획의 시각, 녹음 중에 쓴 획이 아니면 null) */
export function onReplayTap(fn: ((t: number | null) => void) | null) {
  onTap = fn;
}

export function replayTap(t: number | null) {
  onTap?.(t);
}

/** 흐리게 그릴 획인지 */
export const fadedStroke = (t: number | undefined) => state.fadeAfter !== null && typeof t === "number" && t > state.fadeAfter;

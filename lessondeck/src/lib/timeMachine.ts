import { useSyncExternalStore } from "react";
import type { Stroke } from "../ink/types";

// 필기 타임머신이 지금 보이는 필기 (v1.3): 시간 막대(ui/TimeMachine)가 넣고 페이지의 필기 자리(view/ReplayInk)가 그린다.
// 재생하는 동안 편집 화면 전체를 다시 그리지 않도록 React 상태가 아니라 여기로 건넨다.

export interface ReplayFrame {
  pageId: string;
  strokes: Stroke[];
  /** 지금 긋는 중인 획의 앞부분 */
  live: Stroke | null;
  /** 비쳐 보일 지운 획 */
  ghosts: Stroke[];
}

let frame: ReplayFrame | null = null;
const subs = new Set<() => void>();

export const replayFrame = () => frame;

export function setReplayFrame(next: ReplayFrame | null) {
  frame = next;
  for (const fn of subs) fn();
}

export function onReplayFrame(fn: () => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}

/** 이 페이지를 타임머신으로 보이는 중인지 (처음·끝에만 다시 그린다) */
export function useReplaying(pageId: string): boolean {
  return useSyncExternalStore(onReplayFrame, () => frame?.pageId === pageId);
}

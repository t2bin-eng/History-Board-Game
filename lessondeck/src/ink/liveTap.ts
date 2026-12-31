import type { InkPoint, Stroke } from "./types";

// 쓰는 중인 획·레이저 자국을 다른 화면(교실 화면, v1.6)으로 흘려보내는 자리. 페이지 필기층만 부른다(크게 본 그림 위 판서는 아님).
// 듣는 쪽이 없으면 아무 일도 하지 않는다

export interface LiveTap {
  /** s가 null이면 쓰기 끝 (뗐거나 그만둠). extra: 아직 획에 들지 않은 마지막 점 */
  stroke(s: Stroke | null, extra: readonly InkPoint[]): void;
  /** 레이저 자국에 점(페이지 대비)을 잇는다. n: 몇 번째 자국. dot: 띄운 채 가리키는 점 */
  laser(n: number, pts: [number, number][], end: boolean, dot: [number, number] | null): void;
}

export const liveTap: { now: LiveTap | null } = { now: null };

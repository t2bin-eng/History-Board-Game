import type { Stroke } from "../ink/types";
import type { AssetMeta } from "../store/db";
import type { BoxClip } from "./boxes";
import type { Page, Sticker } from "./types";

// 앱 안 클립보드 (SPEC 5장). 마지막으로 복사·잘라낸 것 하나(글상자 / 스티커 / 페이지 / 필기)를 담는다.
// 문서를 바꿔도 남도록 화면 밖(모듈)에 둔다 (앱을 끄면 사라짐).

/** 다른 문서에 붙일 때 함께 넣을 원본 파일 */
export interface ClipAsset {
  meta: AssetMeta;
  blob: Blob;
}

export interface StickerClip {
  docId: string;
  stickers: Sticker[];
  assets: Record<string, ClipAsset>;
  /** 복사할 때의 틀 높이 (페이지 세로 대비, 길게 누른 자리에 가운데를 맞출 때) */
  heights: number[];
}

export interface PageClip {
  docId: string;
  pages: Page[];
  /** 페이지 id → 필기 */
  ink: Record<string, Stroke[]>;
  /** 글상자 id → 복사할 때 보이던 글자 (다른 문서에서 링크를 풀 때 남길 글자) */
  labels: Record<string, string>;
  assets: Record<string, ClipAsset>;
}

/** 올가미로 고른 필기 (v0.43): 복사한 페이지의 0~1 좌표 그대로 + 그 페이지의 세로÷가로 */
export interface InkClip {
  docId: string;
  pageId: string;
  strokes: Stroke[];
  aspect: number;
}

export type AppClip =
  | { kind: "boxes"; clip: BoxClip }
  | { kind: "stickers"; clip: StickerClip }
  | { kind: "pages"; clip: PageClip }
  | { kind: "ink"; clip: InkClip };

let current: AppClip | null = null;
/** 앱 안 클립보드에 담은 시각 (에포크 ms, v0.64 — 기기 클립보드와 어느 쪽이 나중인지) */
let copiedAt = 0;

export function getClip(): AppClip | null {
  return current;
}

export function setClip(next: AppClip | null) {
  current = next;
  copiedAt = Date.now();
}

export function clipCopiedAt(): number {
  return copiedAt;
}

/** 앱 안에서 복사할 때 함께 기기 클립보드에 쓴 글(상자 글자)이 늦게 담겨도 앱 안 것으로 보는 여유 (ms) */
export const OWN_SYSTEM_WRITE_MS = 1500;

/** 기기 클립보드(담긴 시각 stamp)가 앱 안 클립보드보다 나중인지. stamp를 모르면 null */
export function systemIsNewer(stamp: number | null, appCopiedAt: number): boolean | null {
  if (stamp === null) return null;
  return stamp > appCopiedAt + OWN_SYSTEM_WRITE_MS;
}

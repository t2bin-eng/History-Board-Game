// 문서 파일 → PDF 원본 하나 (v0.82, SPEC 5장 "문서 파일을 페이지로"). 모두 기기 안에서 한다

/** 쪽수 한도 */
export const MAX_PAGES = 300;
/** 페이지 가로 해상도 */
export const PAGE_PX = 1800;

/** 보이지 않게 넣을 글자 (쪽 왼쪽 위에서 잰 화면 단위, y는 글자 바닥선) */
export interface TextRun {
  text: string;
  x: number;
  y: number;
  w: number;
  size: number;
}

export interface ConvertJob {
  signal: AbortSignal;
  onProgress: (done: number, total: number) => void;
}

export interface Converted {
  pdf: Blob;
  pages: number;
  /** 원래 쪽수 (한도를 넘어 앞부분만 넣었으면 pages보다 크다) */
  total: number;
  /** 원래 문서에서 숨긴 쪽 (숨긴 슬라이드) */
  hidden: number[];
}

/** 알려 줄 말이 정해져 있는 실패 */
export class ConvertError extends Error {}

export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new DOMException("취소", "AbortError");
}

/** 화면이 멈추지 않게 쉬어 간다 */
export const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

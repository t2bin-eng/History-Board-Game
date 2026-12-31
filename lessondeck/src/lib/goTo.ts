import type { Area } from "../doc/stickerFn";

// 다른 곳(모아 보기·기기 알림)에서 "이 문서 이 쪽의 이 자리로" (v1.4).
// 편집 화면이 떠 있으면 편집 화면이(녹음·저장을 마치고), 아니면 앱이 문서를 연다

export interface Place {
  docId: string;
  pageId: string;
  /** 가서 잠깐 빛낼 자리 */
  area?: Area;
}

type Go = (to: Place) => void;
const goers: Go[] = [];
let landing: Place | null = null;

export function onGoTo(fn: Go): () => void {
  goers.push(fn);
  return () => {
    const i = goers.lastIndexOf(fn);
    if (i >= 0) goers.splice(i, 1);
  };
}

/** 마지막에 등록한 것(편집 화면)이 받는다 */
export function goToPlace(to: Place) {
  goers.at(-1)?.(to);
}

/** 문서를 열면 이 쪽에서 시작하고 이 자리를 빛내게 */
export function landAt(to: Place) {
  landing = to;
  try {
    localStorage.setItem(`lessondeck.lastPage.${to.docId}`, to.pageId);
  } catch {
    // 기억하지 못하면 마지막으로 보던 쪽에서
  }
}

/** 막 연 문서에서 빛낼 자리 (한 번만) */
export function takeLanding(docId: string): Place | null {
  if (landing?.docId !== docId) return null;
  const at = landing;
  landing = null;
  return at;
}

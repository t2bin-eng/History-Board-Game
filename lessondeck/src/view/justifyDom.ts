// 화면 양쪽 맞춤 (v0.67.2, SPEC 6장 "기본 맞춤"): 줄마다 늘일 폭을 화면에 실제로 그려진 폭으로 잰다.
// 0.66~0.67.1은 캔버스로 잰 폭으로 간격을 정해, 캔버스와 화면 글꼴 폭이 다른 기기(갤럭시 탭)에서는 늘인 줄이 상자 밖으로 나갔다.
// 글상자 층이 그린 뒤 (useLayoutEffect) 바뀐 상자만: 간격을 지우고 → 한꺼번에 재고 → 한꺼번에 쓴다 (레이아웃 한 번)

const SPACE = /[  ]/g;

/** 늘일 폭(extra, px)을 띄어쓰기마다(word) 또는 띄어쓰기가 없으면 글자 사이마다(letter). 들여쓰기는 세지 않는다 */
export function domSpacing(text: string, extra: number): { word: number; letter: number } {
  if (!(extra > 0.5)) return { word: 0, letter: 0 };
  const rest = text.slice(text.length - text.trimStart().length).trimEnd();
  const spaces = (rest.match(SPACE) ?? []).length;
  if (spaces > 0) return { word: extra / spaces, letter: 0 };
  const n = [...rest].length;
  return n > 1 ? { word: 0, letter: extra / (n - 1) } : { word: 0, letter: 0 };
}

function clear(el: HTMLElement) {
  el.style.wordSpacing = "";
  el.style.letterSpacing = "";
  el.style.marginRight = "";
}

/**
 * root 안의 기본 맞춤 상자 글(.text-box-text[data-jsig])에서 바뀐 것(data-jdone ≠ data-jsig)만 다시 맞춘다.
 * 맞춤을 바꿔 data-jsig가 없어진 글은 남은 간격을 지운다
 */
export function justifyBoxes(root: HTMLElement) {
  for (const c of root.querySelectorAll<HTMLElement>(".text-box-text[data-jdone]:not([data-jsig])")) {
    for (const el of c.querySelectorAll<HTMLElement>(".tb-line")) clear(el);
    delete c.dataset.jdone;
  }
  const todo = [...root.querySelectorAll<HTMLElement>(".text-box-text[data-jsig]")].filter((c) => c.dataset.jdone !== c.dataset.jsig);
  if (!todo.length) return;
  // 1) 지운다 (React가 같은 줄 자리를 다른 글에 다시 쓸 수 있어 모든 줄)
  for (const c of todo) for (const el of c.querySelectorAll<HTMLElement>(".tb-line")) clear(el);
  // 2) 잰다: 상자 글 자리 폭과 줄마다 글 폭 (화면 px — 확대(transform)가 있으면 그 배율로 나눈다)
  const jobs = todo.map((c) => {
    const box = c.getBoundingClientRect();
    const scale = c.offsetWidth > 0 ? box.width / c.offsetWidth : 1;
    const lines = [...c.querySelectorAll<HTMLElement>(".tb-line[data-j]")].map((el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      return { el, text: el.textContent ?? "", width: r.getBoundingClientRect().width };
    });
    return { c, target: box.width, scale: scale > 0 ? scale : 1, lines };
  });
  // 3) 쓴다
  for (const j of jobs) {
    for (const l of j.lines) {
      const sp = domSpacing(l.text, (j.target - l.width) / j.scale);
      if (sp.word) l.el.style.wordSpacing = `${sp.word}px`;
      else if (sp.letter) {
        // letter-spacing은 마지막 글자 뒤에도 붙어서 그만큼 오른쪽 여백을 줄여 둔다
        l.el.style.letterSpacing = `${sp.letter}px`;
        l.el.style.marginRight = `${-sp.letter}px`;
      }
    }
    j.c.dataset.jdone = j.c.dataset.jsig;
  }
}

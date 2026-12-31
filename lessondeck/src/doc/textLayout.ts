import type { TextBox } from "./types";

// 텍스트 상자 글 배치 (SPEC 5장): 줄바꿈과 상자 크기에 맞춘 글자 크기.
// 화면(BoxLayer)과 썸네일(boxPaint)이 같은 결과를 쓰도록 줄을 직접 나눈다.
// 단위는 "페이지 가로 = 1000" (글자 크기 size와 같은 단위).

/** 글 너비 재기: (글, 글자 크기) → 너비 (같은 단위) */
export type Measure = (text: string, size: number) => number;

export const LINE_HEIGHT = 1.3;
const MIN_FIT = 4;
const MAX_FIT = 400;

/**
 * 상자 안쪽 여백·아이콘 자리 (글자 크기 대비 em). 링크는 버튼처럼 보이게 테두리 안에 아이콘과 글.
 * 글자를 비워 둔 페이지 링크는 뒤에 화살표 아이콘(trail)도: 🔗 3P →, 돌아가기는 🔗 3P ↩
 */
export interface BoxChrome {
  padX: number;
  padY: number;
  icon: number;
  trail: number;
}

export function boxChrome(box: Pick<TextBox, "link" | "role" | "text" | "bg" | "border">): BoxChrome {
  // 배경·테두리가 있으면 글자 둘레에 여백
  if (!box.link) return box.bg || box.border ? { padX: 0.3, padY: 0.1, icon: 0, trail: 0 } : { padX: 0, padY: 0, icon: 0, trail: 0 };
  const trail = box.link.type === "page" && !box.text.trim() ? 1.1 : 0;
  return { padX: box.role === "back" ? 0.45 : 0.4, padY: 0.12, icon: 1.15, trail };
}

/** 글자 밖 가로 자리 (여백 + 아이콘들, em) */
export function chromeWidth(c: BoxChrome): number {
  return c.padX * 2 + c.icon + c.trail;
}

/** 한글이 든 낱말 (이어 쓰기에서 줄 끝에 글자 단위로 나눔) */
const HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/;

/**
 * 띄어쓰기 단위로 줄을 나눈다. 한 단어가 줄보다 길면 글자 단위로. 줄바꿈 문자는 그대로.
 * flow (v0.66 기본 맞춤 "이어 쓰기"): 한글이 든 낱말은 줄 끝에서 글자 단위로 나눠 남은 자리를 채운다 (한글·워드의 기본처럼)
 */
export function wrapLines(text: string, maxWidth: number, size: number, measure: Measure, flow = false): string[] {
  return wrapParagraphs(text, maxWidth, size, measure, flow).lines;
}

/** wrapLines와 같고, 줄마다 문단의 마지막 줄인지(ends) — 양쪽 맞춤은 문단 마지막 줄을 늘이지 않는다 */
export function wrapParagraphs(text: string, maxWidth: number, size: number, measure: Measure, flow = false): { lines: string[]; ends: boolean[] } {
  const lines: string[] = [];
  const ends: boolean[] = [];
  const push = (l: string) => {
    lines.push(l);
    ends.push(false);
  };
  for (const para of text.split("\n")) {
    const start = lines.length;
    let line = "";
    for (const tok of para.match(/\s+|\S+/g) ?? []) {
      if (/^\s/.test(tok)) {
        // 줄 첫머리 공백은 문단 맨 앞(들여쓰기)만 살린다
        if (line || lines.length === start) line += tok;
        continue;
      }
      if (measure(line + tok, size) <= maxWidth) {
        line += tok;
        continue;
      }
      // 이어 쓰기: 한글 낱말은 이 줄에 들어가는 만큼 채우고 나머지를 다음 줄로
      if (flow && HANGUL.test(tok) && line.trim()) {
        let rest = tok;
        while (rest) {
          const ch = rest[0];
          if (measure(line + ch, size) > maxWidth) break;
          line += ch;
          rest = rest.slice(1);
        }
        push(line.trimEnd());
        line = "";
        for (const ch of rest) {
          if (line && measure(line + ch, size) > maxWidth) {
            push(line);
            line = ch;
          } else line += ch;
        }
        continue;
      }
      if (line.trim()) push(line.trimEnd());
      line = "";
      if (measure(tok, size) <= maxWidth) {
        line = tok;
        continue;
      }
      for (const ch of tok) {
        if (line && measure(line + ch, size) > maxWidth) {
          push(line);
          line = ch;
        } else {
          line += ch;
        }
      }
    }
    lines.push(line.trimEnd());
    ends.push(true);
  }
  return { lines, ends };
}

export interface JustifySpacing {
  /** 띄어쓰기(U+0020·U+00A0)마다 더할 폭 */
  word: number;
  /** 글자마다 뒤에 더할 폭 (띄어쓰기가 없는 줄) */
  letter: number;
}

const SPACE = /[ \u00a0]/g;

/** 줄 앞 공백(들여쓰기) 길이: 양쪽 맞춤은 들여쓰기를 늘이지 않는다 */
export function leadLength(line: string): number {
  return line.length - line.trimStart().length;
}

/**
 * 양쪽 맞춤 간격 (v0.66 기본 맞춤): 줄을 width까지 늘리려면 띄어쓰기마다(word) 또는 띄어쓰기가 없으면 글자 사이마다(letter)
 * 더할 폭 (같은 단위). 문단 마지막 줄·빈 줄·이미 넘친 줄은 0. 줄 앞 공백(들여쓰기)·줄 끝 공백은 세지 않는다.
 * 화면은 CSS word-spacing·letter-spacing으로, 썸네일·PDF는 justifyShift로 같은 자리에 그린다
 */
export function justifySpacing(line: string, lineWidth: number, width: number, last: boolean): JustifySpacing {
  const extra = width - lineWidth;
  const body = line.trimEnd();
  if (last || extra <= 0.01 || !body.trim()) return { word: 0, letter: 0 };
  const rest = body.slice(leadLength(body));
  const spaces = (rest.match(SPACE) ?? []).length;
  if (spaces > 0) return { word: extra / spaces, letter: 0 };
  const chars = [...rest].length;
  return chars > 1 ? { word: 0, letter: extra / (chars - 1) } : { word: 0, letter: 0 };
}

/** 양쪽 맞춤 줄에서 글자 자리 off(문자열 위치)까지 더해진 폭 (같은 단위): 들여쓰기 뒤의 띄어쓰기·글자 수만큼 */
export function justifyShift(line: string, off: number, sp: JustifySpacing): number {
  const lead = leadLength(line);
  if (off <= lead || (!sp.word && !sp.letter)) return 0;
  const part = line.slice(lead, off);
  return sp.word * (part.match(SPACE) ?? []).length + sp.letter * [...part].length;
}

/** 상자(가로·세로) 안에 글이 다 들어가는 가장 큰 글자 크기 */
export function fitSize(text: string, width: number, height: number, chrome: BoxChrome, measure: Measure, flow = false): number {
  const fits = (s: number) => {
    const inner = width - s * chromeWidth(chrome);
    if (inner <= 0) return false;
    const lines = wrapLines(text, inner, s, measure, flow);
    return lines.length * s * LINE_HEIGHT + s * chrome.padY * 2 <= height + 1e-6 && lines.every((l) => measure(l, s) <= inner + 1e-6);
  };
  let lo = MIN_FIT;
  let hi = MAX_FIT;
  if (!fits(lo)) return lo;
  if (fits(hi)) return hi;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return Math.floor(lo * 4) / 4;
}

export interface BoxLayout {
  size: number;
  lines: string[];
  /** 줄마다 문단의 마지막 줄인지 (v0.66 양쪽 맞춤) */
  ends: boolean[];
  /** 양쪽 맞춤 폭 (같은 단위, v0.66 기본 맞춤만): 크기가 정해진 상자는 글자 자리 폭, 아니면 가장 긴 줄 폭 */
  justifyWidth?: number;
  chrome: BoxChrome;
  /** 상자 크기가 정해져 있는 상자 (글자는 size 그대로, 넘치면 줄여서) */
  fitted: boolean;
}

/** 글 덩어리 높이 (같은 단위, 위아래 여백 포함) */
export function textBlockHeight(layout: BoxLayout): number {
  return layout.lines.length * layout.size * LINE_HEIGHT + layout.size * layout.chrome.padY * 2;
}

/** 세로 맞춤 비율 (v0.29): 위 0 · 가운데 0.5 · 아래 1 */
export function valignRatio(box: Pick<TextBox, "valign">): number {
  return box.valign === "top" ? 0 : box.valign === "bottom" ? 1 : 0.5;
}

/**
 * 크기가 정해진 상자에서 글이 size로 다 들어가려면 필요한 상자 높이 (페이지 세로 대비).
 * 글자 크기를 고를 때 상자가 모자라면 이만큼 늘린다 (v0.29)
 */
export function heightForSize(box: TextBox, label: string, size: number, heightRatio: number, measure: Measure): number {
  const chrome = boxChrome(box);
  const width = (box.w ?? 0.3) * 1000 * 0.97;
  const lines = wrapLines(label || " ", width - size * chromeWidth(chrome), size, measure, box.align === "justify");
  const units = lines.length * size * LINE_HEIGHT + size * chrome.padY * 2;
  return units / 0.97 / (1000 * Math.max(1e-6, heightRatio)) + 1e-4;
}

/**
 * 상자 하나의 배치. label은 화면에 보일 글(비어 있는 페이지 링크는 "3P" 등),
 * heightRatio는 페이지 세로/가로.
 */
export function layoutBox(box: TextBox, label: string, heightRatio: number, measure: Measure): BoxLayout {
  const chrome = boxChrome(box);
  const text = label || " ";
  const flow = box.align === "justify";
  if (box.w != null && box.h != null) {
    // 화면 글자 그리기와 잰 값 사이의 작은 차이로 넘치지 않게 조금 여유를 둔다
    const width = box.w * 1000 * 0.97;
    const height = box.h * 1000 * heightRatio * 0.97;
    // 글자는 고른 크기(size) 그대로, 상자에 다 들어가지 않을 때만 줄인다 (v0.29: 0.28까지는 상자에 꽉 차게 늘리고 줄임)
    const size = Math.min(box.size, fitSize(text, width, height, chrome, measure, flow));
    const inner = width - size * chromeWidth(chrome);
    const { lines, ends } = wrapParagraphs(text, inner, size, measure, flow);
    return { size, lines, ends, chrome, fitted: true, ...(flow ? { justifyWidth: inner } : {}) };
  }
  const size = box.size;
  // 오른쪽 끝이라도 네 글자는 한 줄에. 숫자로 넣은 아주 큰 글자(v1.9, 120 넘음)는 그 폭에서 멈춰 쪽 밖으로 길게 나가지 않게
  const maxWidth = Math.max(Math.min(size, 120) * 4, (1 - box.x) * 1000 - 4) - size * chromeWidth(chrome);
  const { lines, ends } = wrapParagraphs(text, maxWidth, size, measure, flow);
  return { size, lines, ends, chrome, fitted: false, ...(flow ? { justifyWidth: Math.max(0, ...lines.map((l) => measure(l, size))) } : {}) };
}

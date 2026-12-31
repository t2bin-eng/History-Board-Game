import { drawSvg } from "./raster";

// HTML을 재고 그리는 무대 (v0.82). 문서에서 온 내용은 스크립트가 금지된 액자 안에서만 다루고,
// 그릴 때는 SVG 그림 속(바깥 주소·스크립트가 모두 막힌 곳)에 넣어 캔버스로 옮긴다

const XHTML = "http://www.w3.org/1999/xhtml";

export interface Stage {
  doc: Document;
  body: HTMLElement;
  close(): void;
}

/** 화면 밖의 빈 액자 (스크립트 금지). width: 글이 놓일 폭 */
export async function openStage(width: number, css = ""): Promise<Stage> {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-20000px;top:0;width:${Math.ceil(width)}px;height:1000px;border:0;visibility:hidden;pointer-events:none`;
  const ready = new Promise<void>((r) => (frame.onload = () => r()));
  frame.srcdoc = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#fff}</style></head><body></body></html>`;
  document.body.append(frame);
  await ready;
  const doc = frame.contentDocument!;
  if (css) {
    const s = doc.createElement("style");
    s.textContent = css;
    doc.head.append(s);
  }
  return { doc, body: doc.body, close: () => frame.remove() };
}

export function el(doc: Document, tag: string, style = "", ...children: (Node | string)[]): HTMLElement {
  const e = doc.createElement(tag);
  if (style) e.style.cssText = style;
  e.append(...children);
  return e;
}

/** 요소 하나를 쪽 크기 그림으로 그린다. css: 그 안에서만 쓰는 모양 */
export async function drawHtml(sheet: HTMLCanvasElement, content: Element, css: string, width: number, height: number, outWidth: number, background?: string): Promise<void> {
  const holder = document.implementation.createHTMLDocument("").createElement("div");
  holder.style.cssText = `position:relative;width:${width}px;height:${height}px;overflow:hidden`;
  const style = holder.ownerDocument.createElement("style");
  style.textContent = css;
  holder.append(style, holder.ownerDocument.importNode(content, true));
  const xhtml = new XMLSerializer().serializeToString(holder).replace(/^<div(?! xmlns)/, `<div xmlns="${XHTML}"`);
  const outH = Math.round((outWidth * height) / width);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${outWidth}" height="${outH}" viewBox="0 0 ${width} ${height}"><foreignObject x="0" y="0" width="${width}" height="${height}">${xhtml}</foreignObject></svg>`;
  await drawSvg(sheet, svg, outWidth, outH, background);
}

/** 글꼴: 한글이 기기에 있는 것으로 그려지게 */
export const KOREAN_SANS = `"Pretendard","Noto Sans KR","Noto Sans CJK KR","Malgun Gothic","맑은 고딕","Apple SD Gothic Neo",sans-serif`;

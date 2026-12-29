import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import "mathjax-full/js/input/tex/ams/AmsConfiguration.js";
import { mathjax } from "mathjax-full/js/mathjax.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import type { TexPiece } from "./graph";

// LaTeX → 글꼴이 필요 없는 SVG 그림 (v0.80). 커서(약 1.6MB) import()로만 부른다.

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const doc = mathjax.document("", { InputJax: new TeX({ packages: ["base", "ams"] }), OutputJax: new SVG({ fontCache: "none" }) });

/** 둘레 여백 (1000 = 1em): 기울인 글자의 끝이 잘리지 않게 */
const PAD = 60;

interface Parts {
  inner: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 읽을 수 없는 식이면 Error */
function render(tex: string): Parts {
  const html: string = adaptor.innerHTML(doc.convert(tex, { display: true }));
  const error = /data-mjx-error="([^"]*)"/.exec(html);
  if (error) throw new Error(error[1]);
  const m = /^<svg[^>]*viewBox="([^"]+)"[^>]*>([\s\S]*)<\/svg>$/.exec(html);
  if (!m) throw new Error("수식을 그림으로 바꾸지 못했습니다");
  const [x, y, w, h] = m[1].split(/\s+/).map(Number);
  return { inner: m[2].replace(/ data-mml-node="[^"]*"| data-c="[^"]*"| data-mjx-texclass="[^"]*"/g, ""), x: x - PAD, y: y - PAD, w: w + PAD * 2, h: h + PAD * 2 };
}

const PX_PER_EM = 120;

/** 수식 그림. width·height는 px (1em = 120), em은 폭이 몇 글자인지 */
export interface FormulaPicture {
  svg: string;
  width: number;
  height: number;
  em: number;
}

export function formulaSvg(tex: string, color: string): FormulaPicture {
  const p = render(tex);
  const width = Math.max(1, Math.round((p.w / 1000) * PX_PER_EM));
  const height = Math.max(1, Math.round((p.h / 1000) * PX_PER_EM));
  const safe = /^(#[0-9a-fA-F]{3,8}|currentColor)$/.test(color) ? color : "#111111";
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${p.x} ${p.y} ${p.w} ${p.h}" color="${safe}">${p.inner}</svg>`,
    width,
    height,
    em: p.w / 1000,
  };
}

/** 그래프 안에 넣을 조각 (왼쪽 아래가 원점, 1 = 1em). 읽을 수 없으면 null */
export function texPiece(tex: string): TexPiece | null {
  try {
    const p = render(tex);
    return { body: `<g transform="scale(0.001) translate(${-p.x} ${-(p.y + p.h)})">${p.inner}</g>`, w: p.w / 1000, h: p.h / 1000 };
  } catch {
    return null;
  }
}

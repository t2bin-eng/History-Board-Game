import { useEffect, useState } from "react";
import { BOX_FONT, boxTextStyle, canvasFont, type BoxTextStyle } from "../doc/boxFonts";
import { layoutBox, type Measure } from "../doc/textLayout";
import type { TextBox } from "../doc/types";

export { BOX_FONT };

const REF = 100;
let ctx: CanvasRenderingContext2D | null = null;
const cache = new Map<string, number>();
const measures = new Map<string, Measure>();
const screenMeasures = new Map<string, Measure>();
/** 화면 글자 폭 ÷ 캔버스로 잰 폭 (글꼴 모양마다, v0.67.2) */
const ratios = new Map<string, number>();

// 글꼴을 늦게 받아 오면(앱에 넣은 글꼴도 쓰는 글자 묶음만 그때그때 불러옴) 잰 값을 버린다
if (typeof document !== "undefined")
  document.fonts?.addEventListener?.("loadingdone", () => {
    cache.clear();
    ratios.clear();
  });

/**
 * 화면 맞추기 (v0.67.2): 기본 글꼴(Pretendard)은 앱에 넣지 않아 기기 글꼴로 그려지는데, 어떤 기기(갤럭시 탭)는 캔버스로 잰 폭과
 * 화면(DOM)에 그려진 폭이 달라(화면이 더 넓음) 줄을 화면보다 길게 나눠 글이 상자 밖으로 나갔다 — 기본 맞춤(양쪽)은 줄마다 끝까지 채워 더 잘 보였다.
 * 글꼴 모양마다 한 번, 같은 글을 화면에 숨겨 그려 잰 폭과 캔버스 폭의 비를 곱한다. 같은 글꼴이면 1 (0.5% 안은 1로)
 */
const SAMPLE = "조선 후기 사회 변동과 개항 이후 근대 국가 수립 운동 가나다라마바사아자차카타파하 ABCDE abcde 12345 (,.:)";
let probe: HTMLSpanElement | null = null;

export function screenRatio(domWidth: number, canvasWidth: number): number {
  if (!(domWidth > 0) || !(canvasWidth > 0)) return 1;
  const r = domWidth / canvasWidth;
  if (!Number.isFinite(r) || Math.abs(r - 1) < 0.005) return 1;
  return Math.min(1.3, Math.max(0.8, r));
}

function ratioFor(style: BoxTextStyle, raw: Measure): number {
  const hit = ratios.get(style.key);
  if (hit != null) return hit;
  if (typeof document === "undefined" || !document.body) return 1;
  if (!probe) {
    probe = document.createElement("span");
    probe.setAttribute("aria-hidden", "true");
    Object.assign(probe.style, { position: "fixed", left: "-100000px", top: "0", visibility: "hidden", whiteSpace: "pre", fontSize: `${REF}px`, lineHeight: "1", pointerEvents: "none", letterSpacing: "0", wordSpacing: "0" });
    document.body.appendChild(probe);
  }
  probe.style.fontFamily = style.family;
  probe.style.fontWeight = String(style.weight);
  probe.style.fontStyle = style.italic ? "italic" : "normal";
  probe.textContent = SAMPLE;
  const r = screenRatio(probe.getBoundingClientRect().width, raw(SAMPLE, REF));
  ratios.set(style.key, r);
  return r;
}

function measureWith(style: BoxTextStyle): Measure {
  return (text, size) => {
    const key = `${style.key}\u0000${text}`;
    let w = cache.get(key);
    if (w == null) {
      ctx ??= typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
      if (!ctx) return [...text].length * size * 0.6;
      ctx.font = canvasFont(style, REF);
      w = ctx.measureText(text).width;
      if (cache.size > 8000) cache.clear();
      cache.set(key, w);
    }
    return (w * size) / REF;
  };
}

/** 캔버스로 잰 글 너비 — 캔버스에 그리는 썸네일·PDF (100px로 한 번 재고 비례로 쓴다) */
export function canvasMeasureFor(box: Pick<TextBox, "font" | "bold" | "italic">): Measure {
  const style = boxTextStyle(box);
  let m = measures.get(style.key);
  if (!m) {
    m = measureWith(style);
    measures.set(style.key, m);
  }
  return m;
}

/** 이 상자의 글꼴·굵기·기울임으로 잰 화면 글 너비 (캔버스 폭 × 화면 맞추기 비, v0.67.2) — 화면 글상자·상자 크기 */
export function measureFor(box: Pick<TextBox, "font" | "bold" | "italic">): Measure {
  const style = boxTextStyle(box);
  let m = screenMeasures.get(style.key);
  if (!m) {
    const raw = canvasMeasureFor(box);
    m = (text, size) => raw(text, size) * ratioFor(style, raw);
    screenMeasures.set(style.key, m);
  }
  return m;
}

/** 기본 글꼴(굵기 500)로 잰 글 너비 */
export const measureText: Measure = (text, size) => measureFor({})(text, size);

/** 상자 크기에 맞춘 글자 크기 (저장용) */
export function fittedSize(box: TextBox, label: string, heightRatio: number): number {
  return layoutBox(box, label, heightRatio, measureFor(box)).size;
}

/** 글꼴을 다 받아 올 때마다 바뀌는 수 — 글상자 층이 다시 재고 그리게 (v0.25) */
export function useFontsVersion(): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    const bump = () => setV((x) => x + 1);
    fonts?.addEventListener?.("loadingdone", bump);
    return () => fonts?.removeEventListener?.("loadingdone", bump);
  }, []);
  return v;
}

/**
 * 캔버스에 그리기 전에 상자들의 글꼴(쓰인 글자 묶음)을 받아 둔다 — 캔버스는 글꼴을 스스로 불러오지 않는다.
 * 새로 받은 것이 있으면 잰 값을 버린다
 */
export async function loadBoxFonts(boxes: Pick<TextBox, "font" | "bold" | "italic" | "text">[]): Promise<void> {
  const fonts = typeof document !== "undefined" ? document.fonts : undefined;
  if (!fonts?.load) return;
  let fresh = false;
  await Promise.all(
    boxes
      .filter((b) => b.font)
      .map(async (b) => {
        const font = canvasFont(boxTextStyle(b), 24);
        const text = b.text || " ";
        if (fonts.check(font, text)) return;
        fresh = true;
        await fonts.load(font, text).catch(() => []);
      }),
  );
  if (fresh) {
    cache.clear();
    ratios.clear();
  }
}

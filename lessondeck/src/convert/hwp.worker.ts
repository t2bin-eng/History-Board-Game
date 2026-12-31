/// <reference lib="webworker" />
import init, { HwpDocument } from "@rhwp/core";
import wasmUrl from "@rhwp/core/rhwp_bg.wasm?url";
import { svgRuns } from "./svgRuns";
import type { TextRun } from "./types";

// 한글 문서 → 쪽마다 SVG (rhwp, MIT). 웹 워커에서 하므로 큰 문서도 화면이 멈추지 않는다

export type HwpReply =
  | { type: "open"; total: number }
  | { type: "page"; index: number; svg: string; width: number; height: number; runs: TextRun[] }
  | { type: "done" }
  | { type: "error"; message: string };

const scope = self as unknown as DedicatedWorkerGlobalScope & { measureTextWidth?: (font: string, text: string) => number };
const reply = (m: HwpReply) => scope.postMessage(m);

// 라이브러리가 글자 폭을 물어보는 함수 (화면에 그릴 때와 같은 글꼴로)
const ruler = new OffscreenCanvas(1, 1).getContext("2d")!;
let rulerFont = "";
scope.measureTextWidth = (font, text) => {
  if (font !== rulerFont) {
    ruler.font = font;
    rulerFont = font;
  }
  return ruler.measureText(text).width;
};

let next: (() => void) | null = null;

scope.onmessage = async (e: MessageEvent<{ data: ArrayBuffer; max: number } | "next">) => {
  if (e.data === "next") return next?.();
  try {
    await init({ module_or_path: wasmUrl });
    const doc = new HwpDocument(new Uint8Array(e.data.data));
    const total = doc.pageCount();
    reply({ type: "open", total });
    for (let i = 0; i < Math.min(total, e.data.max); i++) {
      const info = JSON.parse(doc.getPageInfo(i)) as { width: number; height: number };
      const svg = doc.renderPageSvg(i);
      reply({ type: "page", index: i, svg, width: info.width, height: info.height, runs: svgRuns(svg) });
      // 그림으로 굽는 동안 다음 쪽을 쌓아 두지 않는다
      await new Promise<void>((r) => (next = r));
    }
    doc.free();
    reply({ type: "done" });
  } catch (err) {
    reply({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};

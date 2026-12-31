import { PagePdf } from "./pagePdf";
import { measure } from "./flow";
import { encodeSheet, makeSheet } from "./raster";
import { drawHtml } from "./stage";
import { breathe, ConvertError, MAX_PAGES, PAGE_PX, throwIfAborted, type Converted, type ConvertJob } from "./types";

/** 파워포인트 → 슬라이드마다 한 쪽 (pptx-renderer, Apache-2.0). 애니메이션·전환은 없다 */
export async function pptxToPdf(file: Blob, name: string, job: ConvertJob): Promise<Converted> {
  const lib = await import("@aiden0z/pptx-renderer");
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "all:initial;position:fixed;left:-20000px;top:0;visibility:hidden;pointer-events:none";
  // 앱의 모양(CSS)이 섞이지 않게 따로 떨어진 곳에서 그린다
  const room = host.attachShadow({ mode: "closed" });
  document.body.append(host);
  let viewer: InstanceType<typeof lib.PptxViewer> | null = null;
  try {
    const stage = document.createElement("div");
    room.append(stage);
    let deck;
    try {
      deck = lib.buildPresentation(await lib.parseZip(await file.arrayBuffer(), lib.RECOMMENDED_ZIP_LIMITS));
    } catch (err) {
      console.warn("파워포인트 문서를 읽지 못함", err);
      throw new ConvertError("파워포인트 문서를 읽지 못했습니다 (암호가 걸렸거나 깨진 파일일 수 있습니다). PDF로 저장해 넣어 주세요.");
    }
    const total = deck.slides.length;
    if (!total) throw new ConvertError("슬라이드가 없는 파일입니다");
    viewer = new lib.PptxViewer(stage, { pdfjs: false, externalMedia: "block", fitMode: "none" });
    viewer.load(deck);
    const { width, height } = deck;
    const count = Math.min(total, MAX_PAGES);
    const pdf = await PagePdf.create(name);
    const sheet = makeSheet();
    const hidden: number[] = [];
    for (let i = 0; i < count; i++) {
      throwIfAborted(job.signal);
      job.onProgress(i, count);
      const box = document.createElement("div");
      box.style.cssText = `position:relative;width:${width}px;height:${height}px;overflow:hidden;background:#fff`;
      stage.append(box);
      const slide = viewer.renderSlideToContainer(i, box, 1);
      try {
        await slide?.ready;
        await breathe();
        await inlineImages(box);
        const at = box.getBoundingClientRect();
        const { runs } = measure(box, height, at.left, at.top);
        await drawHtml(sheet, flatten(box), "", width, height, PAGE_PX);
        pdf.add(await encodeSheet(sheet), width, height, runs);
        if (deck.slides[i].hidden) hidden.push(i);
      } finally {
        slide?.dispose();
        box.remove();
      }
    }
    job.onProgress(count, count);
    return { pdf: await pdf.finish(), pages: count, total, hidden };
  } finally {
    viewer?.destroy();
    host.remove();
  }
}

async function dataUrl(url: string): Promise<string> {
  const blob = await fetch(url).then((r) => r.blob());
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** 그림 주소(blob:)를 내용으로 바꾼다: 그림 속(SVG)에서는 바깥 주소를 읽지 못한다 */
async function inlineImages(root: HTMLElement): Promise<void> {
  const seen = new Map<string, Promise<string>>();
  const get = (u: string) => {
    let p = seen.get(u);
    if (!p) seen.set(u, (p = dataUrl(u).catch(() => "")));
    return p;
  };
  for (const e of root.querySelectorAll<HTMLElement>("*")) {
    for (const a of ["src", "href", "xlink:href", "poster"]) {
      const v = e.getAttribute(a);
      if (v?.startsWith("blob:")) e.setAttribute(a, await get(v));
    }
    const style = e.getAttribute("style");
    if (style?.includes("blob:")) {
      let out = style;
      for (const m of style.matchAll(/blob:[^"')\s;]+/g)) out = out.replace(m[0], await get(m[0]));
      e.setAttribute("style", out);
    }
  }
}

/** 그대로 옮길 수 없는 것(그래프 캔버스·동영상)을 그림으로 바꾼 사본 */
function flatten(root: HTMLElement): HTMLElement {
  const copy = root.cloneNode(true) as HTMLElement;
  const from = root.querySelectorAll("canvas, video, audio, iframe");
  copy.querySelectorAll("canvas, video, audio, iframe").forEach((e, i) => {
    const src = from[i];
    const img = document.createElement("img");
    img.style.cssText = (e as HTMLElement).style.cssText;
    if (src instanceof HTMLCanvasElement) {
      img.src = src.toDataURL();
      img.style.width ||= `${src.offsetWidth}px`;
      img.style.height ||= `${src.offsetHeight}px`;
    } else if (src instanceof HTMLVideoElement && src.poster.startsWith("data:")) img.src = src.poster;
    else return e.remove();
    e.replaceWith(img);
  });
  return copy;
}

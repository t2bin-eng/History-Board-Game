import type { PDFDocument, PDFPage } from "pdf-lib";
import { arrowsOf } from "../doc/arrows";
import { boxesOf } from "../doc/boxes";
import { foldedMask } from "../doc/folds";
import { classHidden, readClassLayers, shownPage, visibleStrokes } from "../doc/layers";
import { baseRect, frameOf, isGrown, voidPaths } from "../doc/pageCut";
import { parseHex } from "../doc/colors";
import { stickersOf } from "../doc/stickers";
import { mediaAsset, pageAspect, pdfAsset, type DocState, type MediaAsset, type Page, type PdfAsset } from "../doc/types";
import { strokeToSvgPath, type PageSize } from "../ink/geometry";
import { isHighlighter, strokeColor, strokeOpacity } from "../ink/inkPaint";
import { HIGHLIGHTER_ALPHA } from "../ink/palette";
import { toCubicPath } from "../ink/pathCubic";
import type { Stroke } from "../ink/types";
import { getAsset, openDoc, releaseDoc } from "../store/docStore";
import { paintBoxes } from "./boxPaint";
import { card, paintBase } from "./pageSnapshot";
import { paintStickers } from "./stickerPaint";
import { loadBoxFonts } from "./textMeasure";

// PDF 내보내기 (v0.58, SPEC 5장 "PDF 내보내기"): 페이지마다 ① 바탕 ② 스티커 ③ 형광펜 ④ 펜·도형 ⑤ 글상자·화살표.
// PDF 쪽은 원본 쪽을 그대로 옮겨(벡터), 필기는 화면과 같은 외곽선을 벡터로, 스티커·글상자는 투명 그림으로 얹는다.

/** PDF 쪽이 아닌 페이지의 긴 변 (pt, A4 긴 변) */
export const PDF_LONG_PT = 842;
/** 그림으로 그리는 층(스티커·글상자·그림 바탕)의 긴 변 (px) */
export const RASTER_LONG_PX = 2400;
/** 연필 결 대신 (v0.41 연필은 결 무늬로 칠하지만 PDF는 고른 색) */
const PENCIL_OPACITY = 0.85;

export interface PdfExportOptions {
  /** 내보낼 페이지 (이 순서대로) */
  pages: Page[];
  /** 베일: 덮은 채 · 걷어서 */
  veil: "cover" | "lift";
  /** 원본을 아직 받지 못한 것 (빈 종이 + "원본 없음") */
  missingAssets?: string[];
  onProgress?: (done: number, total: number) => void;
}

type PdfLib = typeof import("pdf-lib");

/** 그 페이지의 긴 변이 long일 때 크기 */
function fit(aspect: number, long: number): { width: number; height: number } {
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 1;
  return a >= 1 ? { width: long, height: long / a } : { width: long * a, height: long };
}

function rgbOf(lib: PdfLib, color: string) {
  const c = parseHex(color) ?? [0, 0, 0];
  return lib.rgb(c[0] / 255, c[1] / 255, c[2] / 255);
}

function newCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

async function canvasBytes(canvas: HTMLCanvasElement, type: "image/png" | "image/jpeg", quality?: number): Promise<Uint8Array> {
  try {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
    if (!blob) throw new Error("그림을 만들지 못했습니다");
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("그림을 불러오지 못했습니다"));
    img.src = url;
  });
}

const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0));

/** 쪽의 보이는 틀 (CropBox ∩ MediaBox, pdf.js와 같음) */
function visibleBox(page: PDFPage) {
  const m = page.getMediaBox();
  const c = page.getCropBox();
  const left = Math.max(m.x, c.x);
  const bottom = Math.max(m.y, c.y);
  const right = Math.min(m.x + m.width, c.x + c.width);
  const top = Math.min(m.y + m.height, c.y + c.height);
  return right > left && top > bottom ? { left, bottom, right, top } : { left: m.x, bottom: m.y, right: m.x + m.width, top: m.y + m.height };
}

/** 문서를 필기 포함 PDF로 */
export async function buildPdf(doc: DocState, inkOf: (pageId: string) => Stroke[], opts: PdfExportOptions): Promise<Uint8Array> {
  const lib = await import("pdf-lib");
  const out = await lib.PDFDocument.create();
  out.setTitle(doc.title);
  out.setCreator("레슨덱");
  out.setProducer("레슨덱 (pdf-lib)");
  const missing = new Set(opts.missingAssets ?? []);

  // 원본 PDF는 한 번만 읽는다 (읽지 못하면 null → 그 쪽은 그림으로)
  const sources = new Map<string, Promise<PDFDocument | null>>();
  const sourceOf = (asset: PdfAsset) => {
    let job = sources.get(asset.id);
    if (!job) {
      job = (async () => {
        const blob = await getAsset(doc.id, asset.id).catch(() => undefined);
        const bytes = blob ? new Uint8Array(await blob.arrayBuffer()) : await asset.doc.getData();
        return lib.PDFDocument.load(bytes, { updateMetadata: false });
      })().catch((err) => {
        console.warn("원본 PDF를 옮기지 못해 그림으로 넣습니다", err);
        return null;
      });
      sources.set(asset.id, job);
    }
    return job;
  };

  /** 그림 한 장을 쪽 전체에. f: 그림이 자르기 전 원래 페이지일 때 이 쪽에 보일 틀 (v0.77) */
  const drawFull = async (page: PDFPage, bytes: Uint8Array, type: "png" | "jpg", w: number, h: number, f = { x: 0, y: 0, w: 1, h: 1 }) => {
    const img = type === "png" ? await out.embedPng(bytes) : await out.embedJpg(bytes);
    const fw = w / f.w;
    const fh = h / f.h;
    page.drawImage(img, { x: -f.x * fw, y: -(1 - f.y - f.h) * fh, width: fw, height: fh });
  };

  /** 원본이 없는 페이지: 빈 종이 + 안내 */
  const missingCard = async (page: PDFPage, w: number, h: number) => {
    const px = fit(w / h, 1200);
    const canvas = newCanvas(px.width, px.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    card(ctx, canvas.width, canvas.height, "#ffffff", "#9aa0a6", ["원본 없음", "이 기기에 아직 받지 못한 원본입니다"]);
    await drawFull(page, await canvasBytes(canvas, "image/jpeg", 0.85), "jpg", w, h);
  };

  const pdfPageBase = async (p: Extract<Page, { kind: "pdf" }>, asset: PdfAsset) => {
    // 가위로 자른 페이지(v0.77): 원본 쪽을 그대로(벡터) 놓되 쪽 크기를 남은 틀로 줄이고 그만큼 옮긴다
    const f = frameOf(p);
    const src = await sourceOf(asset);
    if (src && p.pageIndex < src.getPageCount()) {
      try {
        const sp = src.getPage(p.pageIndex);
        const box = visibleBox(sp);
        const wc = box.right - box.left;
        const hc = box.top - box.bottom;
        const rot = (((Math.round(sp.getRotation().angle / 90) * 90) % 360) + 360) % 360;
        const emb = await out.embedPage(sp, box);
        const [w, h] = rot % 180 ? [hc, wc] : [wc, hc];
        const page = out.addPage([w * f.w, h * f.h]);
        const ox = -f.x * w;
        const oy = -(1 - f.y - f.h) * h;
        // /Rotate는 시계 방향: 그만큼 돌려 그린다 (pdf-lib rotate는 시계 반대 방향, (x, y)를 축으로)
        if (rot === 90) page.drawPage(emb, { x: ox, y: oy + wc, rotate: lib.degrees(-90) });
        else if (rot === 180) page.drawPage(emb, { x: ox + wc, y: oy + hc, rotate: lib.degrees(180) });
        else if (rot === 270) page.drawPage(emb, { x: ox + hc, y: oy, rotate: lib.degrees(90) });
        else page.drawPage(emb, { x: ox, y: oy });
        return { page, w: w * f.w, h: h * f.h };
      } catch (err) {
        console.warn("PDF 쪽을 옮기지 못해 그림으로 넣습니다", err);
      }
    }
    // 그림으로 (pdf.js)
    const pg = await asset.doc.getPage(p.pageIndex + 1);
    const base = pg.getViewport({ scale: 1 });
    const page = out.addPage([base.width * f.w, base.height * f.h]);
    const px = fit(base.width / base.height, RASTER_LONG_PX);
    const viewport = pg.getViewport({ scale: px.width / base.width });
    const canvas = newCanvas(viewport.width, viewport.height);
    await pg.render({ canvas, viewport }).promise;
    await drawFull(page, await canvasBytes(canvas, "image/jpeg", 0.9), "jpg", base.width * f.w, base.height * f.h, f);
    return { page, w: base.width * f.w, h: base.height * f.h };
  };

  const imagePageBase = async (asset: MediaAsset, page: PDFPage, w: number, h: number, f: ReturnType<typeof frameOf>) => {
    const stored = await getAsset(doc.id, asset.id).catch(() => undefined);
    const blob: Blob = stored ?? (await fetch(asset.url).then((r) => r.blob()));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const mime = (blob.type || asset.mime).toLowerCase();
    try {
      if (mime === "image/jpeg" || mime === "image/jpg") return await drawFull(page, bytes, "jpg", w, h, f);
      if (mime === "image/png") return await drawFull(page, bytes, "png", w, h, f);
    } catch (err) {
      console.warn("그림을 그대로 넣지 못해 다시 그립니다", err);
    }
    // 그 밖의 형식(WebP·GIF·SVG 등): 흰 종이 위에 그려 PNG로
    const img = await loadImage(asset.url);
    const px = fit(w / f.w / (h / f.h), Math.min(4000, Math.max(img.naturalWidth || 0, img.naturalHeight || 0) || RASTER_LONG_PX));
    const canvas = newCanvas(px.width, px.height);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    await drawFull(page, await canvasBytes(canvas, "image/png"), "png", w, h, f);
  };

  const total = opts.pages.length;
  for (let i = 0; i < total; i++) {
    const p = opts.pages[i];
    let page: PDFPage;
    let w: number;
    let h: number;
    // ① 바탕
    const assetId = "asset" in p ? p.asset : undefined;
    const pdfA = p.kind === "pdf" ? pdfAsset(doc.assets, p.asset) : undefined;
    if (p.kind === "pdf" && pdfA && !missing.has(pdfA.id)) {
      ({ page, w, h } = await pdfPageBase(p, pdfA));
    } else {
      ({ width: w, height: h } = fit(pageAspect(p, doc.assets), PDF_LONG_PT));
      page = out.addPage([w, h]);
      const media = p.kind === "image" ? mediaAsset(doc.assets, p.asset) : undefined;
      if ((p.kind === "pdf" || p.kind === "image") && (!assetId || missing.has(assetId) || (p.kind === "pdf" ? !pdfA : !media))) {
        await missingCard(page, w, h);
      } else if (p.kind === "image" && media) {
        await imagePageBase(media, page, w, h, frameOf(p));
      } else if (!(p.kind === "blank" && p.background === "plain")) {
        const px = fit(w / h, RASTER_LONG_PX);
        const canvas = newCanvas(px.width, px.height);
        const ctx = canvas.getContext("2d");
        if (ctx) {
          await paintBase(ctx, p, doc, canvas.width, canvas.height).catch(() => undefined);
          await drawFull(page, await canvasBytes(canvas, "image/jpeg", 0.9), "jpg", w, h);
        }
      }
    }

    const px = fit(w / h, RASTER_LONG_PX);
    const size: PageSize = { width: Math.round(px.width), height: Math.round(px.height) };
    const k = w / size.width;

    // 자른 뒤 늘린 페이지 (v1.1): 바탕 네모 밖은 흰 종이 (잘라 낸 둘레가 다시 보이지 않게)
    if (p.cut?.sheet && p.kind !== "blank" && isGrown(p)) {
      const f = p.cut.frame;
      const b = baseRect(p.cut);
      const x0 = b ? ((b.x - f.x) / f.w) * w : w;
      const x1 = b ? ((b.x + b.w - f.x) / f.w) * w : w;
      const y1 = b ? h - ((b.y - f.y) / f.h) * h : h;
      const y0 = b ? h - ((b.y + b.h - f.y) / f.h) * h : h;
      const white = lib.rgb(1, 1, 1);
      for (const [x, y, rw, rh] of [
        [0, 0, x0, h],
        [x1, 0, w - x1, h],
        [x0, 0, x1 - x0, y0],
        [x0, y1, x1 - x0, h - y1],
      ])
        if (rw > 0.05 && rh > 0.05) page.drawRectangle({ x, y, width: rw, height: rh, color: white });
    }

    // ② 스티커
    if (stickersOf(p).length) {
      const canvas = newCanvas(size.width, size.height);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        await paintStickers(ctx, p, doc.assets, size).catch(() => undefined);
        await drawFull(page, await canvasBytes(canvas, "image/png"), "png", w, h);
      }
    }

    // ③ 형광펜: 같은 색끼리 한 도형으로 (겹친 곳이 더 진해지지 않게), 곱하기로
    const strokes = inkOf(p.id);
    const marks = new Map<string, string[]>();
    for (const s of strokes) {
      if (!isHighlighter(s)) continue;
      const d = toCubicPath(strokeToSvgPath(s, size));
      if (!d) continue;
      const c = strokeColor(s).toLowerCase();
      marks.set(c, [...(marks.get(c) ?? []), d]);
    }
    for (const [color, paths] of marks) {
      page.drawSvgPath(paths.join(""), { x: 0, y: h, scale: k, color: rgbOf(lib, color), opacity: HIGHLIGHTER_ALPHA, blendMode: lib.BlendMode.Multiply });
    }

    // ④ 펜·도형
    for (const s of strokes) {
      if (isHighlighter(s)) continue;
      const d = toCubicPath(strokeToSvgPath(s, size));
      if (!d) continue;
      const alpha = strokeOpacity(s) * (s.tool === "pen" && s.nib === "pencil" ? PENCIL_OPACITY : 1);
      page.drawSvgPath(d, { x: 0, y: h, scale: k, color: rgbOf(lib, strokeColor(s)), ...(alpha < 1 ? { opacity: alpha } : {}) });
    }

    // 가위로 자른 페이지 (v0.77): 종이가 아닌 곳은 흰색으로 덮는다 (걸친 필기·스티커도 자른 모양대로)
    if (p.cut) for (const d of voidPaths(p.cut, size)) page.drawSvgPath(d, { x: 0, y: h, scale: k, color: lib.rgb(1, 1, 1) });

    // ⑤ 글상자·화살표
    if (boxesOf(p).length || arrowsOf(p).length) {
      await loadBoxFonts(boxesOf(p)).catch(() => undefined);
      const canvas = newCanvas(size.width, size.height);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        paintBoxes(ctx, p, doc.pages, doc.hidden, size, opts.veil);
        await drawFull(page, await canvasBytes(canvas, "image/png"), "png", w, h);
      }
    }

    opts.onProgress?.(i + 1, total);
    await nextFrame();
  }
  return out.save();
}

/** 내보낼 페이지: 숨긴 페이지를 뺄지 */
export function pdfPages(doc: Pick<DocState, "pages" | "hidden">, includeHidden: boolean): Page[] {
  return includeHidden ? doc.pages : doc.pages.filter((p) => !doc.hidden.includes(p.id));
}

/** 베일이 있는 문서인가 (고르기를 보일지) */
export function hasVeils(pages: Page[]): boolean {
  return pages.some((p) => boxesOf(p).some((b) => !!b.veil));
}

/** 저장된 문서(홈)를 열어 PDF로 만든다. 다 쓰면 원본을 정리한다 */
export async function buildStoredPdf(
  docId: string,
  choice: { includeHidden: boolean; veil: "cover" | "lift"; layers: "student" | "all" },
  onProgress?: (done: number, total: number) => void,
): Promise<{ bytes: Uint8Array; title: string; pages: number }> {
  const opened = await openDoc(docId);
  if (!opened) throw new Error("문서를 열 수 없습니다");
  try {
    // 학생용 (v1.6): 교실 화면에 보이기로 한 레이어만
    // 접어 둔 필기(v1.8)도 뺀다. 모두 넣을 때는 펼친 모습으로
    const base = classHidden(readClassLayers(opened.doc.classLayers), false);
    const hidden = new Map(choice.layers === "student" ? opened.doc.pages.map((p) => [p.id, foldedMask(base, p)]) : []);
    const pages = pdfPages(opened.doc, choice.includeHidden).map((p) => shownPage(p, hidden.get(p.id) ?? 0));
    const bytes = await buildPdf(opened.doc, (id) => visibleStrokes(opened.ink[id]?.present ?? [], hidden.get(id) ?? 0), { pages, veil: choice.veil, missingAssets: opened.missingAssets, onProgress });
    return { bytes, title: opened.doc.title, pages: pages.length };
  } finally {
    releaseDoc(opened.doc);
  }
}

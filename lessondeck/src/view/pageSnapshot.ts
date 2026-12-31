import { cutRingsPx, frameOf, FULL_FRAME, hasShape, ringBox, union, within } from "../doc/pageCut";
import { htmlAsset, mediaAsset, pageAspect, pdfAsset, type DocState, type Page, type PageCut } from "../doc/types";
import { paintInk } from "../ink/inkPaint";
import type { Stroke } from "../ink/types";
import type { PDFDocumentProxy } from "../pdf/pdfjs";
import { cropViewport } from "../pdf/renderCache";
import { getMeta } from "../store/db";
import { paintBoxes, type VeilPaint } from "./boxPaint";
import { paintStickers } from "./stickerPaint";
import { loadBoxFonts } from "./textMeasure";
import { boxesOf } from "../doc/boxes";
import { templateUrl } from "../doc/templates";

// 홈 카드에 쓰는 썸네일 페이지 그림 (v0.22): 페이지 + 스티커 + 필기(형광펜은 곱하기, v0.23) + 글상자를 한 장의 JPEG로.
// 다른 사이트(유튜브)의 그림은 캔버스에서 꺼낼 수 없어 그리지 않는다.

export const SNAPSHOT_WIDTH = 480;

const pdfBases = new Map<string, Promise<HTMLCanvasElement>>();

/** PDF 쪽을 폭 width로 (최근 몇 장만 기억) */
function pdfBase(doc: PDFDocumentProxy, assetId: string, pageIndex: number, width: number): Promise<HTMLCanvasElement> {
  const key = `${assetId}:${pageIndex}:${width}`;
  const hit = pdfBases.get(key);
  if (hit) return hit;
  const job = (async () => {
    const page = await doc.getPage(pageIndex + 1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: width / base.width });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    await page.render({ canvas, viewport }).promise;
    return canvas;
  })();
  pdfBases.set(key, job);
  job.catch(() => pdfBases.delete(key));
  while (pdfBases.size > 6) pdfBases.delete(pdfBases.keys().next().value!);
  return job;
}

/** PDF 쪽의 한 부분만 폭 width로 (v0.77: 자른 페이지·가위로 뜬 조각). 기억하지 않는다 */
async function pdfRegion(doc: PDFDocumentProxy, pageIndex: number, view: PageCut["frame"], width: number): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(pageIndex + 1);
  const v = cropViewport(page, width, view);
  const canvas = document.createElement("canvas");
  canvas.width = v.width;
  canvas.height = v.height;
  await page.render({ canvas, viewport: v.viewport }).promise;
  return canvas;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("그림을 불러오지 못했습니다"));
    img.src = url;
  });
}

export function card(ctx: CanvasRenderingContext2D, w: number, h: number, bg: string, fg: string, lines: string[]) {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((text, i) => {
    ctx.font = `${i === 0 ? 700 : 400} ${Math.round(w * (i === 0 ? 0.07 : 0.04))}px "Pretendard", "Noto Sans KR", sans-serif`;
    ctx.fillText(text, w / 2, h / 2 + (i - (lines.length - 1) / 2) * w * 0.08, w * 0.9);
  });
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/**
 * 페이지 바탕만 (PDF 쪽·그림·템플릿·동영상 첫 장면·웹 페이지 대체 카드).
 * view: 자르기 전 원래 페이지에서 w×h에 담을 부분 (없으면 이 페이지의 틀 — 가위로 자르지 않았으면 전체)
 */
export async function paintBase(ctx: CanvasRenderingContext2D, page: Page, doc: DocState, w: number, h: number, view = frameOf(page)) {
  const whole = view.x === 0 && view.y === 0 && view.w === 1 && view.h === 1;
  // 원래 페이지 전체를 놓을 자리
  const fw = w / view.w;
  const fh = h / view.h;
  const at = [-view.x * fw, -view.y * fh, fw, fh] as const;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  // 자른 뒤 늘린 페이지 (v1.1): 바탕은 그 네모 안에만
  const sheet = page.kind === "blank" ? undefined : page.cut?.sheet;
  if (sheet) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(at[0] + sheet.x * fw, at[1] + sheet.y * fh, sheet.w * fw, sheet.h * fh);
    ctx.clip();
  }
  try {
    await paintBaseArt(ctx, page, doc, w, h, view, whole, at);
  } finally {
    if (sheet) ctx.restore();
  }
}

async function paintBaseArt(ctx: CanvasRenderingContext2D, page: Page, doc: DocState, w: number, h: number, view: PageCut["frame"], whole: boolean, at: readonly [number, number, number, number]) {
  const [, , fw, fh] = at;
  switch (page.kind) {
    case "pdf": {
      const asset = pdfAsset(doc.assets, page.asset);
      if (asset && whole) ctx.drawImage(await pdfBase(asset.doc, asset.id, page.pageIndex, w), 0, 0, w, h);
      else if (asset) {
        const part = await pdfRegion(asset.doc, page.pageIndex, view, w);
        ctx.drawImage(part, 0, 0, w, h);
        part.width = 0;
        part.height = 0;
      }
      return;
    }
    case "image": {
      const asset = mediaAsset(doc.assets, page.asset);
      if (asset) ctx.drawImage(await loadImage(asset.url), ...at);
      return;
    }
    case "video": {
      const asset = mediaAsset(doc.assets, page.asset);
      if (asset?.poster) ctx.drawImage(await loadImage(asset.poster), 0, 0, w, h);
      else card(ctx, w, h, "#1d2433", "#ffffff", ["동영상", asset?.name ?? ""]);
      return;
    }
    case "blank": {
      // 템플릿 무늬 (v0.45): 화면과 같은 SVG
      // 늘린 페이지 (v1.1)는 무늬를 이어서
      const area = within(view, FULL_FRAME) ? FULL_FRAME : union(FULL_FRAME, view);
      const url = templateUrl(page.background, Math.round((fw / Math.max(1, fh)) * 1000) / 1000, undefined, area === FULL_FRAME ? undefined : area);
      if (url) ctx.drawImage(await loadImage(url), at[0] + area.x * fw, at[1] + area.y * fh, area.w * fw, area.h * fh);
      return;
    }
    case "html":
      card(ctx, w, h, "#eef1f5", "#3a3f4a", ["HTML", htmlAsset(doc.assets, page.asset)?.name ?? ""]);
      return;
    case "url": {
      // 안드로이드 앱이 찍어 둔 화면이 있으면 그것
      const shot = await getMeta<string>(`preview:${doc.id}:${page.id}`).catch(() => undefined);
      if (shot) ctx.drawImage(await loadImage(shot), 0, 0, w, h);
      else card(ctx, w, h, "#eef1f5", "#3a3f4a", ["웹 페이지", hostOf(page.url)]);
      return;
    }
    case "youtube":
      card(ctx, w, h, "#111111", "#ffffff", ["▶", "유튜브"]);
      return;
  }
}

function tracePath(ctx: CanvasRenderingContext2D, ring: readonly (readonly [number, number])[]) {
  ctx.beginPath();
  ring.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

/** 가위로 자른 모양만 남긴다 (나머지는 투명). ctx 변환은 페이지 px → 캔버스 px */
function maskCut(ctx: CanvasRenderingContext2D, cut: PageCut, size: { width: number; height: number }) {
  const { keep, holes } = cutRingsPx(cut, size);
  ctx.save();
  ctx.fillStyle = "#000000";
  ctx.globalCompositeOperation = "destination-in";
  for (const r of keep) {
    tracePath(ctx, r);
    ctx.fill();
  }
  ctx.globalCompositeOperation = "destination-out";
  for (const r of holes) {
    tracePath(ctx, r);
    ctx.fill();
  }
  ctx.restore();
}

interface RenderOptions {
  /** 스티커·필기·글상자까지 */
  objects: boolean;
  /** 가위로 뜬 조각 (v0.77): 이 고리(페이지 0~1) 안만, 고리를 감싼 네모 크기로 */
  ring?: [number, number][];
  /** 종이가 아닌 곳을 투명하게 둔다 (아니면 흰색) */
  transparent?: boolean;
  /** 베일 (기본: 반투명) */
  veil?: VeilPaint;
}

/** 페이지를 폭 width의 캔버스에 그린다: 바탕 + (objects면) 스티커 + 필기 + 글상자. 못 그리면 null */
async function renderPage(page: Page, doc: DocState, strokes: Stroke[], width: number, { objects, ring, transparent, veil }: RenderOptions): Promise<HTMLCanvasElement | null> {
  if (page.kind === "pdf" && !pdfAsset(doc.assets, page.asset)) return null;
  if (page.kind === "image" && !mediaAsset(doc.assets, page.asset)) return null;
  // 담을 부분(페이지 0~1)과 페이지 전체의 px 크기
  const part = (ring && ringBox(ring)) ?? FULL_FRAME;
  const aspect = pageAspect(page, doc.assets);
  const size = { width: width / part.w, height: width / part.w / aspect };
  if (!ring) size.height = Math.round(size.height);
  const height = Math.max(1, Math.round(size.height * part.h));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  try {
    const f = frameOf(page);
    await paintBase(ctx, page, doc, width, height, { x: f.x + part.x * f.w, y: f.y + part.y * f.h, w: part.w * f.w, h: part.h * f.h });
    ctx.setTransform(1, 0, 0, 1, -part.x * size.width, -part.y * size.height);
    if (objects) {
      await paintStickers(ctx, page, doc.assets, size).catch(() => undefined);
      paintInk(ctx, strokes, size);
    }
    if (page.cut) maskCut(ctx, page.cut, size);
    if (objects) {
      await loadBoxFonts(boxesOf(page));
      paintBoxes(ctx, page, doc.pages, doc.hidden, size, veil);
    }
    if (ring) maskCut(ctx, { frame: FULL_FRAME, keep: [ring] }, size);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (!transparent && (page.cut || ring)) {
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = "source-over";
    }
    return canvas;
  } catch {
    canvas.width = 0;
    canvas.height = 0;
    return null;
  }
}

/** 페이지 한 장을 썸네일 그림(JPEG data URL)으로. 못 만들면 null (PDF·그림 원본이 없으면 빈 종이를 만들지 않는다) */
export async function snapshotPage(page: Page, doc: DocState, strokes: Stroke[], width = SNAPSHOT_WIDTH): Promise<string | null> {
  const canvas = await renderPage(page, doc, strokes, width, { objects: true });
  if (!canvas) return null;
  try {
    return canvas.toDataURL("image/jpeg", 0.86);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** AI로 보내기 (v0.31): 긴 변을 이만큼으로 그린다 */
export const AI_LONG_SIDE = 2400;

export interface PageImage {
  blob: Blob;
  width: number;
  height: number;
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", quality));
}

async function canvasImage(canvas: HTMLCanvasElement | null, quality: number): Promise<PageImage | null> {
  if (!canvas) return null;
  try {
    const blob = await toBlob(canvas, quality);
    return blob ? { blob, width: canvas.width, height: canvas.height } : null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** AI로 보내기의 배경: 페이지 바탕만 (글상자·스티커·필기 없이), 긴 변 AI_LONG_SIDE */
export function pageBaseImage(page: Page, doc: DocState): Promise<PageImage | null> {
  const aspect = pageAspect(page, doc.assets);
  const width = aspect >= 1 ? AI_LONG_SIDE : Math.round(AI_LONG_SIDE * aspect);
  return renderPage(page, doc, [], width, { objects: false }).then((c) => canvasImage(c, 0.92));
}

/** AI로 보낼 그림: 페이지 전체(바탕 + 스티커 + 필기 + 글상자)를 폭 width로 */
export function pageFullImage(page: Page, doc: DocState, strokes: Stroke[], width: number): Promise<PageImage | null> {
  return renderPage(page, doc, strokes, width, { objects: true }).then((c) => canvasImage(c, 0.9));
}

/** 페이지를 그림으로 내보내기 (v0.70, SPEC 6장): 긴 변을 이만큼으로 */
export const EXPORT_LONG_SIDE = 2400;

/**
 * 페이지를 그림 파일로 (v0.70): 바탕 + 스티커 + 필기 + 글상자, 긴 변 EXPORT_LONG_SIDE.
 * 빈 페이지(손글씨·도형뿐)는 선이 또렷한 PNG, PDF·그림·웹 페이지는 크기가 작은 JPEG(0.92). 웹 페이지는 썸네일과 같은 대체 그림.
 * 가위로 자른 페이지(v0.77)는 종이가 아닌 곳이 투명한 PNG
 */
export async function pageExportImage(page: Page, doc: DocState, strokes: Stroke[]): Promise<{ blob: Blob; ext: "png" | "jpg" } | null> {
  const aspect = pageAspect(page, doc.assets);
  const width = aspect >= 1 ? EXPORT_LONG_SIDE : Math.round(EXPORT_LONG_SIDE * aspect);
  const holed = hasShape(page.cut);
  const png = page.kind === "blank" || holed;
  const canvas = await renderPage(page, doc, strokes, width, { objects: true, transparent: holed });
  if (!canvas) return null;
  try {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, png ? "image/png" : "image/jpeg", 0.92));
    return blob ? { blob, ext: png ? "png" : "jpg" } : null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** 페이지의 한 부분(페이지 0~1)을 베일을 걷은 채 폭 width의 캔버스로 (v1.1 베일 형성평가). 쓰고 나면 부른 쪽이 비운다 */
export function regionCanvas(page: Page, doc: DocState, strokes: Stroke[], view: { x: number; y: number; w: number; h: number }, width: number): Promise<HTMLCanvasElement | null> {
  const { x, y, w, h } = view;
  return renderPage(page, doc, strokes, Math.max(8, Math.round(width)), {
    objects: true,
    veil: "lift",
    ring: [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ],
  });
}

/** 가위로 뜬 조각 (v0.77): 긴 변 상한과, 페이지 가로 전체로 치면 이만큼 자세히 */
const PIECE_LONG_SIDE = 1800;
const PIECE_PAGE_WIDTH = 5000;
/** 투명 PNG가 이보다 크면(사진·스캔) WebP로 */
const PIECE_PNG_LIMIT = 1_200_000;

/** 고리(페이지 0~1) 안을 자른 모양 그대로 투명한 그림으로 (바탕 + 스티커 + 필기 + 글상자) */
export async function pieceImage(page: Page, doc: DocState, strokes: Stroke[], ring: [number, number][]): Promise<PageImage | null> {
  const box = ringBox(ring);
  if (!box) return null;
  const aspect = pageAspect(page, doc.assets);
  const long = Math.max(box.w, box.h / aspect);
  const width = Math.max(8, Math.round((Math.min(PIECE_LONG_SIDE, Math.max(600, long * PIECE_PAGE_WIDTH)) * box.w) / long));
  const canvas = await renderPage(page, doc, strokes, width, { objects: true, ring, transparent: true });
  if (!canvas) return null;
  try {
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    let blob = png;
    if (png && png.size > PIECE_PNG_LIMIT) {
      const webp = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.92));
      if (webp && webp.type === "image/webp" && webp.size < png.size) blob = webp;
    }
    return blob ? { blob, width: canvas.width, height: canvas.height } : null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** 홈 카드 썸네일로 쓸 페이지: 고른 페이지(지금 문서에 있으면), 아니면 처음 보이는 페이지 */
export function thumbTarget(doc: Pick<DocState, "pages" | "hidden">, chosen: string | undefined): Page | undefined {
  return (chosen && doc.pages.find((p) => p.id === chosen)) || doc.pages.find((p) => !doc.hidden.includes(p.id)) || doc.pages[0];
}

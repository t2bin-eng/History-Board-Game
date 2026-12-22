import type { PDFDocumentProxy } from "./pdfjs";

type PDFPageProxy = Awaited<ReturnType<PDFDocumentProxy["getPage"]>>;

// PDF 쪽을 캔버스로 그려 두는 작은 캐시.
// 현재 쪽과 앞뒤 쪽을 미리 그려 두면 페이지를 넘길 때 바로 보인다 (SPEC R7: 현재 쪽 주변만 유지).

const MAX_ENTRIES = 4;
const entries = new Map<string, Promise<HTMLCanvasElement>>();
const ready = new Map<string, HTMLCanvasElement>();

/** 태블릿에서 캔버스가 너무 커져 메모리가 부족해지지 않도록 픽셀 수 상한을 둔다 */
export const MAX_PDF_PIXELS = 12_000_000;

/** 쪽에서 그릴 부분 (쪽 가로·세로 대비 0~1, v0.77 가위로 자른 페이지) */
export interface PdfCrop {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 쪽 이름: 같은 쪽이라도 자른 부분이 다르면 다른 그림이다 */
export function pageName(pageIndex: number, crop?: PdfCrop): string {
  return crop ? `${pageIndex}@${crop.x},${crop.y},${crop.w},${crop.h}` : String(pageIndex);
}

export function pageKey(assetId: string, name: string | number, pixelWidth: number) {
  return `${assetId}:${name}:${pixelWidth}`;
}

/** 쪽(또는 그 일부)을 폭 width px로 그릴 때의 pdf.js 보기와 캔버스 크기 */
export function cropViewport(page: PDFPageProxy, width: number, crop?: PdfCrop) {
  const base = page.getViewport({ scale: 1 });
  if (!crop) {
    const viewport = page.getViewport({ scale: width / base.width });
    return { viewport, width: Math.floor(viewport.width), height: Math.floor(viewport.height) };
  }
  const scale = width / (base.width * crop.w);
  const viewport = page.getViewport({ scale, offsetX: -crop.x * base.width * scale, offsetY: -crop.y * base.height * scale });
  return { viewport, width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(base.height * crop.h * scale)) };
}

/** CSS 크기와 확대 배율로 실제 캔버스 가로 픽셀 수를 정한다 */
export function pixelWidthFor(cssWidth: number, cssHeight: number, zoom: number): number {
  let scale = (window.devicePixelRatio || 1) * zoom;
  const pixels = cssWidth * cssHeight * scale * scale;
  if (pixels > MAX_PDF_PIXELS) scale *= Math.sqrt(MAX_PDF_PIXELS / pixels);
  return Math.max(1, Math.round(cssWidth * scale));
}

/** 이미 그려진 캔버스가 있으면 바로 돌려준다 (페이지 전환 시 깜빡임 방지) */
export function getReady(key: string): HTMLCanvasElement | undefined {
  return ready.get(key);
}

export function renderPage(doc: PDFDocumentProxy, key: string, pageIndex: number, pixelWidth: number, crop?: PdfCrop) {
  const hit = entries.get(key);
  if (hit) {
    // 최근에 쓴 항목을 맨 뒤로
    entries.delete(key);
    entries.set(key, hit);
    return hit;
  }
  const job = (async () => {
    const page = await doc.getPage(pageIndex + 1);
    const { viewport, width, height } = cropViewport(page, pixelWidth, crop);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.className = "pdf-canvas";
    canvas.dataset.key = key;
    await page.render({ canvas, viewport }).promise;
    // 그리는 동안 캐시에서 밀려났으면 보관하지 않는다
    if (entries.has(key)) ready.set(key, canvas);
    return canvas;
  })();
  entries.set(key, job);
  job.catch(() => evict(key));
  while (entries.size > MAX_ENTRIES) evict(entries.keys().next().value!);
  return job;
}

function evict(key: string) {
  entries.delete(key);
  const canvas = ready.get(key);
  ready.delete(key);
  // 화면에 붙어 있지 않은 캔버스는 크기를 0으로 줄여 메모리를 바로 돌려준다
  if (canvas && !canvas.isConnected) {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** 캐시가 들고 있는 그림인지 (그런 것은 다시 붙일 수 있으니 비우지 않는다) */
export function isCachedCanvas(canvas: HTMLCanvasElement): boolean {
  const key = canvas.dataset.key;
  return !!key && ready.get(key) === canvas;
}

/**
 * 이 쪽의 다른 배율 그림을 캐시에서 버린다 (v0.76.2): 확대할 때마다 배율별 큰 그림(쪽마다 많게는 1200만 픽셀)이
 * 캐시에 쌓여 그래픽 메모리를 잡고 있었다. 화면에 붙어 있지 않은 것은 바로 비운다
 */
export function releaseOtherWidths(assetId: string, name: string | number, keep: string) {
  const prefix = `${assetId}:${name}:`;
  for (const key of [...entries.keys()]) if (key !== keep && key.startsWith(prefix)) evict(key);
}

export function clearRenderCache() {
  for (const key of [...entries.keys()]) evict(key);
}

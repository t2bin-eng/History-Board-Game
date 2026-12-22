import { useEffect, useLayoutEffect, useRef } from "react";
import type { PageSize } from "../ink/geometry";
import type { PDFDocumentProxy } from "./pdfjs";
import { getReady, isCachedCanvas, pageKey, pageName, pixelWidthFor, releaseOtherWidths, renderPage, type PdfCrop } from "./renderCache";
import { contains, SHARP_MIN_GAIN, sharpWindow, type SharpWindow } from "../view/sharpWindow";
import { onViewHold, onViewSettled } from "../view/viewMotion";

/** 확대한 PDF의 선명한 창 한 장 픽셀 수 상한 (v0.50) */
const MAX_PDF_TILE_PIXELS = 9_000_000;

interface Props {
  doc: PDFDocumentProxy;
  assetId: string;
  pageIndex: number;
  size: PageSize;
  /** 쪽의 이 부분만 (v0.77 가위로 자른 페이지). size는 이 부분의 크기 */
  crop?: PdfCrop;
  /** 손가락으로 확대한 배율. 확대가 끝나면 이 배율로 다시 선명하게 그린다. */
  zoom: number;
  /** 미리 그려 둘 앞뒤 쪽 */
  prefetch?: { doc: PDFDocumentProxy; assetId: string; pageIndex: number; size: PageSize; crop?: PdfCrop }[];
  onRendered?: (ms: number) => void;
}

/** 캔버스 메모리를 바로 돌려준다 (떼어 낸 큰 캔버스가 가비지 수집 때까지 그래픽 메모리를 잡고 있지 않게) */
function freeCanvas(c: HTMLCanvasElement) {
  c.width = 0;
  c.height = 0;
}

/**
 * 캐시의 그림을 host에 붙일 것으로: 다른 페이지에 이미 붙어 있으면 베낀다 (v0.77).
 * 캔버스는 한 곳에만 붙을 수 있어, 이어 보기에서 복제한 페이지(같은 쪽·같은 부분)가 나란히 보이면 앞 페이지의 그림을 빼앗아 비워 버렸다
 */
function forHost(canvas: HTMLCanvasElement, host: HTMLElement, key: string): HTMLCanvasElement {
  if (!canvas.isConnected || canvas.parentElement === host) return canvas;
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  copy.className = canvas.className;
  copy.dataset.copy = key;
  copy.getContext("2d")?.drawImage(canvas, 0, 0);
  return copy;
}

// 캐시에서 꺼낸 캔버스를 그대로 붙인다 (같은 쪽이 두 곳에 보일 때만 복사)
export function PdfPageView({ doc, assetId, pageIndex, size, crop, zoom, prefetch, onRendered }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const pixelWidth = size.width > 0 ? pixelWidthFor(size.width, size.height, zoom) : 0;
  const name = pageName(pageIndex, crop);
  const key = pageKey(assetId, name, pixelWidth);
  const cropRef = useRef(crop);
  cropRef.current = crop;

  useLayoutEffect(() => {
    const host = hostRef.current!;
    if (!pixelWidth) return;
    const shown = host.firstElementChild as HTMLCanvasElement | null;
    /** 그림을 바꿔 붙이고, 떼어 낸 그림은 캐시에 없으면 메모리를 돌려준다 (v0.76.2) */
    const show = (canvas: HTMLCanvasElement | null) => {
      const old = host.firstElementChild as HTMLCanvasElement | null;
      if (canvas) host.replaceChildren(canvas);
      else host.replaceChildren();
      if (old && old !== canvas && !isCachedCanvas(old)) freeCanvas(old);
      // 이 쪽의 다른 배율 그림은 버린다 (확대할 때마다 쌓인 큰 그림이 그래픽 메모리를 잡지 않게)
      if (canvas) releaseOtherWidths(assetId, name, key);
    };
    const readyCanvas = getReady(key);
    if (readyCanvas) {
      if (shown === readyCanvas || shown?.dataset.copy === key) return;
      const canvas = forHost(readyCanvas, host, key);
      canvas.dataset.page = `${assetId}:${name}`;
      show(canvas);
      return;
    }
    // 같은 쪽을 더 선명하게 다시 그리는 중이면 기존 그림을 유지하고, 다른 쪽이면 비운다
    if (shown && shown.dataset.page !== `${assetId}:${name}`) show(null);
    let cancelled = false;
    const t0 = performance.now();
    renderPage(doc, key, pageIndex, pixelWidth, cropRef.current)
      .then((drawn) => {
        if (cancelled) return;
        const canvas = forHost(drawn, host, key);
        canvas.dataset.page = `${assetId}:${name}`;
        show(canvas);
        onRendered?.(performance.now() - t0);
      })
      .catch((err) => {
        if ((err as Error)?.name !== "RenderingCancelledException") console.error(err);
      });
    return () => {
      cancelled = true;
    };
  }, [doc, assetId, pageIndex, name, pixelWidth, key, onRendered]);

  // 페이지가 빠지면(이어 보기에서 멀어짐) 캐시에 없는 그림은 메모리를 바로 돌려준다 (v0.76.2)
  useEffect(() => {
    const host = hostRef.current!;
    return () => {
      for (const c of [...host.children] as HTMLCanvasElement[]) {
        host.removeChild(c);
        if (!isCachedCanvas(c)) freeCanvas(c);
      }
    };
  }, []);

  // 현재 쪽이 그려진 뒤 앞뒤 쪽을 미리 그린다 (확대 배율 1 기준)
  useEffect(() => {
    if (!prefetch?.length || !pixelWidth) return;
    const t = setTimeout(() => {
      for (const p of prefetch) {
        const w = pixelWidthFor(p.size.width, p.size.height, 1);
        renderPage(p.doc, pageKey(p.assetId, pageName(p.pageIndex, p.crop), w), p.pageIndex, w, p.crop).catch(() => undefined);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [prefetch, pixelWidth]);

  // 선명한 창 (v0.50, SPEC 6장 "확대한 필기·PDF"): 전체 쪽 그림은 픽셀 수 상한(MAX_PDF_PIXELS)이 있어 크게 확대하면 흐리다.
  // 화면 이동·확대가 멈추면 보이는 자리(+ 여유)만 실제 배율로 그려 위에 덮는다 (다 그릴 때까지는 그전 그림 그대로)
  // v0.76.2: 확대 배율이 바뀌어도 새 조각을 다 그릴 때까지 지난 조각을 남긴다 — 0.76.1까지는 먼저 지워서 손을 떼면
  // 선명 → 흐림 → 선명으로 깜빡였다. 지난 조각은 페이지 px 자리에 붙어 있어 배율이 바뀌어도 제자리다. 다른 쪽·크기면 바로 지운다
  const tileHostRef = useRef<HTMLDivElement>(null);
  const tileOf = useRef("");
  useEffect(() => {
    const tiles = tileHostRef.current;
    if (!tiles) return;
    const clearTiles = () => {
      for (const c of [...tiles.children] as HTMLCanvasElement[]) freeCanvas(c);
      tiles.replaceChildren();
    };
    const owner = `${assetId}:${name}:${size.width}x${size.height}`;
    if (tileOf.current !== owner) {
      clearTiles();
      tileOf.current = owner;
    }
    if (!pixelWidth) return;
    let win: SharpWindow | null = null;
    let task: { cancel: () => void } | null = null;
    let disposed = false;
    const drop = () => {
      task?.cancel();
      task = null;
      win = null;
      clearTiles();
    };
    const update = async (force: boolean) => {
      const host = hostRef.current;
      if (!host) return;
      const want = (window.devicePixelRatio || 1) * (zoom || 1);
      const full = pixelWidth / Math.max(1, size.width);
      const next = want > full * SHARP_MIN_GAIN ? sharpWindow(host, size, want, MAX_PDF_TILE_PIXELS) : null;
      if (!next) return drop();
      if (!force && win && Math.abs(win.s - next.s) < 1e-6 && contains(win, next.visible)) return;
      task?.cancel();
      win = next;
      try {
        const page = await doc.getPage(pageIndex + 1);
        if (disposed || win !== next) return;
        const base = page.getViewport({ scale: 1 });
        // 자른 페이지면 쪽 전체는 size보다 크고, 자른 부분만큼 옮겨 그린다
        const c = cropRef.current ?? { x: 0, y: 0, w: 1, h: 1 };
        const k = size.width / (base.width * c.w);
        const viewport = page.getViewport({ scale: next.s * k, offsetX: -(next.x + c.x * base.width * k) * next.s, offsetY: -(next.y + c.y * base.height * k) * next.s });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(next.w * next.s));
        canvas.height = Math.max(1, Math.round(next.h * next.s));
        canvas.className = "pdf-sharp";
        Object.assign(canvas.style, { left: `${next.x}px`, top: `${next.y}px`, width: `${next.w}px`, height: `${next.h}px` });
        const job = page.render({ canvas, viewport });
        task = job;
        await job.promise;
        if (disposed || win !== next) {
          freeCanvas(canvas);
          return;
        }
        clearTiles();
        tiles.appendChild(canvas);
      } catch (err) {
        if ((err as Error)?.name !== "RenderingCancelledException") console.error(err);
      }
    };
    void update(true);
    const off = onViewSettled(() => void update(false));
    // 두 손가락 확대가 시작되면 그리던 조각을 멈춘다 (v0.76.2: 손가락을 따라가는 데 힘을 쓰게). 손을 떼면 멈춤 알림으로 다시
    const offHold = onViewHold(() => {
      if (!task) return;
      task.cancel();
      task = null;
      win = null;
    });
    return () => {
      disposed = true;
      off();
      offHold();
      // 배율만 바뀌었으면 지난 조각은 새 조각이 나올 때까지 그대로 (위 tileOf 참고). 그리던 것만 멈춘다
      task?.cancel();
      task = null;
    };
    // size는 그릴 때마다 새 객체라 가로·세로 값으로
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, assetId, pageIndex, name, pixelWidth, zoom, size.width, size.height]);

  // 페이지가 빠지면 조각 메모리를 돌려준다
  useEffect(() => {
    const tiles = tileHostRef.current!;
    return () => {
      for (const c of [...tiles.children] as HTMLCanvasElement[]) freeCanvas(c);
      tiles.replaceChildren();
    };
  }, []);

  return (
    <>
      <div ref={hostRef} className="pdf-host" style={{ width: size.width, height: size.height }} />
      <div ref={tileHostRef} className="pdf-sharp-host" style={{ width: size.width, height: size.height }} aria-hidden="true" />
    </>
  );
}

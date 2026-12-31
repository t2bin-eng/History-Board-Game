import { FileCode2, Film, Globe, Play } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { formatDuration } from "../doc/media";
import { htmlAsset, mediaAsset, pageAspect, pdfAsset, VIRTUAL_SCREEN, type DocState, type Page } from "../doc/types";
import { stickersOf } from "../doc/stickers";
import { fillStroke, HIGHLIGHT_LAYER_STYLE, isHighlighter, paintHighlighters } from "../ink/inkPaint";
import type { Stroke } from "../ink/types";
import { youtubeThumbUrl } from "../doc/youtube";
import { thumbnailFor } from "../pdf/thumbnails";
import { usePreview } from "../lib/framePreviews";
import { paintBoxes } from "../view/boxPaint";
import { cutMaskUrl } from "../view/CutCover";
import { baseRect, FULL_FRAME, isGrown, union, within } from "../doc/pageCut";
import { paintStickers } from "../view/stickerPaint";
import { loadBoxFonts } from "../view/textMeasure";
import { boxesOf } from "../doc/boxes";
import { foldedInk } from "../doc/folds";
import { templateUrl } from "../doc/templates";

interface Props {
  page: Page;
  doc: DocState;
  strokes: Stroke[];
  width: number;
  /** HTML 페이지를 실제로 실행해 미리 보여 줄지 (끄는 중 따라다니는 작은 그림은 끈다) */
  live?: boolean;
}

// 페이지 바의 축소 이미지: PDF 쪽·이미지·HTML 화면(빈 페이지, 웹 주소·동영상은 카드) + 그 위 필기·텍스트 상자
/** 획이 바뀐 뒤 썸네일을 다시 그리기까지 (ms, v0.67.3) */
const THUMB_INK_DELAY = 350;

export const PageThumb = memo(function PageThumb({ page, doc, strokes: allStrokes, width, live = true }: Props) {
  // 접어 둔 필기(v1.8)는 축소 그림에서도 빠진다
  const strokes = foldedInk(page, allStrokes);
  const height = Math.round(width / pageAspect(page, doc.assets));
  const hostRef = useRef<HTMLDivElement>(null);
  const inkRef = useRef<HTMLCanvasElement>(null);
  // 형광펜이 있으면 화면처럼 스티커 → 형광펜(곱하기) → 펜·글상자로 캔버스를 나눈다
  const hlRef = useRef<HTMLCanvasElement>(null);
  const underRef = useRef<HTMLCanvasElement>(null);
  const hasMarks = strokes.some(isHighlighter);
  const splitStickers = hasMarks && stickersOf(page).length > 0;
  const [visible, setVisible] = useState(false);
  const [inView, setInView] = useState(false);
  const [src, setSrc] = useState<string | null>(null);

  // 화면에 보일 때만 PDF 축소 이미지를 만든다 (쪽이 많은 PDF 대비). HTML 미리보기는 보이는 동안만 실행한다
  useEffect(() => {
    const el = hostRef.current!;
    const io = new IntersectionObserver(
      ([entry]) => {
        setInView(entry.isIntersecting);
        if (entry.isIntersecting) setVisible(true);
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || page.kind !== "pdf") return;
    const asset = pdfAsset(doc.assets, page.asset);
    if (!asset) return;
    let cancelled = false;
    const part = isGrown(page) ? baseRect(page.cut) : page.cut?.frame;
    if (part === null) {
      setSrc(null);
      return;
    }
    thumbnailFor(asset.doc, asset.id, page.pageIndex, part === undefined || within(FULL_FRAME, part) ? undefined : part)
      .then((url) => !cancelled && setSrc(url))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [visible, page, doc.assets]);

  // 필기·글상자 그리기 (v0.67.3): 화면에 한 번이라도 보인 썸네일만, 처음이 아니면 획이 바뀐 뒤 잠깐 쉬었다 — 펜을 뗀 직후의 스크롤·키 입력과
  // 겹치지 않게 (0.67.2까지는 획마다 바로, 안 보이는 쪽까지 모든 획을 다시 계산했다)
  const paintedOnce = useRef(false);
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    const paint = () => {
      const dpr = window.devicePixelRatio || 1;
      const prepare = (canvas: HTMLCanvasElement | null) => {
        if (!canvas) return null;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        const c = canvas.getContext("2d")!;
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        return c;
      };
      const ctx = prepare(inkRef.current)!;
      const marks = prepare(hlRef.current);
      const under = prepare(underRef.current) ?? ctx;
      const size = { width, height };
      // 화면과 같은 순서: 스티커(그림을 불러온 뒤) → 형광펜 → 펜 → 텍스트 상자
      paintStickers(under, page, doc.assets, size, () => !cancelled)
        .catch(() => undefined)
        .then(() => loadBoxFonts(boxesOf(page)))
        .then(() => {
          if (cancelled) return;
          if (marks) paintHighlighters(marks, strokes, size);
          for (const s of strokes) if (!isHighlighter(s)) fillStroke(ctx, s, size);
          paintBoxes(ctx, page, doc.pages, doc.hidden, size);
        });
    };
    const t = paintedOnce.current ? window.setTimeout(paint, THUMB_INK_DELAY) : 0;
    if (!paintedOnce.current) paint();
    paintedOnce.current = true;
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [visible, strokes, width, height, page, doc.pages, doc.hidden, doc.assets]);

  // 가위로 자른 페이지 (v0.77): 바탕은 자르기 전 크기로 놓고, 자른 모양만 남긴다 (움직이지 않는 그림이라 CSS 마스크로)
  const f = page.cut?.frame;
  const full = f ? { width: width / f.w, height: height / f.h } : { width, height };
  const put = (r: { x: number; y: number; w: number; h: number }) =>
    f ? ({ left: (r.x - f.x) * full.width, top: (r.y - f.y) * full.height, right: "auto", bottom: "auto", width: r.w * full.width, height: r.h * full.height } as const) : undefined;
  // 늘린 페이지 (v1.1): 바탕은 제자리에(자른 뒤 늘렸으면 바탕 네모만 보이게), 무늬는 늘린 곳까지
  const grown = isGrown(page);
  const base = baseRect(page.cut);
  const area = grown && f ? union(FULL_FRAME, f) : undefined;
  const hidden = base && page.cut?.sheet ? { clipPath: `inset(${base.y * 100}% ${(1 - base.x - base.w) * 100}% ${(1 - base.y - base.h) * 100}% ${base.x * 100}%)` } : undefined;
  const mask = useMemo(() => (page.cut ? cutMaskUrl(page.cut, { width, height }) : undefined), [page.cut, width, height]);
  // 템플릿 무늬 (v0.45)
  const tpl =
    page.kind === "blank"
      ? templateUrl(page.background, Math.round((full.width / Math.max(1, full.height)) * 1000) / 1000, { stroke: Math.max(1, 250 / Math.max(1, full.width)), spacing: 1 }, area)
      : null;
  return (
    <div
      ref={hostRef}
      className={`thumb-page${page.cut ? " cut" : ""}`}
      style={{ width, height, backgroundImage: tpl && !f ? `url("${tpl}")` : undefined, ...(mask ? { maskImage: mask, WebkitMaskImage: mask } : {}) }}
    >
      {tpl && f && <img src={tpl} alt="" draggable={false} style={put(area ?? FULL_FRAME)} />}
      {src && <img src={src} alt="" draggable={false} style={grown && base ? put(base) : undefined} />}
      {page.kind === "image" && base && mediaAsset(doc.assets, page.asset) && (
        <img src={mediaAsset(doc.assets, page.asset)!.url} alt="" draggable={false} decoding="async" style={f && { ...put(FULL_FRAME), ...hidden }} />
      )}
      {page.kind === "video" && <VideoThumb page={page} doc={doc} />}
      {page.kind === "html" && <HtmlThumb page={page} doc={doc} width={width} run={live && inView} />}
      {page.kind === "youtube" && <YouTubeThumb page={page} />}
      {page.kind === "url" && <UrlThumb page={page} docId={doc.id} />}
      {splitStickers && <canvas ref={underRef} style={{ width, height }} />}
      {hasMarks && <canvas ref={hlRef} style={{ width, height, ...HIGHLIGHT_LAYER_STYLE }} />}
      <canvas ref={inkRef} style={{ width, height }} />
    </div>
  );
});

/**
 * HTML 페이지: 실제 화면을 작게 실행해 보여 준다 (스크립트만 허용, 누름·소리·팝업 없음).
 * 못 그리거나 보이지 않을 때는 아이콘 카드, 아래에 파일 이름.
 */
function HtmlThumb({ page, doc, width, run }: { page: Extract<Page, { kind: "html" }>; doc: DocState; width: number; run: boolean }) {
  const asset = htmlAsset(doc.assets, page.asset);
  const screen = VIRTUAL_SCREEN[page.aspect];
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!run) setLoaded(false);
  }, [run]);
  return (
    <span className={`thumb-html${loaded ? " loaded" : ""}`}>
      {!loaded && (
        <span className="thumb-web">
          <FileCode2 size={22} />
        </span>
      )}
      {run && asset && (
        <iframe
          className="thumb-frame"
          title=""
          aria-hidden="true"
          tabIndex={-1}
          srcDoc={asset.html}
          sandbox="allow-scripts"
          style={{ width: screen.width, height: screen.height, transform: `scale(${width / screen.width})` }}
          onLoad={() => setLoaded(true)}
        />
      )}
      <span className="thumb-label">
        <FileCode2 size={10} />
        {asset?.name ?? "HTML"}
      </span>
    </span>
  );
}

/**
 * 웹 주소 페이지: 안드로이드 앱이 찍어 둔 실제 화면, 없으면 사이트 아이콘과 주소.
 * (다른 사이트를 썸네일에서 따로 실행하지 않는다 — 설문·퀴즈 앱이 한 번 더 열려 세션이 겹칠 수 있음)
 */
function UrlThumb({ page, docId }: { page: Extract<Page, { kind: "url" }>; docId: string }) {
  const preview = usePreview(docId, page.id);
  const host = hostOf(page.url);
  const [iconFailed, setIconFailed] = useState(false);
  if (preview) {
    return (
      <span className="thumb-html loaded">
        <img className="thumb-shot" src={preview} alt="" draggable={false} />
        <span className="thumb-label">
          <Globe size={10} />
          {host}
        </span>
      </span>
    );
  }
  return (
    <span className="thumb-web">
      {iconFailed ? (
        <Globe size={26} />
      ) : (
        <img className="thumb-favicon" src={`https://${host}/favicon.ico`} alt="" draggable={false} onError={() => setIconFailed(true)} />
      )}
      <span>{host}</span>
    </span>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/** 유튜브 썸네일(인터넷 필요). 못 불러오면 아이콘 카드 */
function YouTubeThumb({ page }: { page: Extract<Page, { kind: "youtube" }> }) {
  const [failed, setFailed] = useState(false);
  const src = youtubeThumbUrl(page);
  return (
    <span className="thumb-web youtube">
      {src && !failed && <img src={src} alt="" draggable={false} onError={() => setFailed(true)} />}
      <span className="thumb-play">
        <Play size={16} fill="currentColor" />
      </span>
      {(failed || !src) && <span>{page.videoId ? "유튜브 동영상" : "유튜브 재생목록"}</span>}
    </span>
  );
}

/** 동영상: 첫 장면 + 재생 표시 + 길이 */
function VideoThumb({ page, doc }: { page: Extract<Page, { kind: "video" }>; doc: DocState }) {
  const asset = mediaAsset(doc.assets, page.asset);
  return (
    <span className="thumb-web youtube">
      {asset?.poster ? <img src={asset.poster} alt="" draggable={false} /> : <Film size={26} />}
      <span className="thumb-play video">
        <Play size={16} fill="currentColor" />
      </span>
      {asset?.duration != null && <span className="thumb-duration">{formatDuration(asset.duration)}</span>}
      {!asset?.poster && <span>{asset?.name ?? "동영상"}</span>}
    </span>
  );
}

import { Spotlight } from "./Spotlight";
import { MousePointer2, PenLine } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { docFrameUrls, useShortLinks } from "../lib/shortLinks";
import { stepVisible, visiblePosition } from "../doc/pages";
import { isInteractivePage, mediaAsset, pageAspect, pdfAsset, type BlankBackground as BlankBg, type DocState, type InteractivePage, type Page, type PageCut } from "../doc/types";
import { fitPage, type PageSize } from "../ink/geometry";
import { InkCanvas } from "../ink/InkCanvas";
import type { ShapeTool } from "../ink/shapes";
import type { PenNib, Stroke, Tool } from "../ink/types";
import type { StabilizeLevel } from "../ink/smoothing";
import { PdfPageView } from "../pdf/PdfPageView";
import { PageNav } from "./PageNav";
import { useViewportGestures } from "./useViewportGestures";
import { baseRect, FULL_FRAME, isGrown, union } from "../doc/pageCut";
import { setZoomPending, zoomRendered } from "./viewMotion";
import { usePenNear } from "../lib/penNear";
import { shiftedView } from "../ink/shift";
import { useWebScroll, type WebScroll } from "./webScroll";
import { NATIVE_PAGE, onFramePinch, setNativePinchZone } from "./frameInput";
import { fingerOperatesWeb, isNativeApp } from "../lib/platform";
import type { EraserMode, EraserTarget } from "../ink/eraser";
import type { LayerId } from "../doc/layers";
import type { PenButtonAction } from "../ink/penButton";
import { CutCover, cutClass } from "./CutCover";
import { WebStage } from "./WebStage";
import { templateUrl } from "../doc/templates";
import { useLongPressMenu } from "./useLongPressMenu";

interface Props {
  doc: DocState;
  pageIndex: number;
  strokes: Stroke[];
  tool: Tool;
  color: string;
  width: number;
  eraserSize: number;
  /** 지우개가 지울 것 (v0.32) */
  eraserTarget?: EraserTarget;
  eraserMode?: EraserMode;
  /** 지금 레이어·그 레이어만 지우기 (v1.6, InkCanvas) */
  layer?: LayerId;
  eraserLayer?: LayerId;
  /** 펜 바 펜 설정 (v0.33): 형광펜 곧게 긋기 · 펜 고른 굵기 */
  straightLine?: boolean;
  fixedWidth?: boolean;
  /** 펜 종류·불투명도 (v0.41) */
  nib?: PenNib;
  opacity?: number;
  /** 손떨림 보정 세기 (v0.42) */
  stabilize?: StabilizeLevel;
  /** S펜 버튼 동작 (v0.33) */
  penButton?: PenButtonAction;
  buttonHighlighter?: { color: string; width: number; straight?: boolean };
  fingerDraw: boolean;
  lowLatency: boolean;
  /** 도형 보정·필기 보정 (InkCanvas) */
  straighten?: boolean;
  /** 도형 보정 "뗄 때마다" (v0.68) */
  shapeOnLift?: boolean;
  beautify?: boolean;
  /** HTML·URL 페이지의 판서/조작 모드 (SPEC F6). 조작 모드면 터치·펜이 웹앱으로 간다. */
  webMode: "interact" | "ink";
  onCommit: (strokes: Stroke[], how?: "retract") => void;
  /** 펜 두 번 톡 (v0.67) → 펜 원형 메뉴 */
  onPenDoubleTap?: (clientX: number, clientY: number) => void;
  /** HTML 페이지 웹앱이 스크롤돼 필기를 옮겨 그리는 만큼이 바뀌면 (v0.36: 도형 고르기·AI로 보내기가 화면 좌표를 맞추려고) */
  onInkShift?: (pageId: string, scroll: WebScroll) => void;
  onNavigate: (delta: 1 | -1) => void;
  onPdfRendered?: (ms: number) => void;
  /** 강의 모드: 여백 없이 화면 가득 페이지를 키운다 */
  lecture?: boolean;
  /** 스포트라이트 반지름 (화면 px, v0.28). 없으면 끔 */
  spotlight?: number | null;
  /** 페이지 넘기기 바에 덧붙일 버튼 (강의 모드 도구) */
  navExtra?: ReactNode;
  /** 웹 페이지별 새로고침 횟수 (바뀌면 다시 불러온다) */
  webReloads?: Record<string, number>;
  /** 필기를 잠시 끈다 (텍스트 모드) */
  inkOff?: boolean;
  /** 페이지 위, 필기층 아래에 그릴 것 (이미지 스티커). 페이지 크기를 받는다 */
  pageUnderlay?: (size: PageSize) => ReactNode;
  /** 페이지 위, 필기층 위에 그릴 것 (텍스트 상자·링크). 페이지 크기를 받는다 */
  pageOverlay?: (size: PageSize) => ReactNode;
  /** 펜·손가락으로 길게 누르기, 마우스 오른쪽 클릭 → 메뉴 */
  onLongPress?: (p: LongPress) => void;
  /** 펜 길게 누르기를 받을지 (지우개로 지우는 중에는 받지 않는다) */
  penLongPress?: boolean;
  /** 판서 모드의 웹 페이지를 손가락으로 톡 눌렀을 때 (손가락 필기가 꺼져 있으면 웹앱이 반응하지 않으므로 조작 모드로) */
  onFingerTapWeb?: () => void;
  /** 페이지 영역 위에 떠 있는 것들 (펜 팔레트, 디버그 패널) */
  children?: ReactNode;
  /** 멈춰서 도형·직선이 된 획 (고를 수 있게) */
  onShapeDrawn?: (strokeId: string) => void;
  /** 도형 모드 (InkCanvas) */
  shapeTool?: ShapeTool | null;
  /** 올가미 (v0.43, InkCanvas): 둘러싼 자리 (페이지 px, 화면에 보이는 좌표) */
  onLasso?: (poly: [number, number][], tap: boolean, scissors: boolean) => void;
}

import type { LongPress } from "./useLongPressMenu";
export type { LongPress };

/** 페이지 둘레 여백 (강의 모드는 0) */
const PAGE_MARGIN = 16;
/** 넘겼다 돌아와도 상태가 유지되도록 열어 둘 웹 페이지 수 (메모리 보호) */
const KEEP_ALIVE = 3;

// 가운데 페이지 영역: 페이지(PDF·빈 페이지·웹앱) + 필기층 + 손가락 확대·넘김 + 이전/다음 버튼
export function PageView(props: Props) {
  const { doc, pageIndex } = props;
  const page = doc.pages[pageIndex];
  const areaRef = useRef<HTMLElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [renderZoom, setRenderZoom] = useState(1);
  const zoomTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // 웹앱·동영상 페이지: 판서/조작 모드가 있고, 넘겼다 돌아와도 상태가 유지된다
  const web = isInteractivePage(page);
  const inkActive = !props.inkOff && (!web || props.webMode === "ink");
  // 펜은 판서, 손가락은 조작 (v0.35, 안드로이드 앱): 웹 페이지 판서 모드에서 S펜이 멀면 필기층을 비켜 손가락이 웹앱으로 바로 간다
  const fingerToWeb = web && inkActive && props.webMode === "ink" && !props.fingerDraw && fingerOperatesWeb;
  const penIsNear = usePenNear(fingerToWeb);
  const passFingers = fingerToWeb && !penIsNear;

  // HTML 페이지 필기는 웹앱 문서에 붙는다 (v0.36): 저장은 문서 좌표, 화면에는 웹앱이 스크롤된 만큼 옮겨 그린다
  const scroll = useWebScroll(page?.kind === "html" ? page.id : null);
  const view = useMemo(() => shiftedView(props.strokes, scroll.x, scroll.y), [props.strokes, scroll.x, scroll.y]);
  const viewRef = useRef(view);
  viewRef.current = view;
  const commitRef = useRef(props.onCommit);
  commitRef.current = props.onCommit;
  const onCommit = useCallback((next: Stroke[], how?: "retract") => commitRef.current(viewRef.current.back(next), how), []);
  const inkShiftRef = useRef(props.onInkShift);
  inkShiftRef.current = props.onInkShift;
  useEffect(() => {
    if (page) inkShiftRef.current?.(page.id, scroll);
  }, [page?.id, scroll]);

  useLayoutEffect(() => {
    const el = areaRef.current!;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setArea({ width: Math.floor(width), height: Math.floor(height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const aspect = page ? pageAspect(page, doc.assets) : 210 / 297;
  const margin = props.lecture ? 0 : PAGE_MARGIN;
  const size: PageSize = useMemo(() => fitPage(area.width, area.height, aspect, margin), [area.width, area.height, aspect, margin]);

  // ── 길게 누르기 ────────────────────────────────────────
  const ring = useLongPressMenu(areaRef, {
    onLongPress: props.onLongPress,
    penLongPress: props.penLongPress,
    fingerWriting: props.fingerDraw,
    // 손가락이 웹앱으로 가는 앱(v0.35)에서는 모드를 바꾸지 않는다
    onFingerTap: web && props.webMode === "ink" && !props.fingerDraw && !fingerOperatesWeb ? props.onFingerTapWeb : undefined,
  });

  const onZoomEnd = useCallback((z: number) => {
    clearTimeout(zoomTimer.current);
    zoomTimer.current = undefined;
    // 원래 크기로 돌아가면(페이지 전환 포함) 바로, 확대는 연달아 할 때마다 다시 그리지 않도록 잠깐 기다린다
    if (z <= 1.01) {
      setRenderZoom(1);
      setZoomPending(false);
      return;
    }
    // 기다리는 동안은 화면 멈춤 알림을 미루고 바뀐 배율로 그린 바로 뒤에 한 번 (v0.76.2, 이어 보기와 같게)
    setZoomPending(true);
    zoomTimer.current = setTimeout(() => {
      zoomTimer.current = undefined;
      flushSync(() => setRenderZoom(Math.round(z * 4) / 4));
      zoomRendered();
    }, 250);
  }, []);
  /** 손가락이 다시 닿으면 기다리던 다시 그리기를 미룬다 (v0.76.2) — 손을 뗄 때 onZoomEnd가 다시 부른다 */
  const deferZoomRender = useCallback((): boolean => {
    if (zoomTimer.current === undefined) return false;
    clearTimeout(zoomTimer.current);
    zoomTimer.current = undefined;
    setZoomPending(false);
    return true;
  }, []);
  // 기다리는 중에 화면이 닫히면 멈춤 알림을 더 미루지 않는다
  useEffect(() => () => void deferZoomRender(), [deferZoomRender]);

  const { onNavigate } = props;
  const { externalPinch } = useViewportGestures({
    areaRef,
    pageRef,
    page: size,
    area,
    fingerDraw: props.fingerDraw,
    resetKey: page?.id ?? "",
    // 웹앱 안의 스와이프와 겹치지 않도록 HTML·URL 페이지에서는 쓸어 넘기기를 끈다 (SPEC R3)
    swipe: !web,
    onSwipe: onNavigate,
    onZoomEnd,
    deferZoomRender,
  });

  // HTML 페이지 웹앱 위의 두 손가락 → 페이지 확대·축소 (v0.38: 액자 안 터치라 안내 스크립트가 알려 준다)
  const pageIdRef = useRef(page?.id);
  pageIdRef.current = page?.id;
  useEffect(
    () =>
      onFramePinch((p) => {
        if (p.pageId === pageIdRef.current || p.pageId === NATIVE_PAGE) externalPinch(p.phase, p.a, p.b);
      }),
    [externalPinch],
  );
  // 다른 사이트(웹 주소·유튜브) 페이지 (v0.39): 그 페이지 영역의 두 손가락은 안드로이드 앱이 가져가 알려 준다
  const crossSite = isNativeApp && (page?.kind === "url" || page?.kind === "youtube");
  useEffect(() => {
    if (!crossSite) return;
    const r = areaRef.current?.getBoundingClientRect();
    setNativePinchZone(r ? { left: r.left, top: r.top, width: r.width, height: r.height } : null);
    return () => setNativePinchZone(null);
  }, [crossSite, area.width, area.height, props.lecture]);

  // 앞뒤(숨긴 쪽 제외) PDF 쪽을 미리 그려 둔다
  const prefetch = useMemo(() => {
    const list: NonNullable<Parameters<typeof PdfPageView>[0]["prefetch"]> = [];
    if (!page) return list;
    for (const delta of [1, -1] as const) {
      const id = stepVisible(doc.pages, doc.hidden, page.id, delta);
      const p = doc.pages.find((x) => x.id === id);
      if (p?.kind !== "pdf") continue;
      const asset = pdfAsset(doc.assets, p.asset);
      const part = basePart(p.cut, fitPage(area.width, area.height, pageAspect(p, doc.assets), margin));
      if (!asset || !part) continue;
      list.push({
        doc: asset.doc,
        assetId: asset.id,
        pageIndex: p.pageIndex,
        size: part.size,
        crop: part.crop,
      });
    }
    return list;
  }, [doc, page, area.width, area.height, margin]);

  // 최근에 본 웹 페이지 몇 개는 iframe을 닫지 않고 숨겨 둔다.
  // iframe은 DOM에서 자리를 옮기면 다시 불러오므로, 그리는 순서는 처음 연 순서로 고정하고
  // "최근 사용"은 시각(used)으로만 따로 관리한다.
  const [alive, setAlive] = useState<{ id: string; used: number }[]>([]);
  const aliveIds = alive.map((a) => a.id);
  if (web && !aliveIds.includes(page.id)) aliveIds.push(page.id);
  useEffect(() => {
    if (!isInteractivePage(page)) return;
    setAlive((prev) => {
      const now = performance.now();
      const next = prev.some((a) => a.id === page.id)
        ? prev.map((a) => (a.id === page.id ? { id: a.id, used: now } : a))
        : [...prev, { id: page.id, used: now }];
      if (next.length <= KEEP_ALIVE) return next;
      const oldest = next.reduce((m, a) => (a.used < m.used ? a : m));
      return next.filter((a) => a !== oldest);
    });
  }, [page]);
  const alivePages = aliveIds
    .map((id) => doc.pages.find((p) => p.id === id))
    .filter((p): p is InteractivePage => isInteractivePage(p));

  // 안드로이드 앱이 미리 알아 둘 웹 주소 페이지 주소들 (띄우기 거부 머리글 처리)
  // 짧은 지도 공유 주소는 앱이 실제 주소를 알아낸 뒤에, 삽입용으로 만든 주소(구글 지도)는 앱이 대신 받아 오지 않게 빼고 알린다
  const shortLinks = useShortLinks(useMemo(() => doc.pages.flatMap((p) => (p.kind === "url" ? [p.url] : [])), [doc.pages]));
  const frameUrls = useMemo(
    () => docFrameUrls(doc.pages),
    // shortLinks: 짧은 링크의 실제 주소를 알게 되면 다시 계산
    [doc.pages, shortLinks],
  );

  const pos = page ? visiblePosition(doc.pages, doc.hidden, page.id) : { index: -1, count: 0 };
  const hasPrev = !!page && stepVisible(doc.pages, doc.hidden, page.id, -1) !== null;
  const hasNext = !!page && stepVisible(doc.pages, doc.hidden, page.id, 1) !== null;

  return (
    <main className={`page-area${props.lecture ? " lecture" : ""}`} ref={areaRef}>
      {page && size.width > 0 && (
        <div
          ref={pageRef}
          className={`page current${web ? ` web ${props.webMode}` : ""}${cutClass(page.cut)}`}
          data-page-id={page.id}
          style={{ width: size.width, height: size.height }}
        >
          <PageBackground page={page} doc={doc} size={size} zoom={renderZoom} prefetch={prefetch} onRendered={props.onPdfRendered} />
          <WebStage pages={alivePages} currentId={page.id} assets={doc.assets} size={size} reloads={props.webReloads} frameUrls={frameUrls} docId={doc.id} />
          {props.pageUnderlay?.(size)}
          <InkCanvas
            key={props.lowLatency ? "ll" : "std"}
            page={size}
            zoom={renderZoom}
            strokes={view.strokes}
            tool={props.tool}
            color={props.color}
            width={props.width}
            eraserSize={props.eraserSize}
            eraserTarget={props.eraserTarget}
            eraserMode={props.eraserMode}
            layer={props.layer}
            eraserLayer={props.eraserLayer}
            straightLine={props.straightLine}
            fixedWidth={props.fixedWidth}
            nib={props.nib}
            opacity={props.opacity}
            stabilize={props.stabilize}
            penButton={props.penButton}
            buttonHighlighter={props.buttonHighlighter}
            fingerDraw={props.fingerDraw}
            lowLatency={props.lowLatency}
            straighten={props.straighten}
            shapeOnLift={props.shapeOnLift}
            beautify={props.beautify}
            active={inkActive}
            passFingers={passFingers}
            onCommit={onCommit}
            onShapeDrawn={props.onShapeDrawn}
            onPenDoubleTap={props.onPenDoubleTap}
            shapeTool={props.shapeTool}
            onLasso={props.onLasso}
          />
          {page.cut && <CutCover cut={page.cut} size={size} />}
          {props.pageOverlay?.(size)}
          {web && (
            <div className="web-mode-chip" aria-hidden="true">
              {props.webMode === "ink" ? <PenLine size={13} /> : <MousePointer2 size={13} />}
              {props.webMode !== "ink" ? "조작 모드" : fingerToWeb ? "펜 판서 · 손 조작" : "판서 모드"}
            </div>
          )}
        </div>
      )}

      {props.spotlight ? <Spotlight radius={props.spotlight} /> : null}
      {(doc.pages.length > 1 || props.navExtra) && (
        <PageNav
          label={pos.index < 0 ? "숨긴 페이지" : `${pos.index + 1} / ${pos.count}`}
          hasPrev={hasPrev}
          hasNext={hasNext}
          onNavigate={onNavigate}
          extra={props.navExtra}
        />
      )}

      {ring && <span className="press-ring" style={{ left: ring.x, top: ring.y, animationDuration: `${ring.ms}ms` }} aria-hidden="true" />}

      {props.children}
    </main>
  );
}

export function PageBackground({
  page,
  doc,
  size,
  zoom,
  prefetch,
  onRendered,
}: {
  page: Page;
  doc: DocState;
  size: PageSize;
  zoom: number;
  prefetch: Parameters<typeof PdfPageView>[0]["prefetch"];
  onRendered?: (ms: number) => void;
}) {
  if (page.kind === "blank") {
    return (
      <CutFrame cut={page.cut} size={size} paper>
        {(full, area) => <BlankBackground background={page.background} size={full} area={area} />}
      </CutFrame>
    );
  }
  if (page.kind === "image") {
    const asset = mediaAsset(doc.assets, page.asset);
    return asset ? (
      <CutFrame cut={page.cut} size={size}>
        {() => <img className="image-page" src={asset.url} alt={asset.name} draggable={false} />}
      </CutFrame>
    ) : (
      <div className="page-placeholder">원본 이미지를 찾을 수 없습니다</div>
    );
  }
  // 웹앱·동영상 페이지는 WebStage가 그린다
  if (page.kind !== "pdf") return null;
  const asset = pdfAsset(doc.assets, page.asset);
  if (!asset) return <div className="page-placeholder">원본 PDF를 찾을 수 없습니다</div>;
  const part = basePart(page.cut, size);
  // 새로 늘린 종이만 잘라 낸 페이지: 바탕이 없다
  if (!part) return null;
  // 늘린 페이지 (v1.1): PDF 쪽은 제자리에, 둘레는 페이지의 흰 종이. 늘릴 때 쪽을 새로 그리지 않게 늘 이 자리 상자에 넣는다
  return (
    <div style={{ position: "absolute", left: part.x, top: part.y, ...part.size }}>
      <PdfPageView
        doc={asset.doc}
        assetId={asset.id}
        pageIndex={page.pageIndex}
        size={part.size}
        crop={part.crop}
        zoom={zoom}
        prefetch={prefetch}
        onRendered={onRendered}
      />
    </div>
  );
}

/** 이 페이지에서 PDF 쪽이 놓일 자리(페이지 px)와 그릴 부분. 바탕이 보이지 않으면 null */
function basePart(cut: PageCut | undefined, size: PageSize): { crop?: PageCut["frame"]; size: PageSize; x: number; y: number } | null {
  if (!cut) return { size, x: 0, y: 0 };
  if (!isGrown({ cut })) return { crop: cut.frame, size, x: 0, y: 0 };
  const b = baseRect(cut);
  if (!b) return null;
  const fw = size.width / cut.frame.w;
  const fh = size.height / cut.frame.h;
  return {
    crop: b.x === 0 && b.y === 0 && b.w === 1 && b.h === 1 ? undefined : b,
    size: { width: b.w * fw, height: b.h * fh },
    x: (b.x - cut.frame.x) * fw,
    y: (b.y - cut.frame.y) * fh,
  };
}

/**
 * 가위로 자른 페이지(v0.77)의 바탕: 자르기 전 크기로 놓고 남은 틀만 보이게.
 * 늘린 페이지(v1.1): 그림은 원래 자리에(자른 뒤 늘렸으면 바탕 네모만), paper(빈 페이지의 무늬)는 늘린 곳까지 이어서 — 그때 area가 무늬를 그릴 곳
 */
export function CutFrame({ cut, size, paper, children }: { cut?: PageCut; size: PageSize; paper?: boolean; children: (full: PageSize, area?: PageCut["frame"]) => ReactNode }) {
  if (!cut) return children(size);
  const f = cut.frame;
  const full = { width: size.width / f.w, height: size.height / f.h };
  const grown = isGrown({ cut });
  const area = grown && paper ? union(FULL_FRAME, f) : FULL_FRAME;
  const box = { width: area.w * full.width, height: area.h * full.height };
  const clip = grown && !paper && cut.sheet ? baseRect(cut) : undefined;
  if (clip === null) return null;
  const at = clip ?? f;
  return (
    <div className="cut-frame" style={clip ? { inset: "auto", left: (clip.x - f.x) * full.width, top: (clip.y - f.y) * full.height, width: clip.w * full.width, height: clip.h * full.height } : undefined}>
      <div style={{ position: "absolute", left: (area.x - at.x) * full.width, top: (area.y - at.y) * full.height, ...box }}>{children(grown && paper ? full : box, grown && paper ? area : undefined)}</div>
    </div>
  );
}

/** size: 원래 페이지의 크기 (area가 있으면 그 밖까지 넓혀 채운다) */
export function BlankBackground({ background, size, area }: { background: BlankBg; size: PageSize; area?: PageCut["frame"] }) {
  // 템플릿 무늬 (v0.45): 페이지 가로 1000 기준 SVG를 페이지에 맞춰 늘림 (벡터라 확대해도 또렷)
  const aspect = size.height > 0 ? size.width / size.height : 1;
  const url = useMemo(() => templateUrl(background, Math.round(aspect * 1000) / 1000, undefined, area), [background, aspect, area?.x, area?.y, area?.w, area?.h]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className={`blank-page ${background}`} style={url ? { backgroundImage: `url("${url}")` } : undefined} />;
}

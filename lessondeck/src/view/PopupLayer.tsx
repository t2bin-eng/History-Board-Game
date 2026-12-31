import { Eraser, ExternalLink, Maximize2, PenLine, PencilLine, Redo2, Undo2, X } from "lucide-react";
import { setLiveIcon } from "./liveIcon";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { inkToFrame, inkToStore } from "../doc/popupInk";
import { bigSticker, cropOf, opensBig, POPUP_BAR_ROOM, popupRect, shownSticker, stickerHeight, stickersOf } from "../doc/stickers";
import { mediaAsset, type Asset, type MediaAsset, type Page, type Sticker } from "../doc/types";
import type { PageSize } from "../ink/geometry";
import type { Stroke } from "../ink/types";
import { onBackPress } from "../lib/nativeShell";
import { playBadgeSize, stickerBox } from "./stickerGeometry";
import { StickerView } from "./StickerLayer";
import { VideoPlayer } from "./VideoPlayer";

// 팝업 그림 (v0.27, SPEC 5장 stickers "팝업 그림"): 페이지에는 작은 아이콘, 누르면 그 페이지 위에 크게.
// 동영상 스티커(v0.82)도 여기서: 아이콘이든 큰 장면 그림이든 누르면 크게 재생한다.
// 아이콘은 누를 수 있어야 해서 필기층 위(글상자 층 위)에 그린다. 텍스트 모드·스티커를 고친 중에는 누름이 지나가 고르기가 된다.

interface Props {
  page: Page;
  assets: Record<string, Asset>;
  size: PageSize;
  /** 고치는 중인 스티커의 지금 모양 (끄는 중 등) */
  live?: Sticker | null;
  /** false면 아이콘을 눌러도 열지 않는다 (텍스트 모드, 무엇을 고르는 중) */
  interactive: boolean;
  /** 아이콘을 끌어 옮김 (v0.50.1): 왼쪽 위 자리 (페이지 대비) */
  onMoveIcon?: (id: string, x: number, y: number) => void;
  /** 화살표를 내는 중인 팝업 그림 (v0.52): 그 아이콘에 표시 */
  connectFrom?: string | null;
  /** 크게 본 그림 위 판서 (v0.64): 틀을 페이지로 삼은 필기층. 없으면 보기만 */
  ink?: PopupInk;
  /** 이 문서의 웹 주소 사이트들 (동영상 스티커가 웹 페이지를 띄울 때, v0.82) */
  frameUrls?: string[];
  /** 이 팝업을 열어 달라는 부탁 (새 객체일 때마다 한 번, v0.82) */
  openReq?: { id: string } | null;
  /** 크게 연 것이 바뀌면 (v1.6 교실 화면에 같이 띄우려고) */
  onOpen?: (id: string | null) => void;
  /** 교실 화면 (v1.6): 교사가 연 것을 그대로 연다. 재생기는 띄우지 않고 장면 그림만 */
  follow?: { id: string | null };
}

const NO_URLS: string[] = [];

/** 크게 본 그림 위 판서 (v0.64, SPEC 5장 stickers "크게 본 그림 위 판서") */
export interface PopupInk {
  /** 필기층 (InkCanvas): 틀 기준 획·틀 크기(px)·확대·굵기 배율(페이지 화면 가로 ÷ 틀 가로 — 펜이 페이지에서와 같은 굵기로 보이게) */
  render: (a: { strokes: Stroke[]; page: PageSize; zoom: number; scale: number; onCommit: (strokes: Stroke[]) => void }) => ReactNode;
  /** 지금 도구로 펜(마우스)·손가락이 판서하는지 — 아니면 그 누름은 그림 확대·이동 */
  pen: boolean;
  finger: boolean;
  /** 그림 기준으로 바꾼 판서 저장 (비었으면 빈 배열) */
  onChange: (id: string, ink: Stroke[]) => void;
  /** 단추 줄의 펜 바·지우개 (v0.80): 강의 모드처럼 도구 막대가 없어도 고를 수 있게 */
  tools?: { palette: boolean; onPalette: () => void; erasing: boolean; onEraser: () => void; color: string };
}

/** 펜 바 옆에 띄울 자리 (화면 px). 이보다 좁은 화면에서는 비키지 않고 겹쳐 둔다 */
const PALETTE_GAP = 14;
const PALETTE_ROOM_MIN_W = 620;

/** 펜 바가 가장자리에 있으면 그림이 비켜 줄 폭 (가운데로 옮겨 두었으면 그대로 겹친다) */
function paletteRoom(area: HTMLElement): { left: number; right: number } {
  const none = { left: 0, right: 0 };
  const bar = area.querySelector<HTMLElement>(":scope > .pen-palette, .pen-palette");
  const a = area.getBoundingClientRect();
  const r = bar?.getBoundingClientRect();
  if (!r?.width || a.width < PALETTE_ROOM_MIN_W) return none;
  const mid = (r.left + r.width / 2 - a.left) / a.width;
  if (mid < 0.25) return { left: r.right - a.left + PALETTE_GAP, right: 0 };
  if (mid > 0.75) return { left: 0, right: a.right - r.left + PALETTE_GAP };
  return none;
}

/** 이만큼 넘게 움직이면 누름이 아니다 (넘기기·필기) */
const TAP_SLOP = 10;
const OPEN_MS = 320;
const CLOSE_MS = 240;
/** 열린 직후 이 시간 안의 바깥 누름은 닫기로 치지 않는다 (손가락 톡 뒤에 따라오는 클릭이 새로 깔린 배경에 떨어짐, v0.28.1) */
const CLOSE_GUARD_MS = 450;

export function PopupLayer({ page, assets, size, live, interactive, onMoveIcon, connectFrom, ink, frameUrls = NO_URLS, openReq = null, onOpen, follow }: Props) {
  const list = stickersOf(page).filter(opensBig);
  const [open, setOpen] = useState<string | null>(null);
  const press = useRef<{ id: string; pointer: number; x: number; y: number; long: boolean; sx: number; sy: number; moved: boolean } | null>(null);
  /** 끌어 옮기는 중인 아이콘의 자리 (v0.50.1) */
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const layerRef = useRef<HTMLDivElement>(null);

  // 다른 쪽으로 넘어가면 닫는다
  useEffect(() => setOpen(null), [page.id]);
  // 고른 동영상을 다시 누르면 (v0.82): 편집 틀이 위에 있으므로 편집 화면이 알려 준다
  const handled = useRef(openReq);
  useEffect(() => {
    if (openReq && openReq !== handled.current) setOpen(openReq.id);
    handled.current = openReq;
  }, [openReq]);
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  useEffect(() => onOpenRef.current?.(open), [open]);
  const followId = follow?.id;
  useEffect(() => {
    if (followId !== undefined) setOpen(followId);
  }, [followId, page.id]);
  // 길게 누르면 메뉴가 열리므로 그 누름으로는 열지 않는다
  useEffect(() => {
    const onLong = () => {
      if (press.current) press.current.long = true;
    };
    window.addEventListener("lessondeck:longpress", onLong);
    return () => window.removeEventListener("lessondeck:longpress", onLong);
  }, []);

  if (!list.length) return null;
  const opened = open ? list.find((s) => s.id === open) : undefined;

  const onDown = (s: Sticker, e: ReactPointerEvent) => {
    if (!interactive || e.button > 0) return;
    press.current = { id: s.id, pointer: e.pointerId, x: e.clientX, y: e.clientY, long: false, sx: s.x, sy: s.y, moved: false };
    // 잠긴 그림 (v0.57): 옮기지 않는다 — 톡은 그대로 크게 보기, 손가락으로 끌면 스크롤
    if (s.locked) return;
    // 끌어 옮길 수 있게 (빨리 끌어도 작은 아이콘 밖으로 빠지지 않게) 잡아 둔다
    try {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
    } catch {
      // 잡을 수 없는 포인터면 그냥 둔다
    }
  };
  // 아이콘 끌어 옮기기 (v0.50.1): 톡은 크게 보기, 10px 넘게 끌면 그 자리로 옮긴다 (0.50까지는 길게 눌러 고른 뒤에만 옮길 수 있었다)
  const onMove = (s: Sticker, e: ReactPointerEvent) => {
    const p = press.current;
    if (!p || p.id !== s.id || p.pointer !== e.pointerId || !onMoveIcon || s.locked) return;
    if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) <= TAP_SLOP) return;
    p.moved = true;
    p.long = true;
    const r = layerRef.current?.getBoundingClientRect();
    if (!r?.width || !r.height) return;
    const asset = mediaAsset(assets, s.asset);
    const icon = shownSticker(s, asset?.width || 4, asset?.height || 3);
    const w = icon.w;
    const h = stickerHeight(icon, asset?.width || 4, asset?.height || 3, r.width / r.height);
    const x = clamp(p.sx + (e.clientX - p.x) / r.width, 0, 1 - w);
    const y = clamp(p.sy + (e.clientY - p.y) / r.height, 0, Math.max(0, 1 - h));
    setDrag({ id: s.id, x, y });
    setLiveIcon({ id: s.id, x, y });
  };
  const onUp = (s: Sticker, e: ReactPointerEvent) => {
    const p = press.current;
    if (!p || p.id !== s.id || p.pointer !== e.pointerId) return;
    if (p.moved) {
      if (drag?.id === s.id && e.type === "pointerup") onMoveIcon?.(s.id, drag.x, drag.y);
      setDrag(null);
      setLiveIcon(null);
    }
    // 뗀 자리를 적어 두고, 여는 것은 뒤따르는 클릭에서 (손을 뗄 때 열면 손가락 톡의 클릭이 새로 깔린 배경에 떨어져 바로 닫혔다)
    if (e.type !== "pointerup" || Math.hypot(e.clientX - p.x, e.clientY - p.y) > TAP_SLOP) p.long = true;
  };
  const onClick = (s: Sticker) => {
    const p = press.current;
    press.current = null;
    if (!interactive || (p && (p.id !== s.id || p.long))) return;
    setOpen(s.id);
  };

  return (
    <div ref={layerRef} className={`popup-layer${interactive ? " interactive" : ""}`}>
      {list.map((s0) => {
        const s1 = live?.id === s0.id ? live : s0;
        const s = drag?.id === s0.id ? { ...s1, x: drag.x, y: drag.y } : s1;
        const asset = mediaAsset(assets, s.asset);
        const icon = shownSticker(s, asset?.width || 4, asset?.height || 3);
        const b = stickerBox(icon, asset, size);
        const badge = Math.round(Math.max(14, Math.min(24, Math.min(b.width, b.height) * 0.34)));
        const what = s.video ? "동영상 재생" : "크게 보기";
        return (
          <StickerView
            key={s.id}
            sticker={icon}
            assets={assets}
            size={size}
            className={`popup-icon${open === s.id ? " opened" : ""}${drag?.id === s.id ? " dragging" : ""}${connectFrom === s.id ? " connect-from" : ""}`}
            role={interactive ? "button" : undefined}
            aria-label={interactive ? `${s.locked ? "잠긴 " : ""}${s.video ? what : `그림 ${what}`}` : undefined}
            title={interactive ? (s.locked ? `눌러서 ${what} (잠김: 길게 눌러 풀기)` : `눌러서 ${what} · 끌어서 옮기기`) : undefined}
            data-no-gesture={interactive && onMoveIcon && !s.locked ? true : undefined}
            onPointerDown={(e) => onDown(s1, e)}
            onPointerMove={(e) => onMove(s1, e)}
            onPointerUp={(e) => onUp(s, e)}
            onPointerCancel={(e) => onUp(s, e)}
            onClick={(e) => {
              e.stopPropagation();
              onClick(s);
            }}
          >
            {s.video ? (
              <PlayBadge d={playBadgeSize(b, size)} />
            ) : (
              <span className="popup-badge" style={{ width: badge, height: badge }} aria-hidden="true">
                <Maximize2 size={Math.round(badge * 0.6)} strokeWidth={2.6} />
              </span>
            )}
          </StickerView>
        );
      })}
      {opened &&
        mediaAsset(assets, opened.asset) &&
        layerRef.current &&
        // 크게 보기는 페이지 영역(확대·이동되지 않는 화면)에 띄운다 (v0.51)
        createPortal(
          <PopupView
            key={opened.id}
            sticker={opened}
            asset={mediaAsset(assets, opened.asset)!}
            layer={layerRef.current}
            onClosed={() => setOpen(null)}
            ink={ink}
            assets={assets}
            frameUrls={frameUrls}
            still={!!follow}
          />,
          layerRef.current.closest<HTMLElement>(".page-area") ?? document.body,
        )}
    </div>
  );
}

/** 재생 표시 ▶ (stickerPaint의 것과 같은 모양) */
function PlayBadge({ d }: { d: number }) {
  return (
    <svg className="play-badge" width={d} height={d} viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="46.5" fill="rgba(20, 20, 20, 0.68)" stroke="rgba(255, 255, 255, 0.92)" strokeWidth="7" />
      <path d="M35 28 L75 50 L35 72 Z" fill="#fff" />
    </svg>
  );
}

/** 크게 본 그림: 아이콘 자리에서 커지며 나오고, 바깥·✕·Esc·뒤로 가기로 아이콘 자리로 작아지며 닫힌다 */
/** 크게 본 그림의 확대 한계 */
const MAX_IMG_ZOOM = 6;
const DOUBLE_TAP_MS = 300;

/**
 * 크게 보기 (v0.27, v0.51 화면 기준): 페이지 영역(확대·이동되지 않는 화면) 위에 화면 가로 92%·세로 88% 안에 가장 크게.
 * 0.50까지는 페이지 안에 그려 페이지를 확대한 채 열면 그림이 화면보다 커져 닫기 단추·바깥이 화면 밖으로 나가고,
 * 그림 위에서는 스크롤·확대도 되지 않아 빠져나올 수 없었다. 그림은 두 손가락으로 확대·이동, 두 번 톡으로 2.5배 ↔ 원래
 */
function PopupView({
  sticker: own,
  asset,
  layer,
  onClosed,
  ink,
  assets,
  frameUrls,
  still = false,
}: {
  sticker: Sticker;
  asset: MediaAsset;
  layer: HTMLElement;
  onClosed: () => void;
  ink?: PopupInk;
  assets: Record<string, Asset>;
  frameUrls: string[];
  still?: boolean;
}) {
  // 동영상은 자르기·뒤집기 없이 장면 전체로 (v0.82)
  const sticker = useMemo(() => bigSticker(own), [own]);
  const video = sticker.video;
  /** 재생기는 다 커진 뒤에 띄우고(커지는 동안은 장면 그림), 닫기 시작하면 바로 내린다 */
  const [playing, setPlaying] = useState(false);
  /** 동영상 위 판서 켜기: 꺼 두면 누름은 모두 재생기로 간다 */
  const [drawing, setDrawing] = useState(false);
  const toPlayer = !!video && !drawing;
  useEffect(() => {
    if (!video || still) return;
    const t = setTimeout(() => setPlaying(true), OPEN_MS);
    return () => clearTimeout(t);
  }, [video]);
  const frameRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<HTMLDivElement>(null);
  const closing = useRef(false);
  const openedAt = useRef(performance.now());
  type Box = { left: number; top: number; width: number; height: number };
  /** 화면(페이지 영역) 기준 자리: 아이콘 → 크게 */
  const measure = (): { from: Box; to: Box; radius: string } | null => {
    const area = layer.closest<HTMLElement>(".page-area") ?? document.body;
    const ar = area.getBoundingClientRect();
    const icon = layer.querySelector<HTMLElement>(`[data-sticker-id="${CSS.escape(sticker.id)}"]`);
    const ir = icon?.getBoundingClientRect();
    const big = popupRect(sticker, asset.width, asset.height, { width: ar.width, height: ar.height }, POPUP_BAR_ROOM, ink?.tools ? paletteRoom(area) : undefined);
    const from = ir ? { left: ir.left - ar.left, top: ir.top - ar.top, width: ir.width, height: ir.height } : { ...big };
    const radius = icon ? getComputedStyle(icon).borderRadius || "8px" : "8px";
    return { from, to: big, radius };
  };
  const [geo, setGeo] = useState<ReturnType<typeof measure>>(null);
  useLayoutEffect(() => {
    setGeo(measure());
    // 화면 크기·방향이 바뀌면 다시 맞춘다
    const onResize = () => setGeo(measure());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // 펜 바 (v0.80): 크게 본 동안 그림 위로 올리고, 펴거나 접거나 옮기면 그림이 비킬 자리를 다시 잰다.
  // 0.79까지는 펜 바·펜 설정 창이 어두운 배경과 그림 아래에 깔려 고를 수 없었다
  const paletteOn = !!ink?.tools?.palette;
  useEffect(() => {
    const area = layer.closest<HTMLElement>(".page-area");
    if (!area) return;
    area.dataset.popup = "open";
    const again = () =>
      setGeo((g) => {
        const n = measure();
        return g && n && g.to.left === n.to.left && g.to.top === n.to.top && g.to.width === n.to.width ? g : n;
      });
    const frame = requestAnimationFrame(again);
    const onUp = (e: PointerEvent) => {
      if ((e.target as Element).closest?.(".pen-palette")) setTimeout(again, 60);
    };
    window.addEventListener("pointerup", onUp);
    return () => {
      delete area.dataset.popup;
      cancelAnimationFrame(frame);
      window.removeEventListener("pointerup", onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paletteOn]);
  // 펜 설정 창이 열려 있을 때의 바깥 누름·Esc는 그 창만 닫는다
  const panelOpen = useRef(false);
  useEffect(() => {
    const onDown = () => (panelOpen.current = !!document.querySelector(".tool-settings"));
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, []);
  const px = (r: Box) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });

  const animated = useRef(false);
  useLayoutEffect(() => {
    if (!geo || animated.current) return;
    animated.current = true;
    frameRef.current?.animate?.([{ ...px(geo.from), borderRadius: geo.radius, opacity: 0.7 }, { ...px(geo.to), borderRadius: "10px", opacity: 1 }], {
      duration: OPEN_MS,
      easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
    });
    backRef.current?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: OPEN_MS, easing: "ease-out" });
    // 단추 줄은 그림이 다 커질 무렵에 (커지는 그림과 겹치지 않게)
    barRef.current?.animate?.([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], { duration: OPEN_MS, easing: "ease-out" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo]);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    setPlaying(false);
    const frame = frameRef.current;
    const g = measure() ?? geo;
    const anim = g
      ? frame?.animate?.([{ ...px(g.to), borderRadius: "10px", opacity: 1 }, { ...px(g.from), borderRadius: g.radius, opacity: 0.6 }], {
          duration: CLOSE_MS,
          easing: "cubic-bezier(0.4, 0, 0.6, 1)",
          fill: "forwards",
        })
      : undefined;
    backRef.current?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: CLOSE_MS, fill: "forwards" });
    barRef.current?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: CLOSE_MS / 3, fill: "forwards" });
    if (anim) anim.finished.then(onClosed, onClosed);
    else onClosed();
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  // ── 판서 (v0.64): 저장은 그림 기준, 그리기는 틀 기준. 그대로인 획은 저장된 값 그대로 (popupInk) ──
  const imgW = asset.width || 4;
  const imgH = asset.height || 3;
  const stored = useMemo(() => sticker.ink ?? [], [sticker.ink]);
  const { shown, origin } = useMemo(() => {
    const shown = inkToFrame(stored, sticker, imgW, imgH);
    return { shown, origin: new Map(shown.map((t, i): [Stroke, Stroke] => [t, stored[i]])) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored, sticker.crop, sticker.flipX, sticker.flipY, imgW, imgH]);
  /** 이번에 연 동안의 실행 취소·다시 실행 (그림 기준 판서) */
  const history = useRef<{ past: Stroke[][]; future: Stroke[][] }>({ past: [], future: [] });
  const [, setHistoryTick] = useState(0);
  const storedRef = useRef(stored);
  storedRef.current = stored;
  const setInk = (next: Stroke[], record: "commit" | "undo" | "redo") => {
    const h = history.current;
    if (record === "commit") {
      h.past.push(storedRef.current);
      h.future = [];
    }
    ink?.onChange(sticker.id, next);
    setHistoryTick((n) => n + 1);
  };
  const commitInk = (next: Stroke[]) => setInk(inkToStore(next, origin, sticker, imgW, imgH), "commit");
  const undoInk = () => {
    const h = history.current;
    const prev = h.past.pop();
    if (!prev) return;
    h.future.push(storedRef.current);
    setInk(prev, "undo");
  };
  const redoInk = () => {
    const h = history.current;
    const next = h.future.pop();
    if (!next) return;
    h.past.push(storedRef.current);
    setInk(next, "redo");
  };
  const undoRef = useRef({ undoInk, redoInk });
  undoRef.current = { undoInk, redoInk };
  /** 그림 확대에 맞춰 필기층을 선명하게 (두 손가락을 다 뗀 뒤) */
  const [inkZoom, setInkZoom] = useState(1);
  /** 펜이 닿아 있는(뗀 직후) 동안의 터치는 손바닥 — 그림을 움직이지 않는다 */
  const penDown = useRef<{ id: number | null; upAt: number }>({ id: null, upAt: 0 });
  const inkingPointer = (e: React.PointerEvent) => !!ink && (e.pointerType === "touch" ? ink.finger : ink.pen);
  const palm = (e: React.PointerEvent) => e.pointerType === "touch" && (penDown.current.id !== null || performance.now() - penDown.current.upAt < 400);

  // Esc · 안드로이드 뒤로 가기로도 닫는다 · 판서가 있으면 Ctrl+Z·Ctrl+Shift+Z(Ctrl+Y)는 이 판서를
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (k === "z" || k === "y") && !(e.target as Element)?.closest?.("input, textarea, [contenteditable]")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (k === "y" || e.shiftKey) undoRef.current.redoInk();
        else undoRef.current.undoInk();
        return;
      }
      if (e.key !== "Escape" || document.querySelector(".tool-settings, .pen-wheel")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      closeRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    const offBack = onBackPress(() => closeRef.current());
    return () => {
      window.removeEventListener("keydown", onKey, true);
      offBack();
    };
  }, []);

  // ── 그림 확대·이동 (v0.51): 두 손가락 벌리기·오므리기, 확대한 채 한 손가락(펜·마우스)으로 끌기, 두 번 톡 ──
  const view = useRef({ z: 1, x: 0, y: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ d: number; mx: number; my: number; v: { z: number; x: number; y: number } } | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const downAt = useRef<{ x: number; y: number; t: number } | null>(null);
  const applyView = (animate = false) => {
    const el = zoomRef.current;
    const box = frameRef.current?.getBoundingClientRect();
    if (!el || !box) return;
    const v = view.current;
    // 그림이 틀 밖으로 너무 나가지 않게
    const maxX = ((v.z - 1) * box.width) / 2;
    const maxY = ((v.z - 1) * box.height) / 2;
    v.x = clamp(v.x, -maxX, maxX);
    v.y = clamp(v.y, -maxY, maxY);
    el.style.transition = animate ? "transform 180ms ease-out" : "";
    el.style.transform = v.z === 1 && !v.x && !v.y ? "" : `translate(${v.x}px, ${v.y}px) scale(${v.z})`;
  };
  /** 틀 가운데 기준 좌표 */
  const local = (e: { clientX: number; clientY: number }) => {
    const r = frameRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  };
  const zoomAt = (p: { x: number; y: number }, z: number, from = view.current, at = p) => {
    const nz = clamp(z, 1, MAX_IMG_ZOOM);
    // from 상태에서 p 아래에 있던 그림 자리가 at에 오도록
    const ix = (p.x - from.x) / from.z;
    const iy = (p.y - from.y) / from.z;
    view.current = { z: nz, x: at.x - ix * nz, y: at.y - iy * nz };
  };
  const onDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    // 재생기를 만지는 중 (여기서 잡으면 재생기의 단추·막대가 듣지 않는다)
    if (toPlayer) return;
    if (e.pointerType === "pen") penDown.current.id = e.pointerId;
    // 판서하는 누름은 필기층(InkCanvas)이 받는다 — 여기서 잡으면 획이 끊긴다. 펜이 닿은 동안의 손바닥도 그림을 움직이지 않는다
    if (inkingPointer(e) || palm(e)) return;
    try {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
    } catch {
      // 잡을 수 없는 포인터면 그냥 둔다
    }
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, v: { ...view.current } };
      downAt.current = null;
    } else if (pointers.current.size === 1) {
      gesture.current = { d: 0, mx: p.x, my: p.y, v: { ...view.current } };
      downAt.current = { x: p.x, y: p.y, t: performance.now() };
    }
  };
  const onMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    e.stopPropagation();
    pointers.current.set(e.pointerId, local(e));
    const g = gesture.current;
    if (!g) return;
    if (pointers.current.size >= 2 && g.d) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      zoomAt({ x: g.mx, y: g.my }, g.v.z * (d / g.d), g.v, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      applyView();
    } else if (pointers.current.size === 1 && g.v.z > 1) {
      const p = [...pointers.current.values()][0];
      view.current = { ...g.v, x: g.v.x + p.x - g.mx, y: g.v.y + p.y - g.my };
      applyView();
    }
  };
  const onUp = (e: React.PointerEvent) => {
    if (penDown.current.id === e.pointerId) penDown.current = { id: null, upAt: performance.now() };
    if (!pointers.current.has(e.pointerId)) return;
    e.stopPropagation();
    const p = local(e);
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 1) {
      // 두 손가락 중 하나를 떼면 남은 손가락으로 이어서 끈다
      const rest = [...pointers.current.values()][0];
      gesture.current = { d: 0, mx: rest.x, my: rest.y, v: { ...view.current } };
      return;
    }
    if (pointers.current.size) return;
    gesture.current = null;
    if (view.current.z < 1.05) {
      view.current = { z: 1, x: 0, y: 0 };
      applyView(true);
    }
    setInkZoom(Math.round(view.current.z * 4) / 4);
    // 두 번 톡: 2.5배 ↔ 원래 (톡: 10px 안, 0.3초 안)
    const d = downAt.current;
    downAt.current = null;
    if (!d || e.type !== "pointerup" || Math.hypot(p.x - d.x, p.y - d.y) > TAP_SLOP || performance.now() - d.t > 300) return;
    const now = performance.now();
    const t = lastTap.current;
    if (t && now - t.t < DOUBLE_TAP_MS && Math.hypot(p.x - t.x, p.y - t.y) < 40) {
      lastTap.current = null;
      if (view.current.z > 1.05) view.current = { z: 1, x: 0, y: 0 };
      else zoomAt(p, 2.5);
      applyView(true);
      setInkZoom(view.current.z);
    } else lastTap.current = { t: now, x: p.x, y: p.y };
  };

  const c = cropOf(sticker);
  const flip = sticker.flipX || sticker.flipY ? `scale(${sticker.flipX ? -1 : 1}, ${sticker.flipY ? -1 : 1})` : undefined;
  // 보이는 부분만 꽉 채워(커지는 동안 정사각형 아이콘 → 원래 비율로 자연스럽게). object-view-box를 모르는 웹뷰는 비율로 자리 잡기
  const imgStyle: CSSProperties = VIEW_BOX
    ? ({ objectViewBox: `inset(${pct(c.y)} ${pct(1 - c.x - c.w)} ${pct(1 - c.y - c.h)} ${pct(c.x)})`, transform: flip } as CSSProperties)
    : { position: "absolute", left: pct(-c.x / c.w), top: pct(-c.y / c.h), width: pct(1 / c.w), height: pct(1 / c.h), objectFit: "fill", transform: flip };
  const swallow = (e: React.SyntheticEvent) => e.stopPropagation();
  if (!geo) return null;
  return (
    <>
      <div
        ref={backRef}
        className="popup-backdrop"
        data-no-gesture
        role="presentation"
        onPointerDown={swallow}
        onClick={(e) => {
          e.stopPropagation();
          if (panelOpen.current || performance.now() - openedAt.current < CLOSE_GUARD_MS) return;
          close();
        }}
      />
      <div
        ref={frameRef}
        className="popup-frame"
        data-no-gesture
        role="dialog"
        aria-label={video ? "동영상 재생" : "크게 본 그림"}
        data-video={video ? (drawing ? "draw" : "play") : undefined}
        style={{ left: geo.to.left, top: geo.to.top, width: geo.to.width, height: geo.to.height }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onClick={swallow}
      >
        <div ref={zoomRef} className="popup-zoom">
          <img className="popup-img" src={asset.url} alt="" draggable={false} style={imgStyle} />
          {video && playing && (
            <VideoPlayer
              video={video}
              assets={assets}
              title={asset.name}
              poster={"asset" in video && mediaAsset(assets, video.asset)?.mime.startsWith("audio/") ? asset.url : undefined}
              frameUrls={frameUrls}
            />
          )}
          {/* 판서하는 동안 재생기 위를 덮어, 펜·손가락이 재생기로 새지 않게 (iframe은 누름을 넘겨주지 않는다) */}
          {video && drawing && <div className="video-shield" />}
          {ink && (
            <div className={`popup-ink${toPlayer ? " pass" : ""}`}>
              {ink.render({
                strokes: shown,
                page: { width: geo.to.width, height: geo.to.height },
                zoom: inkZoom,
                scale: layer.getBoundingClientRect().width / Math.max(1, geo.to.width),
                onCommit: commitInk,
              })}
            </div>
          )}
        </div>
      </div>
      {/* 단추 줄 (v0.79): 그림 밖 위, 오른쪽 끝 맞춤 — 0.78까지는 그림 위 모서리에 겹쳐 내용을 가렸다 */}
      <div
        ref={barRef}
        className="popup-bar"
        data-no-gesture
        style={{ right: `calc(100% - ${geo.to.left + geo.to.width}px)`, top: geo.to.top - 8 }}
        onPointerDown={swallow}
        onClick={swallow}
      >
        {video && "url" in video && (
          <a className="popup-link" href={video.url} target="_blank" rel="noopener noreferrer" aria-label="브라우저에서 열기" title="브라우저에서 열기">
            <ExternalLink size={20} strokeWidth={2.4} />
          </a>
        )}
        {video && ink?.tools && (
          <button
            type="button"
            className="popup-draw"
            aria-label={drawing ? "영상 위 판서 끝내기" : "영상 위에 판서하기"}
            aria-pressed={drawing}
            title={drawing ? "판서 끝내기 (다시 재생 단추를 누를 수 있음)" : "영상 위에 판서하기"}
            onClick={() => {
              view.current = { z: 1, x: 0, y: 0 };
              applyView(true);
              setInkZoom(1);
              setDrawing((v) => !v);
            }}
          >
            <PencilLine size={20} strokeWidth={2.4} /> 판서
          </button>
        )}
        {ink?.tools && !toPlayer && (
          <>
            <button type="button" aria-label={ink.tools.palette ? "펜 바 감추기" : "펜 바 보이기"} aria-pressed={ink.tools.palette} title="펜 바: 펜·색 고르기" onClick={ink.tools.onPalette}>
              <PenLine size={20} strokeWidth={2.4} />
              <i style={{ background: ink.tools.color }} aria-hidden="true" />
            </button>
            <button type="button" aria-label="지우개" aria-pressed={ink.tools.erasing} title="지우개" onClick={ink.tools.onEraser}>
              <Eraser size={20} strokeWidth={2.4} />
            </button>
          </>
        )}
        {ink && !toPlayer && (ink.pen || ink.finger || stored.length > 0) && (
          <>
            <button type="button" aria-label="판서 실행 취소" title="실행 취소 (Ctrl+Z)" disabled={!history.current.past.length} onClick={undoInk}>
              <Undo2 size={20} strokeWidth={2.4} />
            </button>
            <button type="button" aria-label="판서 다시 실행" title="다시 실행 (Ctrl+Shift+Z)" disabled={!history.current.future.length} onClick={redoInk}>
              <Redo2 size={20} strokeWidth={2.4} />
            </button>
          </>
        )}
        <button type="button" className="popup-close" aria-label={video ? "동영상 닫기" : "크게 본 그림 닫기"} title="닫기 (Esc)" onClick={close}>
          <X size={22} strokeWidth={2.6} />
        </button>
      </div>
    </>
  );
}

const pct = (v: number) => `${(v * 100).toFixed(4)}%`;
const VIEW_BOX = typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("object-view-box", "inset(0% 0% 0% 0%)");

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

import { ClipboardCheck, Copy, FilePlus2, Maximize2, Scissors, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ringPath } from "../doc/pageCut";
import type { Pt } from "../ink/selection";
import { pointerKind } from "../lib/inputState";
import { useScreenFit } from "./screenFit";

/** 화면(클라이언트) 좌표의 네모 */
export interface ClientBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type CutAction = "paste" | "page" | "copy" | "cut" | "popup" | "close";

interface Props {
  /** 자른 자리 (화면 좌표, 고리를 감싼 네모) */
  start: ClientBox;
  /** 자른 고리 (그 네모의 0~1) */
  ring: Pt[];
  /** 자른 그림 (만드는 동안은 없음) */
  url: string | null;
  /** 새 페이지로 나눌 수 있는가 (AI 창은 한 장뿐이라 아니다) */
  canSplit: boolean;
  /** 다른 도구로 바꿨다: 옮긴 조각은 그 자리에 붙이고 끝낸다 */
  closing: boolean;
  /** select: 붙인 뒤 고른 채로 둘지 (단추로 붙였을 때) */
  onAction: (action: CutAction, at: ClientBox, select: boolean) => void;
}

/** 이만큼(화면 px) 움직여야 옮긴 것으로 본다 */
const MOVE_SLOP = 3;
/** 손가락으로 바깥을 톡 누른 것으로 볼 시간·거리 (그보다 길거나 움직이면 스크롤·확대) */
const TAP_MS = 350;
const TAP_PX = 10;

// 가위로 뜬 조각 (v0.77, SPEC 6장 "가위"): 자른 모양 그대로 화면 위에 떠서 끌어 옮긴다. 아래 막대로 어디에 쓸지 고른다.
// 화면에 붙어 있어 스크롤하거나 쪽을 넘겨도 그대로 떠 있다 — 다른 페이지로 가져가 붙일 수 있게.
export function CutFloat({ start, ring, url, canSplit, closing, onAction }: Props) {
  const layerRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  /** 층(페이지 영역) 왼쪽 위의 화면 자리와 크기 */
  const [area, setArea] = useState<ClientBox | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null);
  const moved = useRef(false);

  useLayoutEffect(() => {
    const read = () => {
      const r = layerRef.current?.getBoundingClientRect();
      if (r) setArea({ left: r.left, top: r.top, width: r.width, height: r.height });
    };
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);

  const box: ClientBox = { left: start.left + offset.x, top: start.top + offset.y, width: start.width, height: start.height };
  const act = (a: CutAction, select = true) => onAction(a, box, select);
  const actRef = useRef(act);
  actRef.current = act;

  const down = (e: ReactPointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (e.button > 0 || drag.current) return;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // 잡을 수 없는 포인터면 그냥 둔다
    }
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y, moved: false };
  };
  const move = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || !area) return;
    e.stopPropagation();
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < MOVE_SLOP) return;
    d.moved = moved.current = true;
    setDragging(true);
    // 가운데가 페이지 영역 밖으로 나가지 않게
    const cx = start.left + start.width / 2;
    const cy = start.top + start.height / 2;
    setOffset({
      x: Math.min(area.left + area.width - cx, Math.max(area.left - cx, d.ox + dx)),
      y: Math.min(area.top + area.height - cy, Math.max(area.top - cy, d.oy + dy)),
    });
  };
  const up = (e: ReactPointerEvent) => {
    if (drag.current?.id !== e.pointerId) return;
    e.stopPropagation();
    drag.current = null;
    setDragging(false);
  };

  // 바깥을 누르면 옮긴 조각은 그 자리에 붙이고, 옮기지 않았으면 닫는다. 손가락은 톡일 때만 (끌면 스크롤·확대 — 조각은 그대로).
  // 넘기기 바·펜 바·알림과 페이지 영역 밖(도구 막대·페이지 바)은 건드려도 그대로다
  useEffect(() => {
    let tap: { id: number; x: number; y: number; t: number } | null = null;
    const outside = (t: EventTarget | null) => {
      const el = t as Element | null;
      return !!el?.closest?.(".page-area") && !el.closest(".cut-float, .page-nav, .pen-palette, .toast");
    };
    const settle = () => actRef.current(moved.current ? "paste" : "close", false);
    const onDown = (e: PointerEvent) => {
      tap = null;
      if (!outside(e.target)) return;
      if (pointerKind(e) === "touch") {
        if (e.isPrimary) tap = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
      } else settle();
    };
    const onUp = (e: PointerEvent) => {
      const t = tap;
      tap = null;
      if (t && t.id === e.pointerId && performance.now() - t.t < TAP_MS && Math.hypot(e.clientX - t.x, e.clientY - t.y) < TAP_PX) settle();
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as Element)?.closest?.("input, textarea, [contenteditable]")) return;
      if (e.key === "Escape") actRef.current("close");
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    if (closing) actRef.current(moved.current ? "paste" : "close", false);
  }, [closing]);

  // 층 안의 자리
  const left = box.left - (area?.left ?? 0);
  const top = box.top - (area?.top ?? 0);
  const [bar, setBar] = useState({ width: 420, height: 46 });
  useLayoutEffect(() => {
    const el = barRef.current;
    if (el && (el.offsetWidth !== bar.width || el.offsetHeight !== bar.height)) setBar({ width: el.offsetWidth, height: el.offsetHeight });
  });
  // 막대는 조각 아래 (자리가 없으면 위) — 화면 안, 펜 바와 겹치지 않게
  useScreenFit(barRef, { x: left, y: top, w: box.width, h: box.height });
  const d = ringPath(ring.map(([x, y]): Pt => [x * box.width, y * box.height]));

  return (
    <div className="cut-float-layer" ref={layerRef}>
      {area && (
        <>
          <div
            className={`cut-float cut-piece${dragging ? " dragging" : ""}`}
            data-no-gesture
            aria-label="자른 조각 옮기기"
            style={{ left, top, width: box.width, height: box.height }}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
          >
            {url && <img src={url} alt="자른 조각" draggable={false} />}
            <svg width={box.width} height={box.height} aria-hidden="true">
              <path d={d} />
            </svg>
          </div>
          {!dragging && (
            <div
              ref={barRef}
              className="cut-float sticker-toolbar cut-bar"
              role="toolbar"
              aria-label="자른 조각"
              data-no-gesture
              style={{ left: left + box.width / 2 - bar.width / 2, top: top + box.height + 12 }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button className="primary" title="이 자리에 그림으로 붙이기" onClick={() => act("paste")}>
                <ClipboardCheck size={17} />
                여기 붙이기
              </button>
              {canSplit && (
                <button title="자른 모양 그대로 새 페이지로 (이 페이지에는 남는 부분만)" onClick={() => act("page")}>
                  <FilePlus2 size={17} />
                  새 페이지로
                </button>
              )}
              <button title="복사해서 다른 페이지·문서에 붙여넣기 (이 페이지는 그대로)" onClick={() => act("copy")}>
                <Copy size={17} />
                복사하기
              </button>
              <button title="이 페이지에서 잘라 내고, 다른 곳에 붙여넣기" onClick={() => act("cut")}>
                <Scissors size={17} />
                잘라내기
              </button>
              <button title="작은 아이콘으로 붙이기 (누르면 크게)" onClick={() => act("popup")}>
                <Maximize2 size={17} />
                팝업 그림
              </button>
              <button aria-label="닫기" title="닫기 (Esc)" onClick={() => act("close")}>
                <X size={17} />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

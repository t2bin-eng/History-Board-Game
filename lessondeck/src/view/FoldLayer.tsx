import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { FOLD_COLORS, foldArea, foldIconPx, foldInk, foldsOf, isOpen, type FoldFlips } from "../doc/folds";
import type { Fold, Page } from "../doc/types";
import type { PageSize } from "../ink/geometry";
import type { Stroke } from "../ink/types";
import { palmActive, pointerKind } from "../lib/inputState";

// 접히는 필기 (v1.8, SPEC 6장): 필기 위에 얹는 아이콘. 톡 누르면 펼치고 접고, 끌면 아이콘만 옮기고, 길게 누르면 이름·색·풀기 창

interface Props {
  page: Page;
  size: PageSize;
  /** 이 쪽의 온 필기 (접은 것까지) */
  strokes: Stroke[];
  flips: FoldFlips;
  interactive: boolean;
  /** 읽기 모드·강의 모드: 펼치고 접기만 */
  fixed: boolean;
  onToggle: (id: string) => void;
  onMove: (id: string, x: number, y: number) => void;
  onCard: (id: string) => void;
}

const TAP_SLOP = 10;
const HOLD_MS = 550;
const pct = (v: number) => `${v * 100}%`;

export function FoldLayer({ page, size, strokes, flips, interactive, fixed, onToggle, onMove, onCard }: Props) {
  const folds = foldsOf(page);
  const groups = useMemo(() => (folds.length ? foldInk(strokes) : null), [folds.length, strokes]);
  const layerRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ id: string; pointer: number; x: number; y: number; fx: number; fy: number; moved: boolean; dead: boolean; timer: number } | null>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  useEffect(() => () => clearTimeout(press.current?.timer), []);
  const list = groups ? folds.filter((f) => groups.has(f.id)) : [];
  if (!list.length) return null;

  const px = foldIconPx(size);
  const down = (f: Fold, e: ReactPointerEvent) => {
    if (e.button > 0) return;
    clearTimeout(press.current?.timer);
    // 쓰는 손의 손바닥이 닿은 것은 누름이 아니다
    if (pointerKind(e.nativeEvent) === "touch" && palmActive()) {
      press.current = { id: f.id, pointer: e.pointerId, x: 0, y: 0, fx: 0, fy: 0, moved: false, dead: true, timer: 0 };
      return;
    }
    const p = { id: f.id, pointer: e.pointerId, x: e.clientX, y: e.clientY, fx: f.x, fy: f.y, moved: false, dead: false, timer: 0 };
    if (!fixed)
      p.timer = window.setTimeout(() => {
        p.dead = true;
        setDrag(null);
        navigator.vibrate?.(12);
        onCard(f.id);
      }, HOLD_MS);
    press.current = p;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 잡을 수 없는 포인터면 그냥 둔다
    }
  };
  const move = (e: ReactPointerEvent) => {
    const p = press.current;
    if (!p || p.pointer !== e.pointerId || p.dead) return;
    if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) <= TAP_SLOP) return;
    p.moved = true;
    clearTimeout(p.timer);
    const r = layerRef.current?.getBoundingClientRect();
    if (!r?.width || fixed) return;
    const at = (v: number, len: number) => Math.min(1 - len, Math.max(0, v));
    setDrag({ id: p.id, x: at(p.fx + (e.clientX - p.x) / r.width, px / size.width), y: at(p.fy + (e.clientY - p.y) / r.height, px / size.height) });
  };
  const up = (e: ReactPointerEvent) => {
    const p = press.current;
    if (!p || p.pointer !== e.pointerId) return;
    clearTimeout(p.timer);
    if (p.moved || e.type !== "pointerup") p.dead = true;
    if (p.moved && drag?.id === p.id && e.type === "pointerup") onMove(p.id, drag.x, drag.y);
    setDrag(null);
  };

  return (
    <div ref={layerRef} className={`fold-layer${interactive ? " interactive" : ""}`}>
      {list.map((f0) => {
        const f = drag?.id === f0.id ? { ...f0, x: drag.x, y: drag.y } : f0;
        const open = isOpen(f, flips);
        const area = open ? foldArea(groups!.get(f.id)!, size) : null;
        const tint = { "--fold": f.color ?? FOLD_COLORS[0] } as CSSProperties;
        return (
          <div key={f.id} style={tint}>
            {area && <span className="fold-area" style={{ left: pct(area.x), top: pct(area.y), width: pct(area.w), height: pct(area.h) }} />}
            <button
              type="button"
              className={`fold-icon${open ? " open" : ""}${drag?.id === f.id ? " moving" : ""}`}
              style={{ left: f.x * size.width, top: f.y * size.height, height: px, minWidth: px, fontSize: px * 0.42 }}
              tabIndex={interactive ? 0 : -1}
              data-fold={f.id}
              data-no-gesture={interactive ? true : undefined}
              aria-expanded={open}
              aria-label={`접힌 필기${f.name ? ` ${f.name}` : ""}, ${open ? "접기" : "펼치기"}`}
              title={open ? "접기" : "펼치기"}
              onPointerDown={(e) => down(f0, e)}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!fixed && !press.current) onCard(f.id);
              }}
              onClick={(e) => {
                e.stopPropagation();
                const p = press.current;
                press.current = null;
                if (!p?.dead) onToggle(f.id);
              }}
            >
              <FoldGlyph open={open} px={px * 0.62} />
              {/* 펼치면 이름표가 글씨를 덮지 않게 아이콘만 */}
              {f.name && !open && <span>{f.name}</span>}
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** 접힌 쪽지 (펼쳐져 있으면 위로 접는 표시) */
export function FoldGlyph({ open, px }: { open: boolean; px: number }) {
  return (
    <svg width={px} height={px} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {open ? (
        <path d="M5 5h14M7.5 16.5 12 12l4.5 4.5M12 12v8" />
      ) : (
        <>
          <path d="M5 4h14v11l-5 5H5z" />
          <path d="M14 20v-5h5" />
          <path d="M8.2 8.6c1.2-1.300 2.2 1.2 3.5 0s2.2 1.100 3.9-.1M8.2 12.4h3.6" />
        </>
      )}
    </svg>
  );
}

import { Maximize, X } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { Area } from "../doc/stickerFn";
import type { FnKind } from "../doc/types";
import { onBackPress } from "../lib/nativeShell";
import { fnIcon } from "./FnLayer";

// 모을 자리 감싸기 (v1.4, SPEC 6장 "기능 스티커"): 펜·손가락 어느 것으로든 끌면 네모, 톡 누르면 그 자리

const TAP_PX = 9;

export function AreaPicker({ onPick }: { onPick: (r: { area: Area | null; at: { x: number; y: number } }) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const start = useRef<{ id: number; x: number; y: number } | null>(null);
  const [rect, setRect] = useState<Area | null>(null);
  const at = (e: ReactPointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const boxOf = (e: ReactPointerEvent): Area | null => {
    const s = start.current;
    if (!s || s.id !== e.pointerId || Math.hypot(e.clientX - s.x, e.clientY - s.y) < TAP_PX) return null;
    const r = ref.current!.getBoundingClientRect();
    const a = { x: Math.min(1, Math.max(0, (s.x - r.left) / r.width)), y: Math.min(1, Math.max(0, (s.y - r.top) / r.height)) };
    const b = at(e);
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
  };
  return (
    <div
      ref={ref}
      className="area-picker"
      data-no-gesture
      onPointerDown={(e) => {
        if (e.button > 0 || start.current) return;
        e.stopPropagation();
        start.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // 잡을 수 없는 포인터면 그냥 둔다
        }
      }}
      onPointerMove={(e) => {
        const r = boxOf(e);
        if (r) setRect(r);
      }}
      onPointerUp={(e) => {
        if (start.current?.id !== e.pointerId) return;
        const area = boxOf(e);
        start.current = null;
        setRect(null);
        // 가는 줄 하나도 감쌀 수 있게: 끌었는데 너무 얇으면 톡으로 본다
        onPick({ area: area && area.w > 0.01 && area.h > 0.006 ? area : null, at: at(e) });
      }}
      onPointerCancel={() => {
        start.current = null;
        setRect(null);
      }}
    >
      {rect && <span className="fn-area drawing" style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` }} />}
    </div>
  );
}

/** 감싸는 동안 화면 위에 뜨는 안내 */
export function AreaBanner({ kind, icon, text, hint, onWhole, onCancel, cancelLabel = "취소" }: { kind?: FnKind; icon?: ReactNode; text: string; hint?: string; onWhole?: () => void; onCancel: () => void; cancelLabel?: string }) {
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      cancel.current();
    };
    window.addEventListener("keydown", onKey, true);
    const off = onBackPress(() => cancel.current());
    return () => {
      window.removeEventListener("keydown", onKey, true);
      off();
    };
  }, []);
  return (
    <div className="fn-banner" role="status" data-no-gesture>
      {kind ? <img src={fnIcon(kind)} alt="" /> : icon}
      <span>
        <strong>{text}</strong>
        {hint && <small>{hint}</small>}
      </span>
      {onWhole && (
        <button onClick={onWhole}>
          <Maximize size={16} /> 쪽 전체
        </button>
      )}
      <button onClick={onCancel}>
        <X size={16} /> {cancelLabel}
      </button>
    </div>
  );
}

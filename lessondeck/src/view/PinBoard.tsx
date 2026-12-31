import { X } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { withoutFnArt, type Area } from "../doc/stickerFn";
import type { DocState, Page } from "../doc/types";
import type { Stroke } from "../ink/types";
import { regionCanvas } from "./pageSnapshot";
import { useFloatingDrag } from "./useFloatingDrag";

// 압정 (v1.4, SPEC 6장 "기능 스티커"): 감싼 자리를 작은 창으로 띄워 쪽을 넘겨도 볼 수 있게. 지금 필기 그대로 따라 바뀐다

export const MAX_PINS = 4;
export interface PinItem {
  id: string;
  page: Page;
  pageLabel: string;
  area: Area;
  note?: string;
  strokes: Stroke[];
}

export function PinBoard({ pins, doc, onGo, onClose }: { pins: PinItem[]; doc: DocState; onGo: (p: PinItem) => void; onClose: (id: string) => void }) {
  // 자리는 떼고 붙여도 섞이지 않게 처음 받은 번호로 기억한다
  const slots = useRef<(string | null)[]>([]);
  slots.current = slots.current.map((id) => (id && pins.some((p) => p.id === id) ? id : null));
  const slotOf = (id: string) => {
    let i = slots.current.indexOf(id);
    if (i < 0) {
      i = slots.current.indexOf(null);
      if (i < 0) i = slots.current.length;
      slots.current[i] = id;
    }
    return i;
  };
  return pins.map((p) => {
    const slot = slotOf(p.id);
    return <Pin key={p.id} slot={slot} pin={p} doc={doc} onGo={() => onGo(p)} onClose={() => onClose(p.id)} />;
  });
}

const MIN_W = 120;

function Pin({ slot, pin, doc, onGo, onClose }: { slot: number; pin: PinItem; doc: DocState; onGo: () => void; onClose: () => void }) {
  const float = useFloatingDrag<HTMLElement>({ storageKey: `lessondeck.pinPos.${slot}`, canStart: (t) => !t.closest("button, .pin-size") });
  const [w, setW] = useState(() => Math.round(Math.min(420, Math.max(190, pin.area.w * 620))));
  const [url, setUrl] = useState<string | null>(null);
  const [ratio, setRatio] = useState(0);
  const urlRef = useRef<string | null>(null);
  const sizing = useRef<{ id: number; x: number; w: number; left: number; top: number } | null>(null);
  /** 크기를 바꾸는 동안 왼쪽 위가 그 자리에 */
  const [held, setHeld] = useState<{ left: number; top: number } | null>(null);
  const { page, area, strokes } = pin;
  const crisp = Math.ceil(w / 240) * 240;
  useEffect(() => {
    let on = true;
    const t = window.setTimeout(
      () => {
        void regionCanvas(withoutFnArt(page), doc, strokes, area, Math.min(1600, crisp * Math.min(3, window.devicePixelRatio || 1))).then((c) => {
          if (!c) return;
          const r = c.height / Math.max(1, c.width);
          c.toBlob((blob) => {
            c.width = c.height = 0;
            if (!blob || !on) return;
            if (urlRef.current) URL.revokeObjectURL(urlRef.current);
            urlRef.current = URL.createObjectURL(blob);
            setUrl(urlRef.current);
            setRatio(r);
          });
        });
      },
      urlRef.current ? 500 : 0,
    );
    return () => {
      on = false;
      clearTimeout(t);
    };
    // 원본(assets)이 바뀔 일은 드물고, 페이지·필기가 바뀌면 다시 그린다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, strokes, area.x, area.y, area.w, area.h, crisp]);
  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );

  const sizeStart = (e: ReactPointerEvent<HTMLSpanElement>) => {
    const el = float.ref.current;
    const parent = el?.parentElement;
    if (e.button > 0 || !el || !parent) return;
    const r = el.getBoundingClientRect();
    const p = parent.getBoundingClientRect();
    sizing.current = { id: e.pointerId, x: e.clientX, w, left: r.left - p.left, top: r.top - p.top };
    setHeld({ left: r.left - p.left, top: r.top - p.top });
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const sizeMove = (e: ReactPointerEvent) => {
    const s = sizing.current;
    if (!s || s.id !== e.pointerId) return;
    const room = (float.ref.current?.parentElement?.clientWidth ?? 800) - s.left - 8;
    const tall = ((float.ref.current?.parentElement?.clientHeight ?? 600) - 60) / Math.max(0.05, ratio || 0.5);
    setW(Math.round(Math.max(MIN_W, Math.min(room, tall, s.w + e.clientX - s.x))));
  };
  const sizeEnd = (e: ReactPointerEvent) => {
    const s = sizing.current;
    if (!s || s.id !== e.pointerId) return;
    sizing.current = null;
    float.putAt(s.left, s.top);
    setHeld(null);
  };

  return (
    <section
      ref={float.ref}
      className={`pin-card slot-${slot}${float.dragging ? " dragging" : ""}`}
      style={{ ...(float.style ?? {}), ...(held ? { ...held, right: "auto", bottom: "auto" } : {}), width: w }}
      {...float.handlers}
      role="group"
      aria-label={`고정한 조각 (${pin.pageLabel})`}
      data-no-gesture
    >
      <header>
        <button className="pin-go" onClick={onGo} title="이 쪽으로 가기">
          {pin.pageLabel}
        </button>
        <span>{pin.note}</span>
        <button aria-label="고정 풀기" onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      <div className="pin-art" style={ratio ? { aspectRatio: `1 / ${ratio}` } : undefined}>
        {url ? <img src={url} alt="" draggable={false} /> : <span className="spinner" aria-hidden="true" />}
      </div>
      <span className="pin-size" aria-hidden="true" onPointerDown={sizeStart} onPointerMove={sizeMove} onPointerUp={sizeEnd} onPointerCancel={sizeEnd} />
    </section>
  );
}

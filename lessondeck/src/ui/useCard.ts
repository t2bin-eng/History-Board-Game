import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { onBackPress } from "../lib/nativeShell";

/**
 * 페이지 위의 것(스티커·접은 필기 아이콘) 옆에 뜨는 작은 창: 오른쪽 → 왼쪽 → 화면 안에 자리를 잡고,
 * 밖을 누르거나 Esc·뒤로 가기로 닫는다. anchor는 창이 붙을 요소의 선택자
 */
export function useCard(ref: RefObject<HTMLElement | null>, anchor: string, onClose: () => void): CSSProperties {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const el = ref.current;
    const at = document.querySelector<HTMLElement>(anchor)?.getBoundingClientRect();
    if (!el) return;
    const place = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const a = at ?? new DOMRect(vw / 2, vh / 3, 0, 0);
      const left = a.right + 12 + w <= vw - 8 ? a.right + 12 : a.left - 12 - w >= 8 ? a.left - 12 - w : Math.max(8, Math.min(vw - w - 8, a.left));
      setPos({ left, top: Math.max(8, Math.min(vh - h - 8, a.top - 12)) });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, anchor]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element;
      if (ref.current?.contains(t) || t.closest?.(".toast")) return;
      close.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close.current();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    const off = onBackPress(() => close.current());
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      off();
    };
  }, [ref]);

  return pos ? { left: pos.left, top: pos.top } : { visibility: "hidden" };
}

import { useEffect, useLayoutEffect, useRef, useState } from "react";

// 펜 띄워 미리보기 (v0.69, SPEC 6장 "펜 띄워 미리보기", 5장 lessondeck.penHover): S펜을 화면 위에 띄우면(닿기 전 커서, 호버)
// 그 자리의 단추 이름·문서 정보를 작은 팝업으로 — 삼성 에어뷰처럼. 펜이 닿거나 멀어지면 바로 닫는다. 강의 모드에서는 띄우지 않는다(TV에 보임).
// 보여 줄 것: data-hover-tip(제목)·data-hover-sub(둘째 줄)·data-hover-img(미리보기 그림)이 있으면 그것,
// 없으면 단추·탭 등의 aria-label(+ 다르면 title을 둘째 줄) — 단추에 그 이름이 이미 다 보이면 띄우지 않는다

export const PEN_HOVER_KEY = "lessondeck.penHover";
/** 같은 것 위에 이만큼(ms) 띄워 두면 보인다 */
const SHOW_MS = 350;
const GAP = 10;
const MARGIN = 8;

const HOSTS = "[data-hover-tip], button, [role='button'], [role='tab'], [role='radio'], [role='menuitem'], [role='slider'], [role='switch'], a[href]";

export interface HoverTip {
  title: string;
  sub?: string;
  img?: string;
}

export function penHoverOn(): boolean {
  try {
    return localStorage.getItem(PEN_HOVER_KEY) !== "0";
  } catch {
    return true;
  }
}

/** 이 요소(펜이 가리키는 것)에 띄울 것 */
export function tipFor(target: Element | null): { host: HTMLElement; tip: HoverTip } | null {
  const host = target?.closest<HTMLElement>(HOSTS);
  if (!host || host.closest(".hover-tip")) return null;
  const d = host.dataset;
  if (d.hoverTip) return { host, tip: { title: d.hoverTip, ...(d.hoverSub ? { sub: d.hoverSub } : {}), ...(d.hoverImg ? { img: d.hoverImg } : {}) } };
  const aria = host.getAttribute("aria-label")?.trim() ?? "";
  const title = host.getAttribute("title")?.trim() ?? "";
  const label = aria || title;
  if (!label) return null;
  const text = (host.textContent ?? "").replace(/\s+/g, " ").trim();
  const truncated = host.scrollWidth > host.clientWidth + 1;
  const sub = aria && title && title !== aria ? title : undefined;
  // 이름이 단추에 다 보이고 더 알려 줄 것이 없으면 띄우지 않는다
  if (text === label && !truncated && !sub) return null;
  return { host, tip: { title: label, ...(sub ? { sub } : {}) } };
}

export function PenHoverTip() {
  const [shown, setShown] = useState<{ tip: HoverTip; rect: DOMRect } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let host: HTMLElement | null = null;
    let timer = 0;
    let quietUntil = 0;
    const hide = () => {
      clearTimeout(timer);
      host = null;
      setShown(null);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "pen") return;
      // 닿아 있으면(쓰는 중) 닫는다
      if (e.buttons & 1 || e.pressure > 0) {
        if (host) hide();
        quietUntil = performance.now() + 300;
        return;
      }
      if (performance.now() < quietUntil || !penHoverOn() || document.querySelector(".app.lecture")) {
        if (host) hide();
        return;
      }
      const hit = tipFor(e.target as Element);
      if (!hit) {
        if (host) hide();
        return;
      }
      if (hit.host === host) return;
      hide();
      host = hit.host;
      const tip = hit.tip;
      const el = hit.host;
      timer = window.setTimeout(() => {
        if (host !== el || !el.isConnected) return;
        setShown({ tip, rect: el.getBoundingClientRect() });
      }, SHOW_MS);
    };
    const onDown = (e: PointerEvent) => {
      if (host || e.pointerType === "pen") hide();
      quietUntil = performance.now() + 300;
    };
    // 펜이 화면에서 멀어지면 (웹뷰는 relatedTarget 없는 pointerout, 앱은 lessondeckpen near: false도)
    const onOut = (e: PointerEvent) => {
      if (e.pointerType === "pen" && !e.relatedTarget) hide();
    };
    const onNear = (e: Event) => {
      if (!(e as Event & { near?: boolean }).near) hide();
    };
    window.addEventListener("pointermove", onMove, { capture: true, passive: true });
    window.addEventListener("pointerdown", onDown, { capture: true, passive: true });
    window.addEventListener("pointerout", onOut, { capture: true, passive: true });
    window.addEventListener("lessondeckpen", onNear);
    window.addEventListener("scroll", hide, { capture: true, passive: true });
    window.addEventListener("wheel", hide, { passive: true });
    window.addEventListener("keydown", hide);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", onMove, { capture: true });
      window.removeEventListener("pointerdown", onDown, { capture: true });
      window.removeEventListener("pointerout", onOut, { capture: true });
      window.removeEventListener("lessondeckpen", onNear);
      window.removeEventListener("scroll", hide, { capture: true });
      window.removeEventListener("wheel", hide);
      window.removeEventListener("keydown", hide);
    };
  }, []);

  // 자리: 가리킨 것 위(자리가 없으면 아래), 가운데 맞춤, 화면 안으로
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !shown) return;
    const { rect } = shown;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const above = rect.top - GAP - h;
    const top = above >= MARGIN ? above : Math.min(window.innerHeight - MARGIN - h, rect.bottom + GAP);
    const left = Math.min(window.innerWidth - MARGIN - w, Math.max(MARGIN, rect.left + rect.width / 2 - w / 2));
    el.style.top = `${Math.max(MARGIN, top)}px`;
    el.style.left = `${left}px`;
  }, [shown]);

  if (!shown) return null;
  return (
    <div ref={ref} className={`hover-tip${shown.tip.img ? " with-img" : ""}`} role="tooltip">
      {shown.tip.img && <img src={shown.tip.img} alt="" draggable={false} />}
      <strong>{shown.tip.title}</strong>
      {shown.tip.sub && <small>{shown.tip.sub}</small>}
    </div>
  );
}

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { pushLog } from "../lib/debugStore";
import { isNativeApp } from "../lib/platform";

// 펜 띄워 미리보기 (v0.69, SPEC 6장 "펜 띄워 미리보기", 5장 lessondeck.penHover): S펜을 화면 위에 띄우면(닿기 전 커서, 호버)
// 그 자리의 단추 이름·문서 정보를 작은 팝업으로 — 삼성 에어뷰처럼. 펜이 닿으면 바로, 멀어지면 잠깐 뒤 닫는다. 강의 모드에서는 띄우지 않는다(TV에 보임).
// 보여 줄 것: data-hover-tip(제목)·data-hover-sub(둘째 줄)·data-hover-img(미리보기 그림)이 있으면 그것,
// 없으면 단추·탭 등의 aria-label(+ 다르면 title을 둘째 줄) — 단추에 그 이름이 이미 다 보이면 띄우지 않는다

export const PEN_HOVER_KEY = "lessondeck.penHover";
/**
 * 떨림을 견디는 머묾 (v0.69.2): 사람 손은 펜을 띄운 채 가만히 두어도 떨린다. 이만큼(화면 px, 약 3~4mm) 안에서 떨리면 머문 것으로 보고
 * DWELL_MS 머물면 그 자리의 것을 보인다 — 가리킨 단추 경계를 떨며 넘나들어도 다시 세지 않는다.
 * 0.69.1까지는 가리킨 단추가 바뀌거나 "멀어짐"이 오면 처음부터 다시 세어, 손이 떨리면 0.35초를 채우지 못해 뜨지 않았다
 */
const STILL_PX = 18;
const DWELL_MS = 300;
/** 펜이 호버 높이 가장자리에서 떨려 잠깐 "멀어짐"이 와도 이만큼(ms) 안에 다시 띄우면 이어서 (닫지 않고, 세던 것도 그대로) */
const EXIT_GRACE_MS = 600;
const GAP = 10;
const MARGIN = 8;

const HOSTS = "[data-hover-tip], button, [role='button'], [role='tab'], [role='radio'], [role='menuitem'], [role='slider'], [role='switch'], a[href]";

export interface HoverTip {
  title: string;
  sub?: string;
  img?: string;
}

/**
 * 펜을 띄운 채 움직인 것인지 (v0.69.1·0.69.2): 웹뷰는 S펜 호버를 펜(pen)으로도 마우스(mouse)로도 보내고 필압이 실려 오기도 한다.
 * 앱이면 펜·마우스 움직임 모두(앱에서 마우스를 쓰는 일은 드물다), 앱이 아니면 펜만. 닿았는지는 왼쪽 버튼(닿음)으로만 —
 * 0.69.1은 앱의 "닿아 있음"(뗀 뒤 0.5초까지)도 써서, 쓰다 바로 띄우면 닿은 것으로 보았다
 */
function penHoverEvent(e: PointerEvent): "hover" | "contact" | null {
  if (!(e.pointerType === "pen" || (isNativeApp && e.pointerType === "mouse"))) return null;
  return e.buttons & 1 ? "contact" : "hover";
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
    /** 머무는 자리 (화면 px): 여기서 STILL_PX 안이면 떨림 */
    let anchor: { x: number; y: number } | null = null;
    /** 마지막 띄운 자리와 가리킨 것 */
    let last: Element | null = null;
    let shownHost: HTMLElement | null = null;
    let dwellTimer = 0;
    let exitTimer = 0;
    let quietUntil = 0;
    let logged = false;
    let lastExitLog = 0;
    const clear = () => {
      clearTimeout(dwellTimer);
      clearTimeout(exitTimer);
      anchor = null;
      last = null;
      shownHost = null;
      setShown(null);
    };
    const show = () => {
      if (!last || !penHoverOn() || document.querySelector(".app.lecture")) return;
      const hit = tipFor(last);
      if (!hit || !hit.host.isConnected || hit.host === shownHost) return;
      shownHost = hit.host;
      pushLog(`펜 띄워 미리보기: ${hit.tip.title}`);
      setShown({ tip: hit.tip, rect: hit.host.getBoundingClientRect() });
    };
    const onMove = (e: PointerEvent) => {
      const kind = penHoverEvent(e);
      if (!kind) return;
      // 다시 띄움: 잠깐의 "멀어짐"은 없던 것으로
      clearTimeout(exitTimer);
      if (kind === "contact") {
        if (anchor || shownHost) clear();
        quietUntil = performance.now() + 300;
        return;
      }
      if (!logged) {
        // 입력 디버그: 이 기기에서 호버가 어떻게 오는지 (한 번만)
        logged = true;
        pushLog(`펜 띄움: ${e.pointerType} · 필압 ${e.pressure.toFixed(2)} · 버튼 ${e.buttons}`);
      }
      // 끔 · 강의 모드면 떠 있던 것도 닫는다
      if (!penHoverOn() || document.querySelector(".app.lecture")) {
        if (anchor || shownHost) clear();
        return;
      }
      if (performance.now() < quietUntil) return;
      last = e.target as Element;
      // 떨림(머무는 자리에서 STILL_PX 안)은 세던 것을 그대로 두고, 보이는 것은 다른 것 위로 확실히 옮겨 갈 때만 바꾼다
      if (anchor && Math.hypot(e.clientX - anchor.x, e.clientY - anchor.y) <= STILL_PX) return;
      // 옮겨 감: 새 자리에서 다시 머물기. 보이던 것 위에 아직 있으면 그대로 둔다
      anchor = { x: e.clientX, y: e.clientY };
      clearTimeout(dwellTimer);
      if (shownHost && tipFor(last)?.host !== shownHost) {
        shownHost = null;
        setShown(null);
      }
      dwellTimer = window.setTimeout(show, DWELL_MS);
    };
    const onDown = () => {
      clear();
      quietUntil = performance.now() + 300;
    };
    // 펜이 멀어짐 (relatedTarget 없는 pointerout, 앱은 lessondeckpen near: false): 잠깐 뒤에 닫는다 — 떨려서 잠깐 멀어진 것이면 이어서
    const away = () => {
      if (!anchor && !shownHost) return;
      clearTimeout(exitTimer);
      exitTimer = window.setTimeout(clear, EXIT_GRACE_MS);
      const now = performance.now();
      if (now - lastExitLog > 2000) {
        lastExitLog = now;
        pushLog("펜 띄움 끊김 (0.6초 안에 다시 띄우면 이어서)");
      }
    };
    const onOut = (e: PointerEvent) => {
      if (!e.relatedTarget && (e.pointerType === "pen" || e.pointerType === "mouse")) away();
    };
    const onNear = (e: Event) => {
      if (!(e as Event & { near?: boolean }).near) away();
    };
    window.addEventListener("pointermove", onMove, { capture: true, passive: true });
    window.addEventListener("pointerdown", onDown, { capture: true, passive: true });
    window.addEventListener("pointerout", onOut, { capture: true, passive: true });
    window.addEventListener("lessondeckpen", onNear);
    window.addEventListener("scroll", clear, { capture: true, passive: true });
    window.addEventListener("wheel", clear, { passive: true });
    window.addEventListener("keydown", clear);
    return () => {
      clearTimeout(dwellTimer);
      clearTimeout(exitTimer);
      window.removeEventListener("pointermove", onMove, { capture: true });
      window.removeEventListener("pointerdown", onDown, { capture: true });
      window.removeEventListener("pointerout", onOut, { capture: true });
      window.removeEventListener("lessondeckpen", onNear);
      window.removeEventListener("scroll", clear, { capture: true });
      window.removeEventListener("wheel", clear);
      window.removeEventListener("keydown", clear);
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

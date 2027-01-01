import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { blocksGesture, fingerWritesOn } from "./gestureTarget";
import { pushLog } from "../lib/debugStore";
import { onPalm, palmActive, palmWatch, penRecentlyActive, pointerKind } from "../lib/inputState";
import { liftFollows, PALM_SCROLL_LOCK_PX } from "../lib/palmWatch";
import { clampView, identity, zoomAt, type Size, type View } from "./viewport";
import { usePinnedScroll } from "./usePinnedScroll";
import { holdViewSettle, setViewZoom, viewMoved } from "./viewMotion";

interface Options {
  areaRef: RefObject<HTMLElement | null>;
  pageRef: RefObject<HTMLElement | null>;
  page: Size;
  area: Size;
  /** 켜져 있으면 페이지 위 한 손가락은 필기(InkCanvas 담당), 두 손가락만 확대·이동 */
  fingerDraw: boolean;
  /** 이 값이 바뀌면(페이지 전환) 배율을 원래대로 */
  resetKey: string;
  /** 한 손가락으로 쓸어 페이지 넘기기 */
  swipe: boolean;
  onSwipe: (delta: 1 | -1) => void;
  /** 확대·이동이 끝났을 때 최종 배율 (선명하게 다시 그리기용) */
  onZoomEnd: (z: number) => void;
  /** 손가락이 닿을 때: 기다리던 다시 그리기를 미룬다 (v0.76.2). 미뤘으면 true — 손을 떼면 onZoomEnd를 다시 부른다 */
  deferZoomRender?: () => boolean;
}

type Mode = "idle" | "draw" | "swipe" | "pan" | "pinch";

interface Pt {
  x: number;
  y: number;
}

const SWIPE_MIN = 70;
const SWIPE_MAX_MS = 700;
const TAP_SLOP = 12;
const DOUBLE_TAP_MS = 320;

// 손가락 제스처 (SPEC 6장 입력 규칙: S펜 = 필기, 손가락 = 페이지 넘김·확대)
// - 두 손가락: 확대·축소와 이동
// - 한 손가락: 확대 상태면 이동, 아니면 좌우로 쓸어 페이지 넘김
// - 두 번 탭: 확대 ↔ 원래 크기
// 펜을 쓰는 중이거나 막 쓴 직후의 터치, 손바닥이 닿아 있는 동안(v0.32)의 터치는 손바닥으로 보고 무시한다.
// 손바닥 지켜보기 (v0.71.2): 막 닿은 손은 잠깐 화면을 움직이지 않고, 늦게 손바닥이 되거나 취소되면 움직인 화면을 되돌린다.
export function useViewportGestures(opts: Options) {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const view = useRef<View>(identity);

  const apply = useCallback((animate = false) => {
    const el = optsRef.current.pageRef.current;
    if (!el) return;
    const { z, tx, ty } = view.current;
    el.style.transition = animate ? "transform 180ms ease-out" : "";
    el.style.transform = z === 1 && tx === 0 && ty === 0 ? "" : `translate(${tx}px, ${ty}px) scale(${z})`;
    // 손잡이·옮기기 단추는 확대해도 같은 크기 (v0.55, CSS --iz)
    el.style.setProperty("--iz", String(1 / z));
    setViewZoom(z);
    viewMoved();
  }, []);

  const setView = useCallback(
    (v: View, animate = false) => {
      view.current = v;
      apply(animate);
    },
    [apply],
  );

  // 글상자 입력 때 브라우저가 페이지 영역을 스크롤하면 (v0.48): 영역은 그대로 두고(펜 바가 밀려 묻히지 않게), 확대 중이면 페이지를 그만큼 옮긴다
  usePinnedScroll(opts.areaRef, (dx, dy) => {
    const v = view.current;
    if (v.z <= 1) return;
    const { page, area } = optsRef.current;
    setView(clampView({ ...v, tx: v.tx - dx, ty: v.ty - dy }, page, area));
  });

  // 페이지가 바뀌거나 크기가 바뀌면 원래 크기로
  useLayoutEffect(() => {
    setView(identity);
    optsRef.current.onZoomEnd(1);
  }, [opts.resetKey, opts.page.width, opts.page.height, opts.area.width, opts.area.height, setView]);

  useEffect(() => {
    const area = optsRef.current.areaRef.current!;
    const pointers = new Map<number, Pt>();
    let mode: Mode = "idle";
    let areaRect = area.getBoundingClientRect();
    let start = { p: { x: 0, y: 0 }, t: 0, view: identity };
    let pinch = { d: 1, m: { x: 0, y: 0 }, view: identity };
    let lastTap: { p: Pt; t: number } | null = null;
    let zoomAtStart = 1;
    /** 손바닥 지켜보기: 끌었지만 아직 화면이 따라가지 않음 */
    let held = false;
    /** 이 손이 닿기 전의 화면 (손바닥·취소된 접촉이면 되돌림) */
    let gestureView = identity;
    /** 이 손이 화면을 크게 옮김 = 손가락 (v0.71.3: 그 뒤로는 접촉이 커져도 멈칫하지 않음) */
    let scrolled = false;
    /** 이 손이 닿으며 앞 확대의 다시 그리기를 미뤘다 (v0.76.2) */
    let deferred = false;

    const local = (e: PointerEvent): Pt => ({ x: e.clientX - areaRect.left, y: e.clientY - areaRect.top });
    const two = () => [...pointers.values()].slice(0, 2);
    const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const mid = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

    const startPinch = () => {
      const [a, b] = two();
      pinch = { d: dist(a, b), m: mid(a, b), view: view.current };
      mode = "pinch";
      // 손가락을 다 뗄 때까지 화면 멈춤을 알리지 않는다 (v0.76.2: 잠깐 멈춰도 지난 배율로 선명한 창을 다시 만들지 않게)
      holdViewSettle(true);
    };

    const startSingle = (p: Pt) => {
      start = { p, t: performance.now(), view: view.current };
      mode = view.current.z > 1.01 ? "pan" : "swipe";
    };

    const endGesture = () => {
      mode = "idle";
      held = false;
      if (view.current.z !== zoomAtStart || deferred) optsRef.current.onZoomEnd(view.current.z);
      deferred = false;
      holdViewSettle(false);
    };

    /** 손바닥이었던 손: 그 손이 움직인 화면을 닿기 전으로 */
    const undoGesture = (why: string) => {
      const v = view.current;
      const g = gestureView;
      if (Math.abs(v.tx - g.tx) > 0.5 || Math.abs(v.ty - g.ty) > 0.5 || Math.abs(v.z - g.z) > 0.001) {
        pushLog(`손바닥: ${why} — 움직인 화면 되돌림`);
        setView(g, true);
      }
      endGesture();
    };

    const panTo = (p: Pt) => {
      const { page, area: areaSize } = optsRef.current;
      setView(clampView({ z: start.view.z, tx: start.view.tx + p.x - start.p.x, ty: start.view.ty + p.y - start.p.y }, page, areaSize));
    };

    const onDown = (e: PointerEvent) => {
      // 펜·손은 웹뷰의 pointerType이 아니라 inputState 판정으로 (손바닥처럼 종류를 알 수 없는 접촉도 손으로 본다)
      const kind = pointerKind(e);
      if (kind === "pen") {
        // 손바닥으로 화면을 끌던 중 펜이 닿으면 제스처를 멈춘다
        if (pointers.size) {
          pointers.clear();
          endGesture();
        }
        return;
      }
      if (kind !== "touch") return;
      // 첫 손가락인데 남은 손가락이 있으면 그 뗌을 놓친 것이다 (남겨 두면 한 손가락을 두 손가락 확대로 잘못 본다)
      if (e.isPrimary && pointers.size) {
        pointers.clear();
        endGesture();
      }
      // 첫 손가락이 팔레트·패널 위면 제스처가 아니다. 이미 페이지 위에 손가락이 있으면 두 번째 손가락은 어디든 인정
      if (pointers.size === 0 && blocksGesture(e.target)) return;
      if (penRecentlyActive() || palmActive()) return;
      if (pointers.size === 0) {
        areaRect = area.getBoundingClientRect();
        zoomAtStart = view.current.z;
        gestureView = view.current;
        held = false;
        scrolled = false;
        deferred = optsRef.current.deferZoomRender?.() ?? false;
      }
      const p = local(e);
      pointers.set(e.pointerId, p);
      if (pointers.size === 1) {
        const onPage = fingerWritesOn(e.target);
        if (optsRef.current.fingerDraw && onPage) {
          mode = "draw";
          start = { p, t: performance.now(), view: view.current };
        } else {
          startSingle(p);
        }
      } else if (pointers.size === 2) {
        startPinch();
      }
    };

    const onMove = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      const p = local(e);
      pointers.set(e.pointerId, p);
      const { page, area: areaSize } = optsRef.current;
      if (mode === "pan") {
        // 손바닥 지켜보기: 막 닿았거나 손가락치고 큰 접촉이면 아직 움직이지 않는다
        const w = scrolled ? "go" : palmWatch(pointers.keys());
        if (w === "growing") {
          // 접촉이 커지는 중 (v0.71.3): 손바닥이 넓어지며 옮겨진 자리는 움직임이 아니다 — 지금 자리에서 다시 시작
          start = { ...start, p, view: view.current };
          held = false;
          return;
        }
        if (w !== "go") {
          held = true;
          return;
        }
        held = false;
        panTo(p);
        if (Math.hypot(p.x - start.p.x, p.y - start.p.y) > PALM_SCROLL_LOCK_PX) scrolled = true;
      } else if (mode === "pinch" && pointers.size >= 2) {
        const w = scrolled ? "go" : palmWatch(pointers.keys());
        if (w === "growing") {
          startPinch();
          return;
        }
        if (w !== "go") return;
        {
          const [a, b] = two();
          if (Math.hypot(mid(a, b).x - pinch.m.x, mid(a, b).y - pinch.m.y) > PALM_SCROLL_LOCK_PX || Math.abs(dist(a, b) / pinch.d - 1) > 0.1) scrolled = true;
        }
        const [a, b] = two();
        const z = pinch.view.z * (dist(a, b) / pinch.d);
        setView(zoomAt(pinch.view, pinch.m, mid(a, b), z, page, areaSize));
      }
    };

    const onTap = (p: Pt, target: EventTarget | null) => {
      // 낱말을 톡톡 고르는 중에는 두 번 톡이 확대가 아니다 (v1.14)
      if ((target as Element | null)?.closest?.("[data-tap-picks]")) return;
      const now = performance.now();
      if (lastTap && now - lastTap.t < DOUBLE_TAP_MS && Math.hypot(p.x - lastTap.p.x, p.y - lastTap.p.y) < 40) {
        lastTap = null;
        const { page, area: areaSize } = optsRef.current;
        if (view.current.z > 1.01) setView(identity, true);
        else setView(zoomAt(view.current, p, p, 2, page, areaSize), true);
        optsRef.current.onZoomEnd(view.current.z);
        zoomAtStart = view.current.z;
        return;
      }
      lastTap = { p, t: now };
    };

    const onUp = (e: PointerEvent, cancelled: boolean) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      pointers.delete(e.pointerId);
      // 취소된 접촉: 안드로이드가 손바닥으로 보고 거둔 손 — 움직인 화면을 되돌린다
      if (cancelled && (mode === "pan" || mode === "pinch")) {
        pointers.clear();
        undoGesture("취소된 접촉");
        return;
      }
      if (mode === "pinch") {
        if (pointers.size === 1) {
          // 한 손가락만 남으면 이어서 이동
          const [rest] = pointers.values();
          start = { p: rest, t: performance.now(), view: view.current };
          held = false;
          mode = view.current.z > 1.01 ? "pan" : "idle";
        } else if (pointers.size === 0) {
          endGesture();
        }
        return;
      }
      if (pointers.size > 0) return;
      // 지켜보던 손가락을 뗌: 손가락치고 큰 접촉이 아니면 끈 만큼 따라간다
      if (mode === "pan" && held && !cancelled && liftFollows(palmWatch([e.pointerId]))) panTo(p);
      const dx = p.x - start.p.x;
      const dy = p.y - start.p.y;
      const dt = performance.now() - start.t;
      const isTap = !cancelled && Math.abs(dx) < TAP_SLOP && Math.abs(dy) < TAP_SLOP && dt < 300;
      if (mode === "swipe" && !cancelled) {
        if (optsRef.current.swipe && Math.abs(dx) > SWIPE_MIN && Math.abs(dx) > Math.abs(dy) * 1.5 && dt < SWIPE_MAX_MS) {
          optsRef.current.onSwipe(dx < 0 ? 1 : -1);
        } else if (isTap) {
          onTap(p, e.target);
        }
      } else if (mode === "pan" && isTap) {
        onTap(p, e.target);
      }
      endGesture();
    };

    // 손바닥으로 판정되면 (v0.32) 하던 넘기기·확대·이동을 그 자리에서 멈춘다 (탭·쓸어 넘기기도 없음)
    const offPalm = onPalm((ids) => {
      if (!pointers.size) return;
      const mine = ids.some((id) => pointers.has(id));
      pointers.clear();
      if (mine && (mode === "pan" || mode === "pinch")) undoGesture("손바닥 판정");
      else endGesture();
    });
    const up = (e: PointerEvent) => onUp(e, false);
    const cancel = (e: PointerEvent) => onUp(e, true);
    area.addEventListener("pointerdown", onDown);
    area.addEventListener("pointermove", onMove);
    area.addEventListener("pointerup", up);
    area.addEventListener("pointercancel", cancel);
    return () => {
      offPalm();
      holdViewSettle(false);
      area.removeEventListener("pointerdown", onDown);
      area.removeEventListener("pointermove", onMove);
      area.removeEventListener("pointerup", up);
      area.removeEventListener("pointercancel", cancel);
    };
  }, [setView]);

  const resetZoom = useCallback(() => {
    setView(identity, true);
    optsRef.current.onZoomEnd(1);
  }, [setView]);

  /**
   * HTML 페이지 웹앱 위의 두 손가락 (v0.38): 액자 안 터치는 위 제스처에 오지 않아 안내 스크립트가 알려 준다(frameInput.ts).
   * a, b는 앱 화면 좌표. 두 손가락 확대와 같게: 거리 비율로 확대, 가운데가 움직인 만큼 이동
   */
  const ext = useRef<{ m: Pt; d: number; view: View; z0: number } | null>(null);
  const externalPinch = useCallback(
    (phase: "start" | "move" | "end", a?: Pt, b?: Pt) => {
      const area = optsRef.current.areaRef.current;
      if (phase === "end" || !a || !b || !area) {
        const e = ext.current;
        ext.current = null;
        if (e && view.current.z !== e.z0) optsRef.current.onZoomEnd(view.current.z);
        return;
      }
      const r = area.getBoundingClientRect();
      const la = { x: a.x - r.left, y: a.y - r.top };
      const lb = { x: b.x - r.left, y: b.y - r.top };
      const d = Math.hypot(la.x - lb.x, la.y - lb.y) || 1;
      const m = { x: (la.x + lb.x) / 2, y: (la.y + lb.y) / 2 };
      if (phase === "start" || !ext.current) {
        ext.current = { m, d, view: view.current, z0: view.current.z };
        return;
      }
      const s = ext.current;
      const { page, area: areaSize } = optsRef.current;
      setView(zoomAt(s.view, s.m, m, s.view.z * (d / s.d), page, areaSize));
    },
    [setView],
  );

  return { resetZoom, externalPinch };
}

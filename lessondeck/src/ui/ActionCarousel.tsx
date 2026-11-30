import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";

// 홈 새 문서 메뉴의 3D 회전 (v0.59, SPEC 6장 "새 문서 메뉴 — 3D 회전"):
// 카드들이 고리 위에 늘어서 앞 카드는 크고, 옆·뒤로 갈수록 작고 위로 올라가며 흐려진다.
// 끌기(손가락·펜·마우스) · 휠 · 양옆 단추 · 화살표 키로 돌리고, 옆 카드를 누르면 그 카드가 앞으로, 앞 카드를 누르면 실행.
// 사양을 덜 타게: 라이브러리 없이 CSS transform·opacity만, 움직이는 동안만 requestAnimationFrame(멈추면 아무 일도 안 함),
// React는 앞 카드가 바뀔 때만 다시 그림, 그림자·흐림 효과를 움직이지 않음, "동작 줄이기" 설정이면 바로 그 자리로.

export interface CarouselItem {
  id: string;
  art: string;
  /** 그림이 종이 무늬(템플릿 미리 보기, v0.60)면 종이처럼 */
  paper?: boolean;
  title: string;
  desc: string;
  onSelect: () => void;
}

/** 손을 뗀 뒤 다음 칸으로 다가가는 빠르기 (ms, 작을수록 빠름) */
const EASE_MS = 110;
const DRAG_SLOP = 8;
/** 휠 이만큼마다 한 칸 */
const WHEEL_STEP = 60;

/** -n/2 ~ n/2 사이로 */
function wrap(d: number, n: number): number {
  return d - n * Math.round(d / n);
}

const mod = (a: number, n: number) => ((Math.round(a) % n) + n) % n;

/** 앱을 켜 둔 동안 마지막으로 앞에 있던 카드 (문서를 열었다 돌아와도 그 카드가 앞에) */
const lastFront = new Map<string, number>();

function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function ActionCarousel({ items, label = "새 문서" }: { items: CarouselItem[]; label?: string }) {
  const n = items.length;
  const stage = useRef<HTMLDivElement>(null);
  const els = useRef<(HTMLButtonElement | null)[]>([]);
  const start = Math.min(lastFront.get(label) ?? 0, Math.max(0, n - 1));
  const pos = useRef(start);
  const target = useRef(start);
  const raf = useRef(0);
  const last = useRef(0);
  const [front, setFront] = useState(start);
  const frontRef = useRef(start);
  const drag = useRef<{ id: number; x0: number; y0: number; p0: number; on: boolean; samples: [number, number][] } | null>(null);
  /** 끈 뒤 따라오는 click 하나는 실행하지 않는다 */
  const dragged = useRef(false);

  /** 카드 자리: 고리 위 각도에서 x(옆) · y(뒤로 갈수록 위) · 크기 · 돌림 · 흐림 · 겹침 순서 */
  const layout = useCallback(() => {
    const el = stage.current;
    if (!el) return;
    const w = el.clientWidth;
    const rx = Math.min(w * 0.34, 260);
    // 뒤 카드가 앞 카드 위로 반쯤 보이게 (그림처럼 고리를 조금 위에서 내려다본 모양)
    const ry = 104;
    for (let i = 0; i < n; i++) {
      const item = els.current[i];
      if (!item) continue;
      const phi = (wrap(i - pos.current, n) * 2 * Math.PI) / n;
      const t = (1 + Math.cos(phi)) / 2; // 앞 1 · 뒤 0
      const x = Math.sin(phi) * rx;
      const y = -(1 - t) * ry;
      const s = 0.5 + 0.5 * t;
      const turn = Math.sin(phi) * 40;
      item.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${s.toFixed(3)}) rotateY(${turn.toFixed(1)}deg)`;
      item.style.opacity = (0.35 + 0.65 * t).toFixed(3);
      item.style.zIndex = String(Math.round(t * 100));
    }
    const f = mod(pos.current, n);
    if (f !== frontRef.current) {
      frontRef.current = f;
      lastFront.set(label, f);
      setFront(f);
    }
  }, [n, label]);

  const stop = () => {
    cancelAnimationFrame(raf.current);
    raf.current = 0;
    stage.current?.classList.remove("moving");
  };

  const tick = useCallback(
    (now: number) => {
      const dt = Math.min(64, now - (last.current || now));
      last.current = now;
      const gap = target.current - pos.current;
      if (Math.abs(gap) < 0.002) {
        pos.current = target.current;
        layout();
        stop();
        return;
      }
      pos.current += gap * (1 - Math.exp(-dt / EASE_MS));
      layout();
      raf.current = requestAnimationFrame(tick);
    },
    [layout],
  );

  const run = useCallback(() => {
    if (reducedMotion()) {
      pos.current = target.current;
      layout();
      return;
    }
    if (raf.current) return;
    stage.current?.classList.add("moving");
    last.current = 0;
    raf.current = requestAnimationFrame(tick);
  }, [layout, tick]);

  /** k칸 돌리기 (+: 오른쪽 카드가 앞으로) */
  const turn = useCallback(
    (k: number) => {
      target.current = Math.round(target.current) + k;
      run();
    },
    [run],
  );

  /** i번째 카드를 가까운 쪽으로 돌려 앞으로 */
  const bring = (i: number) => {
    target.current = Math.round(pos.current) + wrap(i - Math.round(pos.current), n);
    run();
  };

  useLayoutEffect(() => {
    layout();
  }, [layout]);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => layout());
    ro.observe(el);
    // 휠: 한 칸씩 (트랙패드처럼 잘게 오는 것은 모아서). 스크롤 대신 돌린다
    let acc = 0;
    let lastStep = 0;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      e.preventDefault();
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      acc += e.deltaMode === 1 ? d * 30 : d;
      const now = performance.now();
      if (Math.abs(acc) >= WHEEL_STEP && now - lastStep > 140) {
        turn(acc > 0 ? 1 : -1);
        acc = 0;
        lastStep = now;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener("wheel", onWheel);
      cancelAnimationFrame(raf.current);
    };
  }, [layout, turn]);

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button > 0 || drag.current) return;
    dragged.current = false;
    drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, p0: pos.current, on: false, samples: [[e.timeStamp, e.clientX]] };
  };
  const step = () => Math.max(90, Math.min((stage.current?.clientWidth ?? 600) * 0.3, 240));
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x0;
    if (!d.on) {
      if (Math.abs(dx) < DRAG_SLOP || Math.abs(dx) < Math.abs(e.clientY - d.y0)) return;
      d.on = true;
      dragged.current = true;
      stop();
      d.p0 = pos.current + dx / step();
      stage.current?.classList.add("moving");
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // 잡지 못해도 끌기는 된다
      }
    }
    pos.current = d.p0 - dx / step();
    target.current = pos.current;
    d.samples.push([e.timeStamp, e.clientX]);
    if (d.samples.length > 5) d.samples.shift();
    layout();
  };
  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.on) return;
    // 튕긴 빠르기만큼 더 돌고 가까운 칸에 멈춘다
    const [t0, x0] = d.samples[0];
    const [t1, x1] = d.samples[d.samples.length - 1];
    const v = t1 > t0 ? (x1 - x0) / (t1 - t0) : 0; // px/ms
    const fling = Math.max(-2, Math.min(2, (-v * 180) / step()));
    target.current = Math.round(pos.current + fling);
    run();
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    turn(e.key === "ArrowRight" ? 1 : -1);
    requestAnimationFrame(() => els.current[mod(target.current, n)]?.focus({ preventScroll: true }));
  };

  return (
    <section className="car" aria-label={label} aria-roledescription="회전 메뉴">
      <div
        ref={stage}
        className="car-stage"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
        onClickCapture={(e) => {
          if (dragged.current) {
            dragged.current = false;
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        {items.map((it, i) => (
          <button
            key={it.id}
            ref={(el) => {
              els.current[i] = el;
            }}
            type="button"
            className={`car-item${i === front ? " front" : ""}`}
            tabIndex={i === front ? 0 : -1}
            aria-label={i === front ? `${it.title}: ${it.desc}` : `${it.title} (앞으로 돌리기)`}
            aria-current={i === front || undefined}
            onClick={() => (i === frontRef.current && Math.abs(pos.current - Math.round(pos.current)) < 0.15 ? it.onSelect() : bring(i))}
          >
            <img className={`car-art${it.paper ? " paper" : ""}`} src={it.art} alt="" draggable={false} decoding="async" />
            <strong>{it.title}</strong>
            <small>{it.desc}</small>
          </button>
        ))}
      </div>
      <div className="car-nav">
        <button type="button" className="car-arrow" aria-label="이전 메뉴" onClick={() => turn(-1)}>
          <ChevronLeft size={18} />
        </button>
        <span className="car-dots" aria-hidden="true">
          {items.map((it, i) => (
            <span key={it.id} className={i === front ? "on" : undefined} />
          ))}
        </span>
        <button type="button" className="car-arrow" aria-label="다음 메뉴" onClick={() => turn(1)}>
          <ChevronRight size={18} />
        </button>
      </div>
    </section>
  );
}

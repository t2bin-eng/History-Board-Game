import { Maximize, Pause, Play, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { placeOf } from "../doc/places";
import { byTime, regionColor, spotLabel, yearLabel, type TimeEvent, type TimeLink } from "../doc/timeline";
import { landPath, project, WORLD_H, WORLD_W } from "./worldMap";

// 연표의 지도 (v1.13, SPEC 6장): 지명을 아는 사건을 점으로, 아래 막대로 때를 옮긴다. 지금의 국경은 그리지 않는다

interface View {
  x: number;
  y: number;
  k: number;
}
interface Pin {
  key: string;
  name: string;
  x: number;
  y: number;
  events: TimeEvent[];
}
const MAX_K = 46;
/** 이보다 가까운 점은 하나로 */
const NEAR = 30;

export function TimelineMap({ events, links, showDoc, onPress }: { events: readonly TimeEvent[]; links: readonly TimeLink[]; showDoc: boolean; onPress: (e: TimeEvent) => void }) {
  const placed = useMemo(() => events.flatMap((e) => (placeOf(e.p) ? [{ e, at: placeOf(e.p)! }] : [])), [events]);
  const years = useMemo(() => [...new Set(placed.map((p) => p.e.y))].sort((a, b) => a - b), [placed]);
  /** 몇째 해까지. null이면 모두 */
  const [till, setTill] = useState<number | null>(null);
  const upto = till === null ? years.length - 1 : Math.min(till, years.length - 1);
  const pins = useMemo(() => {
    const by = new Map<string, Pin>();
    for (const { e, at } of placed) {
      if (e.y > years[upto]) continue;
      const pin = by.get(at.name) ?? { key: at.name, name: at.name, ...project(at.lat, at.lon), events: [] };
      pin.events.push(e);
      by.set(at.name, pin);
    }
    return [...by.values()];
  }, [placed, years, upto]);

  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const clamp = useCallback(
    (v: View): View => {
      const min = Math.max(size.w / WORLD_W, size.h / WORLD_H) || 1;
      const k = Math.min(MAX_K, Math.max(min, v.k));
      return { k, x: Math.min(0, Math.max(size.w - WORLD_W * k, v.x)), y: Math.min(0, Math.max(size.h - WORLD_H * k, v.y)) };
    },
    [size],
  );
  const everywhere = useMemo(() => placed.map((p) => project(p.at.lat, p.at.lon)), [placed]);
  const fit = useCallback(() => {
    if (!size.w || !everywhere.length) {
      setView(clamp({ x: 0, y: 0, k: 0 }));
      return;
    }
    const [x0, x1] = [Math.min(...everywhere.map((p) => p.x)), Math.max(...everywhere.map((p) => p.x))];
    const [y0, y1] = [Math.min(...everywhere.map((p) => p.y)), Math.max(...everywhere.map((p) => p.y))];
    // 한곳에 모여 있어도 둘레가 보이게
    const k = Math.min((size.w - 150) / Math.max(28, x1 - x0), (size.h - 130) / Math.max(20, y1 - y0));
    setView(clamp({ k, x: size.w / 2 - ((x0 + x1) / 2) * k, y: size.h / 2 - ((y0 + y1) / 2) * k }));
  }, [size, everywhere, clamp]);
  useLayoutEffect(() => {
    const el = host.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useLayoutEffect(fit, [fit]);

  // 땅 그리기
  const [land, setLand] = useState<Path2D | null>(null);
  useEffect(() => {
    let on = true;
    void landPath().then((p) => on && setLand(p));
    return () => {
      on = false;
    };
  }, []);
  useLayoutEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx || !size.w) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const [w, h] = [Math.round(size.w * dpr), Math.round(size.h * dpr)];
    if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!land) return;
    const css = getComputedStyle(c);
    ctx.setTransform(view.k * dpr, 0, 0, view.k * dpr, view.x * dpr, view.y * dpr);
    ctx.fillStyle = css.getPropertyValue("--land").trim() || "#ddd";
    ctx.strokeStyle = css.getPropertyValue("--coast").trim() || "#bbb";
    ctx.lineWidth = 1 / view.k;
    ctx.lineJoin = "round";
    ctx.fill(land);
    ctx.stroke(land);
  }, [land, view, size]);

  // 옮기고 키우기
  const zoomAt = useCallback(
    (px: number, py: number, by: number) =>
      setView((v) => {
        const k = clamp({ ...v, k: v.k * by }).k;
        return clamp({ k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k });
      }),
    [clamp],
  );
  useEffect(() => {
    const el = host.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(false);
  const onDown = (e: React.PointerEvent) => {
    if (e.button > 0) return;
    if (!fingers.current.size) moved.current = false;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const f = fingers.current;
    const was = f.get(e.pointerId);
    if (!was) return;
    const [dx, dy] = [e.clientX - was.x, e.clientY - was.y];
    if (!moved.current) {
      if (Math.hypot(dx, dy) < 7 && f.size < 2) return;
      moved.current = true;
      // 움직이기 시작하면 잡는다 (톡 누르기는 점이 받게)
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    f.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const n = Math.max(1, f.size);
    setView((v) => clamp({ ...v, x: v.x + dx / n, y: v.y + dy / n }));
    if (f.size === 2) {
      const other = [...f].find(([id]) => id !== e.pointerId)![1];
      const r = e.currentTarget.getBoundingClientRect();
      const [d0, d1] = [Math.hypot(was.x - other.x, was.y - other.y), Math.hypot(e.clientX - other.x, e.clientY - other.y)];
      if (d0 > 8) zoomAt((e.clientX + other.x) / 2 - r.left, (e.clientY + other.y) / 2 - r.top, d1 / d0);
    }
  };
  const onUp = (e: React.PointerEvent) => fingers.current.delete(e.pointerId);

  // 가까운 점은 묶고, 이름은 겹치지 않는 것만
  const [pick, setPick] = useState<ReadonlySet<string> | null>(null);
  const now = years[upto];
  const groups = useMemo(() => {
    const at = (p: Pin) => ({ x: p.x * view.k + view.x, y: p.y * view.k + view.y });
    const out: { x: number; y: number; pins: Pin[]; events: TimeEvent[]; label: string; named: boolean }[] = [];
    for (const p of [...pins].sort((a, b) => b.events.length - a.events.length)) {
      const s = at(p);
      const g = out.find((o) => Math.hypot(o.x - s.x, o.y - s.y) < NEAR);
      if (g) {
        g.pins.push(p);
        g.events.push(...p.events);
      } else out.push({ ...s, pins: [p], events: [...p.events], label: "", named: true });
    }
    const boxes: { x0: number; x1: number; y0: number; y1: number }[] = out.map((g) => ({ x0: g.x - 14, x1: g.x + 14, y0: g.y - 14, y1: g.y + 14 }));
    for (const g of out) {
      g.label = g.pins.length > 1 ? `${g.pins[0].name} 외 ${g.pins.length - 1}곳` : g.pins[0].name;
      const half = g.label.length * 6.4 + 6;
      const b = { x0: g.x - half, x1: g.x + half, y0: g.y + 15, y1: g.y + 33 };
      g.named = !boxes.some((o) => o.x0 < b.x1 && o.x1 > b.x0 && o.y0 < b.y1 && o.y1 > b.y0);
      if (g.named) boxes.push(b);
      g.events.sort(byTime);
    }
    return out;
  }, [pins, view]);
  const inside = (p: { x: number; y: number }) => p.x > -40 && p.x < size.w + 40 && p.y > -40 && p.y < size.h + 40;
  const arrows = useMemo(
    () =>
      links.flatMap((l) => {
        const [a, b] = [groups.find((g) => g.events.some((e) => e.key === l.from)), groups.find((g) => g.events.some((e) => e.key === l.to))];
        if (!a || !b || a === b) return [];
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        const d = Math.hypot(dx, dy);
        const [cx, cy] = [(a.x + b.x) / 2 - dy * 0.18, (a.y + b.y) / 2 + dx * 0.18];
        const back = Math.atan2(b.y - cy, b.x - cx);
        // 아래에서 올라오면 이름표 밑에서 멈춘다
        const off = b.named && Math.sin(back) < -0.5 ? 36 : 17;
        const [x1, y1] = [b.x - Math.cos(back) * off, b.y - Math.sin(back) * off];
        const from = Math.atan2(cy - a.y, cx - a.x);
        return d < 44 ? [] : [{ key: `${l.from}>${l.to}`, d: `M${a.x + Math.cos(from) * 15} ${a.y + Math.sin(from) * 15}Q${cx} ${cy} ${x1} ${y1}M${x1 - 8 * Math.cos(back - 0.5)} ${y1 - 8 * Math.sin(back - 0.5)}L${x1} ${y1}L${x1 - 8 * Math.cos(back + 0.5)} ${y1 - 8 * Math.sin(back + 0.5)}` }];
      }),
    [links, groups],
  );
  const picked = pick && pins.filter((p) => pick.has(p.key));
  const list = picked?.flatMap((p) => p.events.map((e) => ({ e, name: p.name }))).sort((a, b) => byTime(a.e, b.e)) ?? [];

  // 차례로 보기
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => {
      setTill((v) => {
        const next = (v ?? years.length - 1) + 1;
        if (next < years.length) return next;
        setPlaying(false);
        return years.length - 1;
      });
    }, 1100);
    return () => window.clearInterval(t);
  }, [playing, years.length]);
  const play = () => {
    if (!playing && upto >= years.length - 1) setTill(0);
    setPlaying(!playing);
    setPick(null);
  };

  const missing = events.length - placed.length;
  if (!placed.length) return <p className="cl-empty">지명을 아는 사건이 아직 없습니다. 흐름에서 ⋯ 를 눌러 ‘곳’을 적으면 여기에 점이 찍힙니다.</p>;
  return (
    <div className="tl-map">
      <div ref={host} className="tl-map-view" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onClick={(e) => e.target === e.currentTarget && !moved.current && setPick(null)}>
        <canvas ref={canvas} />
        <svg className="tl-links" aria-hidden="true">
          {arrows.map((a) => (
            <path key={a.key} d={a.d} />
          ))}
        </svg>
        {groups.filter(inside).map((g) => {
          const fresh = g.events.some((e) => e.y === now) && till !== null;
          const on = !!pick && g.pins.some((p) => pick.has(p.key));
          return (
            <button
              key={g.pins[0].key}
              className={`tl-pin${fresh ? " fresh" : ""}${on ? " on" : ""}`}
              style={{ left: g.x, top: g.y, "--c": regionColor(g.events[0].r) } as CSSProperties}
              aria-label={`${g.label} 사건 ${g.events.length}개`}
              onClick={() => !moved.current && setPick(new Set(g.pins.map((p) => p.key)))}
            >
              <i>{g.events.length > 1 ? g.events.length : ""}</i>
              {g.named && <span>{g.label}</span>}
            </button>
          );
        })}
        <button className="mm-fit" aria-label="사건이 모두 보이게" onClick={fit}>
          <Maximize size={18} />
        </button>
        {picked && picked.length > 0 && (
          <div className="tl-place" role="region" aria-label={picked.map((p) => p.name).join(", ")}>
            <header>
              <b>{picked.length > 1 ? `${picked[0].name} 외 ${picked.length - 1}곳` : picked[0].name}</b>
              <button aria-label="닫기" onClick={() => setPick(null)}>
                <X size={16} />
              </button>
            </header>
            <ul>
              {list.map(({ e, name }) => (
                <li key={e.key}>
                  <button onClick={() => onPress(e)}>
                    <small>{yearLabel(e)}</small>
                    <span>
                      {e.t}
                      {(picked.length > 1 || e.spots[0]) && <em>{[picked.length > 1 ? name : "", e.spots[0] ? spotLabel(e.spots[0], showDoc) : ""].filter(Boolean).join(" · ")}</em>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="tl-time">
        {years.length > 1 && (
          <>
            <button className="tl-play" aria-label={playing ? "멈추기" : "차례로 보기"} onClick={play}>
              {playing ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <input type="range" min={0} max={years.length - 1} step={1} value={upto} style={{ "--at": `${years.length > 1 ? (upto / (years.length - 1)) * 100 : 100}%` } as CSSProperties} aria-label="때" aria-valuetext={`${yearLabel({ y: now })}년까지`} onChange={(e) => (setPlaying(false), setTill(Number(e.target.value)))} />
            <b>{yearLabel({ y: now })}년까지</b>
          </>
        )}
        {missing > 0 && <small>곳을 모르는 사건 {missing}개는 지도에 없습니다</small>}
      </div>
    </div>
  );
}

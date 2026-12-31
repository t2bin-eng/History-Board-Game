import { ArrowRight, FilePlus2, Maximize, Network, RotateCcw, Undo2, Unlink, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { pageNumberLabel } from "../doc/boxes";
import { around, CARD_PAD, layoutMap, linkEnds, type Placed } from "../doc/mapLayout";
import { joinMaps, type ConceptMap, type MapNode, type MapSpot } from "../doc/mindmap";
import type { DocState, MapPrefs, Page } from "../doc/types";
import { paintInk } from "../ink/inkPaint";
import type { Stroke } from "../ink/types";
import { onBackPress } from "../lib/nativeShell";
import { mapSize } from "../view/mapPage";
import { regionCanvas } from "../view/pageSnapshot";
import { TwinGlyph } from "../view/TwinLayer";

// 개념 관계도 (v1.9, SPEC 6장): 필기에서 선으로 이은 것들을 한 그림으로. 덩어리를 누르면 그 자리로 간다

interface Props {
  doc: DocState;
  pageId: string;
  inkOf: (pageId: string) => Stroke[];
  scan: (page: Page) => ConceptMap;
  onPrefs: (f: (m: MapPrefs) => MapPrefs) => void;
  onGo: (spot: MapSpot) => void;
  onPage: (map: ConceptMap, at: ReadonlyMap<string, Placed>) => void;
  onClose: () => void;
}

interface View {
  x: number;
  y: number;
  k: number;
}
const MIN_K = 0.12;
const MAX_K = 2.4;
/** 이만큼 움직여야 끌기 (px) */
const DRAG_FROM = 7;

export default function MindMapDialog({ doc, pageId, inkOf, scan, onPrefs, onGo, onPage, onClose }: Props) {
  // 쪽마다 훑는다. 쪽이 많아도 화면이 멈추지 않게 조금씩, 지금 쪽부터
  const [maps, setMaps] = useState<ReadonlyMap<string, ConceptMap>>(new Map());
  const [done, setDone] = useState(false);
  const scanRef = useRef(scan);
  scanRef.current = scan;
  const docRef = useRef(doc);
  docRef.current = doc;
  useEffect(() => {
    const pages = [...docRef.current.pages].sort((a, b) => Number(b.id === pageId) - Number(a.id === pageId));
    const found = new Map<string, ConceptMap>();
    let timer = 0;
    const step = () => {
      const until = performance.now() + 24;
      while (pages.length && performance.now() < until) {
        const p = pages.shift()!;
        const m = scanRef.current(p);
        if (m.edges.length) found.set(p.id, m);
      }
      if (pages.length) timer = window.setTimeout(step, 0);
      else {
        setMaps(found);
        setDone(true);
      }
    };
    timer = window.setTimeout(step, 0);
    return () => window.clearTimeout(timer);
  }, [pageId]);

  const prefs = doc.map;
  const cut = useMemo(() => new Set(prefs?.cut), [prefs?.cut]);
  const order = useMemo(() => doc.pages.map((p) => p.id), [doc.pages]);
  const whole = useMemo(() => joinMaps(order.flatMap((id) => maps.get(id) ?? []), cut), [maps, order, cut]);
  const cutHere = useMemo(() => [...maps.values()].reduce((n, m) => n + m.edges.filter((e) => cut.has(e.id)).length, 0), [maps, cut]);
  const [scope, setScope] = useState<"page" | "doc" | null>(null);
  const hasHere = maps.has(pageId);
  const all = scope ? scope === "doc" : !hasHere || maps.size === 1;
  const map = useMemo(() => (all ? whole : joinMaps([maps.get(pageId) ?? { nodes: [], edges: [] }], cut)), [all, whole, maps, pageId, cut]);
  // 자리는 늘 문서 전체로 정한다: 범위를 바꿔도 덩어리가 같은 자리에 있다
  const base = useMemo(() => layoutMap(whole, prefs?.at, order), [whole, prefs?.at, order]);
  const [drag, setDrag] = useState<{ key: string; x: number; y: number } | null>(null);
  const at = useMemo(() => {
    const p = drag && base.get(drag.key);
    return p ? new Map(base).set(drag!.key, { ...p, x: drag!.x, y: drag!.y }) : base;
  }, [base, drag]);

  const [pick, setPick] = useState<{ node: string } | { edge: string } | null>(null);
  const node = pick && "node" in pick ? map.nodes.find((n) => n.key === pick.node) : undefined;
  const edge = pick && "edge" in pick ? map.edges.find((e) => e.id === pick.edge) : undefined;
  const near = useMemo(() => {
    if (!node) return null;
    return new Set([node.key, ...map.edges.flatMap((e) => (e.a === node.key ? [e.b] : e.b === node.key ? [e.a] : []))]);
  }, [node, map]);

  // ── 화면: 옮기고 키우기 ──
  const viewport = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const fit = () => {
    const el = viewport.current;
    const b = around(map.nodes.flatMap((n) => base.get(n.key) ?? []));
    if (!el || !b) return;
    const [w, h] = [el.clientWidth, el.clientHeight];
    const k = Math.min(1.25, Math.max(MIN_K, Math.min((w - 56) / (b.x1 - b.x0), (h - 56) / (b.y1 - b.y0))));
    setView({ k, x: w / 2 - ((b.x0 + b.x1) / 2) * k, y: h / 2 - ((b.y0 + b.y1) / 2) * k });
  };
  const fitRef = useRef(fit);
  fitRef.current = fit;
  useLayoutEffect(() => {
    if (done) fitRef.current();
  }, [done, all]);
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || !e.shiftKey) zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    const ro = new ResizeObserver(() => fitRef.current());
    ro.observe(el);
    return () => {
      el.removeEventListener("wheel", onWheel);
      ro.disconnect();
    };
  }, []);
  function zoomAt(px: number, py: number, by: number) {
    setView((v) => {
      const k = Math.min(MAX_K, Math.max(MIN_K, v.k * by));
      return { k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k };
    });
  }

  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const hold = useRef<{ id: number; x: number; y: number; view: View; key?: string; edge?: string; moved: boolean } | null>(null);
  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button > 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size > 1) {
      // 두 손가락: 끌던 덩어리는 제자리로
      setDrag(null);
      if (hold.current) hold.current = { ...hold.current, key: undefined, edge: undefined, moved: true };
      return;
    }
    const t = e.target as Element;
    hold.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      view: viewRef.current,
      key: t.closest<HTMLElement>("[data-node]")?.dataset.node,
      edge: t.closest("[data-edge]")?.getAttribute("data-edge") ?? undefined,
      moved: false,
    };
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const f = fingers.current;
    const was = f.get(e.pointerId);
    if (!was) return;
    const h = hold.current;
    if (f.size === 2) {
      const other = [...f].find(([id]) => id !== e.pointerId)![1];
      const r = e.currentTarget.getBoundingClientRect();
      const [d0, d1] = [Math.hypot(was.x - other.x, was.y - other.y), Math.hypot(e.clientX - other.x, e.clientY - other.y)];
      const [mx, my] = [(e.clientX + other.x) / 2 - r.left, (e.clientY + other.y) / 2 - r.top];
      const [dx, dy] = [(e.clientX - was.x) / 2, (e.clientY - was.y) / 2];
      setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
      if (d0 > 8) zoomAt(mx, my, d1 / d0);
      f.set(e.pointerId, { x: e.clientX, y: e.clientY });
      return;
    }
    f.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!h || h.id !== e.pointerId) return;
    const [dx, dy] = [e.clientX - h.x, e.clientY - h.y];
    if (!h.moved && Math.hypot(dx, dy) < DRAG_FROM) return;
    h.moved = true;
    const p = h.key && base.get(h.key);
    if (p) setDrag({ key: h.key!, x: p.x + dx / h.view.k, y: p.y + dy / h.view.k });
    else setView({ ...h.view, x: h.view.x + dx, y: h.view.y + dy });
  };
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    fingers.current.delete(e.pointerId);
    const h = hold.current;
    if (!h) return;
    if (fingers.current.size) {
      // 한 손가락이 남으면 거기서부터 이어서 민다
      const [id, p] = [...fingers.current][0];
      hold.current = { id, ...p, view: viewRef.current, moved: true };
      return;
    }
    hold.current = null;
    if (e.type === "pointercancel") {
      setDrag(null);
      return;
    }
    if (drag) {
      // 처음 옮기면 모두의 자리를 적는다: 필기를 더 해도 나머지가 자리를 바꾸지 않게
      const now = Object.fromEntries([...at].map(([k, p]): [string, [number, number]] => [k, [Math.round(p.x), Math.round(p.y)]]));
      onPrefs((m) => ({ ...m, at: now }));
      setDrag(null);
    } else if (!h.moved) setPick(h.key ? { node: h.key } : h.edge ? { edge: h.edge } : null);
  };

  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      closeRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    const off = onBackPress(() => closeRef.current());
    return () => {
      window.removeEventListener("keydown", onKey, true);
      off();
    };
  }, []);

  const label = (id: string) => pageNumberLabel(doc.pages, doc.hidden, id) ?? "숨긴 쪽";
  const empty = done && !map.nodes.length;
  // 선은 화면에서 늘 비슷한 굵기로
  const px = 1 / Math.max(0.35, Math.min(1.2, view.k));
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal mindmap" role="dialog" aria-label="개념 관계도" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <strong>
            <Network size={18} /> 개념 관계도
          </strong>
          <div className="cl-scope" role="radiogroup" aria-label="범위">
            <button role="radio" aria-checked={!all} onClick={() => (setScope("page"), setPick(null))}>
              이 쪽
            </button>
            <button role="radio" aria-checked={all} onClick={() => (setScope("doc"), setPick(null))}>
              문서 전체
            </button>
          </div>
          <button className="pp-icon" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div ref={viewport} className={`mm-view${drag ? " dragging" : ""}`} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          {!done && <p className="cl-empty">필기를 훑는 중…</p>}
          {empty && (
            <div className="cl-empty mm-empty">
              <svg viewBox="0 0 220 84" width="220" aria-hidden="true">
                <rect x="4" y="24" width="72" height="36" rx="10" />
                <rect x="144" y="24" width="72" height="36" rx="10" />
                <path d="M84 42 H132 M124 34 L133 42 L124 50" />
                <path className="ink" d="M18 45 q6 -12 12 0 t12 0 t12 0 M158 45 q6 -12 12 0 t12 0 t12 0" />
              </svg>
              {all ? "떨어져 있는 두 필기 사이에 선이나 화살표를 그으면 여기에 이어집니다." : "이 쪽에는 선으로 이은 필기가 없습니다."}
            </div>
          )}
          {done && !empty && (
            <div className="mm-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
              <svg className="mm-lines">
                {map.edges.map((e) => {
                  const [a, b] = [at.get(e.a), at.get(e.b)];
                  const ends = a && b && linkEnds(a, b, 3);
                  if (!ends) return null;
                  const [[x0, y0], [x1, y1]] = ends;
                  const on = edge?.id === e.id;
                  const dim = near && e.a !== node!.key && e.b !== node!.key;
                  return (
                    <g key={e.id} data-edge={e.id} className={`${on ? "on" : ""}${dim ? " dim" : ""}`}>
                      <line className="hit" x1={x0} y1={y0} x2={x1} y2={y1} strokeWidth={26 * px} />
                      <line x1={x0} y1={y0} x2={x1} y2={y1} strokeWidth={2.4 * px} />
                      {e.toB && <polyline points={head(x0, y0, x1, y1, 11 * px)} strokeWidth={2.4 * px} />}
                      {e.toA && <polyline points={head(x1, y1, x0, y0, 11 * px)} strokeWidth={2.4 * px} />}
                    </g>
                  );
                })}
              </svg>
              {map.nodes.map((n) => {
                const p = at.get(n.key);
                if (!p) return null;
                const names = [...new Set(n.spots.map((s) => label(s.pageId)))];
                return (
                  <button
                    key={n.key}
                    type="button"
                    data-node={n.key}
                    className={`mm-node${node?.key === n.key ? " on" : ""}${near && !near.has(n.key) ? " dim" : ""}`}
                    style={{ left: p.x - p.w / 2, top: p.y - p.h / 2, width: p.w, height: p.h }}
                    aria-label={`${n.kind === "ink" ? "필기" : n.kind === "box" ? "글상자" : "그림"}, ${names.join("·")}`}
                    onClick={(e) => e.detail === 0 && setPick({ node: n.key })}
                  >
                    <NodeArt node={n} card={p} doc={doc} inkOf={inkOf} />
                    {all && (
                      <small style={{ fontSize: 11 * Math.max(1, Math.min(2, px)) }}>
                        {names.length > 1 && <TwinGlyph px={11 * Math.max(1, Math.min(2, px))} />}
                        {names.length > 2 ? `${names.length}곳` : names.join("·")}
                      </small>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          {done && !empty && (
            <button className="mm-fit" aria-label="한눈에 보기" title="한눈에 보기" onPointerDown={(e) => e.stopPropagation()} onClick={fit}>
              <Maximize size={18} />
            </button>
          )}
        </div>
        <footer className="sp-foot mm-foot">
          {node ? (
            <>
              <span>{near!.size - 1}개와 이어짐</span>
              {[...new Map(node.spots.map((s) => [s.pageId, s])).values()].slice(0, 5).map((s) => (
                <button key={s.pageId} className="go" onClick={() => onGo(s)}>
                  {label(s.pageId)}으로 <ArrowRight size={16} />
                </button>
              ))}
            </>
          ) : edge ? (
            <>
              <span>필기의 선은 그대로 둡니다</span>
              <button
                onClick={() => {
                  onPrefs((m) => ({ ...m, cut: [...new Set([...(m.cut ?? []), ...edge.ids])] }));
                  setPick(null);
                }}
              >
                <Unlink size={17} /> 관계도에서 빼기
              </button>
            </>
          ) : (
            <>
              <span>{done && !empty ? `개념 ${map.nodes.length} · 관계 ${map.edges.length}` : ""}</span>
              {cutHere > 0 && (
                <button
                  onClick={() => {
                    const mine = new Set([...maps.values()].flatMap((m) => m.edges.map((e) => e.id)));
                    onPrefs((m) => ({ ...m, cut: m.cut?.filter((id) => !mine.has(id)) }));
                  }}
                >
                  <Undo2 size={17} /> 뺀 선 {cutHere}개 되돌리기
                </button>
              )}
              {prefs?.at && !empty && (
                <button onClick={() => onPrefs((m) => ({ ...m, at: undefined }))}>
                  <RotateCcw size={17} /> 자동 배치로
                </button>
              )}
              {!empty && done && (
                <button className="main" onClick={() => onPage(map, at)}>
                  <FilePlus2 size={18} /> 새 쪽으로
                </button>
              )}
            </>
          )}
        </footer>
      </section>
    </div>
  );
}

/** 화살촉: (x1, y1)을 가리키는 두 날개 */
function head(x0: number, y0: number, x1: number, y1: number, l: number): string {
  const a = Math.atan2(y0 - y1, x0 - x1);
  const wing = (d: number) => `${x1 + Math.cos(a + d) * l},${y1 + Math.sin(a + d) * l}`;
  return `${wing(0.5)} ${x1},${y1} ${wing(-0.5)}`;
}

/** 카드 속 그림: 필기는 그 획만, 글상자·스티커는 그것만 그린다 */
function NodeArt({ node, card, doc, inkOf }: { node: MapNode; card: Placed; doc: DocState; inkOf: (pageId: string) => Stroke[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const spot = node.spots[0];
  const [w, h] = [card.w - CARD_PAD * 2, card.h - CARD_PAD * 2];
  const page = doc.pages.find((p) => p.id === spot.pageId);
  const strokes = useMemo(() => {
    const ids = new Set(spot.ids);
    return node.kind === "ink" ? inkOf(spot.pageId).filter((s) => ids.has(s.id)) : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node]);
  /** 밝은 색으로만 쓴 필기(어두운 바탕 위)는 어두운 카드에 */
  const dark = strokes.length > 0 && strokes.every((s) => bright(s.color));
  useEffect(() => {
    const c = ref.current;
    if (!c || !page) return;
    const q = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
    const size = mapSize(page, doc);
    const { box } = spot;
    if (node.kind === "ink") {
      c.width = Math.max(1, Math.round((w + 8) * q));
      c.height = Math.max(1, Math.round((h + 8) * q));
      const ctx = c.getContext("2d");
      if (!ctx) return;
      const k = card.k * q;
      ctx.setTransform(1, 0, 0, 1, 4 * q - box.x0 * k, 4 * q - box.y0 * k);
      paintInk(ctx, strokes, { width: size.width * k, height: size.height * k });
      return;
    }
    let on = true;
    // 다른 것이 함께 찍히지 않게 이것만 있는 빈 쪽으로
    const only: Page = {
      id: page.id,
      kind: "blank",
      background: "plain",
      aspect: size.width / size.height,
      ...(node.kind === "box" ? { boxes: page.boxes?.filter((b) => b.id === spot.ids[0]) } : { stickers: page.stickers?.filter((s) => s.id === spot.ids[0]) }),
    };
    const area = { x: (box.x0 - 4) / size.width, y: (box.y0 - 4) / size.height, w: (box.x1 - box.x0 + 8) / size.width, h: (box.y1 - box.y0 + 8) / size.height };
    void regionCanvas(only, doc, [], area, (w + 8) * q).then((art) => {
      if (!art) return;
      if (on) {
        c.width = art.width;
        c.height = art.height;
        c.getContext("2d")?.drawImage(art, 0, 0);
      }
      art.width = art.height = 0;
    });
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node, strokes, card.k, w, h]);
  return <canvas ref={ref} className={dark ? "dark" : undefined} style={{ left: CARD_PAD - 4, top: CARD_PAD - 4, width: w + 8, height: h + 8 }} />;
}

function bright(color: string): boolean {
  const n = /^#([0-9a-f]{6})$/i.exec(color);
  if (!n) return false;
  const v = parseInt(n[1], 16);
  return 0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255) > 205;
}

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { isInteractivePage, pageAspect, type Asset, type DocState, type Page } from "../doc/types";
import { InkCanvas, LASER_FADE_MS, LASER_HOLD_MS, paintLaser } from "../ink/InkCanvas";
import { fillStroke, HIGHLIGHT_LAYER_STYLE, isHighlighter } from "../ink/inkPaint";
import { LIVE_LAST } from "../ink/liveInk";
import type { PageSize } from "../ink/geometry";
import type { InkPoint, Stroke } from "../ink/types";
import { clockText, elapsed, isDone, remaining } from "../lib/classTools";
import { getAsset, toRuntimeAsset } from "../store/docStore";
import type { AssetMeta } from "../store/db";
import { BoxLayer } from "../view/BoxLayer";
import { CutCover, cutClass } from "../view/CutCover";
import { PageBackground } from "../view/PageView";
import { PopupLayer } from "../view/PopupLayer";
import { StickerLayer } from "../view/StickerLayer";
import { setViewZoom, viewMoved } from "../view/viewMotion";
import { WebStage } from "../view/WebStage";
import { connectTeacher } from "./classPort";
import { applyInkUpdate, classFit, type LiveStyle, type ToClass, type ViewRect } from "./protocol";

// 교실 화면 (v1.6, SPEC 6장 "교실 화면"): TV·프로젝터에 띄우는 화면. 교사 화면이 보낸 쪽·필기만 그리고 아무것도 고치거나 저장하지 않는다.
// 원본 파일(PDF·그림)은 같은 기기의 저장소에서 직접 연다. 메뉴도 단추도 없다.

type State = Extract<ToClass, { t: "state" }>;
type Tools = Extract<ToClass, { t: "tools" }>;
type PageMsg = Extract<ToClass, { t: "page" }>;

const NO_STROKES: Stroke[] = [];
const noop = () => undefined;
/** 쓰지 않은 원본은 이만큼까지만 열어 둔다 (쪽을 오갈 때 다시 열지 않게) */
const KEEP_ASSETS = 24;

// ── 원본 ──

interface Held {
  docId: string;
  asset: Promise<Asset | null>;
  used: number;
}

function useAssets(msg: PageMsg | null): { assets: Record<string, Asset>; missing: string[] } {
  const held = useRef(new Map<string, Held>());
  const [open, setOpen] = useState<{ assets: Record<string, Asset>; missing: string[] }>({ assets: {}, missing: [] });
  useEffect(() => {
    if (!msg) return;
    let off = false;
    const now = performance.now();
    const list = Object.entries(msg.metas).map(([id, meta]) => {
      const key = `${msg.docId}/${id}`;
      let h = held.current.get(key);
      if (!h) held.current.set(key, (h = { docId: msg.docId, asset: load(msg.docId, id, meta), used: now }));
      h.used = now;
      return { id, key, asset: h.asset };
    });
    void Promise.all(list.map((x) => x.asset)).then((got) => {
      // 방금 넣은 그림은 저장이 조금 늦을 수 있다: 못 연 것은 다음에 다시
      got.forEach((a, i) => !a && held.current.delete(list[i].key));
      if (off) return;
      setOpen({ assets: Object.fromEntries(got.flatMap((a, i) => (a ? [[list[i].id, a]] : []))), missing: list.filter((_, i) => !got[i]).map((x) => x.id) });
      const spare = [...held.current].filter(([, h]) => h.used < now).sort((a, b) => a[1].used - b[1].used);
      for (const [key, h] of spare.slice(0, Math.max(0, held.current.size - KEEP_ASSETS))) {
        held.current.delete(key);
        void h.asset.then(close);
      }
    });
    return () => {
      off = true;
    };
  }, [msg]);
  return open;
}

async function load(docId: string, id: string, meta: AssetMeta): Promise<Asset | null> {
  for (const wait of [0, 300, 900, 2500]) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    const blob = await getAsset(docId, id).catch(() => undefined);
    if (blob) return toRuntimeAsset(id, meta, blob).catch(() => null);
  }
  return null;
}

function close(a: Asset | null) {
  if (!a) return;
  if (a.kind === "pdf") void a.doc.loadingTask.destroy();
  else if ("url" in a) URL.revokeObjectURL(a.url);
}

// ── 화면 ──

export function ClassScreen() {
  const [msg, setMsg] = useState<PageMsg | null>(null);
  const [ink, setInk] = useState<{ pageId: string; strokes: Stroke[] }>({ pageId: "", strokes: NO_STROKES });
  const [state, setState] = useState<State>({ t: "state", open: [], popup: null, blank: false });
  const [tools, setTools] = useState<Tools>({ t: "tools", clock: null, picked: [] });
  const [view, setView] = useState<ViewRect | null>(null);
  const [spot, setSpot] = useState<[number, number, number] | null>(null);
  const known = useRef(new Map<string, Stroke>());
  const live = useRef<LiveHandle | null>(null);
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });

  useEffect(() => {
    const onSize = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", onSize);
    return () => window.removeEventListener("resize", onSize);
  }, []);

  const receive = useCallback((m: ToClass) => {
    switch (m.t) {
      case "page":
        setMsg(m);
        break;
      case "ink": {
        const strokes = applyInkUpdate(known.current, m);
        setInk({ pageId: m.pageId, strokes });
        live.current?.settle();
        break;
      }
      case "live":
        live.current?.live(m.s, m.from, m.pts);
        break;
      case "laser":
        live.current?.laser(m.n, m.pts, m.end, m.dot);
        break;
      case "view":
        setView(m.r);
        break;
      case "state":
        setState(m);
        break;
      case "spot":
        setSpot(m.at);
        break;
      case "tools":
        setTools(m);
        break;
      case "idle":
        setMsg(null);
        break;
    }
  }, []);
  useEffect(() => connectTeacher(receive), [receive]);

  // PC: 창을 TV 쪽으로 옮긴 뒤 누르면 전체 화면 (브라우저는 누름 없이 전체 화면이 되지 않는다)
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    // 누르지 않아도 안내가 수업 내내 남지는 않게
    const t = setTimeout(() => setTouched(true), 20_000);
    return () => clearTimeout(t);
  }, []);
  const goFull = () => {
    setTouched(true);
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(noop);
  };

  const { assets, missing } = useAssets(msg);
  const page = msg?.page ?? null;
  const web = isInteractivePage(page ?? undefined);
  return (
    <main className={`class-screen${web ? " web" : ""}`} onClick={goFull}>
      {page && !missing.length && Object.keys(msg!.metas).every((id) => assets[id]) ? (
        <Sheet key={page.id} page={page} docId={msg!.docId} order={msg!.order} hidden={msg!.hidden} assets={assets} strokes={ink.pageId === page.id ? ink.strokes : NO_STROKES} area={size} view={view} state={state} spot={spot} live={live} />
      ) : (
        <p className="class-wait">{!msg ? "레슨덱에서 문서를 열면 여기에 보입니다" : missing.length ? "원본 파일을 아직 받지 못한 쪽입니다" : ""}</p>
      )}
      <ClassTools tools={tools} />
      {page && msg!.at && <span className="class-at">{msg!.at}</span>}
      {state.blank && <div className="class-blank" aria-label="잠깐 가림" />}
      {!touched && !document.fullscreenElement && !window.lessondeckClass && <p className="class-hint">이 창을 TV·프로젝터 화면으로 옮긴 뒤 한 번 누르면 전체 화면이 됩니다</p>}
    </main>
  );
}

/** 다시 그릴 배율: 1 · 1.25 · 1.5 … (자리가 옮겨질 때마다 다시 그리지 않게) */
const zoomStep = (z: number) => (z < 1.12 ? 1 : Math.min(6, Math.round(z * 4) / 4));

function Sheet({
  page,
  docId,
  order,
  hidden,
  assets,
  strokes,
  area,
  view,
  state,
  spot,
  live,
}: {
  page: Page;
  docId: string;
  order: string[];
  hidden: string[];
  assets: Record<string, Asset>;
  strokes: Stroke[];
  area: PageSize;
  view: ViewRect | null;
  state: State;
  spot: [number, number, number] | null;
  live: React.RefObject<LiveHandle | null>;
}) {
  const doc = useMemo<DocState>(() => ({ id: docId, title: "", assets, pages: [page], hidden: [] }), [docId, assets, page]);
  // 다른 쪽은 차례만 안다 (쪽 링크 상자의 "3P")
  const pages = useMemo<Page[]>(() => (order.length ? order.map((id) => (id === page.id ? page : { id, kind: "blank", background: "plain", aspect: 1 })) : [page]), [order, page]);
  const aspect = pageAspect(page, assets);
  // 페이지는 "쪽 전체"가 들어가는 크기로 한 번 놓고, 따라가는 확대는 transform으로 (움직임이 부드럽게)
  const base = classFit(area.width, area.height, aspect, null);
  const size = useMemo<PageSize>(() => ({ width: Math.round(base.width), height: Math.round(base.width / aspect) }), [base.width, aspect]);
  const fit = classFit(area.width, area.height, aspect, view);
  const k = fit.width / size.width;
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    // 확대·이동이 멈추면 그 배율로 다시 선명하게
    setViewZoom(k);
    viewMoved();
    const t = setTimeout(() => setZoom(zoomStep(k)), 260);
    return () => clearTimeout(t);
  }, [k, fit.left, fit.top]);
  const revealed = useMemo(() => new Set(state.open), [state.open]);
  const follow = useMemo(() => ({ id: state.popup }), [state.popup]);
  const web = isInteractivePage(page);
  return (
    <div className="page-area lecture class-area">
      <div
        className={`page current${web ? " web" : ""}${cutClass(page.cut)}`}
        data-page-id={page.id}
        style={{ width: size.width, height: size.height, left: 0, top: 0, transform: `translate(${fit.left}px, ${fit.top}px) scale(${k})` }}
      >
        {web ? <WebStage pages={[page]} currentId={page.id} assets={assets} size={size} docId={docId} /> : <PageBackground page={page} doc={doc} size={size} zoom={zoom} prefetch={[]} />}
        <StickerLayer page={page} assets={assets} size={size} />
        <InkCanvas page={size} zoom={zoom} strokes={strokes} tool="pen" color="#000000" width={3} eraserSize={20} fingerDraw={false} lowLatency={false} active={false} onCommit={noop} />
        <LiveInk size={size} zoom={zoom} handle={live} />
        {page.cut && <CutCover cut={page.cut} size={size} />}
        <BoxLayer
          page={page}
          pages={pages}
          hidden={hidden}
          size={size}
          editMode={false}
          selectedId={null}
          editingId={null}
          lecture
          revealed={revealed}
          onReveal={noop}
          onCreate={noop}
          onSelect={noop}
          onStartEdit={noop}
          onText={noop}
          onSpanColor={noop}
          onEndEdit={noop}
          onMove={noop}
          onFollow={noop}
          onLink={noop}
          onResize={noop}
          onFontSize={noop}
          onFormat={noop}
          onBoxSize={noop}
          onColor={noop}
          onBg={noop}
          onBorder={noop}
          onStartConnect={noop}
          onConnect={noop}
          onCancelConnect={noop}
          onSelectArrow={noop}
          onArrowFlip={noop}
          onArrowPatch={noop}
          onArrowEnd={noop}
          onArrowDelete={noop}
          onCopy={noop}
          onCut={noop}
          onDelete={noop}
          onAnim={noop}
        />
        <PopupLayer page={page} assets={assets} size={size} interactive={false} follow={follow} />
      </div>
      {spot && (
        <div
          className="spotlight"
          aria-hidden="true"
          style={{ "--sx": `${fit.left + spot[0] * fit.width}px`, "--sy": `${fit.top + (spot[1] * fit.width) / aspect}px`, "--sr": `${spot[2] * fit.width}px` } as CSSProperties}
        />
      )}
    </div>
  );
}

// ── 쓰는 중인 획과 레이저 ──

export interface LiveHandle {
  live(s: LiveStyle | null, from: number, pts: InkPoint[]): void;
  /** 뗀 획이 필기층에 들어왔다 */
  settle(): void;
  laser(n: number, pts: [number, number][], end: boolean, dot: [number, number] | null): void;
}

const MAX_LIVE_PIXELS = 9_000_000;

function LiveInk({ size, zoom, handle }: { size: PageSize; zoom: number; handle: React.RefObject<LiveHandle | null> }) {
  const hlRef = useRef<HTMLCanvasElement>(null);
  const penRef = useRef<HTMLCanvasElement>(null);
  const geo = useRef({ size, zoom });
  geo.current = { size, zoom };
  useLayoutEffect(() => {
    const hl = hlRef.current!;
    const pen = penRef.current!;
    let stroke: Stroke | null = null;
    /** 끝났지만 필기층에 아직 없는 획은 잠깐 남겨 둔다 (깜빡이지 않게) */
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const lasers = new Map<number, { pts: [number, number][]; end: number }>();
    let dot: [number, number] | null = null;
    let raf = 0;
    const fit = (c: HTMLCanvasElement) => {
      const { size: s, zoom: z } = geo.current;
      const want = Math.min((window.devicePixelRatio || 1) * z, Math.sqrt(MAX_LIVE_PIXELS / Math.max(1, s.width * s.height)));
      const w = Math.round(s.width * want);
      const h = Math.round(s.height * want);
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      const ctx = c.getContext("2d")!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.setTransform(want, 0, 0, want, 0, 0);
      return ctx;
    };
    const paint = () => {
      raf = 0;
      const { size: s, zoom: z } = geo.current;
      const now = performance.now();
      const high = !!stroke && isHighlighter(stroke);
      const a = fit(hl);
      if (stroke && high) fillStroke(a, stroke, s, LIVE_LAST);
      const b = fit(pen);
      if (stroke && !high) fillStroke(b, stroke, s, LIVE_LAST);
      for (const [n, l] of lasers) {
        const t = l.end ? now - l.end - LASER_HOLD_MS : 0;
        if (t >= LASER_FADE_MS) lasers.delete(n);
        else paintLaser(b, l.pts.map(([x, y]) => [x * s.width, y * s.height]), z, t > 0 ? 1 - t / LASER_FADE_MS : 1);
      }
      if (dot) paintLaser(b, [[dot[0] * s.width, dot[1] * s.height]], z, 1);
      if ([...lasers.values()].some((l) => l.end)) kick();
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(paint);
    };
    handle.current = {
      live(s, from, pts) {
        clearTimeout(leaving);
        if (!s) {
          leaving = setTimeout(() => {
            stroke = null;
            kick();
          }, 400);
          return;
        }
        const kept = stroke?.id === s.id ? stroke.points.slice(0, from) : [];
        // 앞 점을 놓쳤으면(막 붙었을 때) 뗀 뒤 필기층에서 보인다
        if (kept.length < from) return;
        stroke = { ...s, points: [...kept, ...pts] } as Stroke;
        kick();
      },
      settle() {
        clearTimeout(leaving);
        // 필기층이 그려진 다음 화면에 지운다
        const was = stroke;
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            if (stroke === was) stroke = null;
            kick();
          }),
        );
      },
      laser(n, pts, end, at) {
        if (n) {
          const l = lasers.get(n) ?? { pts: [], end: 0 };
          l.pts.push(...pts);
          if (end) l.end = performance.now();
          if (l.pts.length) lasers.set(n, l);
        }
        dot = n ? null : at;
        kick();
      },
    };
    return () => {
      clearTimeout(leaving);
      cancelAnimationFrame(raf);
      handle.current = null;
    };
  }, [handle]);
  return (
    <>
      <canvas ref={hlRef} className="class-live" style={HIGHLIGHT_LAYER_STYLE} />
      <canvas ref={penRef} className="class-live" />
    </>
  );
}

// ── 타이머·뽑은 번호 ──

function ClassTools({ tools }: { tools: Tools }) {
  const { clock, picked } = tools;
  const [now, setNow] = useState(() => Date.now());
  const running = !!clock && clock.value.startedAt !== null;
  useEffect(() => {
    setNow(Date.now());
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [running, clock]);
  if (!clock && !picked.length) return null;
  const done = !!clock && isDone(clock.value, now);
  return (
    <div className="cs-tools" role="status">
      {clock && <strong className={`cs-clock${done ? " done" : ""}`}>{done ? "끝!" : clockText(clock.up ? elapsed(clock.value, now) : remaining(clock.value, now), clock.up)}</strong>}
      {picked.length > 0 && (
        <span className="cs-picked">
          {picked.map((n) => (
            <b key={n}>{n}</b>
          ))}
        </span>
      )}
    </div>
  );
}

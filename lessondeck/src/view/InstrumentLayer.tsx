import { Circle, FlipHorizontal2, MoveHorizontal, RotateCw, Spline, X, ZoomIn, ZoomOut } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { PageSize } from "../ink/geometry";
import { lineSpec, makeShapeStroke, shapeStrokePath } from "../ink/shapes";
import { newId } from "../doc/types";
import type { InkTool, ShapeSpec, Stroke } from "../ink/types";
import { onPalm, palmActive, penRecentlyActive, pointerKind } from "../lib/inputState";
import { changeTool, getMathTools, INSTRUMENTS, rememberSize, removeTool, setMathTools, TOOL_SIZES, useMathTools, type Instrument, type Placed } from "../lib/mathTools";
import {
  alignTool,
  dockTool,
  edgePoint,
  edgeSpot,
  hinge,
  nearEdge,
  nearPoint,
  PROTRACTOR_BASE,
  pxPerCm,
  RULER_END,
  RULER_W,
  snapPoints,
  snapTurn,
  tiltLabel,
  toLocal,
  toolEdges,
  toWorld,
  triangle,
  type P,
} from "../math/instruments";
import { useSettledZoom } from "./viewMotion";

// 종이 위의 자·삼각자·각도기·컴퍼스 (v0.80, SPEC 6장 "수학 도구"). 페이지 위(필기층 위)에 그린다.
// 손가락: 몸을 끌면 옮기기, 두 손가락이면 돌리기까지. 펜(마우스): 변 가까이에서 그으면 변을 따라 곧은 선, 그 밖은 옮기기.
// 그은 선·호는 지금 펜으로 된 도형 획이라 나중에 고치고 옮길 수 있다.

interface Props {
  pageId: string;
  size: PageSize;
  /** 화면에 보이는 좌표의 획 (붙을 점 찾기) */
  strokes: Stroke[];
  preset: { tool: InkTool; color: string; width: number; opacity?: number };
  /** 그을 수 있는지 (펜·형광펜일 때, 읽기 모드 아님) */
  canDraw: boolean;
  fingerDraw: boolean;
  onDraw: (strokes: Stroke[]) => void;
}

type Hold =
  | { do: "body" }
  | { do: "turn" }
  | { do: "arm" }
  | { do: "spread" }
  | { do: "line"; edge: number; from: number }
  | { do: "arc"; from: number; last: number; sweep: number };

interface Draft {
  spec: ShapeSpec;
  label: string;
  at: P;
}

/** 단추 줄은 변(긋는 자리) 바깥으로 이만큼(화면 px) 떨어져서 */
const TOOLS_PX = 34;
/** 변에서 이만큼(화면 px) 안에서 그으면 변을 따라 긋는다 */
const EDGE_PX = 15;
const RAD = Math.PI / 180;

export function InstrumentLayer(props: Props) {
  const s = useMathTools();
  if (s.pageId !== props.pageId || !s.tools.length) return null;
  return <Layer {...props} tools={s.tools} />;
}

function Layer({ size, strokes, preset, canDraw, fingerDraw, onDraw, tools }: Props & { tools: Placed[] }) {
  const root = useRef<HTMLDivElement>(null);
  const zoom = useSettledZoom();
  const u = pxPerCm(size);
  const reach = EDGE_PX / zoom / u;
  /** 붙는 거리 (cm): 화면에서 10px, 종이에서 0.3cm까지 */
  const near = Math.min(0.3, 10 / zoom / u);
  const lineW = (preset.width / 1000) * size.width;
  const points = useMemo(() => snapPoints(strokes, size), [strokes, size]);

  /** 잡고 있는 도구 하나와 닿은 손가락(펜)들 */
  const held = useRef<{ kind: Instrument; hold: Hold; at: Map<number, P>; from: Map<number, P>; t0: Placed } | null>(null);
  const [draft, showDraft] = useState<Draft | null>(null);
  /** 그리는 중인 선·호: 화면에 그려지기 전에 펜을 떼도 마지막 자리까지 남게 따로 들고 있는다 */
  const drawn = useRef<Draft | null>(null);
  const setDraft = (d: Draft | null) => {
    drawn.current = d;
    showDraft(d);
  };
  /** 돌리기 단추: 끌었는지 눌렀는지 가리기 */
  const turnedAt = useRef<number | null>(null);
  /** 돌리는 중인 도구 (각도 표시) */
  const [turning, setTurning] = useState<Instrument | null>(null);

  const toCm = (e: { clientX: number; clientY: number }): P => {
    const r = root.current!.getBoundingClientRect();
    const k = size.width / Math.max(1, r.width);
    return [((e.clientX - r.left) * k) / u, ((e.clientY - r.top) * k) / u];
  };
  /** 지금 자리 (아직 다시 그리기 전이라도 가장 새것) */
  const get = (kind: Instrument) => getMathTools().tools.find((t) => t.kind === kind)!;
  const px = ([x, y]: P): P => [x * u, y * u];

  const drop = () => {
    held.current = null;
    setDraft(null);
    setTurning(null);
  };
  // 손바닥으로 판정되면 놓고 처음 자리로
  useEffect(
    () =>
      onPalm((ids) => {
        const h = held.current;
        if (!h || !ids.some((id) => h.at.has(id))) return;
        changeTool(h.kind, h.t0);
        drop();
      }),
    [],
  );

  const start = (e: ReactPointerEvent, kind: Instrument, part: "body" | "turn" | "arm" | "spread" | "tip") => {
    if (e.button > 0) return;
    const by = pointerKind(e.nativeEvent);
    if (by === "touch" && (palmActive() || penRecentlyActive())) return;
    e.stopPropagation();
    e.preventDefault();
    const p = toCm(e);
    const h = held.current;
    // 두 번째 손가락: 돌리기까지
    if (h) {
      if (h.kind === kind && h.hold.do === "body" && h.at.size === 1 && by === "touch") {
        e.currentTarget.setPointerCapture(e.pointerId);
        h.at.set(e.pointerId, p);
        h.from = new Map(h.at);
        h.t0 = get(kind);
        setTurning(kind);
      }
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const t = get(kind);
    // 만진 도구가 맨 위로
    if (tools[tools.length - 1] !== t) setMathTools({ tools: [...tools.filter((x) => x !== t), t] });
    const inks = canDraw && (by !== "touch" || fingerDraw);
    let hold: Hold = part === "tip" ? { do: "arc", from: t.rot, last: t.rot, sweep: 0 } : { do: part };
    if (part === "body" && inks) {
      const local = toLocal(t, p);
      const edge = nearEdge(t, local, reach);
      if (edge !== null) hold = { do: "line", edge, from: edgeSpot(toolEdges(t)[edge], local, points.map((q) => toLocal(t, q)), near) };
      else if (kind === "compass" && Math.abs(Math.hypot(...local) - t.size) <= reach) {
        const a = Math.atan2(local[1], local[0]) / RAD + t.rot;
        changeTool(kind, { rot: a });
        hold = { do: "arc", from: a, last: a, sweep: 0 };
      }
    }
    if (hold.do === "arc" && !canDraw) hold = { do: "turn" };
    held.current = { kind, hold, at: new Map([[e.pointerId, p]]), from: new Map([[e.pointerId, p]]), t0: t };
    if (hold.do === "turn") {
      setTurning(kind);
      turnedAt.current = t.rot;
    }
  };

  const move = (e: ReactPointerEvent) => {
    const h = held.current;
    if (!h?.at.has(e.pointerId)) return;
    const p = toCm(e);
    h.at.set(e.pointerId, p);
    const t = h.t0;
    const others = tools.filter((x) => x.kind !== h.kind);
    if (h.hold.do === "body") {
      const ids = [...h.at.keys()];
      const [a0, b0] = ids.map((id) => h.from.get(id)!);
      const [a, b] = ids.map((id) => h.at.get(id)!);
      let next: Placed;
      if (b) {
        const raw = (Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(b0[1] - a0[1], b0[0] - a0[0])) / RAD;
        const rot = snapTurn(t.rot + raw);
        const mid0: P = [(a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2];
        const [dx, dy] = [t.x - mid0[0], t.y - mid0[1]];
        const [c, s] = [Math.cos((rot - t.rot) * RAD), Math.sin((rot - t.rot) * RAD)];
        next = { ...t, rot, x: (a[0] + b[0]) / 2 + dx * c - dy * s, y: (a[1] + b[1]) / 2 + dx * s + dy * c };
      } else next = { ...t, x: t.x + a[0] - a0[0], y: t.y + a[1] - a0[1] };
      if (h.kind === "compass" || h.kind === "protractor") {
        const q = nearPoint([next.x, next.y], points, near);
        if (q) next = { ...next, x: q[0], y: q[1] };
        else if (h.kind === "protractor") next = dockTool(next, others) ?? next;
      } else next = dockTool(next, others) ?? alignTool(next, points, near) ?? next;
      changeTool(h.kind, next);
      return;
    }
    const from = h.from.get(e.pointerId)!;
    if (h.hold.do === "turn") {
      const raw = t.rot + (Math.atan2(p[1] - t.y, p[0] - t.x) - Math.atan2(from[1] - t.y, from[0] - t.x)) / RAD;
      const next = { ...t, rot: snapTurn(raw) };
      changeTool(h.kind, (h.kind !== "compass" && h.kind !== "protractor" && alignTool({ ...t, rot: raw }, points, near)) || next);
      return;
    }
    const local = toLocal(t, p);
    if (h.hold.do === "arm") {
      const a = Math.atan2(-local[1], local[0]) / RAD;
      // 밑변 아래로 내려가면 가까운 쪽 끝에
      const deg = a < -90 ? 180 : a < 0 ? 0 : a;
      // 이미 있는 점 쪽을 가리키면 그 각에
      const q = points.map((w) => toLocal(t, w)).find((w) => w[1] < 0 && Math.hypot(...w) > 0.5 && Math.abs(Math.atan2(-w[1], w[0]) / RAD - deg) < 1.2);
      changeTool(h.kind, { arm: q ? Math.round((Math.atan2(-q[1], q[0]) / RAD) * 10) / 10 : Math.round(deg) });
      return;
    }
    if (h.hold.do === "spread") {
      // 연필 끝을 옮긴다: 반지름은 1mm씩, 점이 가까우면 그 점까지
      const tip = toWorld(t, [t.size, 0]);
      const raw: P = [tip[0] + p[0] - from[0], tip[1] + p[1] - from[1]];
      const q = nearPoint(raw, points, near) ?? raw;
      const r = Math.hypot(q[0] - t.x, q[1] - t.y);
      const [, min, max] = TOOL_SIZES.compass;
      const size = Math.min(max, Math.max(min, q === raw ? Math.round(r * 10) / 10 : r));
      changeTool(h.kind, { size, rot: Math.atan2(q[1] - t.y, q[0] - t.x) / RAD });
      return;
    }
    if (h.hold.do === "line") {
      const edge = toolEdges(t)[h.hold.edge];
      const to = edgeSpot(edge, local, points.map((q) => toLocal(t, q)), near);
      const out = lineW / 2 / u;
      const [a, b] = [h.hold.from, to].map((v) => px(toWorld(t, edgePoint(edge, v, out))));
      const len = Math.abs(to - h.hold.from);
      if (len < 0.05) return setDraft(null);
      setDraft({ spec: lineSpec("line", a, b, size), label: `${len.toFixed(1)} cm`, at: px(toWorld(t, edgePoint(edge, (h.hold.from + to) / 2, 26 / zoom / u))) });
      return;
    }
    // 컴퍼스: 연필을 돌린 만큼 호
    const now = Math.atan2(p[1] - t.y, p[0] - t.x) / RAD;
    const step = ((((now - h.hold.last + 180) % 360) + 360) % 360) - 180;
    h.hold.last = now;
    h.hold.sweep = Math.max(-360, Math.min(360, h.hold.sweep + step));
    changeTool(h.kind, { rot: h.hold.from + h.hold.sweep });
    if (Math.abs(h.hold.sweep) >= 1) setDraft({ spec: arcSpec(t, h.hold.from, h.hold.sweep), label: `${Math.round(Math.abs(h.hold.sweep))}°`, at: px([t.x, t.y + 30 / zoom / u]) });
  };

  const arcSpec = (t: Placed, from: number, sweep: number): ShapeSpec => {
    const d = (2 * t.size * u) / size.width;
    const base = { cx: (t.x * u) / size.width, cy: (t.y * u) / size.height, w: d, h: d, rot: 0 };
    return Math.abs(sweep) >= 355 ? { kind: "ellipse", ...base } : { kind: "arc", ...base, arc: [Math.round((((from % 360) + 360) % 360) * 10) / 10, Math.round(sweep * 10) / 10] };
  };
  const commit = (specs: ShapeSpec[]) => onDraw(specs.map((spec) => makeShapeStroke(newId("s"), spec, preset, size)));

  const end = (e: ReactPointerEvent) => {
    const h = held.current;
    if (!h?.at.has(e.pointerId)) return;
    if (h.at.size > 1) {
      h.at.delete(e.pointerId);
      // 한 손가락을 떼면 남은 손가락으로 이어 옮긴다
      h.from = new Map(h.at);
      h.t0 = get(h.kind);
      setTurning(null);
      return;
    }
    if (e.type === "pointerup" && (h.hold.do === "line" || h.hold.do === "arc")) {
      move(e);
      if (drawn.current) commit([drawn.current.spec]);
    }
    if (h.hold.do === "spread") rememberSize(h.kind, get(h.kind).size);
    drop();
  };

  const resize = (t: Placed, by: number) => {
    const [, min, max] = TOOL_SIZES[t.kind];
    const next = Math.min(max, Math.max(min, t.size + by));
    changeTool(t.kind, { size: next });
    rememberSize(t.kind, next);
  };
  /** 각도기: 밑변과 팔을 그 각대로 */
  const drawAngle = (t: Placed) => {
    const arm = t.arm ?? 60;
    const o = px([t.x, t.y]);
    const rayAt = (deg: number) => px(toWorld(t, [Math.cos(deg * RAD) * (t.size + 0.8), -Math.sin(deg * RAD) * (t.size + 0.8)]));
    const r = (2 * Math.min(1, t.size * 0.22) * u) / size.width;
    commit([
      lineSpec("line", o, rayAt(0), size),
      lineSpec("line", o, rayAt(arm), size),
      ...(arm > 2 && arm < 178 ? [{ kind: "arc" as const, cx: o[0] / size.width, cy: o[1] / size.height, w: r, h: r, rot: 0, arc: [Math.round((((t.rot % 360) + 360) % 360) * 10) / 10, -arm] as [number, number] }] : []),
    ]);
  };

  return (
    <div className="instruments" ref={root} data-no-gesture onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      {tools.map((t, i) => {
        /** 맨 위(마지막에 만진) 도구에만 단추를 보인다 */
        const top = i === tools.length - 1;
        const label = INSTRUMENTS.find((i) => i.kind === t.kind)!.label;
        const r = hinge(t.size);
        return (
          <div key={t.kind} className={`instrument ${t.kind}`} role="group" aria-label={label} style={{ transform: `translate(${t.x * u}px, ${t.y * u}px) rotate(${t.rot}deg)`, ["--turn" as string]: `${-t.rot}deg` }}>
            <svg width={1} height={1} overflow="visible" aria-hidden="true" onPointerDown={(e) => start(e, t.kind, "body")}>
              {/* 변 둘레의 잡는 자리 (필기 도구일 때만 도구 밖까지) */}
              {canDraw && toolEdges(t).map((e, i) => <path key={i} className="ins-edge" strokeLinecap="round" d={`M${px(e.a)}L${px(e.b)}`} strokeWidth={(EDGE_PX * 2) / zoom} />)}
              {t.kind === "compass" && (
                <>
                  <circle className="ins-guide" r={t.size * u} strokeWidth={1.4 / zoom} strokeDasharray={`${6 / zoom} ${5 / zoom}`} />
                  {canDraw && <circle className="ins-edge" r={t.size * u} strokeWidth={(EDGE_PX * 2) / zoom} />}
                </>
              )}
              <Body kind={t.kind} size={t.size} flip={t.flip} u={u} />
              {t.kind === "protractor" && (
                <g className="ins-arm" transform={`rotate(${-(t.arm ?? 60)})`}>
                  <path d={`M0 0H${(t.size + 0.75) * u}`} strokeWidth={2 / zoom} />
                </g>
              )}
            </svg>

            {t.kind === "compass" ? (
              <>
                <Knob at={px([0, 0])} name="needle" label="바늘 옮기기" onDown={(e) => start(e, t.kind, "body")} />
                <Knob at={px([t.size, 0])} name="tip" label="연필: 끌어서 돌려 그리기" color={preset.color} onDown={(e) => start(e, t.kind, "tip")} />
                <Knob at={px([(r[0] + t.size) / 2 + 0.1, r[1] / 2])} name="spread" label="벌리기 (반지름)" onDown={(e) => start(e, t.kind, "spread")}>
                  <MoveHorizontal size={16} />
                </Knob>
                <span className="ins-label" style={{ left: (t.size * u) / 2, top: 0 }}>
                  반지름 {t.size.toFixed(1)} cm
                </span>
                <Tools at={px([t.size / 2, (TOOLS_PX + 24) / zoom / u])}>
                  <button aria-label="원 그리기" title="원 그리기" disabled={!canDraw} onClick={() => commit([arcSpec(t, 0, 360)])}>
                    <Circle size={17} />
                  </button>
                  <button aria-label={`${label} 치우기`} title="치우기" onClick={() => removeTool(t.kind)}>
                    <X size={17} />
                  </button>
                </Tools>
              </>
            ) : top ? (
              <Tools at={px([0, bottom(t) + TOOLS_PX / zoom / u])}>
                <button aria-label={`${label} 작게`} title="작게" disabled={t.size <= TOOL_SIZES[t.kind][1]} onClick={() => resize(t, t.kind === "ruler" ? -5 : t.kind === "protractor" ? -1 : -2)}>
                  <ZoomOut size={17} />
                </button>
                <button aria-label={`${label} 크게`} title="크게" disabled={t.size >= TOOL_SIZES[t.kind][2]} onClick={() => resize(t, t.kind === "ruler" ? 5 : t.kind === "protractor" ? 1 : 2)}>
                  <ZoomIn size={17} />
                </button>
                {(t.kind === "set45" || t.kind === "set30") && (
                  <button aria-label="뒤집기" title="뒤집기" onClick={() => changeTool(t.kind, { flip: t.flip ? undefined : true })}>
                    <FlipHorizontal2 size={17} />
                  </button>
                )}
                {t.kind === "protractor" && (
                  <button aria-label="각 그리기" title="이 각을 그리기" disabled={!canDraw} onClick={() => drawAngle(t)}>
                    <Spline size={17} />
                  </button>
                )}
                <button aria-label={`${label} 돌리기`} title="끌어서 돌리기 · 누르면 15°" className="ins-turn" onPointerDown={(e) => start(e, t.kind, "turn")} onClick={() => turnTap(t)}>
                  <RotateCw size={17} />
                </button>
                <button aria-label={`${label} 치우기`} title="치우기" onClick={() => removeTool(t.kind)}>
                  <X size={17} />
                </button>
              </Tools>
            ) : null}
            {t.kind === "protractor" && (
              <>
                <Knob at={px([Math.cos((t.arm ?? 60) * RAD) * (t.size + 0.75), -Math.sin((t.arm ?? 60) * RAD) * (t.size + 0.75)])} name="arm" label="각 재기: 끌어서 옮기기" onDown={(e) => start(e, t.kind, "arm")} />
                <span className="ins-label" style={{ left: 0, top: -t.size * 0.32 * u }}>
                  {t.arm ?? 60}°
                </span>
              </>
            )}
            {turning === t.kind && t.kind !== "compass" && (
              <span className="ins-label strong" style={{ left: 0, top: -0.9 * u }}>
                {tiltLabel(t)}°
              </span>
            )}
          </div>
        );
      })}
      {draft && (
        <>
          <svg className="ins-draft" width={size.width} height={size.height} aria-hidden="true" style={preset.tool === "highlighter" ? { mixBlendMode: "multiply" } : undefined}>
            <path d={shapeStrokePath({ id: "", points: [], ...preset, shape: draft.spec }, size)} fill={preset.color} fillOpacity={preset.tool === "highlighter" ? 0.45 : (preset.opacity ?? 1)} />
          </svg>
          <span className="ins-label strong" style={{ left: draft.at[0], top: draft.at[1] }}>
            {draft.label}
          </span>
        </>
      )}
    </div>
  );

  /** 돌리기 단추를 끌지 않고 누르면 15°씩 */
  function turnTap(t: Placed) {
    const before = turnedAt.current;
    turnedAt.current = null;
    if (before !== null && Math.abs(before - t.rot) > 0.01) return;
    changeTool(t.kind, { rot: snapTurn(Math.round(t.rot / 15) * 15 + 15) });
  }
}

/** 도구 아래쪽 변의 자리 (cm, 도구 좌표) */
const bottom = (t: Placed) => (t.kind === "ruler" ? RULER_W : t.kind === "protractor" ? PROTRACTOR_BASE : Math.max(...triangle(t).map((p) => p[1])));

const Knob = ({ at, name, label, color, onDown, children }: { at: P; name: string; label: string; color?: string; onDown: (e: ReactPointerEvent) => void; children?: ReactNode }) => (
  <span className={`ins-knob ${name}`} role="button" aria-label={label} title={label} style={{ left: at[0], top: at[1], color }} onPointerDown={onDown}>
    {children}
  </span>
);

const Tools = ({ at, children }: { at: P; children: ReactNode }) => (
  <span className="ins-tools" style={{ left: at[0], top: at[1] }}>
    {children}
  </span>
);

/** 도구의 몸과 눈금 (크기가 바뀔 때만 다시 그린다) */
const Body = memo(function Body({ kind, size, flip, u }: { kind: Instrument; size: number; flip?: true; u: number }) {
  const f = 0.36 * u;
  const n1 = (v: number) => Math.round(v * u * 100) / 100;
  /** 곧은 변의 눈금: from에서 (dx,dy) 쪽으로, 안쪽은 (ix,iy) */
  const scale = (from: P, [dx, dy]: P, [ix, iy]: P, len: number, skip = 0, numFrom = skip) => {
    let d = "";
    const nums: ReactNode[] = [];
    for (let i = 0; i <= Math.floor(len * 10 + 1e-6); i++) {
      const v = i / 10;
      if (v < skip) continue;
      const h = i % 10 === 0 ? 0.55 : i % 5 === 0 ? 0.4 : 0.26;
      const [x, y] = [from[0] + dx * v, from[1] + dy * v];
      d += `M${n1(x)} ${n1(y)}l${n1(ix * h)} ${n1(iy * h)}`;
      if (i % 10 === 0 && v >= numFrom)
        nums.push(
          <text key={i} x={n1(x + ix * 0.8)} y={n1(y + iy * 0.8)} fontSize={f} textAnchor="middle" dominantBaseline="central">
            {i / 10}
          </text>,
        );
    }
    return (
      <>
        <path className="ins-ticks" d={d} />
        <g className="ins-nums">{nums}</g>
      </>
    );
  };
  if (kind === "ruler")
    return (
      <>
        <rect className="ins-body" x={n1(-size / 2 - RULER_END)} y={0} width={n1(size + RULER_END * 2)} height={n1(RULER_W)} rx={n1(0.12)} />
        {scale([-size / 2, 0], [1, 0], [0, 1], size)}
      </>
    );
  if (kind === "set45" || kind === "set30") {
    const [a, b, c] = triangle({ kind, size, flip, x: 0, y: 0, rot: 0 });
    // 가운데 구멍: 무게중심으로 줄인 삼각형을 단추 자리만큼만 연하게
    const k = kind === "set45" ? 0.42 : 0.36;
    const s = flip ? -1 : 1;
    const corner = (p: P, q: P, r: P, deg: number) => {
      const m: P = [(q[0] + r[0]) / 2 - p[0], (q[1] + r[1]) / 2 - p[1]];
      const l = Math.hypot(...m);
      // 눈금 숫자와 가운데 구멍 사이
      const far = deg === 30 ? 4.5 : deg === 45 ? 3.2 : 2.6;
      return (
        <text key={deg + p[0]} x={n1(p[0] + (m[0] / l) * far)} y={n1(p[1] + (m[1] / l) * far)} fontSize={f * 0.95} textAnchor="middle" dominantBaseline="central">
          {deg}°
        </text>
      );
    };
    const path = (l: P[]) => `M${l.map(([x, y]) => `${n1(x)} ${n1(y)}`).join("L")}Z`;
    return (
      <>
        <path className="ins-body" d={path([a, b, c])} strokeLinejoin="round" />
        <path className="ins-hole" d={path([a, b, c].map(([x, y]): P => [x * k, y * k]))} />
        {scale(a, [s, 0], [0, -1], Math.abs(b[0] - a[0]) - 0.9, 1)}
        {scale(a, [0, -1], [s, 0], Math.abs(c[1] - a[1]) - 0.9, 1, 2)}
        <g className="ins-nums">
          {corner(b, a, c, kind === "set45" ? 45 : 30)}
          {corner(c, a, b, kind === "set45" ? 45 : 60)}
        </g>
      </>
    );
  }
  if (kind === "protractor") {
    let d = "";
    const nums: ReactNode[] = [];
    for (let a = 0; a <= 180; a++) {
      const h = a % 10 === 0 ? 0.42 : a % 5 === 0 ? 0.32 : 0.2;
      const [c, s] = [Math.cos(a * RAD), -Math.sin(a * RAD)];
      d += `M${n1(c * size)} ${n1(s * size)}L${n1(c * (size - h))} ${n1(s * (size - h))}`;
      if (a % 10) continue;
      // 큰 각도기는 10°마다, 작으면 30°마다. 바깥 줄은 오른쪽 0부터, 안쪽 줄은 왼쪽 0부터
      if (size < 4.5 && a % 30) continue;
      for (const [v, r, cls] of [[a, 0.68, ""], [180 - a, 1.06, "inner"]] as const)
        nums.push(
          <text
            key={`${cls}${a}`}
            className={cls}
            x={n1(c * (size - r))}
            y={n1(s * (size - r)) + (a === 0 || a === 180 ? -f * 0.45 : 0)}
            fontSize={f * 0.78}
            textAnchor="middle"
            dominantBaseline="central"
            transform={`rotate(${90 - a} ${n1(c * (size - r))} ${n1(s * (size - r))})`}
          >
            {v}
          </text>,
        );
    }
    const R = n1(size);
    const b = n1(PROTRACTOR_BASE);
    return (
      <>
        <path className="ins-body" d={`M${-R} 0A${R} ${R} 0 0 1 ${R} 0V${b}H${-R}Z`} />
        <path className="ins-ticks" d={`${d}M${-R} 0H${R}M0 ${n1(-0.35)}V${n1(0.35)}`} />
        <g className="ins-nums">{nums}</g>
      </>
    );
  }
  // 컴퍼스
  const [hx, hy] = hinge(size);
  const leg = (x: number, cls: string) => {
    const len = Math.hypot(hx - x, hy);
    const [ux, uy] = [(hx - x) / len, hy / len];
    const w = 0.2;
    const at = (t: number, side: number): string => `${n1(x + ux * t - uy * side)} ${n1(uy * t + ux * side)}`;
    return <path className={cls} d={`M${at(0, 0)}L${at(0.75, w * 0.6)}L${at(len, w)}L${at(len, -w)}L${at(0.75, -w * 0.6)}Z`} strokeLinejoin="round" />;
  };
  return (
    <>
      {leg(0, "ins-leg")}
      {leg(size, "ins-leg pencil")}
      <path className="ins-top" d={`M${n1(hx)} ${n1(hy)}V${n1(hy - 0.5)}`} strokeWidth={n1(0.28)} />
      <circle className="ins-hinge" cx={n1(hx)} cy={n1(hy)} r={n1(0.42)} />
    </>
  );
});

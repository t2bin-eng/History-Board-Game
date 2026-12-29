import { ArrowLeftRight, Check, CopyPlus, Move, RotateCw, SquareDashed, SquareRoundCorner, Trash2 } from "lucide-react";
import { useSettledZoom } from "./viewMotion";
import { isRegularSolid } from "../ink/solids";
import { COMPACT_FRAME_PX } from "./handles";
import { useScreenFit, type Anchor } from "./screenFit";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ARROW_HEADS } from "../ink/arrowHeads";
import { HeadIcon } from "../ui/HeadIcon";
import { snapAngle } from "../doc/stickers";
import { snapLineEnd } from "../ink/beautify";
import type { PageSize } from "../ink/geometry";
import { bendCurve, curveMid, flipLineSpec, isLineShape, lineEnds, lineSpec, shapeFrame, shapeStrokePath, withShape } from "../ink/shapes";
import type { ShapeSpec, Stroke } from "../ink/types";
import { HIGHLIGHT_LAYER_STYLE, isHighlighter, strokeColor, strokeOpacity } from "../ink/inkPaint";

type ShapeStroke = Stroke & { shape: ShapeSpec };
type Pt = [number, number];
type Handle = "nw" | "ne" | "sw" | "se" | "n" | "s" | "e" | "w";

type Gesture =
  | { kind: "move"; p0: Pt; s0: ShapeSpec }
  | { kind: "end"; end: 0 | 1; s0: ShapeSpec }
  | { kind: "resize"; handle: Handle; s0: ShapeSpec }
  | { kind: "rotate"; s0: ShapeSpec }
  | { kind: "bend"; s0: ShapeSpec }
  /** 호·부채꼴의 벌어진 각 (v0.80): 0 시작 · 1 끝 */
  | { kind: "arc"; end: 0 | 1; s0: ShapeSpec };

interface Props {
  stroke: ShapeStroke;
  size: PageSize;
  /** 끄는 중의 모양 (원래 획 대신 이것을 보여 준다). 끝나면 null */
  onLive: (s: Stroke | null) => void;
  /** 끌기가 끝남: 바뀐 획 저장 (실행 취소 한 단계) */
  onChange: (s: Stroke) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDone: () => void;
}

/** 가장 작은 크기 (페이지 px) */
const MIN_PX = 10;

// 고른 도형 고치기: 손잡이만 누름을 받고 나머지는 지나가게 해서, 도형을 고른 채로도 바로 이어 쓸 수 있다.
// 선·화살표는 두 끝, 그 밖은 모서리(그 모서리만)·변(한쪽으로 늘이기)·위 손잡이(돌리기, 15° 근처 붙음)·가운데(옮기기)
export function ShapeEditor({ stroke, size, onLive, onChange, onDuplicate, onDelete, onDone }: Props) {
  const [draft, setDraft] = useState<ShapeSpec | null>(null);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const spec = draft ?? stroke.shape;
  const f = shapeFrame(spec, size);
  const line = isLineShape(spec.kind);
  const arrow = spec.kind === "arrow" || spec.kind === "arrow2";
  // 화살표: 촉 모양 고르기 줄 (v0.30)
  const [headsOpen, setHeadsOpen] = useState(false);
  // 확대 배율 (v0.55): 작은 틀(화면)이면 변 손잡이를 빼고 모서리는 바깥쪽만
  const zoom = useSettledZoom();
  // 막대 크기 (화살표는 단추가 많고 촉 줄을 펴면 두 줄): 재서 자리를 잡는다
  const tbRef = useRef<HTMLDivElement>(null);
  const [tb, setTb] = useState({ width: 136, height: 46 });
  useLayoutEffect(() => {
    const el = tbRef.current;
    if (el && (el.offsetWidth !== tb.width || el.offsetHeight !== tb.height)) setTb({ width: el.offsetWidth, height: el.offsetHeight });
  });

  // 끄는 중의 모양은 끄는 자리에서 바로 알린다 (렌더마다 알리면 부모가 다시 그리며 되풀이된다)
  const show = (next: ShapeSpec | null) => {
    setDraft(next);
    onLive(next ? withShape(stroke, next, size) : null);
  };
  useEffect(() => () => onLive(null), [onLive]);

  /** 화면 좌표 → 페이지 px (확대 중이어도 맞게) */
  const toPage = (e: ReactPointerEvent): Pt => {
    const root = (e.currentTarget as HTMLElement).closest(".shape-edit")!;
    const r = root.getBoundingClientRect();
    return [((e.clientX - r.left) * size.width) / Math.max(1, r.width), ((e.clientY - r.top) * size.height) / Math.max(1, r.height)];
  };

  const start = (e: ReactPointerEvent, g: Gesture) => {
    e.stopPropagation();
    e.preventDefault();
    if (e.button > 0) return;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // 잡을 수 없는 포인터면 그냥 둔다
    }
    setGesture({ ...g, ...(g.kind === "move" ? { p0: toPage(e) } : {}) } as Gesture);
  };

  const move = (e: ReactPointerEvent) => {
    if (!gesture) return;
    e.stopPropagation();
    const p = toPage(e);
    const s0 = gesture.s0;
    if (gesture.kind === "move") {
      show({ ...s0, cx: s0.cx + (p[0] - gesture.p0[0]) / size.width, cy: s0.cy + (p[1] - gesture.p0[1]) / size.height });
    } else if (gesture.kind === "end") {
      const ends = lineEnds(s0, size);
      const fixed = ends[1 - gesture.end];
      const e2 = snapLineEnd(fixed[0], fixed[1], p[0], p[1], size.width);
      const moved: Pt = [e2.x, e2.y];
      if (Math.hypot(moved[0] - fixed[0], moved[1] - fixed[1]) < MIN_PX) return;
      const [a, b] = gesture.end === 1 ? [fixed, moved] : [moved, fixed];
      // 곡선이면 모양(비율)은 그대로 두 끝만
      show({ ...lineSpec(s0.kind, a, b, size), ...(s0.curve ? { curve: s0.curve } : {}) });
    } else if (gesture.kind === "bend") {
      // 휘기: 가운데 손잡이가 끄는 자리를 지나는 곡선 (거의 곧으면 곧게)
      const next: ShapeSpec = { ...s0, curve: bendCurve(s0, p, size) };
      if (!next.curve) delete next.curve;
      show(next);
    } else if (gesture.kind === "arc") {
      show({ ...s0, arc: dragArc(s0, gesture.end, p, size) });
    } else if (gesture.kind === "rotate") {
      const c = shapeFrame(s0, size);
      const deg = (Math.atan2(p[1] - c.cy, p[0] - c.cx) * 180) / Math.PI + 90;
      show({ ...s0, rot: snapAngle(deg) });
    } else {
      show(resize(s0, gesture.handle, p, size));
    }
  };

  const end = (e: ReactPointerEvent) => {
    if (!gesture) return;
    e.stopPropagation();
    setGesture(null);
    if (draft && e.type !== "pointercancel") onChange(withShape(stroke, draft, size));
    show(null);
  };

  const grab = { onPointerMove: move, onPointerUp: end, onPointerCancel: end };

  // 도구 막대: 도형 위 (자리가 없으면 아래)
  const ey = line ? (Math.abs(Math.sin(f.rad)) * f.w) / 2 : (Math.abs(Math.sin(f.rad)) * f.w + Math.abs(Math.cos(f.rad)) * f.h) / 2;
  const mv = line ? moveSpot(spec, size) : { left: f.cx, top: f.cy };
  let tbTop: number;
  // 막대가 붙은 것 (화면 기준으로 놓을 때, v0.51.1): 도형과 그 손잡이
  let tbAnchor: Anchor;
  if (line) {
    // 선·화살표 (v0.28.2): 옮기기 손잡이(선 한쪽 34px)와 휘기 손잡이(곡선 가운데)를 가리지 않게 막대는 옮기기 손잡이 반대쪽에.
    // 0.28.1까지는 밑줄(가로선) 위에 막대를 두어 바로 위의 옮기기 손잡이를 덮어 선을 옮길 수 없었다
    const mid = curveMid(spec, size);
    const aboveTop = Math.min(f.cy - ey, mv.top - 13, mid[1] - 8) - 12 - tb.height;
    const belowTop = Math.max(f.cy + ey, mv.top + 13, mid[1] + 8) + 12;
    const fitsAbove = aboveTop >= 4;
    const fitsBelow = belowTop + tb.height <= size.height - 4;
    const preferBelow = mv.top < f.cy - 1;
    tbTop = preferBelow ? (fitsBelow ? belowTop : fitsAbove ? aboveTop : belowTop) : fitsAbove ? aboveTop : fitsBelow ? belowTop : aboveTop;
    tbTop = Math.max(4, Math.min(size.height - tb.height - 4, tbTop));
    const top = aboveTop + 12 + tb.height;
    tbAnchor = { x: f.cx, y: top, w: 0, h: belowTop - 12 - top };
  } else {
    tbAnchor = { x: f.cx, y: f.cy - ey, w: 0, h: ey * 2 };
    const above = f.cy - ey - 48 - tb.height;
    tbTop = above >= 4 ? above : Math.min(size.height - tb.height - 4, f.cy + ey + 18);
  }
  const tbLeft = Math.min(Math.max(4, f.cx - tb.width / 2), Math.max(4, size.width - tb.width - 4));
  useScreenFit(tbRef, tbAnchor);

  return (
    <>
      {/* 끄는 중의 모양: .shape-edit(쌓임 맥락) 밖에 두어 형광펜이 페이지와 곱하기로 섞이게 (화면의 형광펜 층과 같게) */}
      {draft && (
        <svg
          className="shape-draft"
          width={size.width}
          height={size.height}
          style={isHighlighter(stroke) ? HIGHLIGHT_LAYER_STYLE : undefined}
          aria-hidden="true"
        >
          <path d={shapeStrokePath({ ...stroke, shape: draft }, size)} fill={strokeColor(stroke)} fillOpacity={strokeOpacity(stroke)} />
        </svg>
      )}
      <div className="shape-edit" aria-label="도형 고치기">
        {line ? (
          lineEnds(spec, size).map(([x, y], i) => (
            <span
              key={i}
              className="se-ui se-handle se-end"
                tabIndex={-1}
              style={{ left: x, top: y }}
              aria-label={i ? "끝점" : "시작점"}
              onPointerDown={(e) => start(e, { kind: "end", end: i as 0 | 1, s0: stroke.shape })}
              {...grab}
            />
          ))
        ) : (
          <div className={`se-frame${Math.min(f.w, f.h) * zoom < COMPACT_FRAME_PX ? " compact" : ""}`} style={{ left: f.cx - f.w / 2, top: f.cy - f.h / 2, width: f.w, height: f.h, transform: `rotate(${spec.rot}deg)` }}>
            {(isRound(spec) || isRegularSolid(spec.solid) ? CORNERS : HANDLES).map((h) => (
              <span
                key={h}
                className={`se-ui se-handle ${h}${h.length === 1 ? " side" : ""}`}
                tabIndex={-1}
                onPointerDown={(e) => start(e, { kind: "resize", handle: h, s0: stroke.shape })}
                {...grab}
              />
            ))}
            <span className="se-stem" />
            <span
              className="se-ui se-rotate"
                tabIndex={-1}
              aria-label="돌리기"
              onPointerDown={(e) => start(e, { kind: "rotate", s0: stroke.shape })}
              {...grab}
            >
              <RotateCw size={14} />
            </span>
          </div>
        )}
        {line && (
          <span
            className="se-ui se-handle se-bend"
                tabIndex={-1}
            style={{ left: curveMid(spec, size)[0], top: curveMid(spec, size)[1] }}
            aria-label="휘기"
            title="끌어서 휘기"
            onPointerDown={(e) => start(e, { kind: "bend", s0: stroke.shape })}
            {...grab}
          />
        )}
        {/* 호·부채꼴 (v0.80): 두 끝을 끌어 벌어진 각을 바꾼다 */}
        {(spec.kind === "arc" || spec.kind === "sector") &&
          ([0, 1] as const).map((end) => {
            const [x, y] = arcEnd(spec, end, size);
            return (
              <span
                key={`arc${end}`}
                className="se-ui se-handle se-bend"
                tabIndex={-1}
                style={{ left: x, top: y }}
                aria-label={end ? "각의 끝" : "각의 시작"}
                title="끌어서 각 바꾸기"
                onPointerDown={(e) => start(e, { kind: "arc", end, s0: stroke.shape })}
                {...grab}
              />
            );
          })}
        {gesture?.kind === "arc" && (
          <span className="se-angle" style={{ left: f.cx, top: f.cy }}>
            {Math.abs(Math.round(spec.arc?.[1] ?? 0))}°
          </span>
        )}
        <span
          className="se-ui se-move"
                tabIndex={-1}
          style={mv}
          aria-label="옮기기"
          onPointerDown={(e) => start(e, { kind: "move", p0: [0, 0], s0: stroke.shape })}
          {...grab}
        >
          <Move size={15} />
        </span>
        {!gesture && (
          <div ref={tbRef} className="se-ui sticker-toolbar se-toolbar" style={{ left: tbLeft, top: tbTop }} onPointerDown={(e) => e.stopPropagation()}>
            {/* 화살표 (v0.30): 방향 바꾸기(두 끝 맞바꿈, 곡선 모양 그대로) · 촉 모양 */}
            {spec.kind === "arrow" && (
              <button aria-label="방향 바꾸기" title="방향 바꾸기" onClick={() => onChange(withShape(stroke, flipLineSpec(stroke.shape), size))}>
                <ArrowLeftRight size={17} />
              </button>
            )}
            {arrow && (
              <button aria-label="촉 모양" title="촉 모양" className={headsOpen ? "on" : undefined} onClick={() => setHeadsOpen((v) => !v)}>
                <HeadIcon head={stroke.shape.head ?? "open"} size={24} />
              </button>
            )}
            {/* 사각형 ↔ 둥근 사각형 (v0.64): 도형 보정이 알아본 사각형도 한 번에 둥근 사각형으로 (모서리만 보고는 구별할 수 없어 저절로 바꾸지 않음) */}
            {spec.kind === "solid" && (
              <button
                aria-label="가려진 선"
                aria-pressed={spec.back !== "none"}
                title={spec.back === "none" ? "가려진 선 보이기 (점선)" : "가려진 선 감추기"}
                className={spec.back !== "none" ? "on" : undefined}
                onClick={() => {
                  const { back, ...rest } = stroke.shape;
                  onChange(withShape(stroke, back ? rest : { ...rest, back: "none" }, size));
                }}
              >
                <SquareDashed size={17} />
              </button>
            )}
            {(spec.kind === "rect" || spec.kind === "roundrect") && (
              <button
                aria-label="둥근 모서리"
                aria-pressed={spec.kind === "roundrect"}
                title={spec.kind === "roundrect" ? "모서리 반듯하게" : "둥근 모서리"}
                className={spec.kind === "roundrect" ? "on" : undefined}
                onClick={() => onChange(withShape(stroke, { ...stroke.shape, kind: stroke.shape.kind === "roundrect" ? "rect" : "roundrect" }, size))}
              >
                <SquareRoundCorner size={17} />
              </button>
            )}
            <button aria-label="도형 복제" title="복제" onClick={onDuplicate}>
              <CopyPlus size={17} />
            </button>
            <button aria-label="도형 지우기" title="지우기" onClick={onDelete}>
              <Trash2 size={17} />
            </button>
            <button className="primary" aria-label="도형 고치기 끝" title="완료" onClick={onDone}>
              <Check size={17} />
            </button>
            {arrow && headsOpen && (
              <div className="se-heads" role="radiogroup" aria-label="촉 모양 고르기">
                {ARROW_HEADS.map((h) => {
                  const now = (stroke.shape.head ?? "open") === h.id;
                  return (
                    <button
                      key={h.id}
                      role="radio"
                      aria-checked={now}
                      aria-label={`촉 ${h.label}`}
                      title={h.label}
                      className={now ? "on" : undefined}
                      onClick={() => {
                        const { head: _old, ...rest } = stroke.shape;
                        onChange(withShape(stroke, h.id === "open" ? rest : { ...rest, head: h.id }, size));
                      }}
                    >
                      <HeadIcon head={h.id} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}

const RAD = Math.PI / 180;

/** 호·부채꼴의 끝 자리 (페이지 px) */
function arcEnd(spec: ShapeSpec, end: 0 | 1, size: PageSize): Pt {
  const f = shapeFrame(spec, size);
  const [from, sweep] = spec.arc ?? [0, 90];
  const t = (end ? from + sweep : from) * RAD;
  const x = (Math.cos(t) * f.w) / 2;
  const y = (Math.sin(t) * f.h) / 2;
  return [f.cx + x * Math.cos(f.rad) - y * Math.sin(f.rad), f.cy + x * Math.sin(f.rad) + y * Math.cos(f.rad)];
}

/** 끝 손잡이를 p로 끌었을 때의 [시작, 벌어진 각]: 1° 단위, 15° 근처는 붙음 */
export function dragArc(s0: ShapeSpec, end: 0 | 1, p: Pt, size: PageSize): [number, number] {
  const f = shapeFrame(s0, size);
  const [from, sweep] = s0.arc ?? [0, 90];
  const dx = p[0] - f.cx;
  const dy = p[1] - f.cy;
  const lx = (dx * Math.cos(f.rad) + dy * Math.sin(f.rad)) / Math.max(1, f.w);
  const ly = (-dx * Math.sin(f.rad) + dy * Math.cos(f.rad)) / Math.max(1, f.h);
  const at = Math.atan2(ly, lx) / RAD;
  const fixed = end ? from : from + sweep;
  // 도는 방향은 그대로 두고 0~360 사이에서
  const way = sweep < 0 ? -1 : 1;
  const raw = (((end ? at - fixed : fixed - at) * way) % 360 + 360) % 360;
  const near = Math.round(raw / 15) * 15;
  const open = Math.min(359, Math.max(1, Math.abs(raw - near) < 2 ? near : Math.round(raw)));
  return end ? [fixed, open * way] : [fixed - open * way, open * way];
}

/** 선·화살표의 옮기기 손잡이: 가운데(휘기 손잡이)와 겹치지 않게, 휜 쪽 반대편으로 조금 떨어뜨림 */
function moveSpot(spec: ShapeSpec, size: PageSize): { left: number; top: number } {
  const f = shapeFrame(spec, size);
  const bulge = spec.curve ? Math.sign(spec.curve[1] + spec.curve[3]) || 1 : 1;
  // 곧은 선 기준 휜 쪽(로컬 +y)의 반대로 34px
  const off = -bulge * 34;
  return { left: f.cx - Math.sin(f.rad) * off, top: f.cy + Math.cos(f.rad) * off };
}

const CORNERS = ["nw", "ne", "sw", "se"] as const;
const HANDLES = [...CORNERS, "n", "s", "e", "w"] as const;
/** 원의 일부 (v0.80): 늘 동그랗게, 중심은 그대로 */
const isRound = (s: ShapeSpec) => s.kind === "sector" || s.kind === "arc";

/** 모서리(그 모서리만, 맞은편 모서리 고정)·변(그 방향만, 맞은편 변 고정)으로 크기 바꾸기 */
function resize(s0: ShapeSpec, handle: Handle, p: Pt, size: PageSize): ShapeSpec {
  const f = shapeFrame(s0, size);
  const cos = Math.cos(f.rad);
  const sin = Math.sin(f.rad);
  // 도형 안쪽 좌표 (돌리기 전, 중심 0)
  const dx = p[0] - f.cx;
  const dy = p[1] - f.cy;
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;
  if (isRound(s0)) {
    const d = Math.max(MIN_PX, 2 * Math.max(Math.abs(lx), Math.abs(ly))) / size.width;
    return { ...s0, w: d, h: d };
  }
  const sx = handle.includes("e") ? 1 : handle.includes("w") ? -1 : 0;
  const sy = handle.includes("s") ? 1 : handle.includes("n") ? -1 : 0;
  let w = f.w;
  let h = f.h;
  let ox = 0;
  let oy = 0;
  if (sx && sy) {
    // 모서리 (v0.29): 그 모서리만 펜을 따라가고 맞은편 모서리는 그대로 — 가로·세로 따로 (0.28까지는 비율을 지켜 전체가 함께 커짐)
    const fx = (-sx * f.w) / 2;
    const fy = (-sy * f.h) / 2;
    w = Math.max(MIN_PX, (lx - fx) * sx);
    h = Math.max(MIN_PX, (ly - fy) * sy);
    if (isRegularSolid(s0.solid)) {
      const k = Math.max(w / f.w, h / f.h);
      w = f.w * k;
      h = f.h * k;
    }
    ox = fx + (sx * w) / 2;
    oy = fy + (sy * h) / 2;
  } else if (sx) {
    const fixed = (-sx * f.w) / 2;
    w = Math.max(MIN_PX, (lx - fixed) * sx);
    ox = fixed + (sx * w) / 2;
  } else {
    const fixed = (-sy * f.h) / 2;
    h = Math.max(MIN_PX, (ly - fixed) * sy);
    oy = fixed + (sy * h) / 2;
  }
  return {
    ...s0,
    cx: (f.cx + ox * cos - oy * sin) / size.width,
    cy: (f.cy + ox * sin + oy * cos) / size.height,
    w: w / size.width,
    h: h / size.width,
  };
}

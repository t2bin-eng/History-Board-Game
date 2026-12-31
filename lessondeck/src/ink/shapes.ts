// 도형 획 (SPEC 5장 "도형 획"): 도형 정보(ShapeSpec)에서 선을 만들고, 고른 굵기·둥근 이음으로 그린다.
// 그리기는 선분마다 직사각형, 꼭짓점마다 원을 같은 방향으로 이어 붙인 외곽선(nonzero로 채우면 합쳐진 모양)이라
// 겹치는 곳에 구멍이 생기지 않고, 화살표처럼 떨어진 선도 한 번에 채운다.

import { headParts, trimEnd, trimStart } from "./arrowHeads";
import { snapLineEnd } from "./beautify";
import type { ShapeGuess } from "./shapeRecognize";
import { dashed, ellipseArc, isRegularSolid, SOLID_KINDS, solidAspect, solidLines, type SolidKind } from "./solids";
import { PAGE_UNITS, type InkPoint, type InkTool, type ShapeKind, type ShapeSpec, type Stroke } from "./types";

type P = [number, number];
interface Size {
  width: number;
  height: number;
}

/**
 * 이름 있는 다각형 (v0.64 도형 목록): 저장은 다각형(`polygon` + `pts`)이라 옛 앱도 그린다. 도형 보정이 알아보는 것(ShapeGuess.form)과 같은 모양
 */
export type PolyForm = "parallelogram" | "trapezoid" | "blockarrow";
/** 도형 목록에서 고를 수 있는 것: 도형 종류(다각형 빼고)와 이름 있는 다각형 */
export type ShapePick = Exclude<ShapeKind, "polygon" | "arc" | "solid"> | PolyForm | SolidKind;

/** 이름 있는 다각형의 본 (w×h 상자 안 -0.5~0.5): 평행사변형은 윗변이 오른쪽으로 20%, 사다리꼴은 윗변이 아랫변의 60%, 블록 화살표는 오른쪽을 가리킴 */
export const POLY_FORMS: Record<PolyForm, P[]> = {
  parallelogram: [[-0.3, -0.5], [0.5, -0.5], [0.3, 0.5], [-0.5, 0.5]],
  trapezoid: [[-0.3, -0.5], [0.3, -0.5], [0.5, 0.5], [-0.5, 0.5]],
  blockarrow: [[-0.5, -0.2], [0.1, -0.2], [0.1, -0.5], [0.5, 0], [0.1, 0.5], [0.1, 0.2], [-0.5, 0.2]],
};

export const isPolyForm = (k: ShapePick): k is PolyForm => k in POLY_FORMS;
const SOLIDS = new Set<ShapePick>(SOLID_KINDS.map((s) => s.kind));
export const isSolid = (k: ShapePick): k is SolidKind => SOLIDS.has(k);
/** 부채꼴의 처음 벌어진 각 */
const SECTOR_SWEEP = 60;

/** 고른 것 → 저장하는 도형 (상자 cx·cy 0~1 비율, w·h 페이지 가로 비율) */
function pickSpec(kind: ShapePick, cx: number, cy: number, w: number, h: number): ShapeSpec {
  if (isSolid(kind)) return { kind: "solid", cx, cy, w, h, rot: 0, solid: kind };
  if (kind === "sector") return { kind, cx, cy, w, h, rot: 0, arc: [-90 - SECTOR_SWEEP / 2, SECTOR_SWEEP] };
  return isPolyForm(kind) ? { kind: "polygon", cx, cy, w, h, rot: 0, pts: POLY_FORMS[kind].map(([x, y]): P => [x, y]) } : { kind, cx, cy, w, h, rot: 0 };
}

/** 도형 고르기 창의 차례와 이름 */
export const SHAPE_KINDS: { kind: ShapePick; label: string }[] = [
  { kind: "line", label: "선" },
  { kind: "arrow", label: "화살표" },
  { kind: "arrow2", label: "양쪽 화살표" },
  { kind: "ellipse", label: "원" },
  { kind: "rect", label: "사각형" },
  { kind: "roundrect", label: "둥근 사각형" },
  { kind: "triangle", label: "삼각형" },
  { kind: "rtriangle", label: "직각삼각형" },
  { kind: "diamond", label: "마름모" },
  { kind: "pentagon", label: "오각형" },
  { kind: "hexagon", label: "육각형" },
  { kind: "star", label: "별" },
  { kind: "heart", label: "하트" },
  { kind: "parallelogram", label: "평행사변형" },
  { kind: "trapezoid", label: "사다리꼴" },
  { kind: "blockarrow", label: "블록 화살표" },
  { kind: "sector", label: "부채꼴" },
];

export const SHAPE_NAMES: Record<ShapePick | ShapeKind, string> = {
  ...(Object.fromEntries([...SHAPE_KINDS, ...SOLID_KINDS].map((s) => [s.kind, s.label])) as Record<ShapePick, string>),
  polygon: "다각형",
  arc: "호",
  solid: "입체 도형",
};

/** 저장된 도형의 이름 */
export const shapeName = (s: ShapeSpec): string => SHAPE_NAMES[s.solid ?? s.kind];

/** 도형 모드: 고른 도형을 펜으로 끌어 그리기, auto는 그린 획을 뗄 때 알아본 도형으로 */
/** 도형 모드에서 끌어 그릴 도형 (v0.68: 0.67까지의 "auto"는 도형 보정 "뗄 때마다"로 합침) */
export type ShapeTool = ShapePick;

/** 도형 보정 (v0.68, SPEC 5장 lessondeck.straighten·shapeLift): 끄기 · 멈추면(긋다가 0.75초 멈춤) · 뗄 때마다 */
export type ShapeCorrection = "off" | "hold" | "lift";

export const SHAPE_CORRECTIONS: { id: ShapeCorrection; label: string; hint: string }[] = [
  { id: "off", label: "끄기", hint: "쓴 그대로" },
  { id: "hold", label: "멈추면", hint: "긋다가 0.75초 멈추면 도형·직선·곡선으로" },
  { id: "lift", label: "뗄 때마다", hint: "그린 획을 뗄 때마다 도형·곡선으로 (글씨를 쓸 때는 멈추면으로)" },
];

/** 반듯해 보이는 세로/가로 비율 (끌어 그릴 때 이 비율 ±10%면 딱 맞춘다) */
const REGULAR_ASPECT: Record<Exclude<ShapePick, SolidKind>, number> = {
  sector: 1,
  line: 0,
  arrow: 0,
  arrow2: 0,
  ellipse: 1,
  rect: 1,
  roundrect: 1,
  diamond: 1,
  rtriangle: 1,
  triangle: Math.sqrt(3) / 2,
  pentagon: (1 + Math.cos(Math.PI / 5)) / (2 * Math.sin((2 * Math.PI) / 5)),
  hexagon: Math.sqrt(3) / 2,
  star: (1 + Math.cos(Math.PI / 5)) / (2 * Math.sin((2 * Math.PI) / 5)),
  heart: 0.9,
  parallelogram: 0.5,
  trapezoid: 0.6,
  blockarrow: 0.6,
};

/**
 * 끌어 그리기: 펜을 댄 곳(start)에서 지금 자리(end)까지 (페이지 px).
 * 선·화살표는 두 끝(가로·세로·45° 근처 붙음), 그 밖은 두 점을 맞모서리로 한 상자(반듯한 비율 ±10%면 딱 맞춤)
 */
export function dragShape(kind: ShapePick, start: P, end: P, page: Size): ShapeSpec {
  if (kind === "sector") {
    // 부채꼴 (v0.80): 댄 곳이 원의 중심, 끈 쪽으로 벌어진다
    const d = 2 * Math.max(4, Math.hypot(end[0] - start[0], end[1] - start[1]));
    const mid = Math.round((Math.atan2(end[1] - start[1], end[0] - start[0]) * 180) / Math.PI);
    return { ...pickSpec(kind, start[0] / page.width, start[1] / page.height, d / page.width, d / page.width), arc: [mid - SECTOR_SWEEP / 2, SECTOR_SWEEP] };
  }
  if (isLinePick(kind)) {
    // 가로·세로·45° 근처면 붙음: 짧은 선은 너그럽게, 긴 선은 엄격하게 (v0.32, beautify.snapLineEnd)
    const e = snapLineEnd(start[0], start[1], end[0], end[1], page.width);
    return lineSpec(kind, start, [e.x, e.y], page);
  }
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  let w = Math.max(4, Math.abs(dx));
  let h = Math.max(4, Math.abs(dy));
  const ratio = isSolid(kind) ? solidAspect(kind) : REGULAR_ASPECT[kind];
  if (isSolid(kind) && isRegularSolid(kind)) w = Math.max(w, h / ratio);
  if (Math.abs(h / w - ratio) < ratio * 0.1 || (isSolid(kind) && isRegularSolid(kind))) h = w * ratio;
  const cx = start[0] + (dx < 0 ? -w : w) / 2;
  const cy = start[1] + (dy < 0 ? -h : h) / 2;
  return pickSpec(kind, cx / page.width, cy / page.height, w / page.width, h / page.width);
}

/** 선처럼 두 끝으로 고치는 도형 */
export function isLineShape(kind: ShapeKind): boolean {
  return kind === "line" || kind === "arrow" || kind === "arrow2";
}

const isLinePick = (kind: ShapePick): kind is "line" | "arrow" | "arrow2" => kind === "line" || kind === "arrow" || kind === "arrow2";

/** 굵기 단위 → px */
function widthPx(units: number, page: Size): number {
  return (units * page.width) / PAGE_UNITS;
}

/** 꼭짓점들을 상자 -0.5~0.5에 꽉 차게 */
function fitUnit(pts: P[]): P[] {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const w = Math.max(...xs) - minX || 1;
  const h = Math.max(...ys) - minY || 1;
  return pts.map(([x, y]) => [(x - minX) / w - 0.5, (y - minY) / h - 0.5]);
}

function regular(n: number, startDeg: number, radii: number[] = [1]): P[] {
  const out: P[] = [];
  for (let i = 0; i < n; i++) {
    const t = ((startDeg + (360 / n) * i) * Math.PI) / 180;
    const r = radii[i % radii.length];
    out.push([Math.cos(t) * r, Math.sin(t) * r]);
  }
  return fitUnit(out);
}

/** 하트 테두리 (상자 -0.5~0.5, 위 가운데 오목·아래 뾰족) — 그리기·손그림 하트 알아보기가 같이 쓴다 */
export const HEART_UNIT: P[] = fitUnit(
  Array.from({ length: 64 }, (_, i): P => {
    const t = (i / 64) * Math.PI * 2;
    return [16 * Math.sin(t) ** 3, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))];
  }),
);

const UNIT: Partial<Record<ShapeKind, P[]>> = {
  pentagon: regular(5, -90),
  hexagon: regular(6, 0),
  // 정오각별: 안쪽 반지름 = 바깥 × 0.382
  star: regular(10, -90, [1, 0.382]),
  heart: HEART_UNIT,
};

const close = (pts: P[]): P[] => [...pts, pts[0]];

/** 곧은 선의 곡선 조절점 (1/3·2/3 자리) */
export const STRAIGHT_CURVE: [number, number, number, number] = [-1 / 6, 0, 1 / 6, 0];

/** 선·화살표 곡선(길이 w)의 세 점: 시작·두 조절점·끝 (회전 전, 가운데 0) */
function curveControls(curve: [number, number, number, number], w: number): [P, P, P, P] {
  return [
    [-w / 2, 0],
    [curve[0] * w, curve[1] * w],
    [curve[2] * w, curve[3] * w],
    [w / 2, 0],
  ];
}

function cubicAt([p0, c1, c2, p3]: [P, P, P, P], t: number): P {
  const u = 1 - t;
  const b0 = u * u * u;
  const b1 = 3 * u * u * t;
  const b2 = 3 * u * t * t;
  const b3 = t * t * t;
  return [b0 * p0[0] + b1 * c1[0] + b2 * c2[0] + b3 * p3[0], b0 * p0[1] + b1 * c1[1] + b2 * c2[1] + b3 * p3[1]];
}

/** 회전 전, 중심이 (0,0)인 px 좌표의 선들 */
/**
 * 화살표 도형의 몸통과 촉 (도형 안쪽 좌표, v0.30 촉 모양). 촉은 곡선이 끝나는 방향으로(끝에서 촉 길이 절반쯤 안쪽 점 → 끝).
 * 채운 촉(삼각형·동그라미·마름모)이면 몸통을 촉 안쪽에서 끊는다
 */
function arrowLocal(spec: ShapeSpec, w: number, lineW: number, body: P[], ctrl: P[] | null): { lines: P[][]; fills: P[][] } {
  const head = Math.min(w * 0.4, Math.max(lineW * 4, w * 0.18));
  const style = spec.head ?? "open";
  const dirAt = (end: P, inner: P): P => {
    const dx = end[0] - inner[0];
    const dy = end[1] - inner[1];
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  };
  const innerPoint = (fromEnd: boolean): P => {
    if (!ctrl) return fromEnd ? [-w / 2, 0] : [w / 2, 0];
    // 촉 길이의 절반쯤 들어간 곡선 위 점
    const pts = fromEnd ? body.slice().reverse() : body;
    const end = pts[0];
    return pts.find((p) => Math.hypot(p[0] - end[0], p[1] - end[1]) >= head * 0.5) ?? pts[pts.length - 1];
  };
  const end: P = [w / 2, 0];
  const start: P = [-w / 2, 0];
  const e = headParts(style, end, dirAt(end, innerPoint(true)), head, lineW);
  let trunk = trimEnd(body, e.inset);
  const lines: P[][] = [...e.lines];
  const fills: P[][] = [...e.fills];
  if (spec.kind === "arrow2") {
    const st = headParts(style, start, dirAt(start, innerPoint(false)), head, lineW);
    trunk = trimStart(trunk, st.inset);
    lines.push(...st.lines);
    fills.push(...st.fills);
  }
  return { lines: [trunk, ...lines], fills };
}

/** 화살표 도형의 채운 촉 (페이지 px, v0.30) — 그릴 때 면으로 채운다 */
export function shapeFillsPx(spec: ShapeSpec, page: Size, lineW: number): P[][] {
  if (spec.kind !== "arrow" && spec.kind !== "arrow2") return [];
  const f = shapeFrame(spec, page);
  const ctrl = spec.curve ? curveControls(spec.curve, f.w) : null;
  const body: P[] = ctrl ? Array.from({ length: 41 }, (_, i) => cubicAt(ctrl, i / 40)) : [[-f.w / 2, 0], [f.w / 2, 0]];
  const cos = Math.cos(f.rad);
  const sin = Math.sin(f.rad);
  return arrowLocal(spec, f.w, lineW, body, ctrl).fills.map((path) => path.map(([x, y]): P => [f.cx + x * cos - y * sin, f.cy + x * sin + y * cos]));
}

/** 화살표 방향 바꾸기 (v0.30): 두 끝을 맞바꾼다 — 180° 돌리고 곡선 조절점을 거꾸로 (모양 그대로) */
export function flipLineSpec(spec: ShapeSpec): ShapeSpec {
  const next: ShapeSpec = { ...spec, rot: ((spec.rot + 180) % 360 + 360) % 360 };
  if (spec.curve) {
    const [u1, v1, u2, v2] = spec.curve;
    next.curve = [-u2, -v2, -u1, -v1];
  }
  return next;
}

/** whole: 입체의 가려진 모서리를 점선으로 끊지 않고 (저장하는 점·부분 지우개) */
function localPaths(spec: ShapeSpec, w: number, h: number, lineW: number, whole = false): P[][] {
  const scale = (pts: P[]): P[] => pts.map(([x, y]) => [x * w, y * h]);
  switch (spec.kind) {
    case "line":
    case "arrow":
    case "arrow2": {
      // 곡선(v0.24)이면 3차 베지어를 촘촘히, 아니면 곧은 선
      const ctrl = spec.curve ? curveControls(spec.curve, w) : null;
      const body: P[] = ctrl
        ? Array.from({ length: 41 }, (_, i) => cubicAt(ctrl, i / 40))
        : [
            [-w / 2, 0],
            [w / 2, 0],
          ];
      if (spec.kind === "line") return [body];
      const a = arrowLocal(spec, w, lineW, body, ctrl);
      // 채운 촉의 테두리도 선으로 (둥근 모서리, 누르기·지우개가 촉에도 닿게)
      return [...a.lines, ...a.fills.map((f) => close(f))];
    }
    case "ellipse":
      return [
        close(
          Array.from({ length: 72 }, (_, i): P => {
            const t = (i / 72) * Math.PI * 2;
            return [(Math.cos(t) * w) / 2, (Math.sin(t) * h) / 2];
          }),
        ),
      ];
    case "rect":
      return [close([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]])];
    case "roundrect": {
      const r = Math.min(w, h) * 0.18;
      const out: P[] = [];
      const corners: [number, number, number][] = [
        [w / 2 - r, -h / 2 + r, -90],
        [w / 2 - r, h / 2 - r, 0],
        [-w / 2 + r, h / 2 - r, 90],
        [-w / 2 + r, -h / 2 + r, 180],
      ];
      for (const [x, y, a0] of corners) {
        for (let k = 0; k <= 6; k++) {
          const t = ((a0 + k * 15) * Math.PI) / 180;
          out.push([x + Math.cos(t) * r, y + Math.sin(t) * r]);
        }
      }
      return [close(out)];
    }
    case "triangle":
      return [close([[0, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]])];
    case "rtriangle":
      return [close([[-w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]])];
    case "diamond":
      return [close([[0, -h / 2], [w / 2, 0], [0, h / 2], [-w / 2, 0]])];
    case "arc":
    case "sector": {
      const [from, sweep] = spec.arc ?? [0, 90];
      const path = ellipseArc(0, 0, w / 2, h / 2, from, from + sweep);
      return [spec.kind === "arc" ? path : close([[0, 0], ...path])];
    }
    case "solid": {
      if (!spec.solid) return [];
      const { front, back } = solidLines(spec.solid, w, h);
      if (spec.back === "none") return front;
      const on = Math.max(1, lineW * 3);
      return [...front, ...(whole ? back : back.flatMap((b) => dashed(b, on, on)))];
    }
    case "polygon":
      return spec.pts && spec.pts.length >= 2 ? [close(scale(spec.pts))] : [];
    default: {
      const unit = UNIT[spec.kind];
      return unit ? [close(scale(unit))] : [];
    }
  }
}

/** 도형의 화면(페이지 px) 자리: 중심·크기·회전 */
export function shapeFrame(spec: ShapeSpec, page: Size): { cx: number; cy: number; w: number; h: number; rad: number } {
  return {
    cx: spec.cx * page.width,
    cy: spec.cy * page.height,
    w: spec.w * page.width,
    h: spec.h * page.width,
    rad: (spec.rot * Math.PI) / 180,
  };
}

/** 페이지 px 좌표의 선들 */
export function shapePathsPx(spec: ShapeSpec, page: Size, lineW: number, whole = false): P[][] {
  const f = shapeFrame(spec, page);
  const cos = Math.cos(f.rad);
  const sin = Math.sin(f.rad);
  return localPaths(spec, f.w, f.h, lineW, whole).map((path) =>
    path.map(([x, y]): P => [f.cx + x * cos - y * sin, f.cy + x * sin + y * cos]),
  );
}

/** 선·화살표의 두 끝 (페이지 px) */
export function lineEnds(spec: ShapeSpec, page: Size): [P, P] {
  const f = shapeFrame(spec, page);
  const dx = (Math.cos(f.rad) * f.w) / 2;
  const dy = (Math.sin(f.rad) * f.w) / 2;
  return [
    [f.cx - dx, f.cy - dy],
    [f.cx + dx, f.cy + dy],
  ];
}

/** 곡선의 가운데(t = 0.5) — 휘기 손잡이 자리 (페이지 px) */
export function curveMid(spec: ShapeSpec, page: Size): P {
  const f = shapeFrame(spec, page);
  const [, c1, c2] = curveControls(spec.curve ?? STRAIGHT_CURVE, f.w);
  // 끝 둘의 합이 0이므로 B(0.5) = 3(c1 + c2) / 8
  const x = (3 * (c1[0] + c2[0])) / 8;
  const y = (3 * (c1[1] + c2[1])) / 8;
  return [f.cx + x * Math.cos(f.rad) - y * Math.sin(f.rad), f.cy + x * Math.sin(f.rad) + y * Math.cos(f.rad)];
}

/** 휘기 손잡이를 p(페이지 px)로 끌었을 때의 곡선: 두 조절점을 같이 옮겨 가운데가 p를 지나게. 거의 곧으면 없앰 */
export function bendCurve(spec: ShapeSpec, p: P, page: Size): ShapeSpec["curve"] {
  const f = shapeFrame(spec, page);
  if (f.w < 1) return spec.curve;
  const dx = p[0] - f.cx;
  const dy = p[1] - f.cy;
  // 곧은 선 좌표 (길이 1)
  const lx = (dx * Math.cos(f.rad) + dy * Math.sin(f.rad)) / f.w;
  const ly = (-dx * Math.sin(f.rad) + dy * Math.cos(f.rad)) / f.w;
  const c = spec.curve ?? STRAIGHT_CURVE;
  const mx = (3 * (c[0] + c[2])) / 8;
  const my = (3 * (c[1] + c[3])) / 8;
  // 두 조절점을 δ만큼 옮기면 가운데는 0.75δ 옮겨진다
  const sx = (lx - mx) / 0.75;
  const sy = (ly - my) / 0.75;
  return cleanCurve([c[0] + sx, c[1] + sy, c[2] + sx, c[3] + sy]);
}

/** 곡선 값 다듬기: 거의 곧으면 없앰(undefined), 소수 넷째 자리 */
export function cleanCurve(c: [number, number, number, number] | undefined): ShapeSpec["curve"] {
  if (!c || c.some((v) => !Number.isFinite(v))) return undefined;
  const straight = Math.abs(c[1]) < 0.015 && Math.abs(c[3]) < 0.015 && Math.abs(c[0] + 1 / 6) < 0.05 && Math.abs(c[2] - 1 / 6) < 0.05;
  if (straight) return undefined;
  const r = (v: number) => Math.round(Math.max(-3, Math.min(3, v)) * 10000) / 10000;
  return [r(c[0]), r(c[1]), r(c[2]), r(c[3])];
}

/** 두 끝(페이지 px)과 조절점(페이지 px)으로 곡선 선 모양 */
export function curveSpec(kind: ShapeKind, a: P, b: P, c1: P, c2: P, page: Size): ShapeSpec {
  const base = lineSpec(kind, a, b, page);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const ux = (b[0] - a[0]) / len;
  const uy = (b[1] - a[1]) / len;
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const local = (p: P): P => [((p[0] - mx) * ux + (p[1] - my) * uy) / len, (-(p[0] - mx) * uy + (p[1] - my) * ux) / len];
  const [u1, v1] = local(c1);
  const [u2, v2] = local(c2);
  const curve = cleanCurve([u1, v1, u2, v2]);
  return curve ? { ...base, curve } : base;
}

/** 두 끝(페이지 px)으로 선 모양 */
export function lineSpec(kind: ShapeKind, a: P, b: P, page: Size): ShapeSpec {
  return {
    kind,
    cx: (a[0] + b[0]) / 2 / page.width,
    cy: (a[1] + b[1]) / 2 / page.height,
    w: Math.hypot(b[0] - a[0], b[1] - a[1]) / page.width,
    h: 0,
    rot: round((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI, 100),
  };
}

const round = (v: number, k = 10000) => Math.round(v * k) / k;

/** 도형 획의 points: 선들의 꼭짓점 (비율 좌표, 필압 하나). shape를 모르는 옛 버전도 비슷하게 그린다 */
export function shapePoints(spec: ShapeSpec, page: Size, widthUnits: number): InkPoint[] {
  const out: InkPoint[] = [];
  for (const path of shapePathsPx(spec, page, widthPx(widthUnits, page), true)) {
    for (const [x, y] of path) out.push([round(x / page.width), round(y / page.height), 0.5]);
  }
  return out;
}

/** 도형 획 만들기 */
export function makeShapeStroke(
  id: string,
  spec: ShapeSpec,
  style: { tool: InkTool; color: string; width: number; opacity?: number; t?: number; layer?: number },
  page: Size,
): Stroke {
  const shape: ShapeSpec = { ...spec, cx: round(spec.cx), cy: round(spec.cy), w: round(spec.w), h: round(spec.h), rot: round(spec.rot, 100) };
  // 곡선은 선·화살표에만, 곧으면 빼 둔다
  if (!isLineShape(shape.kind) || !shape.curve) delete shape.curve;
  const stroke: Stroke = { id, tool: style.tool, color: style.color, width: style.width, points: shapePoints(shape, page, style.width), shape };
  // 펜 불투명도 (v0.41)는 도형에도. 펜 종류는 도형에 쓰지 않는다 (고른 굵기 선)
  if (style.tool === "pen" && typeof style.opacity === "number" && style.opacity < 1) stroke.opacity = style.opacity;
  // 녹음 중에 쓴 획의 시각 (v0.63): 도형으로 바뀌어도 그대로
  if (typeof style.t === "number") stroke.t = style.t;
  // 필기 레이어 (v1.6)
  if (style.layer) stroke.layer = style.layer;
  return stroke;
}

/** 모양만 바꾼 같은 획 */
export function withShape(stroke: Stroke, spec: ShapeSpec, page: Size): Stroke {
  return makeShapeStroke(stroke.id, spec, stroke, page);
}

/** 고른 굵기 선의 외곽선 path (페이지 px). nonzero로 채운다 */
export function shapeOutlinePath(paths: P[][], lineW: number, fills: P[][] = []): string {
  const r = Math.max(0.5, lineW / 2);
  const parts: string[] = [];
  const poly = (pts: P[]) => parts.push(`M${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join("L")}Z`);
  // 모든 조각을 같은 방향(시계 반대 방향 기준 음수 넓이)으로 그려야 nonzero 채우기가 합집합이 된다
  const disc = (x: number, y: number, n: number) =>
    poly(Array.from({ length: n }, (_, i): P => [x + Math.cos((-i / n) * Math.PI * 2) * r, y + Math.sin((-i / n) * Math.PI * 2) * r]));
  for (const path of paths) {
    if (!path.length) continue;
    const closed = path.length > 2 && path[0][0] === path[path.length - 1][0] && path[0][1] === path[path.length - 1][1];
    for (let i = 0; i < path.length; i++) {
      const [x, y] = path[i];
      if (!(closed && i === path.length - 1)) {
        // 이음이 거의 곧으면 원을 성기게
        const prev = path[i - 1] ?? (closed ? path[path.length - 2] : undefined);
        const next = path[i + 1];
        let sharp = true;
        if (prev && next) {
          const a1 = Math.atan2(y - prev[1], x - prev[0]);
          const a2 = Math.atan2(next[1] - y, next[0] - x);
          let d = Math.abs(a2 - a1);
          if (d > Math.PI) d = Math.PI * 2 - d;
          sharp = d > 0.35;
        }
        disc(x, y, sharp ? 16 : 8);
      }
      const next = path[i + 1];
      if (!next) continue;
      const dx = next[0] - x;
      const dy = next[1] - y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) continue;
      const nx = (-dy / len) * r;
      const ny = (dx / len) * r;
      poly([
        [x + nx, y + ny],
        [next[0] + nx, next[1] + ny],
        [next[0] - nx, next[1] - ny],
        [x - nx, y - ny],
      ]);
    }
  }
  // 채운 면 (v0.30 채운 화살촉): 다른 조각과 같은 방향(음수 넓이)으로 맞춰 합집합이 되게
  for (const f of fills) {
    if (f.length < 3) continue;
    let area = 0;
    for (let i = 0; i < f.length; i++) {
      const [x1, y1] = f[i];
      const [x2, y2] = f[(i + 1) % f.length];
      area += x1 * y2 - x2 * y1;
    }
    poly(area > 0 ? f.slice().reverse() : f);
  }
  return parts.join("");
}

/** 도형 획의 외곽선 path (페이지 px) */
export function shapeStrokePath(stroke: Stroke & { shape: ShapeSpec }, page: Size): string {
  const w = widthPx(stroke.width, page);
  return shapeOutlinePath(shapePathsPx(stroke.shape, page, w), w, shapeFillsPx(stroke.shape, page, w));
}

/** 점에서 선분까지 거리 */
function segDist(px: number, py: number, a: P, b: P): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2)) : 0;
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

/** (x, y)(페이지 px)에서 도형 선까지 거리 */
export function shapeDistance(stroke: Stroke & { shape: ShapeSpec }, x: number, y: number, page: Size): number {
  let best = Infinity;
  for (const path of shapePathsPx(stroke.shape, page, widthPx(stroke.width, page))) {
    if (path.length === 1) best = Math.min(best, Math.hypot(x - path[0][0], y - path[0][1]));
    for (let i = 1; i < path.length; i++) best = Math.min(best, segDist(x, y, path[i - 1], path[i]));
  }
  return best - widthPx(stroke.width, page) / 2;
}

export function hasShape(stroke: Stroke): stroke is Stroke & { shape: ShapeSpec } {
  return !!stroke.shape;
}

/** 이 자리(페이지 px)에 있는 도형 획 (위에 그린 것부터), 여유 tol px */
export function shapeAt(strokes: Stroke[], x: number, y: number, page: Size, tol: number): Stroke | null {
  for (let i = strokes.length - 1; i >= 0; i--) {
    const s = strokes[i];
    if (hasShape(s) && shapeDistance(s, x, y, page) <= tol) return s;
  }
  return null;
}

/** 새로 넣는 도형의 기본 모양 (페이지 px 자리 at 중심) */
export function defaultShape(kind: ShapePick, at: P, page: Size): ShapeSpec {
  const w = 0.24;
  if (isSolid(kind)) return pickSpec(kind, at[0] / page.width, at[1] / page.height, w, w * solidAspect(kind));
  if (isPolyForm(kind) || kind === "sector") return pickSpec(kind, at[0] / page.width, at[1] / page.height, w, w * REGULAR_ASPECT[kind]);
  const tall = kind === "star" || kind === "pentagon" ? 0.95 : kind === "hexagon" ? 0.866 : kind === "heart" ? 0.9 : 1;
  const h = isLineShape(kind) ? 0 : kind === "rect" || kind === "roundrect" ? w * 0.66 : w * tall;
  return { kind, cx: at[0] / page.width, cy: at[1] / page.height, w, h, rot: 0 };
}

/** 도형 목록 단추의 작은 그림용 도형 (가운데 0.5, 크기는 상자 대비) */
export function pickIconSpec(kind: ShapePick, w: number, h: number): ShapeSpec {
  // 부채꼴은 위쪽만 보이므로 원을 아래로 내려 가운데에
  if (kind === "sector") return { ...pickSpec(kind, 0.5, 0.5 + w / 2, w * 2, h * 2) };
  return isLinePick(kind) ? { kind, cx: 0.5, cy: 0.5, w, h: 0, rot: -35 } : pickSpec(kind, 0.5, 0.5, w, h);
}

/** 알아본 도형(페이지 px) → 저장하는 모양 (비율 좌표, 크기는 페이지 가로 비율) */
export function guessToSpec(g: ShapeGuess, page: Size): ShapeSpec {
  return {
    kind: g.kind,
    cx: g.cx / page.width,
    cy: g.cy / page.height,
    w: g.w / page.width,
    h: g.h / page.width,
    rot: g.rot,
    ...(g.pts ? { pts: g.pts } : {}),
  };
}

// ── 멈춤 도형 보정 확인 (v0.51, SPEC 6장 "도형 보정") ──
// 0.50까지는 알아본 도형·곡선을 그대로 받아, 흘려 쓴 글자(ㄹ → 네모, 끝을 날린 ㅅ·ㅣ → 화살표)도 멈추면 도형이 됐다.
// 쓴 획과 알아본 모양이 서로 가까울 때만 바꾼다: 획의 모든 점이 모양 가까이(획 → 모양), 모양의 모든 자리가 획 가까이(모양 → 획 —
// 화살촉 하나만 그린 날림은 다른 쪽 촉이 획에서 멀다)

/** 획 → 모양: 가장 먼 점이 크기(테두리 상자 대각선)의 이만큼, 평균이 이만큼 안 (px 하한) */
const FIT_FWD_MAX = 0.12;
const FIT_FWD_MAX_PX = 5;
const FIT_FWD_MEAN = 0.045;
const FIT_FWD_MEAN_PX = 2;
/** 모양 → 획: 모양의 가장 먼 자리가 이만큼 안 */
const FIT_BACK_MAX = 0.15;
const FIT_BACK_MAX_PX = 6;

function polyDist(x: number, y: number, poly: P[]): number {
  if (poly.length === 1) return Math.hypot(x - poly[0][0], y - poly[0][1]);
  let best = Infinity;
  for (let i = 1; i < poly.length; i++) best = Math.min(best, segDist(x, y, poly[i - 1], poly[i]));
  return best;
}

/** 쓴 획과 도형 사이 거리: 획 → 모양 가장 먼·평균, 모양 → 획 가장 먼, 크기(대각선) — px */
export function shapeFitMetrics(px: P[], spec: ShapeSpec, page: Size, lineW: number): { fwdMax: number; fwdMean: number; back: number; size: number } {
  const xs = px.map((q) => q[0]);
  const ys = px.map((q) => q[1]);
  const D = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const paths = shapePathsPx(spec, page, lineW);
  const toShape = (x: number, y: number) => Math.min(...paths.map((path) => polyDist(x, y, path)));
  let sum = 0;
  let max = 0;
  for (const [x, y] of px) {
    const d = toShape(x, y);
    sum += d;
    if (d > max) max = d;
  }
  let back = 0;
  for (const path of paths) {
    for (let i = 0; i < path.length; i++) {
      const a = path[Math.max(0, i - 1)];
      const b = path[i];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
      for (let k = 1; k <= n; k++) back = Math.max(back, polyDist(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, px));
    }
  }
  return { fwdMax: max, fwdMean: sum / px.length, back, size: D };
}

/** 곡선(휘어지게 그은 선·휜 화살표)은 더 가까워야 (v0.51): 크게 쓴 ㄱ처럼 꺾인 글씨도 매끈한 곡선 하나에 그럭저럭 맞았다 */
const FIT_TIGHT = { fwdMax: 0.045, fwdMaxPx: 4, fwdMean: 0.018, fwdMeanPx: 1.5, back: 0.06, backPx: 5 };

/** 쓴 획(페이지 px 점)과 도형이 서로 가까운지 — 멈춤·자동 도형이 글씨를 도형으로 바꾸지 않게. tight: 곡선 */
export function shapeFits(px: P[], spec: ShapeSpec, page: Size, lineW: number, tight = false): boolean {
  if (tight) {
    if (px.length < 2) return false;
    const m = shapeFitMetrics(px, spec, page, lineW);
    const t = FIT_TIGHT;
    return m.fwdMax <= Math.max(t.fwdMaxPx, m.size * t.fwdMax) && m.fwdMean <= Math.max(t.fwdMeanPx, m.size * t.fwdMean) && m.back <= Math.max(t.backPx, m.size * t.back);
  }
  if (px.length < 2) return false;
  const xs = px.map((q) => q[0]);
  const ys = px.map((q) => q[1]);
  const D = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const paths = shapePathsPx(spec, page, lineW);
  const toShape = (x: number, y: number) => Math.min(...paths.map((path) => polyDist(x, y, path)));
  let sum = 0;
  let max = 0;
  for (const [x, y] of px) {
    const d = toShape(x, y);
    sum += d;
    if (d > max) max = d;
  }
  if (max > Math.max(FIT_FWD_MAX_PX, D * FIT_FWD_MAX) || sum / px.length > Math.max(FIT_FWD_MEAN_PX, D * FIT_FWD_MEAN)) return false;
  // 모양 → 획: 모양의 선을 2px 간격으로 찍어 획까지
  let back = 0;
  for (const path of paths) {
    for (let i = 0; i < path.length; i++) {
      const a = path[Math.max(0, i - 1)];
      const b = path[i];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
      for (let k = 1; k <= n; k++) back = Math.max(back, polyDist(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, px));
    }
  }
  return back <= Math.max(FIT_BACK_MAX_PX, D * FIT_BACK_MAX);
}

/** 거의 곧은 획인지: 시작 → 끝 줄에서 가장 먼 점이 줄 길이의 8%(4px) 안 — 멈춤 직선 (v0.51: 0.50까지는 어떤 획이든 멈추면 직선) */
export function nearlyStraight(px: P[], maxDev?: (len: number) => number): boolean {
  if (px.length < 2) return false;
  const a = px[0];
  const b = px[px.length - 1];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 1) return false;
  let max = 0;
  for (const q of px) max = Math.max(max, segDist(q[0], q[1], a, b));
  return max <= (maxDev ? maxDev(len) : Math.max(4, len * 0.08));
}

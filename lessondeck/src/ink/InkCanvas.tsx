import { cssToken } from "../lib/theme";
import { onViewSettled } from "../view/viewMotion";
import { contains, SHARP_MIN_GAIN, sharpWindow, type Rect, type SharpWindow } from "../view/sharpWindow";
import { useEffect, useLayoutEffect, useRef } from "react";
import { debugStats, pushLog, recordPointer, recordRender } from "../lib/debugStore";
import { activeTouchCount, isSideButtonDown, onPalm, onSideButtonChange, palmActive, penRecentlyActive, penStrokeErasing, penTouching, pointerKind, type PointerKind } from "../lib/inputState";
import { beautifyStroke, pathLengthPx, snapLineEnd } from "./beautify";
import { strokeHitsCircle, unitsToPx, type PageSize } from "./geometry";
import { fillStroke, HIGHLIGHT_LAYER_STYLE, isHighlighter } from "./inkPaint";
import { defaultShape, dragShape, lineSpec, makeShapeStroke, type ShapeTool } from "./shapes";
import { tidyCut } from "./cutShape";
import { holdResult, liftResult, writingSize } from "./holdShape";
import { pairArrow } from "./arrowPair";
import { recordingNow } from "../lib/recorder";
import { stillWatch } from "../lib/stillPress";
import { fadedStroke, replayState, replayTap, subscribeReplay } from "../lib/replay";
import { eraserTakes, eraseStrokeArea, type EraserMode, type EraserTarget } from "./eraser";
import { keepPoint, SMOOTH_V2, smallTol, stabilizeOf, strokeSigmaUnits, type Dropped, type StabilizeLevel, type TrimLevel } from "./smoothing";
import { learnShape, learnStroke } from "./handLearn";
import { curvePressure, handBounce, handSmall, handTidy, handTrim, pressureGamma, tidyPoints } from "./handProfile";
import { isMyLetter, letterSize, loadLetters } from "./handShapes";
import { LIVE_LAST, liveExtra, settlePoints } from "./liveInk";
import { abruptLift, BOUNCE_WINDOWS, bounceRelation, endVelocity, penStyleKey, type PenLift } from "./bounce";
import type { PenButtonAction } from "./penButton";
import { LASSO_TAP_PX } from "./selection";
import { doubleTapVerdict, inkSize, INK_SIZE_KEEP, INK_SIZE_MS, sameSpotRadius, tapWhileWriting, TAP_MS, TAP_PX, VERDICT_LABEL, writingSmall } from "./doubleTap";
import type { InkPoint, PenNib, Stroke, Tool } from "./types";
import { liveTap } from "./liveTap";
import { penSoundDown, penSoundMove, penSoundUp } from "./penSound";
import { kindOf } from "./penTexture";
import { layerOf, type LayerId } from "../doc/layers";

/** 픽셀 지우개 (v1.2): 다각형 계산은 이 지우개를 쓸 때만 불러온다 */
let pixel: typeof import("./pixelErase") | null = null;
let pixelLoading: Promise<void> | null = null;
function loadPixelErase() {
  pixelLoading ??= import("./pixelErase").then(
    (m) => {
      pixel = m;
    },
    (err) => {
      pixelLoading = null;
      console.error("픽셀 지우개를 불러오지 못했습니다", err);
    },
  );
}

interface Props {
  page: PageSize;
  /** 손가락으로 확대한 배율. 확대가 끝나면 이 배율에 맞춰 캔버스를 선명하게 다시 그린다. */
  zoom: number;
  strokes: Stroke[];
  tool: Tool;
  color: string;
  width: number;
  eraserSize: number;
  /** 지우개가 지울 것 (v0.32): 전부 · 펜 필기만 · 형광펜만 */
  eraserTarget?: EraserTarget;
  /** 지우는 방법 (v0.40): 획 통째로(기본) · 문지른 부분만 · 픽셀 단위(v1.2) */
  eraserMode?: EraserMode;
  /** 새로 쓰는 획의 레이어 (v1.6, doc/layers). 없으면 기본 판서 */
  layer?: LayerId;
  /** 이 레이어의 획만 지운다 (v1.6). 없으면 보이는 것 모두 */
  eraserLayer?: LayerId;
  /** 지금 펜 바 펜의 설정 (v0.33): 형광펜 곧게 긋기 · 펜 고른 굵기 */
  straightLine?: boolean;
  fixedWidth?: boolean;
  /** 지금 펜의 펜 종류·불투명도 (v0.41, 펜만) */
  nib?: PenNib;
  opacity?: number;
  /** 손떨림 보정 세기 (v0.42, 기기 설정, 없으면 보통) */
  stabilize?: StabilizeLevel;
  /** S펜 버튼을 누른 채 쓸 때 할 일 (v0.33, 없으면 지우개) */
  penButton?: PenButtonAction;
  /** penButton이 highlighter일 때 쓸 형광펜 (펜 바에서 마지막으로 고른 것) */
  buttonHighlighter?: { color: string; width: number; straight?: boolean };
  /** 꺼져 있으면 손가락 터치는 필기하지 않는다 (손바닥 오인식 방지) */
  fingerDraw: boolean;
  /** 진행 중인 획 캔버스에 desynchronized(저지연) 컨텍스트를 쓴다. 바꾸려면 컴포넌트를 다시 만들어야 한다. */
  lowLatency: boolean;
  /** false면 필기층을 통과시킨다 (HTML 페이지 조작 모드: 필기는 보이지만 터치·펜은 웹앱으로) */
  active: boolean;
  /** 판서는 그대로 두고 필기층만 잠깐 비킨다 (v0.35 웹 페이지 판서 모드에서 S펜이 멀 때: 손가락이 웹앱으로 바로 간다) */
  passFingers?: boolean;
  /** 도형 보정: 긋다가 떼지 않고 멈추면 도형(원·사각형 등)이나 직선, 직선은 떼기 전까지 끝점 조절 */
  straighten?: boolean;
  /** 필기 보정: 펜 획을 뗄 때 반듯하게 다듬는다 */
  beautify?: boolean;
  /** how "retract" (v0.67): 방금 쓴 점을 실행 취소 기록 없이 거둠 (펜 두 번 톡) */
  onCommit: (strokes: Stroke[], how?: "retract") => void;
  /** 펜 두 번 톡 (v0.67): 같은 자리를 펜으로 빠르게 두 번 누름 (화면 좌표) → 펜 원형 메뉴. 없으면 알아보지 않는다 */
  onPenDoubleTap?: (clientX: number, clientY: number) => void;
  /** 멈춰서 도형·직선이 된 획을 저장한 뒤 (그 도형을 골라 크기·회전을 고칠 수 있게) */
  onShapeDrawn?: (strokeId: string) => void;
  /** 도형 모드: 고른 도형을 펜으로 끌어 그리기 */
  shapeTool?: ShapeTool | null;
  /** 도형 보정 "뗄 때마다" (v0.68, 0.67까지 도형 모드 "자동"): 그린 획을 뗄 때 알아본 도형·곡선으로 */
  shapeOnLift?: boolean;
  /** 올가미 (v0.43): 둘러싼 자리(페이지 px). tap이면 거의 움직이지 않고 톡 누른 것 */
  onLasso?: (poly: [number, number][], tap: boolean, scissors: boolean) => void;
}

interface Gesture {
  pointerId: number;
  /** 펜·마우스·손 (inputState.pointerKind) */
  pointerType: PointerKind;
  /** laser (v0.33): 레이저 펜 — 그리기만 하고 저장하지 않는다. lasso (v0.43): 올가미 — 둘러싼 자리를 알린다 */
  mode: "draw" | "erase" | "laser" | "lasso";
  /** 올가미 자리 (페이지 px, mode lasso) */
  lasso: [number, number][] | null;
  /** 가위 (v0.77): 둘러싼 자리를 자른다 (올가미와 같은 자국) */
  scissors?: boolean;
  /** 가위 (v0.81): 멈춰서 반듯해진 고리(페이지 px). 멈춘 자리에서 다시 움직이면 버리고 이어 긋는다 */
  cutShape?: [number, number][] | null;
  /** 레이저 펜 자국 (mode laser) */
  laser: Laser | null;
  /** 곧게 긋는 형광펜 (v0.33): 댄 곳부터 늘 직선, 뗀 뒤 고르지 않음 */
  autoStraight: boolean;
  rect: DOMRect;
  stroke: Stroke | null;
  working: Stroke[];
  erased: boolean;
  /** pointerdown으로 시작했는지 (버튼 → 접촉 순서는 pointermove로 시작한다) */
  viaDown: boolean;
  /** 지우개가 마지막으로 지나간 자리 (페이지 px). 빠르게 쓸어도 사이를 빠뜨리지 않게 이어서 지운다 */
  lastErase: { x: number; y: number } | null;
  /** 픽셀 지우개를 불러오는 동안 지나간 자리 (v1.2) */
  eraseWait: { x: number; y: number }[];
  /** 도형 보정: 멈춘 자리(화면 px)와 타이머 */
  holdAt: { x: number; y: number };
  /** 멈춘 자리에서 지나간 길이 재기 (v0.79, 작은 획만) */
  holdStill: ((x: number, y: number) => boolean) | null;
  holdTimer: number;
  /** 직선이 된 뒤의 시작점 (페이지 px). 떼기 전까지 끝점이 펜을 따라온다 */
  straight: { start: [number, number] } | null;
  /** 직선이 된 자리(화면 px): 펜이 여기서 lockR 안에 있는 동안은 끝점을 붙잡아 둔다 (뗄 때 미끄러져도 그대로, v0.32) */
  lineLock: { x: number; y: number } | null;
  /** 붙잡아 두는 거리 (화면 px): 보통 HOLD_KEEP, 작은 직선은 SMALL_KEEP (v0.54) */
  lockR: number;
  /** 작은 획이 멈춰서 직선이 됨 (v0.54): 뗀 뒤 고치기 막대를 띄우지 않는다 (글씨 쓰는 중에 막대가 뜨지 않게) */
  smallLine: boolean;
  /** 멈춰서 곡선을 다듬음 (v0.65): 뗄 때 갈고리 자르기·필기 보정·튄 획 잇기를 하지 않는다 */
  smoothed?: boolean;
  /** 멈춰서 다듬기 전 쓴 그대로의 획 (v0.71): 뗄 때 먼저 남겨 실행 취소 한 번이면 쓴 그대로 */
  smoothedFrom?: Stroke;
  /** 지금까지 그은 자리 (화면 px) — 작은 획인지 (v0.54) */
  ext: { x0: number; y0: number; x1: number; y1: number };
  /** 떨림으로 거른 마지막 점 (v0.32): 화면에는 끝으로 그리고, 뗄 때 남긴다 */
  pending: InkPoint | null;
  /** 떨림으로 보는 거리 (화면 px, v0.42 손떨림 보정 세기) */
  jitterTol: number;
  /** 작은 글씨를 쓰는 중에 시작한 획 (v0.79) */
  tiny: boolean;
  /** 필압 곡선 (v0.72, 내 필기에 맞추기): 펜을 댈 때의 기기 필기 프로필 감마 — 펜 필압 p를 p^gamma로 */
  gamma: number;
  /** 시작·끝 다듬기 세기 (v0.73, 내 필기에 맞추기): 펜을 댈 때의 기기 필기 프로필 */
  trim: TrimLevel;
  /** 작은 획 기준 (화면 px, v0.74 내 필기에 맞추기 — 없으면 SHAPE_MIN_PX) */
  small: number;
  /** 마지막으로 남긴 점 뒤로 거른 점 중 가장 멀리 간 것 (화면 px, smoothing.keepPoint) */
  dropped: Dropped | null;
  /** 닫힌 도형·화살표가 된 뒤 (그대로 둔다) */
  shaped: boolean;
  /** 도형 모드로 끌어 그리는 중: 고른 도형과 펜을 댄 곳 (페이지 px) */
  drag: { kind: ShapeTool; start: [number, number]; moved: boolean } | null;
  /** 최근 펜 자리 (화면 px, ms) — 뗄 때 속도 (v0.53 펜이 잠깐 튄 획 잇기) */
  samples: { x: number; y: number; t: number }[];
  /** 바로 앞 펜 획과의 관계 (펜을 댈 때 정함, v0.53) */
  bounce: { kind: "join" | "dropDot"; prev: PenLift } | null;
  /** 펜을 댄 시각 (performance.now, v0.67 두 번 톡) */
  startT: number;
  /** 화면 px / 페이지 px — 펜을 댄 때 화면에 보이는 실제 비율 (v0.71.1). 확대 배율(zoom)은 0.25 단위로 반올림되고 확대가 끝난 뒤 0.25초 늦게 따라와 쓰지 않는다 */
  scale: number;
  /** 두·세 획 화살표 (v0.62, v0.63.1 세 획): 바로 앞 획(들, prevIds)과 합쳐 화살표가 됨. drawn은 합치기 전 쓴 그대로의 이 획 (실행 취소로 돌아갈 모양) */
  pair: { prevIds: string[]; drawn: Stroke } | null;
}

/** 레이저 펜 자국: 페이지 px 점들, 뗀 시각 (그리는 중이면 0) */
interface Laser {
  pts: [number, number][];
  end: number;
  /** 교실 화면에 보낸 점의 수 (v1.6), 끝도 알렸으면 -1 */
  sent?: number;
  n?: number;
}
let laserCount = 0;

/** 이보다 작은 펜 획(가로·세로 중 긴 쪽, 화면 px)은 필기 보정으로 펴지 않는다 — 작은 글씨 (v0.37, 약 4~5mm) */
const SMALL_WRITING_PX = 24;
/**
 * 작은 획 (화면 px, 약 5mm): 멈추면 바뀌되 고치기 막대를 띄우지 않고, 곧은 선은 더 곧아야 하고, 자동 도형(뗄 때)은 그대로.
 * 0.64까지는 이보다 작으면 멈춰도 도형·곡선으로 바꾸지 않았다(v0.37 — 작은 ㅇ이 원이 되던 문제, 멈춤이 0.5초일 때)
 */
const SHAPE_MIN_PX = 28;
/** 멈춰도 그대로 두는 아주 작은 획 (화면 px, 가로·세로 중 긴 쪽·그은 길이, 약 1.5mm — 점·톡, v0.65) */
const TINY_PX = 7;
/** 작은 획의 "거의 곧음": 시작 → 끝 줄에서 가장 먼 점이 이만큼(화면 px) 또는 줄 길이의 14% 안 (v0.55, 0.54는 1.5px·12%; 14%는 holdResult) */
const SMALL_LINE_DEV_PX = 2;
/** 작은 획은 이만큼(화면 px) 안에 머물러야 멈춘 것 (보통 HOLD_SLOP 8px — 작은 획을 천천히 그으면 다 긋기 전에 멈춘 것으로 보였다. v0.55: 3 → 5, 펜을 멈춘 동안의 떨림) */
const HOLD_SLOP_SMALL = 5;
/** 멈춘 자리에서 지나가도 되는 길이 (화면 px, v0.79): 가만히 든 펜의 떨림(지름 1~2px)은 step보다 작아 세지 않는다 */
const HOLD_TRAVEL = { travel: 7.5, step: 2.5 };
/** 작은 직선이 된 뒤 끝을 붙잡아 두는 거리 (화면 px, 보통 HOLD_KEEP) */
const SMALL_KEEP = 5;
/** 레이저 펜: 뗀 뒤 이만큼 그대로 있다가 이만큼 동안 사라진다 */
export const LASER_HOLD_MS = 700;
export const LASER_FADE_MS = 500;

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** 필기 캔버스 한 장의 픽셀 수 상한 (확대 시 메모리 보호) */
const MAX_INK_PIXELS = 8_000_000;
/**
 * 도형 보정: 이만큼 멈추면 도형·직선 (떨림은 HOLD_SLOP px까지 멈춘 것으로, v0.32에서 4 → 8: 삼성노트와 같은 8dp).
 * v0.65: 0.5초 → 1초 — 작은 도형도 바꾸게 되어, 글씨를 쓰다 잠깐 멈춘 것과 확실히 가리려고. v0.65.1: 1초 → 0.75초 (사용자: 1초는 김)
 */
const HOLD_MS = 750;
/** 필기 눌러 듣기 (v0.63): 누른 자리에서 이만큼(화면 px) 안의 획 */
const LISTEN_TAP_PX = 14;
/** 녹음 재생 중 아직 쓰지 않은 필기의 진하기 */
const REPLAY_FADE = 0.16;
/** 두 획 화살표 (v0.62): 바로 앞 획을 뗀 뒤 이 시간(ms) 안에 그은 촉만 */
const PAIR_MS = 8000;
const HOLD_SLOP = 8;
/** 직선이 된 뒤 이만큼(px) 안의 떨림은 끝점을 움직이지 않는다 (멈춤 판정 뒤에는 두 배까지 봐줌) */
const HOLD_KEEP = 16;

// 두 겹 캔버스: 아래는 확정된 획, 위는 지금 그리는 획.
// 획이 진행되는 동안에는 위 캔버스만 다시 그리고, 펜을 떼면 아래 캔버스에 합성한다 (SPEC R1).
// 형광펜(v0.23)은 그 아래 따로 두 겹(확정·진행 중)에 그리고, 그 묶음을 페이지와 곱하기로 섞는다 (inkPaint.ts).
export function InkCanvas(props: Props) {
  const baseRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);
  /** 레이저 펜 층 (v0.33): 맨 위, 누름은 받지 않음 */
  const laserRef = useRef<HTMLCanvasElement>(null);
  const clearLaserDotRef = useRef<() => void>(() => {});
  const hlGroupRef = useRef<HTMLDivElement>(null);
  const hlRef = useRef<HTMLCanvasElement>(null);
  const hlLiveRef = useRef<HTMLCanvasElement>(null);
  /** 확대했을 때 보이는 자리만 실제 배율로 그리는 선명한 층들 (v0.50) */
  const sharpBaseRef = useRef<HTMLCanvasElement>(null);
  const sharpHlRef = useRef<HTMLCanvasElement>(null);
  const sharpLiveRef = useRef<HTMLCanvasElement>(null);
  const sharpHlLiveRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  /** 선명한 창 (페이지 px 자리와 배율), 확대하지 않았으면 null */
  const winRef = useRef<SharpWindow | null>(null);
  /** 지금 획을 긋는 중인지 (긋는 동안에는 창을 옮기지 않는다) */
  const busyRef = useRef<() => boolean>(() => false);
  /** 선명한 창을 다시 잡기 (화면 이동이 멈췄을 때·확대 배율이 바뀌었을 때). force면 지금 창 안이어도 다시. 층을 다 다시 그렸으면 true */
  const updateWindowRef = useRef<(force: boolean) => boolean>(() => false);
  const propsRef = useRef(props);
  propsRef.current = props;
  const renderedRef = useRef<Stroke[]>([]);
  const sizeRef = useRef({ width: 0, height: 0, zoom: 0, scale: 1 });

  /** 그리는 층들 (마운트된 뒤에만 부른다) */
  const layers = (): Layers => ({
    base: baseRef.current!,
    hl: hlRef.current!,
    hlLive: hlLiveRef.current!,
    group: hlGroupRef.current!,
    sharp: { base: sharpBaseRef.current!, hl: sharpHlRef.current!, live: sharpLiveRef.current!, hlLive: sharpHlLiveRef.current! },
    win: winRef,
  });

  useLayoutEffect(() => {
    const ls = layers();
    const live = liveRef.current!;
    const { page, strokes, zoom } = props;
    const size = sizeRef.current;
    const resized = size.width !== page.width || size.height !== page.height || size.zoom !== zoom;
    if (resized) {
      let scale = Math.min(window.devicePixelRatio || 1, 2.5) * zoom;
      const pixels = page.width * page.height * scale * scale;
      if (pixels > MAX_INK_PIXELS) scale *= Math.sqrt(MAX_INK_PIXELS / pixels);
      const w = Math.max(1, Math.round(page.width * scale));
      const h = Math.max(1, Math.round(page.height * scale));
      for (const c of [ls.base, live, ls.hl, ls.hlLive, laserRef.current!]) {
        c.width = w;
        c.height = h;
        c.style.width = `${page.width}px`;
        c.style.height = `${page.height}px`;
        painted.delete(c);
        geos.set(c, { ox: 0, oy: 0, s: w / Math.max(1, page.width) });
      }
      sizeRef.current = { width: page.width, height: page.height, zoom, scale: w / Math.max(1, page.width) };
    }
    const changed = !sameStrokes(strokes, renderedRef.current);
    renderedRef.current = strokes;
    // 확대 배율·페이지 크기가 바뀌면 선명한 창도 다시 (v0.50) — 창을 다시 잡았으면 거기서 층을 다 그렸다 (v0.76.2: 두 번 그리지 않게)
    const drawn = resized && updateWindowRef.current(true);
    if (!drawn && (resized || changed)) redraw(ls, strokes, page);
    showHighlights(ls);
  }, [props.page, props.strokes, props.zoom]);

  useEffect(() => {
    if (props.eraserMode === "pixel") loadPixelErase();
  }, [props.eraserMode]);

  // 선명한 창 (v0.50, SPEC 6장 "확대한 필기"): 페이지 전체 캔버스는 픽셀 수 상한(MAX_INK_PIXELS) 때문에 크게 확대하면 흐려진다.
  // 확대 배율이 그 상한을 넘으면, 보이는 자리(+ 여유)만 실제 배율로 그리는 캔버스를 위에 두고 아래 전체 캔버스는 그 자리를 가린다.
  useEffect(() => {
    const update = (force: boolean): boolean => {
      const root = rootRef.current;
      if (!root) return false;
      const ls = layers();
      const { page, zoom } = propsRef.current;
      const want = Math.min(window.devicePixelRatio || 1, 2.5) * (zoom || 1);
      const far = sizeRef.current.scale;
      const next = want > far * SHARP_MIN_GAIN ? sharpWindow(root, page, want, MAX_SHARP_PIXELS) : null;
      const cur = winRef.current;
      if (!next) {
        if (!cur) return false;
        winRef.current = null;
        applyWindow(ls, null);
        // 아래 전체 층에 비워 둔 창 자리도 다시 채운다 (v0.76.2)
        redraw(ls, renderedRef.current, page);
        return true;
      }
      // 긋는 중에는 옮기지 않는다. 보이는 자리가 아직 지금 창 안이고 배율이 같으면 그대로
      if (busyRef.current()) return false;
      if (!force && cur && Math.abs(cur.s - next.s) < 1e-6 && contains(cur, next.visible)) return false;
      winRef.current = next;
      applyWindow(ls, next);
      // 창 자리를 비운 아래 전체 층과 선명한 창을 함께 (v0.76.2)
      redraw(ls, renderedRef.current, page);
      return true;
    };
    updateWindowRef.current = update;
    update(true);
    return onViewSettled(() => void update(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 레이저 펜이 아닌 도구로 바꾸면 띄워 둔 레이저 점을 지운다 (v0.33)
  useEffect(() => {
    if (props.tool !== "laser") clearLaserDotRef.current();
  }, [props.tool]);

  // 조작 모드로 바뀌면 남아 있던 지우개 표시 등을 지운다
  useEffect(() => {
    if (props.active) return;
    const live = liveRef.current!;
    live.getContext("2d")!.clearRect(0, 0, live.width, live.height);
    const ls = layers();
    ls.sharp.live.getContext("2d")!.clearRect(0, 0, ls.sharp.live.width, ls.sharp.live.height);
    for (const c of [ls.hlLive, ls.sharp.hlLive]) {
      if (!painted.has(c)) continue;
      c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
      painted.delete(c);
      showHighlights(ls);
    }
  }, [props.active]);

  useEffect(() => {
    const live = liveRef.current!;
    const ls = layers();
    const liveCtx = live.getContext("2d", { desynchronized: propsRef.current.lowLatency })!;
    const sharpLiveCtx = ls.sharp.live.getContext("2d", { desynchronized: propsRef.current.lowLatency })!;
    const ctxOf = (c: HTMLCanvasElement) => (c === live ? liveCtx : c === ls.sharp.live ? sharpLiveCtx : c.getContext("2d")!);
    /** 지금 긋는 것을 그릴 캔버스: 선명한 창이 있으면 그 층 (v0.50) */
    const liveTarget = (hl: boolean) => (winRef.current ? (hl ? ls.sharp.hlLive : ls.sharp.live) : hl ? ls.hlLive : live);
    busyRef.current = () => gesture !== null;
    let gesture: Gesture | null = null;
    /** 바로 앞에 뗀 펜 획 (v0.53 펜이 잠깐 튄 획 잇기) */
    let lastLift: PenLift | null = null;
    /** 바로 앞의 펜 톡 (v0.67 두 번 톡): 그 점 획 id(남기지 않았으면 ""), 화면 자리, 뗀 시각 */
    let lastTap: { id: string; x: number; y: number; t: number; writing: boolean } | null = null;
    /** 그은 획(톡 아닌 것)을 마지막으로 뗀 때 (v0.70.1: 그 직후의 톡은 쓰는 중 — 낱말 끝 콜론 등) */
    let lastInkEnd: number | null = null;
    /** 최근에 쓴 펜 획의 화면 크기(긴 쪽, px)와 뗀 때 (v0.71.1 두 번 톡: 지금 쓰는 글씨 크기로 같은 자리를 정한다) */
    let inkSizes: { px: number; at: number }[] = [];
    /** 최근 글씨 획들의 화면 크기 (오래된 것은 버린다) */
    const recentInk = (): number[] => {
      const now = performance.now();
      inkSizes = inkSizes.filter((k) => now - k.at <= INK_SIZE_MS);
      return inkSizes.map((k) => k.px);
    };
    /** 바로 앞에 남긴 획과 그 시각 (v0.62 두 획 화살표) */
    let recentDone: { id: string; at: number }[] = [];
    let liveBox: Box | null = null;
    /** 진행 중인 획이 그려진 캔버스 (형광펜이면 hlLive, null이면 live) */
    let liveOn: HTMLCanvasElement | null = null;
    let hover: { x: number; y: number } | null = null;
    /** 길게 누르기로 메뉴가 열린 포인터: 뗄 때까지 획을 시작하지 않는다 */
    let ignored: number | null = null;

    // ── 레이저 펜 (v0.33): 맨 위 층에 그리고, 뗀 뒤 잠깐 있다가 사라진다. 저장하지 않는다 ──
    const lasers: Laser[] = [];
    /** 펜을 띄운 채 가리키는 자리 (레이저 포인터 점) */
    let laserDot: { x: number; y: number } | null = null;
    let laserRaf = 0;
    const buttonAction = () => propsRef.current.penButton ?? "eraser";
    let dotSent = false;
    const tapLasers = () => {
      const to = liveOut();
      if (!to) return;
      const p = page();
      const at = ([x, y]: [number, number]): [number, number] => [x / p.width, y / p.height];
      const dot = laserDot ? at([laserDot.x, laserDot.y]) : null;
      for (const l of lasers) {
        if (l.sent === -1) continue;
        const from = l.sent ?? 0;
        l.n ??= ++laserCount;
        if (l.pts.length > from || l.end) to.laser(l.n, l.pts.slice(from).map(at), !!l.end, null);
        l.sent = l.end ? -1 : l.pts.length;
      }
      if (dot || dotSent) to.laser(0, [], false, dot);
      dotSent = !!dot;
    };
    const paintLasers = () => {
      laserRaf = 0;
      const c = laserRef.current;
      if (!c) return;
      const ctx = c.getContext("2d")!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, c.width, c.height);
      const z = viewScale();
      const now = performance.now();
      tapLasers();
      setT(ctx, c);
      for (let i = lasers.length - 1; i >= 0; i--) {
        const l = lasers[i];
        let alpha = 1;
        if (l.end) {
          const t = now - l.end - LASER_HOLD_MS;
          if (t >= LASER_FADE_MS) {
            lasers.splice(i, 1);
            continue;
          }
          if (t > 0) alpha = 1 - t / LASER_FADE_MS;
        }
        paintLaser(ctx, l.pts, z, alpha);
      }
      if (laserDot) paintLaser(ctx, [[laserDot.x, laserDot.y]], z, 1);
      // 사라지는 중인 자국이 있으면 다음 화면에서 또
      if (lasers.length) laserRaf = requestAnimationFrame(paintLasers);
    };
    const kickLaser = () => {
      if (!laserRaf) laserRaf = requestAnimationFrame(paintLasers);
    };
    const endLaser = (g: Gesture) => {
      if (g.laser && !g.laser.end) g.laser.end = performance.now();
      kickLaser();
    };
    // 다른 도구로 바꾸면 레이저 점을 지운다 (아래 도구 effect가 부른다)
    clearLaserDotRef.current = () => {
      if (!laserDot) return;
      laserDot = null;
      kickLaser();
    };

    const page = () => propsRef.current.page;
    /** 화면 px / 페이지 px: 지금 화면에 보이는 실제 비율 (v0.71.1, 확대·팝업 그림 확대 모두 rect에 들어 있다). rect가 없으면 확대 배율 */
    const scaleOf = (rect: DOMRect) => (rect.width > 0 && page().width > 0 ? rect.width / page().width : propsRef.current.zoom || 1);
    /** 그리는 데 쓰는 비율: 긋는 중이면 그 획의 비율, 아니면 확대 배율 */
    const viewScale = () => gesture?.scale ?? (propsRef.current.zoom || 1);
    /**
     * 화면 크기의 페이지 (v0.71.1): 페이지 px × 화면 비율. 도형·곡선 알아보기, 두 획 화살표, 필기 보정은 이 크기로 판단한다 —
     * 그 안의 px 기준(도형 최소 크기·곡선 최소 길이·꺾임·벗어남 등)이 확대와 상관없이 화면에 그린 크기 그대로.
     * 0.71까지는 페이지 px로 판단해 4배 확대하면 화면 20px 원이 페이지 5px라 원이 되지 않았다. 결과(도형)는 페이지 비율이라 그대로 쓴다
     */
    const screenPage = (k: number) => ({ width: page().width * k, height: page().height * k });

    /** 화면 좌표 → 페이지 CSS 픽셀 좌표 (확대·이동된 상태도 rect로 보정) */
    const toPagePx = (e: PointerEvent, rect: DOMRect) => {
      const p = page();
      return {
        x: ((e.clientX - rect.left) / rect.width) * p.width,
        y: ((e.clientY - rect.top) / rect.height) * p.height,
      };
    };

    const toPoint = (e: PointerEvent, rect: DOMRect, prev?: InkPoint, gamma = 1): InkPoint => {
      const x = (e.clientX - rect.left) / rect.width;
      const y = (e.clientY - rect.top) / rect.height;
      let pressure = 0.5;
      if (e.pointerType === "pen") {
        // 일부 기기는 접촉 순간 필압 0을 보낸다 → 직전 값을 유지
        // v0.72: 펜이 보낸 필압은 필압 곡선(내 필기에 맞추기)을 지나 점에 남긴다 — 직전 값은 이미 지난 것
        pressure = e.pressure > 0 ? curvePressure(e.pressure, gamma) : (prev?.[2] ?? curvePressure(0.2, gamma));
      }
      return [round(x), round(y), round(pressure)];
    };

    /** 캔버스의 한 자리(페이지 px 상자, 없으면 전부)를 지운다 */
    const clearRegion = (target: HTMLCanvasElement, box: Box | null, redrawing = false) => {
      const ctx = ctxOf(target);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const g = geos.get(target);
      if (box && g) {
        const x = Math.floor((box.x0 - g.ox) * g.s) - 2;
        const y = Math.floor((box.y0 - g.oy) * g.s) - 2;
        ctx.clearRect(x, y, Math.ceil((box.x1 - box.x0) * g.s) + 4, Math.ceil((box.y1 - box.y0) * g.s) + 4);
      } else {
        ctx.clearRect(0, 0, target.width, target.height);
      }
      if (target === ls.hlLive || target === ls.sharp.hlLive) {
        painted.delete(target);
        if (!redrawing) showHighlights(ls);
      }
    };

    /** 지난번에 그린 영역만 지운다 (큰 캔버스를 통째로 지우는 비용 절약). redrawing: 곧 다시 그리므로 형광펜 층을 끄지 않는다 */
    const clearLive = (redrawing = false) => {
      clearStale();
      clearRegion(liveOn ?? live, liveBox, redrawing);
      liveBox = null;
      liveOn = null;
    };

    // 뗀 획의 진행 층 자국 (v0.50): 저지연(desynchronized) 캔버스는 지운 것이 곧바로 화면에 나가는데, 확정 층에 그린 획은
    // 다음 화면에야 나간다. 그래서 펜을 떼자마자 지우면 한 화면 동안 방금 쓴 획이 사라졌다 나타나 깜빡였다.
    // 확정 층에 그린 뒤 두 화면을 기다렸다 지운다 (그동안은 두 층에 같은 획이 겹쳐 보일 뿐)
    let stale: { canvas: HTMLCanvasElement; box: Box | null } | null = null;
    let staleRaf = 0;
    const clearStale = () => {
      cancelAnimationFrame(staleRaf);
      staleRaf = 0;
      if (!stale) return;
      const { canvas, box } = stale;
      stale = null;
      clearRegion(canvas, box);
    };
    const deferLiveClear = () => {
      clearStale();
      if (!liveOn && !liveBox) return;
      stale = { canvas: liveOn ?? live, box: liveBox };
      liveOn = null;
      liveBox = null;
      staleRaf = requestAnimationFrame(() => {
        staleRaf = requestAnimationFrame(clearStale);
      });
    };

    const drawEraserCursor = (x: number, y: number) => {
      clearLive();
      const r = unitsToPx(propsRef.current.eraserSize, page());
      const target = liveTarget(false);
      const c = ctxOf(target);
      setT(c, target);
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.lineWidth = 1.5 / viewScale();
      c.strokeStyle = "rgba(60,60,60,0.9)";
      c.fillStyle = "rgba(255,255,255,0.35)";
      c.fill();
      c.stroke();
      liveOn = target;
      liveBox = { x0: x - r - 2, y0: y - r - 2, x1: x + r + 2, y1: y + r + 2 };
    };

    /** 올가미 (v0.43): 지나간 자리를 점선으로, 처음 점까지 닫힌 모양으로 옅게 칠한다 */
    /** neat: 가위가 멈춰서 반듯해진 고리 — 실선으로 (v0.81) */
    const drawLasso = (pts: [number, number][], neat = false) => {
      clearLive();
      const z = viewScale();
      const target = liveTarget(false);
      const liveCtx = ctxOf(target);
      setT(liveCtx, target);
      liveOn = target;
      liveCtx.beginPath();
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      pts.forEach(([x, y], i) => {
        if (i) liveCtx.lineTo(x, y);
        else liveCtx.moveTo(x, y);
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      });
      liveCtx.closePath();
      // 올가미 자국: 테마 포인트 색 (v0.49)
      liveCtx.fillStyle = `rgba(${cssToken("--accent-rgb") || "241, 131, 73"}, ${neat ? 0.16 : 0.08})`;
      liveCtx.fill();
      liveCtx.setLineDash(neat ? [] : [6 / z, 4 / z]);
      liveCtx.lineWidth = (neat ? 2 : 1.6) / z;
      // 뾰족한 꺾임이 지우는 자리(아래 m) 밖으로 삐져나와 얼룩이 남지 않게 (v1.9)
      liveCtx.lineJoin = "round";
      // 종이 위 선이라 어둡게(v0.76)에서도 밝은 종이에 맞춘 짙은 포인트 색
      liveCtx.strokeStyle = cssToken("--paper-accent-text") || "#9c3d15";
      liveCtx.stroke();
      liveCtx.setLineDash([]);
      const m = 4 / z;
      liveBox = { x0: x0 - m, y0: y0 - m, x1: x1 + m, y1: y1 + m };
    };

    /** 저지연 층에 한 번에 바꿔 그릴 때 쓰는 작은 그림판 (v0.61) */
    const scratch = document.createElement("canvas");
    // 교실 화면으로도 (v1.6): 레이어가 있는 페이지 필기층만 (크게 본 그림 위 판서는 좌표가 달라 뗀 뒤에)
    const liveOut = () => (propsRef.current.layer !== undefined ? liveTap.now : null);
    const renderLive = (stroke: Stroke, extra: InkPoint[]) => {
      const t0 = performance.now();
      const p = page();
      liveOut()?.stroke(stroke, extra);
      // 형광펜은 형광펜 층(펜 필기 아래, 곱하기)에서 그려 지금 획도 놓였을 때와 같게 보인다. 확대 중이면 선명한 창에 (v0.50)
      const hl = isHighlighter(stroke);
      const target = liveTarget(hl);
      const margin = unitsToPx(stroke.width, p) + 2;
      const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (const pts of [stroke.points, extra]) {
        for (const [x, y] of pts) {
          const px = x * p.width;
          const py = y * p.height;
          if (px < box.x0) box.x0 = px;
          if (py < box.y0) box.y0 = py;
          if (px > box.x1) box.x1 = px;
          if (py > box.y1) box.y1 = py;
        }
      }
      const nextBox = { x0: box.x0 - margin, y0: box.y0 - margin, x1: box.x1 + margin, y1: box.y1 + margin };
      const desync = target === live || target === ls.sharp.live;
      const g = geos.get(target);
      if (desync && g && (!liveOn || liveOn === target)) {
        // 깜빡임 없이 (v0.61): 저지연(desynchronized) 층은 지운 순간이 곧바로 화면에 나갈 수 있어, "지우고 다시 그리기"는
        // 그 사이에 방금 쓴 잉크가 사라져 보였다. 작은 그림판에 다 그린 뒤 그 자리를 한 번에 바꿔 넣는다(copy)
        const u = liveBox ? { x0: Math.min(liveBox.x0, nextBox.x0), y0: Math.min(liveBox.y0, nextBox.y0), x1: Math.max(liveBox.x1, nextBox.x1), y1: Math.max(liveBox.y1, nextBox.y1) } : nextBox;
        clearStale();
        const rx = Math.max(0, Math.floor((u.x0 - g.ox) * g.s) - 2);
        const ry = Math.max(0, Math.floor((u.y0 - g.oy) * g.s) - 2);
        const rw = Math.min(target.width - rx, Math.ceil((u.x1 - u.x0) * g.s) + 4);
        const rh = Math.min(target.height - ry, Math.ceil((u.y1 - u.y0) * g.s) + 4);
        if (rw > 0 && rh > 0) {
          if (scratch.width < rw || scratch.height < rh) {
            scratch.width = Math.max(scratch.width, rw);
            scratch.height = Math.max(scratch.height, rh);
          }
          const sc = scratch.getContext("2d")!;
          sc.setTransform(1, 0, 0, 1, 0, 0);
          sc.clearRect(0, 0, rw, rh);
          sc.setTransform(g.s, 0, 0, g.s, -g.ox * g.s - rx, -g.oy * g.s - ry);
          fillStroke(sc, stroke, p, LIVE_LAST, extra);
          const ctx = ctxOf(target);
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.beginPath();
          ctx.rect(rx, ry, rw, rh);
          ctx.clip();
          ctx.globalCompositeOperation = "copy";
          ctx.drawImage(scratch, 0, 0, rw, rh, rx, ry, rw, rh);
          ctx.restore();
        }
      } else {
        clearLive(true);
        const ctx = ctxOf(target);
        setT(ctx, target);
        fillStroke(ctx, stroke, p, LIVE_LAST, extra);
        if (hl) painted.add(target);
        showHighlights(ls);
      }
      liveOn = target;
      liveBox = nextBox;
      recordRender(performance.now() - t0);
    };

    const eraseAt = (events: PointerEvent[], g: Gesture) => {
      const p = page();
      const r = unitsToPx(propsRef.current.eraserSize, p);
      let changed = false;
      const target = propsRef.current.eraserTarget ?? "all";
      const only = propsRef.current.eraserLayer;
      const takes = (st: Stroke) => eraserTakes(target, st) && (only === undefined || layerOf(st) === only);
      const mode = propsRef.current.eraserMode;
      const area = mode === "area";
      // 픽셀 단위 (v1.2): 지난 자리에서 여기까지 쓸고 간 모양을 획의 외곽선에서 뺀다.
      // 이미 깎인 획은 "문지른 부분만"으로도 이렇게 (가운데 선이 없다)
      if (mode === "pixel" || (area && g.working.some((st) => st.rings))) {
        const at = events.map((ev) => toPagePx(ev, g.rect));
        if (!pixel) {
          loadPixelErase();
          // 불러오는 짧은 동안 지나간 자리는 모아 두었다가 함께
          g.eraseWait.push(...at);
        } else {
          const path = [...(g.lastErase ? [g.lastErase] : []), ...g.eraseWait, ...at];
          g.eraseWait = [];
          const next = pixel.pixelErase(g.working, path, r, p, (st) => (mode === "pixel" || !!st.rings) && takes(st), newId);
          if (next) {
            g.working = next;
            changed = true;
          }
          if (mode === "pixel") g.lastErase = at[at.length - 1];
        }
      }
      const hitAt = (x: number, y: number) => {
        if (area) {
          // 부분 지우개 (v0.40): 닿은 획에서 지우개 원 안의 부분만 잘라 내고 남은 조각은 둔다
          let cut = false;
          const next: Stroke[] = [];
          for (const st of g.working) {
            const pieces = takes(st) ? eraseStrokeArea(st, x, y, r, p, newId) : null;
            if (pieces) {
              next.push(...pieces);
              cut = true;
            } else next.push(st);
          }
          if (cut) {
            g.working = next;
            changed = true;
          }
          return;
        }
        const next = g.working.filter((st) => !(takes(st) && strokeHitsCircle(st, x, y, r, p)));
        if (next.length !== g.working.length) {
          g.working = next;
          changed = true;
        }
      };
      for (const ev of mode === "pixel" ? [] : events) {
        const { x, y } = toPagePx(ev, g.rect);
        // 지난 자리에서 여기까지 지우개 반지름 간격으로 (이벤트 사이가 멀어도 가는 획을 빠뜨리지 않게)
        const from = g.lastErase;
        if (from) {
          const steps = Math.min(200, Math.floor(Math.hypot(x - from.x, y - from.y) / Math.max(1, r * 0.8)));
          for (let i = 1; i <= steps; i++) hitAt(from.x + ((x - from.x) * i) / (steps + 1), from.y + ((y - from.y) * i) / (steps + 1));
        }
        hitAt(x, y);
        g.lastErase = { x, y };
      }
      if (changed) {
        g.erased = true;
        renderedRef.current = g.working;
        redraw(ls, g.working, p);
      }
    };

    /** 이 이벤트가 화면에 닿은 상태(펜 끝 접촉, 손가락, 마우스 버튼)인지 */
    const isContact = (e: PointerEvent) => {
      const kind = pointerKind(e);
      if (kind === "pen") return !!(e.buttons & 1) || e.pressure > 0;
      if (kind === "mouse") return !!(e.buttons & 3);
      return true;
    };

    const begin = (e: PointerEvent) => {
      const props0 = propsRef.current;
      const { tool } = props0;
      e.preventDefault();
      try {
        live.setPointerCapture(e.pointerId);
      } catch {
        // 이미 끝난 포인터면 캡처할 수 없다
      }
      const rect = live.getBoundingClientRect();
      // 필기 눌러 듣기 (v0.63): 녹음 중에 쓴 필기를 누르면 그 자리부터 재생 — 그리지 않는다
      if (replayState().listen) {
        const { x, y } = toPagePx(e, rect);
        const tol = LISTEN_TAP_PX / scaleOf(rect);
        const list = renderedRef.current;
        let hit: number | null = null;
        for (let i = list.length - 1; i >= 0 && hit === null; i--) {
          const s = list[i];
          if (typeof s.t === "number" && strokeHitsCircle(s, x, y, tol, page())) hit = s.t;
        }
        ignored = e.pointerId;
        replayTap(hit);
        return;
      }
      // 사이드 버튼을 누르고 있으면 도구와 상관없이 버튼 동작(기본 지우개, v0.33부터 레이저 펜·형광펜도)
      // (안드로이드 앱: 펜이 닿는 순간 버튼이 눌려 있었는지 앱에 물어 획 전체를 정한다. 중간에 버튼을 떼도 그대로)
      const button = penStrokeErasing(e) ? (props0.penButton ?? "eraser") : null;
      const mode =
        tool === "eraser" || button === "eraser"
          ? "erase"
          : tool === "laser" || button === "laser"
            ? "laser"
            : tool === "lasso" || tool === "scissors" || button === "lasso"
              ? "lasso"
              : "draw";
      // 그릴 펜: 버튼 형광펜이면 그 형광펜, 아니면 지금 펜 바 펜
      const hlButton = button === "highlighter" ? props0.buttonHighlighter : undefined;
      const style = hlButton
        ? { tool: "highlighter" as const, color: hlButton.color, width: hlButton.width, straight: !!hlButton.straight, fixed: false, nib: undefined, opacity: undefined }
        : {
            tool: tool === "highlighter" ? ("highlighter" as const) : ("pen" as const),
            color: props0.color,
            width: props0.width,
            straight: tool === "highlighter" && !!props0.straightLine,
            fixed: tool === "pen" && !!props0.fixedWidth,
            nib: tool === "pen" ? props0.nib : undefined,
            opacity: tool === "pen" && typeof props0.opacity === "number" && props0.opacity < 1 ? props0.opacity : undefined,
          };
      // 작은 글씨를 쓰는 중 (v0.79): 떨림 거르기·시작과 끝 자르기·튄 획 잇기를 약하게
      const tiny = tool === "pen" && writingSmall(recentInk(), handSmall());
      gesture = {
        pointerId: e.pointerId,
        pointerType: pointerKind(e),
        mode,
        laser: null,
        lasso: null,
        autoStraight: false,
        rect,
        stroke: null,
        working: renderedRef.current.slice(),
        erased: false,
        viaDown: e.type === "pointerdown",
        holdAt: { x: e.clientX, y: e.clientY },
        holdStill: null,
        lockR: HOLD_KEEP,
        smallLine: false,
        ext: { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY },
        holdTimer: 0,
        straight: null,
        lineLock: null,
        pending: null,
        dropped: null,
        shaped: false,
        drag: null,
        lastErase: null,
        eraseWait: [],
        jitterTol: tiny ? smallTol(stabilizeOf(props0.stabilize).tol) : stabilizeOf(props0.stabilize).tol,
        tiny,
        gamma: pressureGamma(),
        trim: handTrim(),
        small: handSmall(),
        samples: [{ x: e.clientX, y: e.clientY, t: e.timeStamp }],
        bounce: null,
        pair: null,
        startT: performance.now(),
        scale: scaleOf(rect),
      };
      // 필기구 소리 (v1.10): 켜 둔 때만. 레이저·올가미·가위는 소리 없음
      if (mode === "draw" || mode === "erase") penSoundDown(kindOf(mode === "erase" ? "eraser" : style.tool, style.nib), e.clientX, e.clientY, e.timeStamp);
      if (mode === "erase") {
        eraseAt([e], gesture);
        const { x, y } = toPagePx(e, rect);
        drawEraserCursor(x, y);
        return;
      }
      // 펜을 대면 띄워 두었을 때의 레이저 점은 지운다 (닿은 자국만)
      laserDot = null;
      if (mode === "laser") {
        clearLive();
        const { x, y } = toPagePx(e, rect);
        gesture.laser = { pts: [[x, y]], end: 0 };
        lasers.push(gesture.laser);
        kickLaser();
        return;
      }
      if (mode === "lasso") {
        const { x, y } = toPagePx(e, rect);
        gesture.lasso = [[x, y]];
        gesture.scissors = tool === "scissors" && button !== "lasso";
        drawLasso(gesture.lasso);
        if (gesture.scissors) armCut(gesture);
        return;
      }
      gesture.stroke = {
        id: newId(),
        tool: style.tool,
        color: style.color,
        width: style.width,
        points: [toPoint(e, rect, undefined, gesture.gamma)],
        simulatePressure: e.pointerType !== "pen",
        // v0.32: 떨림을 거른 점 → 그릴 때 끝 다듬기
        smooth: SMOOTH_V2,
        // v0.42: 손떨림 보정 세기 (보통이면 붙이지 않음)
        ...(stabilizeOf(props0.stabilize).radius !== 2 ? { smoothR: stabilizeOf(props0.stabilize).radius } : {}),
        // v0.64: 획 길이로 다듬는 폭 — 세기의 화면 px 폭을 지금 화면에 보이는 페이지 너비로 (확대해서 쓰면 그만큼 좁게)
        smoothSigma: strokeSigmaUnits(props0.stabilize, rect.width),
        // v0.33: 필압을 쓰지 않는 펜
        ...(style.fixed ? { fixedWidth: true as const } : {}),
        // v0.41: 펜 종류·불투명도
        ...(style.nib ? { nib: style.nib } : {}),
        ...(style.opacity !== undefined ? { opacity: style.opacity } : {}),
        // v0.63: 녹음하는 동안 쓴 획은 펜을 댄 시각 (필기 눌러 듣기·재생할 때 흐리게)
        ...(recordingNow() ? { t: Date.now() } : {}),
        // v1.6: 지금 레이어 (기본 판서면 붙이지 않음)
        ...(props0.layer && props0.layer !== 1 ? { layer: props0.layer } : {}),
      };
      // 바로 앞 펜 획과 이어 쓴 것인지 (v0.53): 펜이 아주 잠깐 떨어졌다 다시 닿은 것이면 뗄 때 하나로 잇는다
      const prevLift = lastLift;
      const lastStroke = renderedRef.current[renderedRef.current.length - 1];
      if (prevLift && gesture.pointerType === "pen" && !style.straight && lastStroke?.id === prevLift.id && !lastStroke.rings) {
        const widthScreen = unitsToPx(style.width, page()) * gesture.scale;
        const kind = bounceRelation(prevLift, performance.now(), [e.clientX, e.clientY], penStyleKey(gesture.stroke), widthScreen, BOUNCE_WINDOWS[handBounce()], gesture.tiny);
        if (kind) gesture.bounce = { kind, prev: prevLift };
      }
      lastLift = null;
      const shapeTool = props0.shapeTool;
      if (shapeTool) {
        // 도형 모드: 펜을 댄 곳에서부터 끌어 그린다 (움직이기 전에는 그리지 않음)
        const { x, y } = toPagePx(e, rect);
        gesture.drag = { kind: shapeTool, start: [x, y], moved: false };
        return;
      }
      if (style.straight) {
        // 곧게 긋는 형광펜 (v0.33): 댄 곳에서 지금 자리까지 늘 직선 (움직이면 아래 직선 따라오기)
        const { x, y } = toPagePx(e, rect);
        gesture.straight = { start: [x, y] };
        gesture.autoStraight = true;
      }
      renderLive(gesture.stroke, []);
      armHold(gesture);
    };

    // ── 도형 보정: 긋다가 멈추면 알아본 도형(원·사각형·삼각형·별·화살표 등), 모르면 시작점부터 지금 자리까지 직선 ──
    const armHold = (g: Gesture) => {
      clearTimeout(g.holdTimer);
      if (!propsRef.current.straighten || g.straight || g.shaped || g.drag) return;
      g.holdTimer = window.setTimeout(() => snapShape(g), HOLD_MS);
    };

    // ── 가위 (v0.81): 두르다 멈추면 펜의 도형 보정과 같은 판정으로 반듯한 고리 (떼면 그대로 자르고, 더 그으면 도로 그은 그대로) ──
    const armCut = (g: Gesture) => {
      clearTimeout(g.holdTimer);
      g.holdTimer = window.setTimeout(() => {
        if (gesture !== g || !g.lasso || g.cutShape) return;
        const z = g.scale;
        const tidy = tidyCut(g.lasso.map(([x, y]): [number, number] => [x * z, y * z]), screenPage(z));
        if (!tidy) return;
        g.cutShape = tidy.ring.map(([x, y]): [number, number] => [x / z, y / z]);
        navigator.vibrate?.(10);
        drawLasso(g.cutShape, true);
      }, HOLD_MS);
    };

    const snapShape = (g: Gesture) => {
      const stroke = g.stroke;
      if (gesture !== g || !stroke || g.straight || g.shaped) return;
      const p = page();
      const zoom = g.scale;
      const all = stroke.points.map(([x, y]): [number, number] => [x * p.width, y * p.height]);
      const xs = all.map((q) => q[0]);
      const ys = all.map((q) => q[1]);
      const longSide = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * zoom;
      const small = longSide < g.small;
      // 멈춘 자리에서 떨린 점은 빼고 모양을 본다 (v0.55): 짧은 줄은 그 떨림(1~2px)만으로 "곧지 않음"이 되었다
      const slopPage = (small ? HOLD_SLOP_SMALL : HOLD_SLOP) / zoom;
      const last = all[all.length - 1];
      let cut = all.length;
      while (cut > 2 && Math.hypot(all[cut - 2][0] - last[0], all[cut - 2][1] - last[1]) <= slopPage) cut--;
      const px = cut < all.length ? [...all.slice(0, cut - 1), last] : all;
      // 두 획 화살표 (v0.62): 바로 앞 획(줄기·화살표)에 촉을 그었으면 둘을 합친 화살표. 촉은 작아도 된다
      const paired = pairWithPrev(g, px.map(([x, y]): [number, number] => [x * zoom, y * zoom]));
      if (paired) {
        g.shaped = true;
        g.pair = { prevIds: paired.prevIds, drawn: { ...stroke, points: stroke.points.slice() } };
        g.stroke = makeShapeStroke(stroke.id, paired.spec, stroke, p);
        // 앞 획은 바로 감춘다 (뗄 때 화살표로 바꿔 저장)
        redraw(ls, renderedRef.current.filter((x) => !paired.prevIds.includes(x.id)), p);
        navigator.vibrate?.(10);
        renderLive(g.stroke, []);
        return;
      }
      // 길이는 화면 px로 (v0.55: 0.54까지 큰 획은 페이지 px로 재어 확대하면 화면에서 꽤 긴 줄도 짧다고 걸렀다 — 2배 확대 35px 줄 0/6)
      const lenScr = pathLengthPx(stroke.points, p) * zoom;
      const widthScr = unitsToPx(stroke.width, p) * zoom;
      // 아주 작은 획(점·톡)만 그대로 (v0.65: 멈춰야 바뀌고 0.75초 넘게 멈춰 쓰는 글씨는 거의 없으니, 작은 도형·화살표·곡선도 모두 — 0.64까지
      // 화면 28px보다 작은 획은 직선만, 24px보다 짧은 획은 아무것도 되지 않아 필기하듯 작게 그린 도형이 바뀌지 않았다)
      if (longSide < TINY_PX || lenScr < Math.max(TINY_PX, widthScr * 2)) return;
      // 도형 → 곡선 하나 → (뚜렷한 물결) 다듬은 곡선 → 곧은 선 → 다듬은 곡선 → 그대로 (holdResult, v0.65) — 화면 크기로 판단 (v0.71.1)
      const sp = screenPage(zoom);
      const scr = px.map(([x, y]): [number, number] => [x * zoom, y * zoom]);
      const result = holdResult(scr, sp, unitsToPx(stroke.width, sp), small, SMALL_LINE_DEV_PX);
      // 작은 것은 바뀐 뒤 고치기 막대를 띄우지 않는다 (v0.54 작은 직선과 같게 — 눌러서 고칠 수 있음)
      if (small) g.smallLine = true;
      if (result?.type === "line" && small) g.lockR = SMALL_KEEP;
      if (result?.type === "smooth") {
        // 곡선 다듬기 (v0.65): 꺾인 글씨·낙서는 그대로
        const curve = result.pts;
        g.shaped = true;
        g.smoothed = true;
        g.smoothedFrom = { ...stroke, points: stroke.points.slice() };
        const pressures = stroke.points.map((q) => q[2]).sort((a, b) => a - b);
        const mid = pressures[Math.floor(pressures.length / 2)] ?? 0.5;
        // 펜은 고른 굵기(멈춰서 된 직선·곡선처럼). 도형이 아니라 손글씨 획
        g.stroke = {
          ...stroke,
          points: curve.map(([x, y]): InkPoint => [Math.round((x / sp.width) * 1e5) / 1e5, Math.round((y / sp.height) * 1e5) / 1e5, mid]),
          ...(stroke.tool === "pen" ? { fixedWidth: true as const } : {}),
        };
        navigator.vibrate?.(10);
        renderLive(g.stroke, []);
        return;
      }
      if (!result) return;
      if (result.type === "line") {
        g.straight = { start: px[0] };
        g.lineLock = { x: g.holdAt.x, y: g.holdAt.y };
        g.stroke = lineStroke(g, last);
      } else {
        g.shaped = true;
        g.stroke = makeShapeStroke(stroke.id, result.spec, stroke, p);
      }
      navigator.vibrate?.(10);
      renderLive(g.stroke, []);
    };

    /**
     * 두·세 획 화살표 (v0.62, v0.63.1 세 획): 바로 앞에 남긴 획(PAIR_MS 안, 같은 도구·색·굵기, 손글씨·선·화살표)과 지금 획(px, 페이지 px)을
     * 이어 화살표면 그 도형과 앞 획 id들 — 앞 한 획(줄기 + 촉), 안 되면 앞 두 획(줄기 + 날개 + 날개). 튄 획 잇기(bounce)가 걸린 획은 보지 않는다.
     * scr: 지금 획의 화면 px 점 (v0.71.1 화면 크기로 판단 — screenPage)
     */
    const pairWithPrev = (g: Gesture, scr: [number, number][]) => {
      const stroke = g.stroke;
      const list = renderedRef.current;
      if (!stroke || g.bounce) return null;
      const now = performance.now();
      const fits = (s: Stroke | undefined, rec: { id: string; at: number } | undefined): s is Stroke =>
        !!s && !s.rings && !!rec && rec.id === s.id && now - rec.at <= PAIR_MS && s.tool === stroke.tool && s.color === stroke.color && s.width === stroke.width;
      const p1 = list[list.length - 1];
      const p2 = list[list.length - 2];
      // 왜 화살표로 잇지 않았는지 입력 디버그 기록에 (v0.64.2 — 기기에서 안 될 때 알 수 있게)
      const last = recentDone[recentDone.length - 1];
      const lastId: string | undefined = list.length ? list[list.length - 1].id : undefined;
      if (!fits(p1, last)) {
        if (lastId && last?.id === lastId) pushLog(now - last.at > PAIR_MS ? `화살표로 잇지 않음: 앞 획을 ${Math.round((now - last.at) / 1000)}초 전에 씀 (8초 안에)` : "화살표로 잇지 않음: 앞 획과 펜·색·굵기가 다름");
        return null;
      }
      const p = screenPage(g.scale);
      const lineW = unitsToPx(stroke.width, p);
      const asPrev = (s: Stroke) => ({ pts: s.points.map(([x, y]): [number, number] => [x * p.width, y * p.height]), shape: s.shape });
      let why1 = "";
      const one = pairArrow([asPrev(p1)], scr, p, lineW, (r) => (why1 = r));
      if (one) return { spec: one, prevIds: [p1.id] };
      let why2 = "";
      const twoPrev = fits(p2, recentDone[recentDone.length - 2]) ? pairArrow([asPrev(p2), asPrev(p1)], scr, p, lineW, (r) => (why2 = r)) : null;
      if (twoPrev) return { spec: twoPrev, prevIds: [p2.id, p1.id] };
      pushLog(`화살표로 잇지 않음: ${why1}${why2 ? ` / 세 획: ${why2}` : ""}`);
      return null;
    };

    /** 직선: 시작점에서 end(페이지 px)까지, 가로·세로·45° 근처는 딱 맞춤 */
    const lineStroke = (g: Gesture, end: [number, number]): Stroke => {
      const p = page();
      const [sx, sy] = g.straight!.start;
      const e = snapLineEnd(sx, sy, end[0], end[1], p.width);
      return makeShapeStroke(g.stroke!.id, lineSpec("line", [sx, sy], [e.x, e.y], p), g.stroke!, p);
    };

    const onDown = (e: PointerEvent) => {
      recordPointer(e);
      if (e.pointerId === ignored) return;
      if (gesture) {
        // 두 번째 손가락은 onAnyDown이 이미 처리했다 (쓰던 획 취소 → 확대·이동)
        const kind = pointerKind(e);
        if (kind === "touch") return;
        if (kind === "pen" && gesture.pointerType === "touch") {
          // 손바닥이 먼저 닿고 펜이 나중에 오면 손바닥 획을 버리고 펜을 따른다
          cancelGesture();
        } else if (kind === "pen" && gesture.pointerType === "pen" && gesture.viaDown) {
          // 펜이 다시 닿았는데 지난 획이 열려 있으면 그 뗌을 놓친 것이다.
          // 그대로 두면 새로 긋는 점이 지난 획 끝에 이어 붙어 엉뚱한 선이 생기므로 지난 획은 여기서 마무리한다
          settle(gesture, false);
        } else {
          return;
        }
      }
      if (pointerKind(e) === "touch") {
        // 펜을 쓰는 중에 닿은 터치, 손바닥이 닿아 있는 동안의 터치는 손바닥 (손가락 필기를 꺼 두었으면 넘기기·확대용이라 여기서는 무시)
        if (penRecentlyActive() || palmActive()) {
          debugStats.rejectedTouches++;
          return;
        }
        if (!propsRef.current.fingerDraw) return;
        // 이미 다른 손가락이 닿아 있으면 확대·이동 중이다
        if (activeTouchCount() > 1) return;
      }
      // 펜을 띄운 채 사이드 버튼만 누른 경우: 아직 닿지 않았으므로 획을 시작하지 않는다
      // (앱은 버튼을 왼쪽 버튼처럼 넘기기도 해서 안드로이드에 닿았는지 한 번 더 묻는다, 0.26)
      if (!isContact(e) || !penTouching(e)) return;
      begin(e);
    };

    const onMove = (e: PointerEvent) => {
      const coalesced = e.getCoalescedEvents?.() ?? [];
      const predicted = e.getPredictedEvents?.() ?? [];
      recordPointer(e, coalesced.length, predicted.length);

      if (e.pointerId === ignored) return;
      if (!gesture) {
        const kind = pointerKind(e);
        if (kind === "touch") return;
        // 사이드 버튼을 누른 채 펜이 닿는 경우(버튼 → 접촉 순서)는 pointermove로만 들어온다
        if (isContact(e) && kind === "pen" && penTouching(e)) {
          begin(e);
          return;
        }
        // 지우개 상태에서 펜을 띄운 채 움직이면 지우개 크기를 미리 보여 준다
        const erasing = propsRef.current.tool === "eraser" || (isSideButtonDown() && buttonAction() === "eraser");
        const rect = live.getBoundingClientRect();
        const { x, y } = toPagePx(e, rect);
        hover = { x, y };
        if (erasing) drawEraserCursor(x, y);
        else if (liveBox) clearLive();
        // 레이저 펜: 펜을 띄운 채(PC는 마우스) 움직이면 그 자리에 빨간 점 (레이저 포인터처럼)
        const laserHover = propsRef.current.tool === "laser" || (kind === "pen" && isSideButtonDown() && buttonAction() === "laser");
        if (laserHover || laserDot) {
          laserDot = laserHover ? { x, y } : null;
          kickLaser();
        }
        return;
      }
      if (e.pointerId !== gesture.pointerId) return;
      e.preventDefault();
      // 사이드 버튼을 누른 채 펜 끝만 뗀 경우
      if (gesture.pointerType === "pen" && !isContact(e)) {
        finish(e, false);
        return;
      }
      const events = coalesced.length ? coalesced : [e];
      penSoundMove(e.clientX, e.clientY, e.timeStamp, e.pointerType === "pen" ? e.pressure : 0.5);

      if (gesture.mode === "erase") {
        eraseAt(events, gesture);
        const { x, y } = toPagePx(e, gesture.rect);
        drawEraserCursor(x, y);
        return;
      }
      if (gesture.mode === "laser") {
        for (const ev of events) {
          const { x, y } = toPagePx(ev, gesture.rect);
          gesture.laser?.pts.push([x, y]);
        }
        kickLaser();
        return;
      }
      if (gesture.mode === "lasso") {
        const pts = gesture.lasso!;
        if (gesture.scissors) {
          const far = Math.hypot(e.clientX - gesture.holdAt.x, e.clientY - gesture.holdAt.y);
          // 반듯해진 뒤 멈춘 자리의 떨림·뗄 때 미끄러짐은 무시, 더 그으면 그은 그대로 이어 간다
          if (gesture.cutShape && far <= HOLD_KEEP) return;
          if (far > HOLD_SLOP) {
            gesture.cutShape = null;
            gesture.holdAt = { x: e.clientX, y: e.clientY };
            armCut(gesture);
          }
        }
        for (const ev of events) {
          const { x, y } = toPagePx(ev, gesture.rect);
          const last = pts[pts.length - 1];
          if (Math.abs(x - last[0]) + Math.abs(y - last[1]) > 0.5) pts.push([x, y]);
        }
        drawLasso(pts);
        return;
      }
      const stroke = gesture.stroke!;
      if (gesture.drag) {
        const { x, y } = toPagePx(e, gesture.rect);
        const d = gesture.drag;
        if (!d.moved && Math.hypot(x - d.start[0], y - d.start[1]) < 4 / gesture.scale) return;
        d.moved = true;
        gesture.stroke = makeShapeStroke(stroke.id, dragShape(d.kind, d.start, [x, y], page()), stroke, page());
        renderLive(gesture.stroke, []);
        return;
      }
      // 도형이 된 뒤에는 그대로 (뗀 뒤 손잡이로 고친다)
      if (gesture.shaped) return;
      // 멈춘 자리에서 움직이면 다시 기다린다
      // 그은 자리 (작은 획은 더 작게 움직여도 아직 긋는 중으로, v0.54)
      const ext = gesture.ext;
      for (const ev of events) {
        if (ev.clientX < ext.x0) ext.x0 = ev.clientX;
        if (ev.clientX > ext.x1) ext.x1 = ev.clientX;
        if (ev.clientY < ext.y0) ext.y0 = ev.clientY;
        if (ev.clientY > ext.y1) ext.y1 = ev.clientY;
      }
      // v0.79: 그 안에서 이어 쓰는 중이면(지나간 길이가 HOLD_TRAVEL 넘음) 멈춘 것이 아니다 — 휘갈겨 쓴 작은 글씨가 도형·직선이 되지 않게
      const tinyStroke = Math.max(ext.x1 - ext.x0, ext.y1 - ext.y0) < gesture.small;
      const radius = tinyStroke ? HOLD_SLOP_SMALL : HOLD_SLOP;
      let moved = Math.hypot(e.clientX - gesture.holdAt.x, e.clientY - gesture.holdAt.y) > radius;
      gesture.holdStill ??= stillWatch(gesture.holdAt.x, gesture.holdAt.y, { ...HOLD_TRAVEL, radius: Infinity });
      for (const ev of events) if (!gesture.holdStill(ev.clientX, ev.clientY) && tinyStroke) moved = true;
      if (moved) {
        gesture.holdAt = { x: e.clientX, y: e.clientY };
        gesture.holdStill = null;
        armHold(gesture);
      }
      if (gesture.straight) {
        // 직선이 된 자리에서 HOLD_KEEP 안의 떨림(뗄 때 미끄러짐)은 무시, 벗어나면 그때부터 끝점이 따라온다
        const lock = gesture.lineLock;
        if (lock) {
          if (Math.hypot(e.clientX - lock.x, e.clientY - lock.y) <= gesture.lockR) return;
          gesture.lineLock = null;
        }
        // 직선이 된 뒤: 떼기 전까지 끝점(각도·길이)이 따라온다
        const { x, y } = toPagePx(e, gesture.rect);
        gesture.stroke = lineStroke(gesture, [x, y]);
        renderLive(gesture.stroke, []);
        return;
      }
      const r = gesture.rect;
      const onScreen = (q: InkPoint) => ({ x: q[0] * r.width, y: q[1] * r.height });
      for (const ev of events) {
        gesture.samples.push({ x: ev.clientX, y: ev.clientY, t: ev.timeStamp });
        if (gesture.samples.length > 12) gesture.samples.shift();
        const pt = toPoint(ev, r, stroke.points[stroke.points.length - 1], gesture.gamma);
        const n = stroke.points.length;
        const last = stroke.points[n - 1];
        if (stroke.smooth === SMOOTH_V2) {
          // 떨림 거르기 (v0.32): 마지막으로 남긴 점에서 화면 1px 안이면 버림 (30° 넘게 꺾이면 남김)
          const judged = keepPoint(n > 1 ? onScreen(stroke.points[n - 2]) : null, onScreen(last), onScreen(pt), gesture.dropped, gesture.jitterTol);
          gesture.dropped = judged.dropped;
          if (!judged.keep) {
            gesture.pending = pt;
            continue;
          }
          gesture.pending = null;
        } else if (Math.abs(pt[0] - last[0]) < 1e-4 && Math.abs(pt[1] - last[1]) < 1e-4) continue;
        stroke.points.push(pt);
      }
      // 예측 좌표는 그리지 않는다 (v0.61 깜빡임): 거른 마지막 점만 끝으로 그려 펜 끝과 떨어지지 않게
      renderLive(stroke, liveExtra(gesture.pending));
    };

    const finish = (e: PointerEvent, cancelled: boolean) => {
      recordPointer(e);
      if (!gesture || e.pointerId !== gesture.pointerId) return;
      settle(gesture, cancelled);
    };

    /** 획 마무리: 저장(지우개면 지운 결과), 취소된 손가락 획은 버린다 */
    const settle = (g: Gesture, cancelled: boolean) => {
      gesture = null;
      penSoundUp();
      clearTimeout(g.holdTimer);
      // 긋던 획은 확정 층에 그린 뒤에 지운다 (깜빡임, v0.50). 남기지 않는 획은 바로 지운다 (clearStale)
      const drawing = g.mode !== "erase" && g.mode !== "laser" && g.mode !== "lasso";
      if (drawing) {
        deferLiveClear();
        liveOut()?.stroke(null, []);
      } else clearLive();
      if (g.mode === "erase") {
        if (g.erased) propsRef.current.onCommit(g.working);
        return;
      }
      if (g.mode === "laser") {
        endLaser(g);
        return;
      }
      if (g.mode === "lasso") {
        if (cancelled) return;
        const pts = g.lasso!;
        let len = 0;
        for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        propsRef.current.onLasso?.(g.cutShape ?? pts, len * g.scale < LASSO_TAP_PX, !!g.scissors);
        return;
      }
      if (cancelled && g.pointerType === "touch") {
        // 두 획 화살표로 감춘 앞 획은 다시 보이게
        if (g.pair) redraw(ls, renderedRef.current, page());
        return clearStale();
      }
      // 펜 두 번 톡 (v0.67): 같은 자리를 빠르게 두 번 누르면 펜 원형 메뉴 — 첫 톡의 점은 실행 취소 기록 없이 거두고 두 번째는 그리지 않는다
      const tapNow = performance.now();
      const tap =
        !cancelled &&
        !g.drag &&
        (g.pointerType === "pen" || g.pointerType === "mouse") &&
        tapNow - g.startT <= TAP_MS &&
        Math.max(g.ext.x1 - g.ext.x0, g.ext.y1 - g.ext.y0) <= TAP_PX &&
        !!propsRef.current.onPenDoubleTap;
      const prevTap = lastTap;
      lastTap = null;
      if (tap) {
        // 톡의 자리: 펜이 머문 범위의 가운데 (화면 px)
        const x = (g.ext.x0 + g.ext.x1) / 2;
        const y = (g.ext.y0 + g.ext.y1) / 2;
        // v0.70.1: 콜론·세미콜론처럼 위아래로 찍은 점, 쓰는 중(그은 획 직후)에 찍은 점은 메뉴가 아니다 — 그대로 점으로 남긴다
        // v0.71.1: 같은 자리는 지금 쓰는 글씨 크기(최근 획의 화면 크기)와 화면에 보이는 점 크기로 — 확대해 작게 쓴 콜론도 점으로
        const radius = sameSpotRadius(inkSize(recentInk()), unitsToPx(g.stroke?.width ?? 0, page()) * g.scale);
        const verdict = prevTap ? doubleTapVerdict(prevTap, x, y, g.startT, radius) : null;
        const gap = prevTap ? Math.hypot(x - prevTap.x, y - prevTap.y) : 0;
        if (prevTap && verdict === "menu" && prevTap.writing) pushLog("두 번 톡 아님: 쓰는 중(그은 획 직후)");
        // 0.70까지 메뉴가 되던 거리(18px) 안만 까닭을 남긴다 (떨어진 점마다 기록하지 않게)
        else if (prevTap && (verdict === "stacked" || verdict === "far") && gap <= 18)
          pushLog(`두 번 톡 아님: ${VERDICT_LABEL[verdict]} (${gap.toFixed(1)}px, 같은 자리 ${radius.toFixed(1)}px)`);
        if (prevTap && verdict === "menu" && !prevTap.writing) {
          lastLift = null;
          const list = renderedRef.current;
          if (prevTap.id && list[list.length - 1]?.id === prevTap.id) {
            renderedRef.current = list.slice(0, -1);
            propsRef.current.onCommit(renderedRef.current, "retract");
          }
          redraw(ls, renderedRef.current, page());
          clearStale();
          pushLog("펜 두 번 톡: 펜 메뉴");
          propsRef.current.onPenDoubleTap?.(x, y);
          return;
        }
        lastTap = { id: "", x, y, t: tapNow, writing: tapWhileWriting(lastInkEnd, g.startT) };
      }
      let stroke = g.stroke!;
      // 곧게 긋는 형광펜: 움직이지 않았거나(톡) 너무 짧으면 남기지 않는다
      if (g.autoStraight && (!stroke.shape || stroke.shape.w * page().width < 3)) return clearStale();
      // 떨림으로 거른 마지막 자리는 남긴다 (획이 펜을 뗀 자리까지 오도록)
      if (g.pending && !stroke.shape) stroke.points.push(g.pending);
      const p0 = page();
      const z0 = g.scale;
      // 펜이 잠깐 튄 획 (v0.53): 앞 획에 이어 하나로(사이는 곧게), 닿는 순간 튄 점은 버린다
      let replaced: string[] = [];
      const freehand = !stroke.shape && !g.autoStraight && !g.drag && !g.smoothed;
      if (g.bounce && freehand && !cancelled && renderedRef.current[renderedRef.current.length - 1]?.id === g.bounce.prev.id) {
        replaced = [g.bounce.prev.id];
        if (g.bounce.kind === "join") stroke.points = [...g.bounce.prev.raw, ...stroke.points];
        pushLog(g.bounce.kind === "join" ? "펜이 잠깐 튄 획을 이음" : "펜이 닿을 때 튄 점을 버림");
      }
      const raw = stroke.points.slice();
      // 댈 때·뗄 때 갈고리 자르기 (v0.47.2, 실제 필압이 있는 펜 획만)·미끄러짐 혹 (v0.53): 도형·곧게 긋기 제외
      if (freehand) stroke.points = settlePoints(stroke, p0, z0, g.trim, g.tiny);
      // 배운 글씨 (v1.7, 내 필기에 맞추기): 펜으로 쓴 획만. 뗄 때마다 하는 도형 보정이 내 글씨를 바꾸지 않게
      const letters = freehand && stroke.tool === "pen" && (g.pointerType === "pen" || g.pointerType === "mouse") ? loadLetters() : null;
      const recent0 = letters ? recentInk() : [];
      const asPx = (pts: InkPoint[]) => pts.map(([x, y]): [number, number] => [x * p0.width * z0, y * p0.height * z0]);
      const mine = !!letters && !g.drag && !!propsRef.current.shapeOnLift && isMyLetter(asPx(stroke.points), letters, letterSize(letters, recent0));
      if (g.drag) {
        if (cancelled) return clearStale();
        // 끌지 않고 톡: 그 자리에 기본 크기로
        if (!g.drag.moved) stroke = makeShapeStroke(stroke.id, defaultShape(g.drag.kind, g.drag.start, p0), stroke, p0);
      } else if (!stroke.shape && !g.smoothed && propsRef.current.shapeOnLift && !mine) {
        // 자동 도형: 뗄 때 알아본 도형으로 (모르면 쓴 그대로)
        // 화면 크기로 판단 (v0.71.1, screenPage): 점은 화면 px
        const sp0 = screenPage(z0);
        const px = stroke.points.map(([x, y]): [number, number] => [x * sp0.width, y * sp0.height]);
        // 쓴 획과 서로 가까울 때만 (v0.51, 멈춤 도형 보정과 같음). 곧은 획은 예전처럼 쓴 그대로
        // 작은 획은 도형으로 보지 않는다 (자동은 멈추지 않고 뗄 때마다라, 글씨처럼 작은 획까지 도형으로 보면 안 된다)
        // v0.67.2: 멈춤 도형 보정과 같은 판정(holdResult)으로 곡선도 — C·( 는 원호로, 떨린 곡선은 매끈하게 (0.67.1까지 곡선 하나로 맞는 것만)
        const xs0 = px.map((q) => q[0]);
        const ys0 = px.map((q) => q[1]);
        const longSide = Math.max(Math.max(...xs0) - Math.min(...xs0), Math.max(...ys0) - Math.min(...ys0));
        const autoSmall = longSide < g.small;
        // 고른 물결로 바꾸기는 멈춘 때만 (v0.71: 뗄 때마다 하면 흘려 쓴 m·w가 물결이 된다)
        // v0.78: 글씨를 쓰는 중이면(최근 획과 비슷한 크기) 쓴 그대로, 글씨만 한 획은 괄호·C·닫힌 도형만 (흘려 쓴 ㄹ·ㅣ·ㅏ가 바뀌지 않게)
        const written = recentInk();
        const writing = writingSize(longSide, written);
        const auto = longSide < TINY_PX || writing ? null : liftResult(px, holdResult(px, sp0, unitsToPx(stroke.width, sp0), autoSmall, SMALL_LINE_DEV_PX, { wave: false }));
        if (auto && (auto.type === "curve" || (auto.type === "shape" && !autoSmall))) stroke = makeShapeStroke(stroke.id, auto.spec, stroke, p0);
        else if (auto?.type === "smooth") {
          // 곡선 다듬기·원호: 멈춤 도형 보정과 같게 고른 굵기 (필기 보정·튄 획 잇기는 하지 않는다)
          const pressures = stroke.points.map((q) => q[2]).sort((a, b) => a - b);
          const mid = pressures[Math.floor(pressures.length / 2)] ?? 0.5;
          g.smoothed = true;
          stroke = {
            ...stroke,
            points: auto.pts.map(([x, y]): InkPoint => [Math.round((x / sp0.width) * 1e5) / 1e5, Math.round((y / sp0.height) * 1e5) / 1e5, mid]),
            ...(stroke.tool === "pen" ? { fixedWidth: true as const } : {}),
          };
          pushLog("자동 도형: 곡선을 다듬음");
        } else {
          // 두 획 화살표 (v0.62): 바로 앞 획에 촉을 그었으면 둘을 합친 화살표
          // 앞 획도 글씨만 하면 글자의 두 획 (v0.78: ㅡ + ㅅ처럼 쓴 글자가 화살표가 되지 않게)
          const paired = writing && writingSize(written[written.length - 1], written) ? null : pairWithPrev(g, px);
          if (paired) {
            g.pair = { prevIds: paired.prevIds, drawn: { ...stroke, points: stroke.points.slice() } };
            stroke = makeShapeStroke(stroke.id, paired.spec, stroke, p0);
          }
        }
      }
      // 내 글씨로 다듬기 (v1.7): 배운 획으로 알아보면 그 평균 모양 쪽으로 조금. 다듬기 전 모양은 평소 필기로 더 배운다
      let tidied = false;
      if (letters && !stroke.shape && !g.smoothed && !tap) {
        const level = handTidy();
        const before = stroke.points;
        if (level) stroke.points = tidyPoints(before, letters, level, p0.width * z0, p0.height * z0, recent0);
        tidied = stroke.points !== before;
        // 튄 획을 이은 것은 앞 획을 이미 배웠다
        if (g.pointerType === "pen" && g.bounce?.kind !== "join") learnShape(asPx(before), recent0);
      }
      // 필기 보정: 펜 획(형광펜·도형 제외)을 반듯하게. 작은 글씨(화면 SMALL_WRITING_PX 안)는 그대로 (v0.37)
      if (!tidied && propsRef.current.beautify && !stroke.shape && !g.smoothed && stroke.tool === "pen") {
        // 화면 크기로 판단 (v0.71.1, screenPage): 반듯하게 펴는 길이·꺾임 기준이 확대와 상관없이 화면에 쓴 크기 그대로
        const sp = screenPage(g.scale);
        const tidy = beautifyStroke(stroke.points, sp, unitsToPx(stroke.width, sp), { minSizePx: Math.round((g.small * SMALL_WRITING_PX) / SHAPE_MIN_PX) });
        if (tidy !== stroke.points) {
          stroke.points = tidy;
          // 다듬은 점은 고른 간격으로 다시 찍은 것이라 예전 방식으로 그린다 (SPEC 5장). 다듬지 않은 획은 v0.32 방식 그대로 (v0.37)
          delete stroke.smooth;
          delete stroke.smoothR;
          delete stroke.smoothSigma;
        }
      }
      // 다음 획이 이어 쓴 것인지 볼 수 있게 적어 둔다 (펜 획만, v0.53)
      if (g.pointerType === "pen" && freehand && !stroke.shape) {
        let len = 0;
        for (let i = 1; i < raw.length; i++) len += Math.hypot((raw[i][0] - raw[i - 1][0]) * p0.width * z0, (raw[i][1] - raw[i - 1][1]) * p0.height * z0);
        const last = g.samples[g.samples.length - 1];
        lastLift = { id: stroke.id, raw, t: performance.now(), end: [last.x, last.y], vel: endVelocity(g.samples), len, style: penStyleKey(stroke), abrupt: abruptLift(raw, g.gamma) };
        // 평소 필기로 조금씩 맞추기 (v0.74): 켜져 있으면 이 펜 획의 몸통 필압 숫자 하나를 모은다 (펜 도구만)
        // 튄 획을 이은 것은 앞 획을 이미 셌다
        if (stroke.tool === "pen" && g.bounce?.kind !== "join") learnStroke(raw, (q) => [q[0] * p0.width * z0, q[1] * p0.height * z0], g.gamma);
      }
      // 두 획 화살표 (v0.62): 먼저 쓴 그대로(앞 획 + 이 획)를 남기고 그다음 화살표로 — 실행 취소 한 번이면 쓴 그대로
      if (g.pair && g.pair.prevIds.every((id) => renderedRef.current.some((x) => x.id === id))) {
        const drawn = g.pair.drawn;
        if (!drawn.shape) drawn.points = settlePoints(drawn, p0, z0, g.trim, g.tiny);
        propsRef.current.onCommit([...renderedRef.current, drawn]);
        replaced = g.pair.prevIds;
        pushLog("두 획을 화살표로 바꿈");
      }
      // 멈춰서 다듬은 곡선 (v0.71): 두 획 화살표처럼 먼저 쓴 그대로를 남기고 그다음 다듬은 곡선으로 — 실행 취소 한 번이면 쓴 그대로
      if (g.smoothedFrom && !g.pair) {
        const drawn = g.smoothedFrom;
        drawn.points = settlePoints(drawn, p0, z0, g.trim, g.tiny);
        propsRef.current.onCommit([...renderedRef.current, drawn]);
      }
      const kept = replaced.length ? renderedRef.current.filter((x) => !replaced.includes(x.id)) : renderedRef.current;
      if (replaced.length) {
        // 앞 획을 바꾸므로 층을 다시 그린다
        redraw(ls, [...kept, stroke], page());
      } else {
        // 아래 전체 층에, 확대 중이면 선명한 창에도 (v0.50)
        const hl = isHighlighter(stroke);
        for (const target of winRef.current ? [hl ? ls.hl : ls.base, hl ? ls.sharp.hl : ls.sharp.base] : [hl ? ls.hl : ls.base]) {
          const ctx = target.getContext("2d")!;
          setT(ctx, target);
          // 아래 전체 층은 선명한 창 자리를 비워 둔다 (v0.76.2)
          ctx.save();
          clipHole(ctx, target);
          fillStroke(ctx, stroke, page(), true);
          ctx.restore();
          painted.add(target);
        }
        showHighlights(ls);
      }
      debugStats.strokesDrawn++;
      const next = [...kept, stroke];
      renderedRef.current = next;
      propsRef.current.onCommit(next);
      // 앞 획과 이은 획(펜이 튐·화살표)은 두 번 톡이어도 거두지 않는다 (앞 획까지 지워지지 않게)
      if (lastTap) lastTap.id = replaced.length ? "" : stroke.id;
      if (!tap) {
        lastInkEnd = performance.now();
        // 글씨 크기 (v0.71.1): 펜으로 쓴 글씨 획만 (형광펜·도형·다듬은 곡선·곧게 긋기 제외), 화면에 그은 크기
        if (stroke.tool === "pen" && !stroke.shape && !g.smoothed && !g.drag && !g.autoStraight && (g.pointerType === "pen" || g.pointerType === "mouse")) {
          inkSizes = [...inkSizes.slice(-(INK_SIZE_KEEP - 1)), { px: Math.max(g.ext.x1 - g.ext.x0, g.ext.y1 - g.ext.y0), at: lastInkEnd }];
        }
      }
      recentDone = [...recentDone.slice(-1), { id: stroke.id, at: performance.now() }];
      // 멈춰서 된 도형·직선은 바로 골라 고칠 수 있게 (곧게 긋는 형광펜의 밑줄은 고르지 않음)
      // 작은 직선(v0.54)은 고르지 않는다 — 손글씨 중에 고치기 막대가 뜨지 않게 (눌러서 고칠 수 있음)
      if (stroke.shape && !g.autoStraight && !g.smallLine) propsRef.current.onShapeDrawn?.(stroke.id);
    };

    const cancelGesture = () => {
      penSoundUp();
      if (gesture) clearTimeout(gesture.holdTimer);
      if (gesture?.mode === "laser") endLaser(gesture);
      else if (gesture?.mode === "draw") liveOut()?.stroke(null, []);
      gesture = null;
      clearLive();
      redraw(ls, renderedRef.current, page());
    };

    const release = (e: PointerEvent) => {
      if (e.pointerId !== ignored) return false;
      ignored = null;
      return true;
    };
    const onUp = (e: PointerEvent) => {
      if (!release(e)) finish(e, false);
    };
    const onCancel = (e: PointerEvent) => {
      if (!release(e)) finish(e, true);
    };
    // 길게 누르기(메뉴): 쓰던 점은 그리지 않는다. 지우던 중이면 지운 것은 그대로 둔다
    const onLongPress = () => {
      if (!gesture) return;
      clearTimeout(gesture.holdTimer);
      ignored = gesture.pointerId;
      if (gesture.mode === "draw" || gesture.mode === "laser" || gesture.mode === "lasso") cancelGesture();
      else {
        const g = gesture;
        gesture = null;
        penSoundUp();
        clearLive();
        if (g.erased) propsRef.current.onCommit(g.working);
      }
    };
    const onLostCapture = (e: PointerEvent) => {
      if (gesture && e.pointerId === gesture.pointerId) finish(e, true);
    };
    const onLeave = (e: PointerEvent) => {
      if (!gesture && liveBox) clearLive();
      hover = null;
      if (laserDot) {
        laserDot = null;
        kickLaser();
      }
      if (e.pointerType === "pen") recordPointer(e);
    };
    const onContextMenu = (e: Event) => e.preventDefault();
    // 손가락으로 쓰는 중 화면 어디든 두 번째 손가락이 닿으면 확대·이동이므로 쓰던 획을 버린다
    const onAnyDown = (e: PointerEvent) => {
      if (gesture?.pointerType === "touch" && pointerKind(e) === "touch" && e.pointerId !== gesture.pointerId) cancelGesture();
    };
    // 손바닥으로 판정되면 (v0.32) 쓰던 손가락 획을 버린다
    const offPalm = onPalm(() => {
      if (gesture?.pointerType === "touch") {
        debugStats.rejectedTouches++;
        cancelGesture();
      }
    });
    // 사이드 버튼을 누르거나 떼는 순간 지우개 표시를 바로 바꾼다
    const offSide = onSideButtonChange((down) => {
      if (gesture) return;
      const action = buttonAction();
      if (down && hover && action === "eraser") drawEraserCursor(hover.x, hover.y);
      else if (!down && propsRef.current.tool !== "eraser" && liveBox) clearLive();
      if (action === "laser" && propsRef.current.tool !== "laser") {
        laserDot = down && hover ? { ...hover } : null;
        kickLaser();
      }
    });

    live.addEventListener("pointerdown", onDown, { passive: false });
    live.addEventListener("pointermove", onMove, { passive: false });
    live.addEventListener("pointerup", onUp);
    live.addEventListener("pointercancel", onCancel);
    // pointerup 없이 캡처가 풀리는 경우(시스템 제스처 등)에도 획이 멈춰 있지 않게 마무리한다
    live.addEventListener("lostpointercapture", onLostCapture);
    live.addEventListener("pointerleave", onLeave);
    live.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("pointerdown", onAnyDown, true);
    window.addEventListener("lessondeck:longpress", onLongPress);
    // 녹음 재생 (v0.63): 그 자리보다 나중에 쓴 필기를 흐리게 — 흐린 획 수가 바뀔 때만 다시 그린다
    let fadeKey = -1;
    const offReplay = subscribeReplay(() => {
      const key = replayState().fadeAfter === null ? -1 : renderedRef.current.reduce((n, st) => n + (fadedStroke(st.t) ? 1 : 0), 0);
      if (key === fadeKey) return;
      fadeKey = key;
      redraw(ls, renderedRef.current, page());
    });
    return () => {
      offReplay();
      window.removeEventListener("pointerdown", onAnyDown, true);
      window.removeEventListener("lessondeck:longpress", onLongPress);
      offSide();
      offPalm();
      cancelAnimationFrame(laserRaf);
      live.removeEventListener("pointerdown", onDown);
      live.removeEventListener("pointermove", onMove);
      live.removeEventListener("pointerup", onUp);
      live.removeEventListener("pointercancel", onCancel);
      live.removeEventListener("lostpointercapture", onLostCapture);
      live.removeEventListener("pointerleave", onLeave);
      live.removeEventListener("contextmenu", onContextMenu);
    };
  }, []);

  return (
    <div ref={rootRef} className={`ink-layer${props.active && !props.passFingers ? "" : " passthrough"}`}>
      <div ref={hlGroupRef} className="ink-hl" style={HIGHLIGHT_LAYER_STYLE}>
        <canvas ref={hlRef} className="ink-canvas" />
        <canvas ref={sharpHlRef} className="ink-canvas ink-sharp" />
        <canvas ref={hlLiveRef} className="ink-canvas" />
        <canvas ref={sharpHlLiveRef} className="ink-canvas ink-sharp" />
      </div>
      <canvas ref={baseRef} className="ink-canvas" />
      <canvas ref={sharpBaseRef} className="ink-canvas ink-sharp" />
      <canvas ref={liveRef} className="ink-canvas ink-live" />
      <canvas ref={sharpLiveRef} className="ink-canvas ink-sharp" />
      <canvas ref={laserRef} className="ink-canvas ink-laser" />
    </div>
  );
}

interface Layers {
  /** 확정된 펜 획 */
  base: HTMLCanvasElement;
  /** 확정된 형광펜 획 */
  hl: HTMLCanvasElement;
  /** 지금 긋는 형광펜 획 */
  hlLive: HTMLCanvasElement;
  /** 형광펜 두 겹의 묶음 (곱하기로 섞음) */
  group: HTMLDivElement;
  /** 선명한 창의 층들 (v0.50): 확정 펜 · 확정 형광펜 · 긋는 펜 · 긋는 형광펜 */
  sharp: { base: HTMLCanvasElement; hl: HTMLCanvasElement; live: HTMLCanvasElement; hlLive: HTMLCanvasElement };
  /** 지금 선명한 창 (없으면 null) */
  win: { current: SharpWindow | null };
}

/**
 * 레이저 펜 자국 하나 (페이지 px, ctx 변환은 페이지 px → 캔버스 px). 확대해도 화면에서 같은 굵기로 보이게 zoom으로 나눈다.
 * 바깥 빨간 빛 → 빨간 선 → 가운데 밝은 심. 점 하나면 동그라미
 */
export function paintLaser(ctx: CanvasRenderingContext2D, pts: [number, number][], zoom: number, alpha: number) {
  if (!pts.length) return;
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    if (pts.length === 1) ctx.lineTo(pts[0][0] + 0.01, pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const [x, y] = pts[i];
      const [nx, ny] = pts[i + 1];
      ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
    }
    if (pts.length > 1) ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
  };
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const [w, color] of [
    [13, `rgba(255, 40, 40, ${0.25 * alpha})`],
    [5.5, `rgba(255, 36, 36, ${0.95 * alpha})`],
    [1.6, `rgba(255, 185, 185, ${0.9 * alpha})`],
  ] as const) {
    trace();
    ctx.lineWidth = w / zoom;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  ctx.restore();
}

/** 무언가 그려져 있는 캔버스. 형광펜이 없는 페이지는 형광펜 캔버스를 건드리지 않아 큰 캔버스 메모리를 쓰지 않는다 */
const painted = new WeakSet<HTMLCanvasElement>();

/** 캔버스마다 페이지 px → 캔버스 픽셀: (x - ox) * s (v0.50: 선명한 창은 페이지 안의 한 자리만 그린다) */
interface Geo {
  ox: number;
  oy: number;
  s: number;
}
const geos = new WeakMap<HTMLCanvasElement, Geo>();

/** 페이지 px 좌표로 그리도록 변환을 맞춘다 */
function setT(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) {
  const g = geos.get(canvas) ?? { ox: 0, oy: 0, s: 1 };
  ctx.setTransform(g.s, 0, 0, g.s, -g.ox * g.s, -g.oy * g.s);
}

/** 선명한 창 한 장의 픽셀 수 상한 (보이는 자리 + 여유) */
const MAX_SHARP_PIXELS = 9_000_000;

/** 선명한 창 층들의 크기·자리를 맞추고, 아래 전체 층은 그 자리를 비워 그리게 한다 (창이 없으면 원래대로) */
function applyWindow(ls: Layers, win: SharpWindow | null) {
  const layers = [ls.sharp.base, ls.sharp.hl, ls.sharp.live, ls.sharp.hlLive];
  for (const c of layers) {
    painted.delete(c);
    if (!win) {
      // 큰 캔버스 메모리를 돌려준다
      c.width = 0;
      c.height = 0;
      c.style.display = "none";
      geos.delete(c);
      continue;
    }
    const w = Math.max(1, Math.round(win.w * win.s));
    const h = Math.max(1, Math.round(win.h * win.s));
    c.width = w;
    c.height = h;
    Object.assign(c.style, { display: "block", left: `${win.x}px`, top: `${win.y}px`, width: `${win.w}px`, height: `${win.h}px`, right: "auto", bottom: "auto" });
    geos.set(c, { ox: win.x, oy: win.y, s: w / win.w });
  }
  // 아래 전체 층(흐린 것)은 창 자리를 비운다: 창 밖은 그대로 보여 옮기는 동안에도 필기가 보인다.
  // v0.76.2: CSS clip-path로 가리던 것을 캔버스에 그릴 때 비우는 것으로 — 확대·축소하는 동안 웹뷰가 clip-path 가림판을
  // 배율마다 다시 만들며 필기가 깜빡일 수 있었다. 창이 바뀌면 부르는 쪽이 아래 층도 다시 그린다 (redraw)
  for (const c of [ls.base, ls.hl]) {
    if (win) holes.set(c, { x: win.x, y: win.y, w: win.w, h: win.h });
    else holes.delete(c);
  }
}

/** 아래 전체 층이 비워 둘 선명한 창 자리 (페이지 px) */
const holes = new WeakMap<HTMLCanvasElement, Rect>();

/** 이 캔버스에 선명한 창 자리가 있으면 그 밖에만 그리게 자른다 (ctx는 페이지 px 변환, save·restore는 부르는 쪽) */
function clipHole(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) {
  const h = holes.get(canvas);
  if (!h) return;
  ctx.beginPath();
  ctx.rect(-1e5, -1e5, 2e5, 2e5);
  ctx.rect(h.x, h.y, h.w, h.h);
  ctx.clip("evenodd");
}

/** 획이 창(페이지 px)에 닿는지 — 점의 테두리 상자 + 굵기 (도형 획은 늘 그린다) */
function strokeTouches(s: Stroke, win: SharpWindow, page: PageSize): boolean {
  if (s.shape || !s.points.length) return true;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of s.points) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  const pad = unitsToPx(s.width, page) * 2 + 2;
  return x1 * page.width + pad >= win.x && x0 * page.width - pad <= win.x + win.w && y1 * page.height + pad >= win.y && y0 * page.height - pad <= win.y + win.h;
}

function paintLayer(canvas: HTMLCanvasElement, strokes: Stroke[], page: PageSize, clip?: SharpWindow) {
  if (!strokes.length && !painted.has(canvas)) return;
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  setT(ctx, canvas);
  ctx.save();
  clipHole(ctx, canvas);
  let any = false;
  for (const s of strokes) {
    // 선명한 창: 창에 닿지 않는 획은 건너뛴다
    if (clip && !strokeTouches(s, clip, page)) continue;
    // 녹음 재생 중 그 자리보다 나중에 쓴 획은 흐리게 (v0.63)
    if (fadedStroke(s.t)) {
      ctx.save();
      ctx.globalAlpha = REPLAY_FADE;
      fillStroke(ctx, s, page, true);
      ctx.restore();
    } else fillStroke(ctx, s, page, true);
    any = true;
  }
  ctx.restore();
  if (any || (strokes.length && !clip)) painted.add(canvas);
  else painted.delete(canvas);
}

function redraw(ls: Layers, strokes: Stroke[], page: PageSize) {
  paintLayer(ls.base, strokes.filter((s) => !isHighlighter(s)), page);
  paintLayer(ls.hl, strokes.filter(isHighlighter), page);
  redrawSharp(ls, strokes, page);
  showHighlights(ls);
}

/** 선명한 창만 다시 (창이 없으면 비워 둔다) */
function redrawSharp(ls: Layers, strokes: Stroke[], page: PageSize) {
  const win = ls.win.current;
  if (!win) return;
  paintLayer(ls.sharp.base, strokes.filter((s) => !isHighlighter(s)), page, win);
  paintLayer(ls.sharp.hl, strokes.filter(isHighlighter), page, win);
}

/** 형광펜이 없으면 섞는 층을 아예 끈다 (곱하기 합성 비용을 아낌) */
function showHighlights(ls: Layers) {
  const display = painted.has(ls.hl) || painted.has(ls.hlLive) || painted.has(ls.sharp.hl) || painted.has(ls.sharp.hlLive) ? "" : "none";
  if (ls.group.style.display !== display) ls.group.style.display = display;
}

function sameStrokes(a: Stroke[], b: Stroke[]) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function round(n: number) {
  return Math.round(n * 1e5) / 1e5;
}

function newId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}


import { ARROW_HEADS } from "../ink/arrowHeads";
import { Dial } from "../ui/Dial";
import { NumberInput } from "../ui/NumberInput";
import { COMPACT_FRAME_PX } from "./handles";
import { useSettledZoom } from "./viewMotion";
import { useLiveIcon } from "./liveIcon";
import { popupIconRectPx } from "../doc/stickers";
import { useScreenFit } from "./screenFit";
import type { ArrowHead } from "../ink/types";
import { HeadIcon } from "../ui/HeadIcon";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  ArrowLeftRight,
  ArrowRight,
  Bold,
  Check,
  ChevronUp,
  EyeOff,
  Italic,
  Keyboard,
  Copy,
  Lock,
  ExternalLink,
  Link2,
  Minus,
  Move,
  MoveHorizontal,
  MoveUpRight,
  PaintBucket,
  Pencil,
  Play,
  Plus,
  Scissors,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  Type,
  Underline,
  Undo2,
  Wand2,
} from "lucide-react";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { arrowChord, arrowEnds, arrowPathD, arrowShape, arrowsOf, bendFromHandle, cleanBend, type ArrowShape, type ArrowTarget, type Rect } from "../doc/arrows";
import { EMPHASES, MAX_NOTE_W, MIN_NOTE_W, NOTE_COLORS, NOTE_LABEL_MAX, noteOf, VEIL_COLORS, veilLabel } from "../doc/boxAnim";
import { BOX_FONTS, boxTextStyle, type BoxFormat } from "../doc/boxFonts";
import { RICH_BG_COLORS, RICH_COLORS } from "../doc/swatches";
import { ColorGrid } from "../ui/ColorGrid";
import { BOX_SIZE_MAX, BOX_SIZE_MIN, BOX_SIZES, boxBackground, boxBorder, boxLabel, boxesOf, boxPlainLabel, isAutoPageLink, isDangling, pageNumberLabel } from "../doc/boxes";
import { layoutBox, leadLength, LINE_HEIGHT } from "../doc/textLayout";
import { justifyBoxes } from "./justifyDom";
import { colorOfRange, lineSegments, segmentsOf, spansOf, type TextSeg } from "../doc/textSpans";
import { frameAt, typedLines, typingPlan } from "../doc/typing";
import type { BoxAnim, BoxArrow, BoxBorder, BoxEmphasis, BoxLink, Page, Sticker, TextBox, TextSpan } from "../doc/types";
import type { PageSize } from "../ink/geometry";
import { boxRectPx } from "./boxGeometry";
import { measureFor, useFontsVersion } from "./textMeasure";
import { palmActive, pointerKind } from "../lib/inputState";

interface Props {
  page: Page;
  pages: Page[];
  hidden: string[];
  size: PageSize;
  /** 텍스트 모드: 빈 곳을 누르면 상자를 만들고, 상자를 고르고·옮기고·고친다 */
  editMode: boolean;
  selectedId: string | null;
  editingId: string | null;
  onCreate: (x: number, y: number) => void;
  onSelect: (id: string | null) => void;
  onStartEdit: (id: string) => void;
  /** caret: 고친 뒤 커서 자리 (같은 글자가 이어져 고친 자리가 애매할 때 색 구간을 맞추려고, v0.48) */
  onText: (id: string, text: string, caret?: number) => void;
  /** 고른 글자 [start, end)만 칠하기 (v0.48, 글 전체면 상자 글자색) */
  onSpanColor: (id: string, start: number, end: number, color: string) => void;
  onEndEdit: (id: string) => void;
  onMove: (id: string, x: number, y: number) => void;
  onFollow: (link: BoxLink) => void;
  onLink: (id: string) => void;
  onResize: (id: string, step: 1 | -1) => void;
  /** 글자 크기 고르기 (크기가 정해진 상자는 상자를 그만큼 키우고 줄임, v0.25) */
  onFontSize: (id: string, size: number) => void;
  /** 서식: 글꼴·굵게·기울임·밑줄·줄 맞춤 (v0.25) */
  onFormat: (id: string, patch: BoxFormat) => void;
  /** 손잡이로 상자 크기를 바꿈 (그 크기에 맞춘 글자 크기 함께) */
  /** 손잡이로 상자 자리·크기를 바꿈 (v0.29: 끈 쪽 변만 움직이고 맞은편은 그대로, 글자 크기는 그대로) */
  onBoxSize: (id: string, r: { x: number; y: number; w: number; h: number }) => void;
  onColor: (id: string, color: string) => void;
  /** 배경색: "auto"(글자가 잘 보이는 색) · "#rrggbb" · undefined(없음) */
  onBg: (id: string, bg: string | undefined) => void;
  /** 테두리 (undefined면 없음) */
  onBorder: (id: string, border: BoxBorder | undefined) => void;
  /** 화살표: 이 상자에서 시작 (다음에 누른 상자로 잇거나, 누른 곳을 가리킨다) */
  onStartConnect: (id: string) => void;
  /** 화살표를 낼 상자 (시작한 뒤 끝을 기다리는 중) */
  connectFrom?: string | null;
  /** 끝: 다른 상자 id 또는 누른 곳 [x, y] (페이지 대비 0~1) */
  onConnect: (target: ArrowTarget) => void;
  onCancelConnect: () => void;
  /** 고른 화살표 (텍스트 모드) */
  selectedArrow?: string | null;
  onSelectArrow: (id: string | null) => void;
  onArrowFlip: (id: string) => void;
  onArrowPatch: (id: string, patch: Partial<Pick<BoxArrow, "both" | "color" | "bend" | "head">>) => void;
  /** 화살 끝을 옮김: 다른 상자 또는 아무 곳 */
  onArrowEnd: (id: string, target: ArrowTarget) => void;
  onArrowDelete: (id: string) => void;
  onCopy: (id: string) => void;
  onCut: (id: string) => void;
  onDelete: (id: string) => void;
  /** 텍스트 모드에서 빈 곳을 누름: 그 자리의 이미지 스티커를 골랐으면 true (글상자를 만들지 않음) */
  onPickAt?: (clientX: number, clientY: number) => boolean;
  /** 애니메이션 바꾸기 (v0.26, undefined면 없앰) */
  onAnim: (id: string, anim: BoxAnim | undefined) => void;
  /** 강의 모드 (v0.26): 접었다 펼치기 상자는 접혀 있다가 누르면 펼쳐진다 */
  lecture?: boolean;
  /** 이번 강의 모드에서 펼친 상자·걷은 베일 */
  revealed?: ReadonlySet<string>;
  onReveal?: (id: string, open: boolean) => void;
  /** 가리기 스티커(v1.4)가 맡은 베일: 강의 모드가 아니어도 덮여 있다 */
  studied?: readonly string[];
  /** 가리기 스티커를 눌러 걷거나 덮기 (새 객체일 때마다 한 번) */
  veilReq?: { ids: string[]; open: boolean } | null;
  /** 베일 그리기 (v0.28, 텍스트 모드의 한 갈래): 끌어서 그 자리를 덮는 베일을 만든다 (톡 누르면 기본 크기) */
  veilDraw?: boolean;
  /** 베일 만들기: 페이지 대비 [x, y, w, h], 톡 누름이면 w·h 0 */
  onCreateVeil?: (r: { x: number; y: number; w: number; h: number }) => void;
  /** 베일 색 바꾸기 */
  onVeilColor?: (id: string, color: string) => void;
  /**
   * 텍스트 모드에서 이미지 스티커·팝업 그림을 바로 다루는 자리 (v0.52): 끌면 옮기고, 톡은 고르기(onPickAt), 길게 누르면 메뉴.
   * 0.51까지 텍스트 모드에서는 글상자 층이 이미지를 덮어 길게 눌러도 메뉴가 뜨지 않고 끌어도 옮겨지지 않았다(펜 모드에서는 됨)
   */
  grabs?: StickerGrab[];
  /** 끄는 중인 스티커 자리 (페이지 대비 왼쪽 위), 끝나면 null */
  onGrabLive?: (live: { id: string; x: number; y: number } | null) => void;
  onGrabMove?: (id: string, x: number, y: number) => void;
  /** 고치는 중인 스티커의 지금 모양 (팝업 그림에 이은 화살표가 따라가게, v0.52) */
  liveSticker?: Sticker | null;
  /** 손가락 필기 (v0.52): 켜져 있으면 텍스트 모드에서도 한 손가락은 펜처럼(베일 끌어 그리기), 꺼져 있으면 빈 곳을 끄는 손가락은 스크롤 */
  fingerDraw?: boolean;
  /** 잠그기 (v0.57, 상자 막대의 자물쇠) */
  onLock?: (id: string) => void;
  /** 잠긴 상자를 톡 눌렀을 때 (알림: 풀기 단추) */
  onLockedTap?: (id: string) => void;
}

const DRAG_SLOP = 5;
/** 글자 크기 다이얼 (v0.56, 페이지 가로 1000 기준): 8~120, 1씩 */
const BOX_SIZE_DIAL = { min: 8, max: 120, step: 1 };

/** 텍스트 모드의 이미지 잡는 자리 (페이지 px의 보이는 틀, 라디안) */
export interface StickerGrab {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
  angle: number;
  /** 스티커 왼쪽 위 (페이지 대비) — 끌면 여기서 옮긴다 */
  x: number;
  y: number;
  /** 잠긴 그림 (v0.57): 끌어도 옮기지 않고(손가락은 스크롤), 톡은 알림 */
  locked?: boolean;
}
/** 입력 중인 상자: 이만큼 넘게 누른 채 있다가 끌면 글자 고르기, 그 전에 끌면 상자 옮기기 (v0.52) */
const HOLD_SELECT_MS = 300;
/** 옮기기 손잡이 크기 (px, v0.50.1) */
const GRIP_PX = 30;
/** 상자가 이보다 좁으면(낮으면) 위·아래(왼쪽·오른쪽) 변 손잡이를 빼고 모서리만 (px) */
const SIDE_HANDLE_MIN_PX = 64;
/** 상자가 이보다 낮으면(좁으면) 위·아래(왼쪽·오른쪽) 변 손잡이도 뺀다 — 한 줄 상자에서 그 손잡이가 몸통 가운데를 덮어 끌면 옮겨지지 않고 크기가 바뀌었다 (v0.52) */
const SIDE_HANDLE_THICK_PX = 40;
/** 가장 작은 상자 (페이지 대비) */
const MIN_W = 0.04;
const MIN_H = 0.02;

/** 크기 손잡이: 네 변 가운데 · 네 모서리 (v0.29, 0.28까지는 오른쪽·아래·오른쪽 아래만) */
type HandleMode = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
const HANDLES: HandleMode[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const HANDLE_NAMES: Record<HandleMode, string> = { n: "위", s: "아래", e: "오른쪽", w: "왼쪽", ne: "오른쪽 위", nw: "왼쪽 위", se: "오른쪽 아래", sw: "왼쪽 아래" };

/**
 * 애니메이션 (v0.26 · 쪽지 v0.28): 쪽지가 떼어지며 상자가 펼쳐지는 시간 · 다시 접히는 시간 · 미리 보기에서 접힌 채 보여 주는 시간 ·
 * 다 친 뒤 커서가 깜빡이는 시간 · 베일이 걷히는 시간 · 다시 씌우는 시간 · 미리 보기의 형광펜이 남아 있는 시간
 */
const UNFOLD_MS = 520;
const REFOLD_MS = 360;
const PREVIEW_FOLDED_MS = 800;
const CARET_LINGER_MS = 650;
const LIFT_MS = 620;
const COVER_MS = 320;
const PREVIEW_MARK_MS = 2200;
/** 강조를 부르는 톡 누름: 이만큼 안 움직이고 이 시간 안에 뗌 */
const TAP_SLOP = 10;
const TAP_MS = 600;

/** 펼치는 중 · 접는 중 · (미리 보기) 접힌 채 기다리는 중 · 베일 걷는 중 · 베일 씌우는 중 */
interface Play {
  id: string;
  dir: "fold" | "open" | "close" | "lift" | "cover";
  typing: boolean;
  /** 다 펼친 뒤 부를 강조 */
  emphasis?: BoxEmphasis;
  /** 텍스트 모드의 미리 보기 (강의 모드의 펼친 상태는 바꾸지 않음) */
  preview?: boolean;
}

/**
 * 손잡이로 끈 만큼 상자 자리·크기 (페이지 대비, v0.29): 끈 쪽 변만 움직이고 맞은편 변은 그대로.
 * 페이지 밖으로 나가지 않고, 가장 작은 크기(MIN_W·MIN_H)보다 작아지지 않는다
 */
export function resizeFrame(r: { x: number; y: number; w0: number; h0: number }, mode: string, dx: number, dy: number): { x: number; y: number; w: number; h: number } {
  const right = r.x + r.w0;
  const bottom = r.y + r.h0;
  let x = r.x;
  let y = r.y;
  let w = r.w0;
  let h = r.h0;
  if (mode.includes("e")) w = clamp(r.w0 + dx, MIN_W, 1 - r.x);
  if (mode.includes("w")) {
    x = clamp(r.x + dx, 0, right - MIN_W);
    w = right - x;
  }
  if (mode.includes("s")) h = clamp(r.h0 + dy, MIN_H, 1 - r.y);
  if (mode.includes("n")) {
    y = clamp(r.y + dy, 0, bottom - MIN_H);
    h = bottom - y;
  }
  return { x, y, w, h };
}

/** 상자마다 조금씩 다르게 기운 쪽지 (-4.5° ~ 4.5°, id로 정해져 늘 같음) */
function noteTilt(id: string): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return ((Math.abs(h) % 7) - 3) * 1.5;
}

// 페이지 위 텍스트 상자·하이퍼링크 층 (필기층 위). 평소에는 링크만 누를 수 있고 나머지는 필기가 지나간다.
export function BoxLayer(props: Props) {
  const { page, pages, hidden, size, editMode, selectedId, editingId } = props;
  const layerRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    id: string;
    pointer: number;
    sx: number;
    sy: number;
    dx: number;
    dy: number;
    moved: boolean;
    grip?: boolean;
    /** 잠긴 상자 (v0.57): 옮기지 않고 톡만 본다 */
    locked?: boolean;
    /** 입력 중인 상자의 몸통을 누름 (v0.52): 누른 시각과 그때의 입력 칸 고른 자리 (옮기면 되돌린다) */
    typing?: { t: number; start: number; end: number; dir: "forward" | "backward" | "none" };
  } | null>(null);
  const [dragPos, setDragPos] = useState<{ id: string; x: number; y: number } | null>(null);
  const resize = useRef<{ id: string; pointer: number; mode: HandleMode; w0: number; h0: number; x: number; y: number; px: number; py: number } | null>(null);
  /** 고른 화살표의 끝·휘기 손잡이를 끄는 중 (페이지 px) */
  const [arrowDrag, setArrowDrag] = useState<{ id: string; kind: "end" | "bend"; pointer: number; x: number; y: number; moved: boolean } | null>(null);
  const [liveSize, setLiveSize] = useState<{ id: string; x: number; y: number; w: number; h: number } | null>(null);
  /** 애니메이션 상자를 펼치거나 접는 중 (v0.26) */
  const [play, setPlay] = useState<Play | null>(null);
  /** 고른 상자 막대에서 연 창 (애니메이션 창이면 접힌 쪽지를 미리 보여 준다) */
  const [boxPanel, setBoxPanel] = useState<{ id: string; panel: ToolbarPanel } | null>(null);
  useEffect(() => setBoxPanel(null), [selectedId]);
  /** 글을 입력하는 칸 (v0.48: 막대에서 서식을 바꾸는 동안에도 입력 칸에 커서·고른 글자가 그대로) */
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  /** 입력 칸에서 고른 글자 (v0.48: 글자색을 고른 글자에만 칠할 때·막대에 고른 글자 색을 보일 때) */
  const [sel, setSel] = useState<{ id: string; start: number; end: number } | null>(null);
  const editingIdRef = useRef(editingId);
  editingIdRef.current = editingId;
  /** 입력 칸의 지금 고른 글자를 읽어 둔다 (같으면 그대로 — 다시 그리지 않게) */
  const readSel = useCallback(() => {
    const t = taRef.current;
    const id = editingIdRef.current;
    if (!t || !id) return setSel(null);
    const next = { id, start: t.selectionStart, end: t.selectionEnd };
    setSel((prev) => (prev && prev.id === next.id && prev.start === next.start && prev.end === next.end ? prev : next));
  }, []);
  // S펜으로 끌거나 길게 눌러 고른 것도 따라간다 (입력하는 동안만)
  useEffect(() => {
    if (!editingId) {
      setSel(null);
      return;
    }
    const on = () => {
      if (document.activeElement === taRef.current) readSel();
    };
    document.addEventListener("selectionchange", on);
    return () => document.removeEventListener("selectionchange", on);
  }, [editingId, readSel]);
  /** 입력 끝내기: 입력 칸에서 빠져나가면 평소처럼 onEndEdit (빈 상자는 지움) */
  const finishEdit = () => {
    const ta = taRef.current;
    if (ta && document.activeElement === ta) ta.blur();
    else if (editingId) props.onEndEdit(editingId);
  };
  const heightRatio = size.height / Math.max(1, size.width);
  // 앱에 넣은 글꼴은 쓰는 글자 묶음을 그때그때 받아 오므로, 다 받으면 다시 재서 그린다
  const fontsV = useFontsVersion();
  // 기본 맞춤 (v0.67.2): 그린 뒤 화면에 그려진 줄 폭으로 양쪽을 맞춘다 (바뀐 상자만)
  useLayoutEffect(() => {
    if (layerRef.current) justifyBoxes(layerRef.current);
  });

  // 이미지 끌기 (v0.52, 텍스트 모드)
  const grab = useRef<{ id: string; pointer: number; sx: number; sy: number; x0: number; y0: number; w: number; h: number; moved: boolean; locked?: boolean; last?: { x: number; y: number } } | null>(null);
  // 길게 누르기로 메뉴가 열리면 누르고 있던 상자는 고르기·고치기로 넘어가지 않는다 (이미지도)
  useEffect(() => {
    const onLongPress = () => {
      drag.current = null;
      setDragPos(null);
      if (grab.current?.moved) props.onGrabLive?.(null);
      grab.current = null;
    };
    window.addEventListener("lessondeck:longpress", onLongPress);
    return () => window.removeEventListener("lessondeck:longpress", onLongPress);
  }, []);

  // 확대 중이면 화면상 크기가 다르므로 늘 실제 위치로 비율을 잰다
  const toRatio = (clientX: number, clientY: number) => {
    const r = layerRef.current!.getBoundingClientRect();
    return { x: (clientX - r.left) / r.width, y: (clientY - r.top) / r.height };
  };

  const boxes = boxesOf(page).filter((b) => !(b.role === "back" && isDangling(b, pages)));
  // 끌어 옮기는 중인 팝업 아이콘 (화살표가 따라가게, v0.52)
  const liveIcon = useLiveIcon();
  // 확대 배율 (v0.55): 손잡이는 화면에서 같은 크기라, 작은 상자인지는 화면 크기로 본다
  const zoom = useSettledZoom();

  // ── 애니메이션 (v0.26 · v0.28): 강의 모드에서 쪽지로 접혀 있다가 누르면 쪽지가 떼어지며 펼쳐지고, 글자가 입력되듯 나온다 ──
  const foldable = (b: TextBox) => b.anim?.reveal === "fold" && !b.link && !b.veil;
  /** 지금 쪽지로 접혀 보이는 상자: 강의 모드에서 아직 펼치지 않은 것, 미리 보기의 접힌 때 */
  const isFolded = (b: TextBox) => foldable(b) && (play?.id === b.id ? play.dir === "fold" : !!props.lecture && !editMode && !props.revealed?.has(b.id));
  /** 강의 모드에서 아직 걷지 않은 베일 (씌우는 중 포함) */
  const isVeiled = (b: TextBox) => !!b.veil && (!!props.lecture || !!props.studied?.includes(b.id)) && !editMode && (!props.revealed?.has(b.id) || (play?.id === b.id && play.dir === "cover"));
  const onRevealRef = useRef(props.onReveal);
  onRevealRef.current = props.onReveal;
  const openBox = (b: TextBox) => {
    onRevealRef.current?.(b.id, true);
    setPlay({ id: b.id, dir: "open", typing: !!b.anim?.typing, emphasis: b.anim?.emphasis });
  };
  const liftVeil = (b: TextBox) => {
    onRevealRef.current?.(b.id, true);
    setPlay({ id: b.id, dir: "lift", typing: false });
  };
  const coverVeil = (b: TextBox) => {
    onRevealRef.current?.(b.id, false);
    setPlay({ id: b.id, dir: "cover", typing: false });
  };

  const doneReq = useRef(props.veilReq);
  useEffect(() => {
    const req = props.veilReq;
    if (!req || req === doneReq.current) return;
    doneReq.current = req;
    const list = boxes.filter((b) => b.veil && req.ids.includes(b.id));
    for (const b of list) (req.open ? liftVeil : coverVeil)(b);
  });

  // ── 강조 (v0.28): 형광펜(칠해지고 남음, 다시 누르면 지움) · 통통 · 반짝 ──
  const [emph, setEmph] = useState<{ id: string; kind: "bounce" | "glow" } | null>(null);
  const [marked, setMarked] = useState<ReadonlySet<string>>(() => new Set());
  const markTimer = useRef(0);
  const emphasize = (id: string, kind: BoxEmphasis | undefined, preview = false) => {
    if (!kind) return;
    if (kind === "highlight") {
      setMarked((prev) => {
        const next = new Set(prev);
        if (next.has(id) && !preview) next.delete(id);
        else next.add(id);
        return next;
      });
      if (preview) {
        clearTimeout(markTimer.current);
        markTimer.current = window.setTimeout(() => setMarked((prev) => new Set([...prev].filter((x) => x !== id))), PREVIEW_MARK_MS);
      }
      return;
    }
    setEmph((e) => (e?.id === id ? e : { id, kind }));
  };
  // 강의 모드를 시작하거나 끝내면 칠한 형광펜은 지운다
  useEffect(() => {
    setMarked(new Set());
    setEmph(null);
  }, [props.lecture]);
  useEffect(() => () => clearTimeout(markTimer.current), []);

  // 펼치기(타자 없음)·접기·미리 보기의 접힌 때·베일 걷기/씌우기가 끝나면 다음으로. 타자는 다 치면 TypedText가 끝낸다
  useEffect(() => {
    if (!play) return;
    const ms = { fold: PREVIEW_FOLDED_MS, close: REFOLD_MS, lift: LIFT_MS, cover: COVER_MS, open: play.typing ? 0 : UNFOLD_MS }[play.dir];
    if (!ms) return;
    const t = window.setTimeout(() => {
      if (play.dir === "fold") return setPlay({ ...play, dir: "open" });
      if (play.dir === "close" && !play.preview) onRevealRef.current?.(play.id, false);
      setPlay(null);
      if (play.dir === "open") emphasize(play.id, play.emphasis, play.preview);
    }, ms);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play]);
  const finishTyping = (id: string) => {
    const p = play;
    if (p?.id !== id || p.dir !== "open") return;
    setPlay(null);
    emphasize(id, p.emphasis, p.preview);
  };

  // 강의 모드: 강조가 있는 상자를 손가락(마우스)으로 톡 누르면 강조. 상자는 필기가 지나가야 하므로 누름을 가로채지 않고 자리로 찾는다
  const tapTargets = useRef<{ boxes: TextBox[]; rects: Map<string, Rect>; folded: (b: TextBox) => boolean; emphasize: typeof emphasize }>(null!);
  useEffect(() => {
    if (!props.lecture) return;
    let tap: { id: number; x: number; y: number; t: number } | null = null;
    const down = (e: PointerEvent) => {
      tap = pointerKind(e) === "pen" || !e.isPrimary ? null : { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
    };
    const up = (e: PointerEvent) => {
      const t = tap;
      tap = null;
      if (!t || t.id !== e.pointerId || Math.hypot(e.clientX - t.x, e.clientY - t.y) > TAP_SLOP || performance.now() - t.t > TAP_MS) return;
      // 손바닥(v0.32) 끝이 스친 것은 톡이 아니다
      if (pointerKind(e) === "touch" && palmActive()) return;
      const target = e.target as Element | null;
      // 쪽지·베일·단추·팝업 그림·넘기기 바 같은 것을 누른 것은 빼고
      if (target?.closest?.(".tb-note, .tb-veil, .tb-refold, .popup-icon, .popup-backdrop, .popup-frame, .spotlight-tools") || (target?.closest?.("[data-no-gesture]") && !target.closest(".text-box"))) return;
      const layer = layerRef.current;
      if (!layer) return;
      const lr = layer.getBoundingClientRect();
      const { boxes: list, rects: rs, folded, emphasize: go } = tapTargets.current;
      const x = ((e.clientX - lr.left) * size.width) / Math.max(1, lr.width);
      const y = ((e.clientY - lr.top) * size.height) / Math.max(1, lr.height);
      for (let i = list.length - 1; i >= 0; i--) {
        const b = list[i];
        const r = rs.get(b.id);
        if (!b.anim?.emphasis || b.veil || b.link || folded(b) || !r) continue;
        if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return go(b.id, b.anim.emphasis);
      }
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
    };
  }, [props.lecture, size.width, size.height]);

  // ── 베일 그리기 (v0.28): 텍스트 모드에서 끌어 그 자리를 덮는 베일 ──
  const band = useRef<{ pointer: number; x0: number; y0: number } | null>(null);
  const [bandRect, setBandRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  // 손가락 톡인지 (v0.52): 빈 곳을 끈 손가락은 스크롤·두 손가락은 확대라, 그 뒤의 click으로 상자·베일을 만들지 않는다
  const tapGuard = useRef({ x: 0, y: 0, n: 0, multi: false });
  const fingerTapOk = (e: React.MouseEvent) => {
    if ((e.nativeEvent as PointerEvent).pointerType !== "touch") return true;
    const g = tapGuard.current;
    return !g.multi && Math.hypot(e.clientX - g.x, e.clientY - g.y) <= TAP_SLOP;
  };
  const onBandDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") {
      const g = tapGuard.current;
      if (e.isPrimary) Object.assign(g, { x: e.clientX, y: e.clientY, n: 0, multi: false });
      g.n++;
      if (g.n > 1) g.multi = true;
    }
    if (!editMode || !props.veilDraw || e.target !== e.currentTarget || e.button > 0) return;
    // 손가락은 스크롤·확대 (손가락 필기를 켰으면 펜처럼 끌어 그림). 손가락 톡은 click에서
    if (e.pointerType === "touch" && !props.fingerDraw) return;
    const p = toRatio(e.clientX, e.clientY);
    band.current = { pointer: e.pointerId, x0: clamp(p.x, 0, 1), y0: clamp(p.y, 0, 1) };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 잡을 수 없는 포인터면 그냥 둔다
    }
  };
  const onBandMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = band.current;
    if (!g || g.pointer !== e.pointerId) return;
    const p = toRatio(e.clientX, e.clientY);
    const x1 = clamp(p.x, 0, 1);
    const y1 = clamp(p.y, 0, 1);
    setBandRect({ x: Math.min(g.x0, x1), y: Math.min(g.y0, y1), w: Math.abs(x1 - g.x0), h: Math.abs(y1 - g.y0) });
  };
  const onBandUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") tapGuard.current.n = Math.max(0, tapGuard.current.n - 1);
    const g = band.current;
    if (!g || g.pointer !== e.pointerId) return;
    band.current = null;
    const r = bandRect;
    setBandRect(null);
    if (e.type !== "pointerup") return;
    const dragged = r && r.w * size.width > 8 && r.h * size.height > 8;
    // 톡 누름: 고른 것이 있으면 고르기만 풀고, 아니면 그 자리에 기본 크기 베일
    if (!dragged && (selectedId || props.selectedArrow)) {
      props.onSelect(null);
      props.onSelectArrow(null);
      return;
    }
    props.onCreateVeil?.(dragged ? r! : { x: g.x0, y: g.y0, w: 0, h: 0 });
  };

  const onLayerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!editMode || e.target !== e.currentTarget) return;
    if (!fingerTapOk(e)) return;
    if (props.veilDraw) {
      // 베일 그리기의 손가락 톡 (손가락은 끌면 스크롤이라 끌어 그리기 대신): 고른 것이 있으면 풀고, 아니면 그 자리에 기본 크기 베일
      if ((e.nativeEvent as PointerEvent).pointerType !== "touch" || props.fingerDraw) return;
      if (selectedId || props.selectedArrow) {
        props.onSelect(null);
        props.onSelectArrow(null);
        return;
      }
      const p = toRatio(e.clientX, e.clientY);
      props.onCreateVeil?.({ x: clamp(p.x, 0, 1), y: clamp(p.y, 0, 1), w: 0, h: 0 });
      return;
    }
    // 화살표 끝을 기다리는 중: 누른 곳을 가리키는 화살표 (줄 그은 곳·그림 등 아무 곳)
    if (props.connectFrom) {
      const p = toRatio(e.clientX, e.clientY);
      // 팝업 그림 아이콘을 누르면 그 그림으로 잇는다 (v0.52, 아이콘 층은 이때 누름이 지나간다). 시작 그림을 다시 누르면 그만
      const icon = iconAt(p.x * size.width, p.y * size.height);
      if (icon === props.connectFrom) props.onCancelConnect();
      else if (icon) props.onConnect(icon);
      else props.onConnect([clamp(p.x, 0, 1), clamp(p.y, 0, 1)]);
      return;
    }
    // 화살표를 골랐으면 놓기만
    if (props.selectedArrow) {
      props.onSelectArrow(null);
      return;
    }
    // 고른 상자가 있으면 이번 누름은 고르기만 푼다 (이미 지워진 상자면 바로 새로 만든다)
    if (boxes.some((b) => b.id === selectedId || b.id === editingId)) {
      props.onSelect(null);
      return;
    }
    if (props.onPickAt?.(e.clientX, e.clientY)) return;
    const p = toRatio(e.clientX, e.clientY);
    // 누른 곳이 첫 줄 가운데쯤 오도록
    const lineRatio = (props.size.width * 0.024 * 1.3) / Math.max(1, props.size.height);
    props.onCreate(clamp(p.x, 0, 0.95), clamp(p.y - lineRatio / 2, 0, 0.97));
  };

  const onGrabDown = (g: StickerGrab, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button > 0) return;
    e.stopPropagation();
    grab.current = { id: g.id, pointer: e.pointerId, sx: e.clientX, sy: e.clientY, x0: g.x, y0: g.y, w: g.width / size.width, h: g.height / size.height, moved: false, locked: g.locked };
    // 잠긴 그림 (v0.57): 옮기지 않는다 — 손가락은 그대로 스크롤·확대, 톡은 알림. 끌다가 빈 곳에서 떼도 새 상자가 생기지 않게 잡아는 둔다
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 잡을 수 없는 포인터면 그냥 둔다
    }
  };
  const onGrabMove = (e: ReactPointerEvent<HTMLElement>) => {
    const g = grab.current;
    if (!g || g.pointer !== e.pointerId) return;
    if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < DRAG_SLOP) return;
    if (g.locked) {
      grab.current = null;
      return;
    }
    g.moved = true;
    const r = layerRef.current!.getBoundingClientRect();
    // 가운데가 페이지 밖으로 나가지 않게
    const x = clamp(g.x0 + (e.clientX - g.sx) / Math.max(1, r.width), -g.w / 2, 1 - g.w / 2);
    const y = clamp(g.y0 + (e.clientY - g.sy) / Math.max(1, r.height), -g.h / 2, 1 - g.h / 2);
    g.last = { x, y };
    props.onGrabLive?.({ id: g.id, x, y });
  };
  const onGrabUp = (e: ReactPointerEvent<HTMLElement>) => {
    const g = grab.current;
    if (!g || g.pointer !== e.pointerId) return;
    grab.current = null;
    if (g.moved) {
      if (g.last && e.type === "pointerup") props.onGrabMove?.(g.id, g.last.x, g.last.y);
      props.onGrabLive?.(null);
      return;
    }
    // 톡: 그 이미지를 고른다 (예전처럼)
    if (e.type === "pointerup") props.onPickAt?.(e.clientX, e.clientY);
  };

  const onBoxDown = (b: TextBox, e: ReactPointerEvent<HTMLElement>) => {
    if (!editMode || e.button > 0) return;
    if (b.locked) {
      // 잠긴 상자 (v0.57): 잡지 않는다 — 손가락은 그대로 스크롤·확대, 톡은 알림(화살표로 잇는 중이면 잇기)
      drag.current = { id: b.id, pointer: e.pointerId, sx: e.clientX, sy: e.clientY, dx: 0, dy: 0, moved: false, locked: true };
      e.stopPropagation();
      // 잡아 둔다: 끌다가 빈 곳에서 떼도 그 클릭으로 새 상자가 생기지 않게 (손가락 스크롤·확대는 그대로)
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // 잡을 수 없는 포인터면 그냥 둔다
      }
      return;
    }
    if (editingId === b.id) {
      // 입력 중 (v0.52): 바로 끌면 상자를 옮기고, 잠깐(HOLD_SELECT_MS) 누른 채 끌면 글자 고르기(브라우저 그대로), 톡은 커서.
      // 0.51까지는 입력 중인 상자는 옮기기 손잡이로만 옮길 수 있어, 텍스트 모드에서 만든 상자(바로 입력 중)를 끌어도 움직이지 않았다
      if ((e.target as Element).closest(".box-toolbar, .tb-handle, .tb-move")) return;
      const ta = taRef.current;
      if (!ta) return;
      const p = toRatio(e.clientX, e.clientY);
      drag.current = {
        id: b.id,
        pointer: e.pointerId,
        sx: e.clientX,
        sy: e.clientY,
        dx: p.x - b.x,
        dy: p.y - b.y,
        moved: false,
        typing: { t: performance.now(), start: ta.selectionStart, end: ta.selectionEnd, dir: ta.selectionDirection ?? "none" },
      };
      return;
    }
    const p = toRatio(e.clientX, e.clientY);
    drag.current = { id: b.id, pointer: e.pointerId, sx: e.clientX, sy: e.clientY, dx: p.x - b.x, dy: p.y - b.y, moved: false };
    // 빨리 끌어도 손가락·펜이 작은 상자 밖으로 빠지지 않게 바로 잡는다
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 잡을 수 없는 포인터면 그냥 둔다
    }
    e.stopPropagation();
  };

  const onBoxMove = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < DRAG_SLOP) return;
      if (d.locked) {
        drag.current = null;
        return;
      }
      if (d.typing && performance.now() - d.typing.t > HOLD_SELECT_MS) {
        // 잠깐 누른 뒤 끈 것: 글자 고르기
        drag.current = null;
        return;
      }
      d.moved = true;
      if (d.typing) {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // 잡을 수 없는 포인터면 그냥 둔다
        }
      } else props.onSelect(d.id);
    }
    // 입력 중인 상자를 끄는 동안 브라우저가 끌어 고른 글자는 누르기 전 자리로
    if (d.typing) {
      const ta = taRef.current;
      if (ta && (ta.selectionStart !== d.typing.start || ta.selectionEnd !== d.typing.end)) ta.setSelectionRange(d.typing.start, d.typing.end, d.typing.dir);
      e.preventDefault();
    }
    const p = toRatio(e.clientX, e.clientY);
    setDragPos({ id: d.id, x: clamp(p.x - d.dx, 0, 0.98), y: clamp(p.y - d.dy, 0, 0.98) });
  };

  const onBoxUp = (b: TextBox, e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    if (d.locked) {
      if (e.type !== "pointerup") return;
      if (props.connectFrom) {
        if (b.id !== props.connectFrom) props.onConnect(b.id);
        else props.onCancelConnect();
      } else props.onLockedTap?.(b.id);
      return;
    }
    if (d.moved) {
      if (dragPos && dragPos.id === b.id) props.onMove(b.id, dragPos.x, dragPos.y);
      setDragPos(null);
      const ta = taRef.current;
      if (d.typing && ta) {
        ta.setSelectionRange(d.typing.start, d.typing.end, d.typing.dir);
        if (document.activeElement !== ta) ta.focus({ preventScroll: true });
      }
      return;
    }
    // 입력 중인 상자를 톡: 커서 (브라우저 그대로)
    if (d.typing) return;
    // 옮기기 손잡이를 톡 누른 것은 아무 일도 하지 않는다
    if (e.type !== "pointerup" || d.grip) return;
    // 화살표로 잇는 중: 누른 상자로 잇는다 (시작 상자를 다시 누르면 그만)
    if (props.connectFrom) {
      if (b.id !== props.connectFrom) props.onConnect(b.id);
      else props.onCancelConnect();
      return;
    }
    // 고른 상자를 한 번 더 누르면 글 고치기
    if (selectedId === b.id) props.onStartEdit(b.id);
    else props.onSelect(b.id);
  };

  /**
   * 옮기기 손잡이 (v0.50.1): 상자 옆 동그란 손잡이를 끌면 상자를 옮긴다 — 글을 입력하는 중에도(입력 칸의 커서·키보드 그대로),
   * 작아서 몸통을 잡기 어려운 상자도. 몸통을 끌어 옮기는 것도 그대로
   */
  const onGripDown = (b: TextBox, e: ReactPointerEvent<HTMLElement>) => {
    e.stopPropagation();
    // 입력 칸에서 포커스가 빠지지 않게 (입력이 끝나지 않게)
    e.preventDefault();
    if (e.button > 0) return;
    const p = toRatio(e.clientX, e.clientY);
    drag.current = { id: b.id, pointer: e.pointerId, sx: e.clientX, sy: e.clientY, dx: p.x - b.x, dy: p.y - b.y, moved: false, grip: true };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 잡을 수 없는 포인터면 그냥 둔다
    }
  };

  // 크기 손잡이 (v0.29): 네 변·네 모서리. 끈 쪽 변만 움직이고 맞은편 변은 그대로. 글은 새 폭에서 줄바꿈, 글자 크기는 그대로
  const onHandleDown = (b: TextBox, mode: HandleMode, e: ReactPointerEvent<HTMLElement>) => {
    e.stopPropagation();
    // 입력하는 중이면 입력 칸에서 포커스가 빠지지 않게 (v0.50.1)
    e.preventDefault();
    if (e.button > 0) return;
    // 크기가 정해지지 않은 상자는 지금 보이는 크기에서 시작한다
    const el = (e.currentTarget as HTMLElement).closest(".text-box") as HTMLElement;
    const w0 = b.w ?? el.offsetWidth / size.width;
    const h0 = b.h ?? el.offsetHeight / size.height;
    const p0 = toRatio(e.clientX, e.clientY);
    resize.current = { id: b.id, pointer: e.pointerId, mode, w0, h0, x: b.x, y: b.y, px: p0.x, py: p0.y };
    setLiveSize({ id: b.id, x: b.x, y: b.y, w: w0, h: h0 });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 잡을 수 없는 포인터면 그냥 둔다
    }
  };

  const onHandleMove = (e: ReactPointerEvent<HTMLElement>) => {
    const r = resize.current;
    if (!r || r.pointer !== e.pointerId) return;
    e.stopPropagation();
    const p = toRatio(e.clientX, e.clientY);
    setLiveSize({ id: r.id, ...resizeFrame(r, r.mode, p.x - r.px, p.y - r.py) });
  };

  const onHandleUp = (b: TextBox, e: ReactPointerEvent<HTMLElement>) => {
    const r = resize.current;
    if (!r || r.pointer !== e.pointerId) return;
    e.stopPropagation();
    resize.current = null;
    if (liveSize && liveSize.id === b.id) props.onBoxSize(b.id, { x: liveSize.x, y: liveSize.y, w: liveSize.w, h: liveSize.h });
    setLiveSize(null);
  };

  // 화살표가 이을 상자 자리 (끄는 중·크기를 바꾸는 중의 모양 그대로)
  const rects = new Map<string, Rect>();
  for (const b of boxes) {
    const pos = dragPos?.id === b.id ? dragPos : liveSize?.id === b.id ? liveSize : b;
    const live = liveSize?.id === b.id ? { ...b, w: liveSize.w, h: liveSize.h } : b;
    const label = boxLabel(b, pages, hidden);
    rects.set(b.id, boxRectPx({ ...live, x: pos.x, y: pos.y }, editingId === b.id ? b.text || label : label, size));
  }
  // 팝업 그림 아이콘도 화살표 끝이 된다 (v0.52): 고치는 중·끄는 중의 자리 그대로
  const icons: string[] = [];
  for (const s0 of page.stickers ?? []) {
    const s1 = props.liveSticker?.id === s0.id ? props.liveSticker : s0;
    const s = liveIcon?.id === s0.id ? { ...s1, x: liveIcon.x, y: liveIcon.y } : s1;
    const r = popupIconRectPx(s, size);
    if (!r) continue;
    rects.set(s0.id, r);
    icons.push(s0.id);
  }
  const arrows = arrowsOf(page);
  const lineW = (3 * size.width) / 1000;
  const inside = (r: Rect | undefined, x: number, y: number) => !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  /** (x, y)(페이지 px)에 있는 팝업 아이콘 (위에 그린 것부터) */
  const iconAt = (x: number, y: number) => {
    for (let i = icons.length - 1; i >= 0; i--) if (inside(rects.get(icons[i]), x, y)) return icons[i];
    return null;
  };
  /** (x, y)(페이지 px)에 있는 상자·팝업 아이콘 (위에 있는 것부터 — 아이콘이 상자 위, 시작 것 빼고) */
  const boxAt = (x: number, y: number, except: string) => {
    for (let i = icons.length - 1; i >= 0; i--) if (icons[i] !== except && inside(rects.get(icons[i]), x, y)) return icons[i];
    for (let i = boxes.length - 1; i >= 0; i--) {
      if (boxes[i].id !== except && inside(rects.get(boxes[i].id), x, y)) return boxes[i].id;
    }
    return null;
  };
  /** 끄는 중이면 그 모양 그대로: 끝은 손가락 밑의 상자나 그 자리, 휘기는 손잡이 자리로 */
  const liveArrow = (a: BoxArrow): { shape: ArrowShape | null; bend: number; target: ArrowTarget | null } => {
    const ends = arrowEnds(a, rects, size);
    if (!ends) return { shape: null, bend: 0, target: null };
    let target: Rect | [number, number] = ends.target;
    let bend = a.bend ?? 0;
    let to: ArrowTarget | null = null;
    if (arrowDrag?.id === a.id && arrowDrag.moved) {
      if (arrowDrag.kind === "end") {
        const hit = boxAt(arrowDrag.x, arrowDrag.y, a.from);
        target = hit ? rects.get(hit)! : [arrowDrag.x, arrowDrag.y];
        to = hit ?? [clamp(arrowDrag.x / size.width, 0, 1), clamp(arrowDrag.y / size.height, 0, 1)];
      } else {
        // 휘기의 기준은 그려지는 곧은 선 (시작 상자 테두리 → 끝, v0.47.2)
        const chord = arrowChord(ends.from, ends.target);
        if (chord) bend = cleanBend(bendFromHandle(chord[0], chord[1], arrowDrag.x, arrowDrag.y)) ?? 0;
      }
    }
    return { shape: arrowShape(ends.from, target, lineW, a.both, bend, a.head ?? "tri", !!a.rev), bend, target: to };
  };
  // 접힌 상자에 닿은 화살표는 펼칠 때까지 감추고, 펼치는 상자의 화살표는 펼친 뒤 그려 나간다 (v0.26)
  const veiled = new Set(boxes.filter((b) => isFolded(b) || (play?.id === b.id && play.dir === "close")).map((b) => b.id));
  const growing = (a: BoxArrow) => play?.dir === "open" && (a.from === play.id || a.to === play.id);
  tapTargets.current = { boxes, rects, folded: isFolded, emphasize };
  const shapes = arrows.flatMap((a) => {
    if (veiled.has(a.from) || (a.to && veiled.has(a.to))) return [];
    const { shape } = liveArrow(a);
    return shape ? [{ arrow: a, shape }] : [];
  });
  const pickedArrow = editMode && props.selectedArrow ? arrows.find((a) => a.id === props.selectedArrow) : undefined;
  const picked = pickedArrow ? shapes.find((s) => s.arrow.id === pickedArrow.id) : undefined;

  // 고른 화살표의 손잡이: 끝(다른 상자에 놓으면 그 상자로 이음, 아니면 그 자리를 가리킴) · 가운데(휘기)
  const onArrowHandleDown = (a: BoxArrow, kind: "end" | "bend", e: ReactPointerEvent<HTMLElement>) => {
    e.stopPropagation();
    e.preventDefault();
    if (e.button > 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 잡을 수 없는 포인터면 그냥 둔다
    }
    const p = toRatio(e.clientX, e.clientY);
    setArrowDrag({ id: a.id, kind, pointer: e.pointerId, x: p.x * size.width, y: p.y * size.height, moved: false });
  };
  const onArrowHandleMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (!arrowDrag || arrowDrag.pointer !== e.pointerId) return;
    e.stopPropagation();
    const p = toRatio(e.clientX, e.clientY);
    const x = clamp(p.x, 0, 1) * size.width;
    const y = clamp(p.y, 0, 1) * size.height;
    // 손잡이를 톡 누르기만 한 것은 바꾸지 않는다 (손떨림 몇 px)
    const moved = arrowDrag.moved || Math.hypot(x - arrowDrag.x, y - arrowDrag.y) > DRAG_SLOP;
    if (moved) setArrowDrag({ ...arrowDrag, x, y, moved });
  };
  const onArrowHandleUp = (a: BoxArrow, e: ReactPointerEvent<HTMLElement>) => {
    if (!arrowDrag || arrowDrag.pointer !== e.pointerId) return;
    e.stopPropagation();
    const live = liveArrow(a);
    setArrowDrag(null);
    if (e.type !== "pointerup" || !live.shape || !arrowDrag.moved) return;
    if (arrowDrag.kind === "end" && live.target) props.onArrowEnd(a.id, live.target);
    else if (arrowDrag.kind === "bend" && (live.bend || undefined) !== a.bend) props.onArrowPatch(a.id, { bend: live.bend || undefined });
  };

  return (
    <div
      ref={layerRef}
      className={`box-layer${editMode ? " edit" : ""}${props.connectFrom ? " connecting" : ""}${editMode && props.veilDraw ? " veil-draw" : ""}`}
      data-no-gesture={editMode || undefined}
      data-finger-pan={editMode || undefined}
      onClick={onLayerClick}
      onPointerDown={onBandDown}
      onPointerMove={onBandMove}
      onPointerUp={onBandUp}
      onPointerCancel={onBandUp}
    >
      {bandRect && (
        <div
          className="veil-band"
          style={{ left: bandRect.x * size.width, top: bandRect.y * size.height, width: bandRect.w * size.width, height: bandRect.h * size.height }}
        />
      )}
      {editMode &&
        props.grabs?.map((g) => (
          <div
            key={g.id}
            className={`sticker-grab${g.locked ? " locked" : ""}`}
            data-no-gesture
            data-finger-pan={g.locked || undefined}
            data-sticker-id={g.id}
            aria-label={g.locked ? "잠긴 이미지" : "이미지 (끌어서 옮기기 · 눌러서 고르기)"}
            style={{ left: g.left, top: g.top, width: g.width, height: g.height, transform: g.angle ? `rotate(${g.angle}rad)` : undefined }}
            onPointerDown={(e) => onGrabDown(g, e)}
            onPointerMove={onGrabMove}
            onPointerUp={onGrabUp}
            onPointerCancel={onGrabUp}
            onClick={(e) => e.stopPropagation()}
          >
            {g.locked && (
              <span className="lock-badge" aria-hidden="true">
                <Lock size={12} strokeWidth={2.6} />
              </span>
            )}
          </div>
        ))}
      {shapes.length > 0 && (
        <svg className="arrow-layer" width={size.width} height={size.height} aria-hidden={!editMode}>
          {shapes.map(({ arrow: a, shape: s }) => {
            const d = arrowPathD(s);
            const grow = growing(a);
            return (
              <g key={a.id} data-arrow-id={a.id} className={grow ? "arrow-grow" : undefined} style={grow ? ({ "--grow-delay": `${UNFOLD_MS}ms` } as CSSProperties) : undefined}>
                {picked?.arrow.id === a.id && <path d={d} className="arrow-glow" strokeWidth={lineW + 10} />}
                <path d={d} className="arrow-line" pathLength={grow ? 1 : undefined} stroke={a.color} strokeWidth={lineW} strokeLinecap="round" fill="none" />
                {s.heads.fills.map((h, i) => (
                  <polygon key={`f${i}`} className="arrow-head" points={ptsAttr(h)} fill={a.color} stroke={a.color} strokeWidth={lineW * 0.4} strokeLinejoin="round" />
                ))}
                {s.heads.lines.map((h, i) => (
                  <polyline key={`l${i}`} className="arrow-head" points={ptsAttr(h)} fill="none" stroke={a.color} strokeWidth={lineW} strokeLinecap="round" strokeLinejoin="round" />
                ))}
                {editMode && !props.connectFrom && (
                  <path
                    d={d}
                    className="arrow-hit"
                    strokeWidth={Math.max(22, lineW * 7)}
                    aria-label="화살표"
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onSelectArrow(a.id);
                    }}
                  />
                )}
              </g>
            );
          })}
        </svg>
      )}
      {props.connectFrom && editMode && (
        <div className="connect-hint">
          화살표 끝을 둘 곳이나 이을 상자·팝업 그림을 누르세요
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              props.onCancelConnect();
            }}
          >
            그만
          </button>
        </div>
      )}
      {pickedArrow && (picked || arrowDrag?.id === pickedArrow.id) && (
        <>
          {(["bend", "end"] as const).map((kind) => {
            const dragging = arrowDrag?.id === pickedArrow.id && arrowDrag.kind === kind && arrowDrag.moved;
            const at = dragging ? [arrowDrag.x, arrowDrag.y] : picked ? (kind === "end" ? endHandleSpot(picked.shape, !!pickedArrow.to) : picked.shape.mid) : null;
            if (!at || (arrowDrag && arrowDrag.kind !== kind)) return null;
            return (
              <span
                key={kind}
                className={`arrow-handle ${kind}`}
                tabIndex={-1}
                style={{ left: at[0], top: at[1] }}
                role="slider"
                aria-label={kind === "end" ? "화살 끝 옮기기" : "화살표 휘기"}
                onPointerDown={(e) => onArrowHandleDown(pickedArrow, kind, e)}
                onPointerMove={onArrowHandleMove}
                onPointerUp={(e) => onArrowHandleUp(pickedArrow, e)}
                onPointerCancel={(e) => onArrowHandleUp(pickedArrow, e)}
              />
            );
          })}
        </>
      )}
      {picked && !arrowDrag && (
        <ArrowToolbar
          arrow={picked.arrow}
          at={{ x: picked.shape.mid[0], y: picked.shape.mid[1] }}
          avoid={endHandleSpot(picked.shape, !!picked.arrow.to)}
          pageWidth={size.width}
          onFlip={() => props.onArrowFlip(picked.arrow.id)}
          onBoth={() => props.onArrowPatch(picked.arrow.id, { both: !picked.arrow.both })}
          onColor={(color) => props.onArrowPatch(picked.arrow.id, { color })}
          onHead={(head) => props.onArrowPatch(picked.arrow.id, { head })}
          onDelete={() => props.onArrowDelete(picked.arrow.id)}
        />
      )}
      {boxes.map((b) => {
        const pos = dragPos?.id === b.id ? dragPos : liveSize?.id === b.id ? liveSize : b;
        const live = liveSize?.id === b.id ? { ...b, w: liveSize.w, h: liveSize.h } : b;
        const label = boxLabel(b, pages, hidden);
        const dangling = isDangling(b, pages);
        // 잠긴 상자 (v0.57)는 고르거나 고치지 않는다
        const editing = editingId === b.id && !b.locked;
        const selected = selectedId === b.id && editMode && !b.locked;
        const lockedHere = editMode && !!b.locked;
        // 줄은 직접 나눈다 (썸네일과 같은 결과). 크기가 정해진 상자는 글자 크기도 상자에 맞춘다
        const measure = measureFor(b);
        const layout = layoutBox({ ...live, x: pos.x }, editing ? b.text || label : label, heightRatio, measure);
        const fontSize = (layout.size * size.width) / 1000;
        const rect = rects.get(b.id)!;
        const note = noteOf(b.anim);
        const notePx = note.w * size.width;
        // 접힌 쪽지 (v0.28, 0.26은 두루마리 띠): 누르면 펼친다 (손가락·S펜). 필기층 위라 펜으로 눌러도 글씨가 되지 않는다
        if (isFolded(b)) {
          return (
            <button
              key={b.id}
              type="button"
              className="tb-note"
              data-no-gesture
              data-box-id={b.id}
              style={noteStyle(rect, notePx, note, b.id)}
              aria-label="접힌 쪽지 펼치기"
              title="눌러서 펼치기"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                if (play?.id !== b.id) openBox(b);
              }}
            >
              <NoteLabel note={note} px={notePx} />
            </button>
          );
        }
        // 베일 (v0.28): 강의 모드에서는 천으로 덮고, 누르면 걷힌다. 걷은 뒤에는 오른쪽 위 작은 단추로 다시 씌운다
        if (b.veil && (props.lecture || props.studied?.includes(b.id)) && !editMode) {
          const lifting = play?.id === b.id && play.dir === "lift";
          if (isVeiled(b) || lifting) {
            return (
              <button
                key={b.id}
                type="button"
                className={`tb-veil${lifting ? " lifting" : ""}${play?.id === b.id && play.dir === "cover" ? " dropping" : ""}`}
                data-no-gesture
                data-box-id={b.id}
                style={veilStyle(rect, b)}
                aria-label="베일 걷기"
                title="눌러서 걷기"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!lifting) liftVeil(b);
                }}
              >
                <VeilLabel b={b} rect={rect} />
              </button>
            );
          }
          return (
            <button
              key={b.id}
              type="button"
              className="tb-refold veil-refold"
              data-no-gesture
              style={{ left: rect.x + rect.w, top: rect.y }}
              aria-label="베일 다시 씌우기"
              title="다시 씌우기"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                coverVeil(b);
              }}
            >
              <EyeOff size={13} strokeWidth={2.6} aria-hidden="true" />
            </button>
          );
        }
        const playing = play?.id === b.id && (play.dir === "open" || play.dir === "close");
        const typingNow = playing && play!.dir === "open" && play!.typing;
        const playMs = play?.dir === "close" ? REFOLD_MS : UNFOLD_MS;
        // 서식 (v0.25): 글꼴·굵기·기울임·밑줄·줄 맞춤
        const ts = boxTextStyle(b);
        const textStyle = {
          fontFamily: ts.family,
          fontWeight: ts.weight,
          fontStyle: ts.italic ? "italic" : undefined,
          textAlign: b.align,
        } as const;
        const className = [
          "text-box",
          b.link && "link",
          b.role === "back" && "back",
          layout.fitted && "fitted",
          dangling && "dangling",
          selected && "selected",
          editing && "editing",
          props.connectFrom === b.id && "connect-from",
          b.underline && "underline",
          b.align && `align-${b.align}`,
          layout.fitted && `valign-${b.valign ?? "middle"}`,
          playing && "playing",
          playing && (play!.dir === "open" ? "unfolding" : "folding"),
          b.veil && "veil-box",
          marked.has(b.id) && "marked",
          emph?.id === b.id && `emph-${emph.kind}`,
          lockedHere && "locked",
          // 작은 상자 (v0.55): 모서리 손잡이는 바깥쪽만 잡혀 가운데를 끌면 옮겨진다
          selected && rect && Math.min(rect.w, rect.h) * zoom < COMPACT_FRAME_PX && "compact",
        ]
          .filter(Boolean)
          .join(" ");
        const style = {
          left: pos.x * size.width,
          top: pos.y * size.height,
          fontSize,
          color: b.color,
          ...textStyle,
          padding: `${layout.chrome.padY}em ${layout.chrome.padX}em`,
          ...(boxBackground(b) || boxBorder(b) ? { borderRadius: "0.25em" } : {}),
          ...(boxBackground(b) ? { background: boxBackground(b)! } : {}),
          ...(boxBorder(b) ? { boxShadow: `inset 0 0 0 ${boxBorder(b)!.em}em ${boxBorder(b)!.color}` } : {}),
          ...(layout.fitted ? { width: live.w! * size.width, height: live.h! * size.height } : {}),
          ...(playing ? ({ "--note-w": `${notePx}px`, "--play-ms": `${playMs}ms` } as CSSProperties) : {}),
          ...(b.veil ? ({ "--veil": b.veil.color, background: undefined, boxShadow: undefined } as CSSProperties) : {}),
        };
        const common = {
          className,
          style,
          "data-no-gesture": true,
          // 잠긴 상자는 손가락으로 끌면 스크롤·확대 (v0.57)
          "data-finger-pan": lockedHere || undefined,
          "data-box-id": b.id,
          onPointerDown: (e: ReactPointerEvent<HTMLElement>) => onBoxDown(b, e),
          onPointerMove: onBoxMove,
          onPointerUp: (e: ReactPointerEvent<HTMLElement>) => onBoxUp(b, e),
          onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => onBoxUp(b, e),
        };

        // 글자 일부 색 (v0.48)
        const spans = spansOf(b);
        const selInfo =
          editing && sel?.id === b.id && sel.end > sel.start
            ? { count: sel.end - sel.start, all: sel.start <= 0 && sel.end >= b.text.length, color: colorOfRange(spans, sel.start, sel.end, b.color) }
            : null;
        // 상자 막대 (v0.48: 글을 입력하는 동안에도 바로 — 서식·색을 바꾸려고 입력을 끝냈다 다시 누르지 않아도 됨)
        const toolbar = selected && !dragPos && !liveSize && !playing && (
          <BoxToolbar
            box={b}
            boxTop={pos.y * size.height}
            boxLeft={pos.x * size.width}
            pageWidth={size.width}
            editing={editing}
            onEdit={() => props.onStartEdit(b.id)}
            onDone={finishEdit}
            onLink={() => props.onLink(b.id)}
            onResize={(s) => props.onResize(b.id, s)}
            fittedSize={layout.size}
            onFontSize={(s) => props.onFontSize(b.id, s)}
            onFormat={(patch) => props.onFormat(b.id, patch)}
            selection={selInfo}
            onPress={readSel}
            onColor={(c) => {
              // 입력 칸에서 글자를 골랐으면 그 글자만 (v0.48)
              const t = taRef.current;
              if (editing && t && t.selectionEnd > t.selectionStart) props.onSpanColor(b.id, t.selectionStart, t.selectionEnd, c);
              else props.onColor(b.id, c);
            }}
            onBg={(bg) => props.onBg(b.id, bg)}
            onBorder={(border) => props.onBorder(b.id, border)}
            onAnim={(anim) => props.onAnim(b.id, anim)}
            onPreview={() => {
              if (foldable(b)) setPlay({ id: b.id, dir: "fold", typing: !!b.anim?.typing, emphasis: b.anim?.emphasis, preview: true });
              else emphasize(b.id, b.anim?.emphasis, true);
            }}
            onVeilColor={(c) => props.onVeilColor?.(b.id, c)}
            onLock={() => {
              if (editing) finishEdit();
              props.onLock?.(b.id);
            }}
            panel={boxPanel?.id === b.id ? boxPanel.panel : null}
            setPanel={(panel) => setBoxPanel(panel ? { id: b.id, panel } : null)}
            onStartConnect={() => {
              if (editing) finishEdit();
              props.onStartConnect(b.id);
            }}
            onCopy={() => {
              if (editing) finishEdit();
              props.onCopy(b.id);
            }}
            onCut={() => {
              if (editing) finishEdit();
              props.onCut(b.id);
            }}
            onDelete={() => {
              if (editing) finishEdit();
              props.onDelete(b.id);
            }}
          />
        );

        // 크기 손잡이 · 옮기기 손잡이 (v0.50.1: 글을 입력하는 중에도, 작은 상자는 변 손잡이를 빼 모서리끼리 겹치지 않게)
        // 화면 크기로 (v0.55: 손잡이는 확대해도 같은 크기)
        const boxW = rect.w * zoom;
        const boxH = rect.h * zoom;
        const sides = (mode: HandleMode) =>
          mode === "n" || mode === "s"
            ? boxW >= SIDE_HANDLE_MIN_PX && boxH >= SIDE_HANDLE_THICK_PX
            : mode === "e" || mode === "w"
              ? boxH >= SIDE_HANDLE_MIN_PX && boxW >= SIDE_HANDLE_THICK_PX
              : true;
        // 옮기기 손잡이는 상자 왼쪽 (페이지 왼쪽 끝에 붙은 상자는 오른쪽)
        const gripRight = pos.x * size.width < GRIP_PX + 16;
        // 끄는 동안에는 크기 손잡이를 감추고 옮기기 손잡이는 남긴다 (끄는 손잡이를 잡고 있으므로)
        const handles =
          selected && !playing ? (
            <>
              {/* 옮기는 자리 (v0.55): 고른(입력 중이 아닌) 상자 — 손가락 톡이 가까운 손잡이로 비켜 가지 않게. 입력 중에는 입력 칸이 그 자리 */}
              {!editing && <span className="move-pad" tabIndex={-1} aria-hidden="true" />}
              {!dragPos &&
                HANDLES.filter(sides).map((mode) => (
                  <span
                    key={mode}
                    className={`tb-handle ${mode}`}
                tabIndex={-1}
                    role="slider"
                    aria-label={`크기 ${HANDLE_NAMES[mode]}`}
                    onPointerDown={(e) => onHandleDown(b, mode, e)}
                    onMouseDown={(e) => e.preventDefault()}
                    onPointerMove={onHandleMove}
                    onPointerUp={(e) => onHandleUp(b, e)}
                    onPointerCancel={(e) => onHandleUp(b, e)}
                  />
                ))}
              {!liveSize && (!dragPos || dragPos.id === b.id) && (
                <span
                  className={`tb-move${gripRight ? " right" : ""}`}
                tabIndex={-1}
                  role="button"
                  aria-label="상자 옮기기"
                  title="끌어서 옮기기"
                  onPointerDown={(e) => onGripDown(b, e)}
                  onMouseDown={(e) => e.preventDefault()}
                  onPointerMove={onBoxMove}
                  onPointerUp={(e) => onBoxUp(b, e)}
                  onPointerCancel={(e) => onBoxUp(b, e)}
                >
                  <Move size={15} strokeWidth={2.4} />
                </span>
              )}
            </>
          ) : null;

        if (editing) {
          // 따로 칠한 글자가 있으면 (v0.48): 입력 칸 글자는 투명하게 두고 바로 밑에 같은 자리·줄바꿈으로 색 글을 비춘다
          const mirrored = spans.length > 0;
          const editStyle = {
            fontSize,
            color: b.color,
            ...textStyle,
            textDecoration: b.underline ? "underline" : undefined,
            // 크기가 정해진 상자: 글 높이만큼만 (상자의 세로 맞춤대로 위·가운데·아래에, v0.29)
            ...(layout.fitted ? { height: Math.max(1, layout.lines.length) * fontSize * LINE_HEIGHT + 2, maxHeight: "100%" } : {}),
          } as CSSProperties;
          return (
            <Fragment key={b.id}>
              <div {...common}>
                {mirrored && <TextMirror taRef={taRef} text={b.text} spans={spans} style={editStyle} />}
                <textarea
                  autoFocus
                  value={b.text}
                  placeholder={b.link ? label : "글자 입력"}
                  aria-label="텍스트 상자 글자"
                  className={[layout.fitted && "fill", mirrored && "mirrored"].filter(Boolean).join(" ") || undefined}
                  style={mirrored ? { ...editStyle, caretColor: b.color } : editStyle}
                  ref={taRef}
                  onChange={(e) => {
                    props.onText(b.id, e.target.value, e.target.selectionEnd);
                    readSel();
                  }}
                  onSelect={readSel}
                  onBlur={(e) => {
                    // 상자 막대 안(쪽지 글 칸·색 고르기 창 등)으로 옮겨 간 것은 입력을 끝내지 않는다
                    if (inToolbar(e.currentTarget, e.relatedTarget)) return;
                    props.onEndEdit(b.id);
                  }}
                  onKeyDown={(e) => e.key === "Escape" && e.currentTarget.blur()}
                  // 고른 글자 위에서 바로 끌면 글자 끌어 놓기가 아니라 상자 옮기기 (v0.52)
                  onDragStart={(e) => e.preventDefault()}
                />
                {toolbar}
                {handles}
              </div>
            </Fragment>
          );
        }

        // 줄마다 색 조각 (따로 칠한 글자가 없으면 null)
        const segs = lineSegments(b.text, layout.lines, spans);
        const body = (
          <>
            {layout.chrome.icon > 0 && (
              <span className="text-box-icon" aria-hidden="true">
                {b.link?.type === "url" ? <ExternalLink size="0.9em" strokeWidth={2.4} /> : <Link2 size="0.9em" strokeWidth={2.4} />}
              </span>
            )}
            {typingNow ? (
              <TypedText lines={layout.lines} segs={segs} delay={UNFOLD_MS} onDone={() => finishTyping(b.id)} />
            ) : b.veil ? (
              <VeilLabel b={b} rect={rect} />
            ) : (
              <span
                className="text-box-text"
                // 기본 맞춤 (v0.66, v0.67.2 화면 폭으로): 줄이 그려진 뒤 justifyBoxes가 data-j 줄의 간격을 채운다. 바뀌면 다시 (글꼴·크기·폭·줄)
                data-jsig={
                  layout.justifyWidth != null
                    ? `${fontsV}|${fontSize.toFixed(3)}|${layout.fitted ? Math.round((live.w ?? 0) * size.width) : `a${Math.round(pos.x * size.width)}`}|${ts.key}|${layout.lines.join("\n")}`
                    : undefined
                }
              >
                {layout.lines.map((line, i) => {
                  // 문단 마지막 줄이 아니면 띄어쓰기(없으면 글자 사이)를 늘려 양쪽을 맞춘다. 들여쓰기는 그대로
                  const jl = layout.justifyWidth != null && !!line.trim() && !layout.ends[i];
                  const shown = line ? (jl ? <JustifiedLine line={line} segs={segs?.[i]} /> : segs ? <Segs segs={segs[i]} /> : line) : "\u00a0";
                  return b.anim?.emphasis === "highlight" ? (
                    // 형광펜 강조: 줄마다 글 너비만큼 칠한다 (줄마다 조금씩 늦게)
                    <span key={i} className="tb-line" data-j={jl || undefined}>
                      <span className="tb-ink" style={{ "--i": i } as CSSProperties}>
                        {shown}
                      </span>
                    </span>
                  ) : (
                    <span key={i} className="tb-line" data-j={jl || undefined}>
                      {shown}
                    </span>
                  );
                })}
              </span>
            )}
            {layout.chrome.trail > 0 && (
              <span className="text-box-trail" aria-hidden="true">
                {b.role === "back" ? <Undo2 size="0.9em" strokeWidth={2.4} /> : <ArrowRight size="0.9em" strokeWidth={2.4} />}
              </span>
            )}
          </>
        );

        // 평소: 웹 주소 링크는 진짜 링크(새 창·외부 앱), 페이지 링크는 그 페이지로
        if (!editMode && b.link?.type === "url") {
          return (
            <Fragment key={b.id}>
              <a {...common} href={b.link.url} target="_blank" rel="noopener noreferrer" title={b.link.url} data-hover-tip="웹 링크 열기" data-hover-sub={b.link.url} draggable={false}>
                {body}
              </a>
            </Fragment>
          );
        }
        // 펼칠 때 떼어져 날아가는 쪽지 · 접을 때 다시 붙는 쪽지 (상자는 잘려 보이므로 상자 밖에 따로)
        const peel = playing ? (
          <span className={`tb-note ${play!.dir === "open" ? "peel" : "drop"}`} aria-hidden="true" style={{ ...noteStyle(rect, notePx, note, b.id), "--play-ms": `${playMs}ms` } as CSSProperties}>
            <NoteLabel note={note} px={notePx} />
          </span>
        ) : null;
        // 텍스트 모드에서 애니메이션 창을 연 동안: 접혔을 때의 쪽지 (크기·색·글을 바꾸면 바로 보임)
        const ghost =
          selected && boxPanel?.id === b.id && boxPanel.panel === "anim" && foldable(b) && !playing && !dragPos && !liveSize ? (
            <span className="tb-note ghost" aria-hidden="true" style={noteStyle(rect, notePx, note, b.id)}>
              <NoteLabel note={note} px={notePx} />
            </span>
          ) : null;
        // 강의 모드에서 펼친 상자: 오른쪽 위 작은 단추로 다시 접는다 (상자 위로는 필기가 지나감)
        const refold =
          props.lecture && !editMode && foldable(b) && props.revealed?.has(b.id) && play?.id !== b.id ? (
            <button
              type="button"
              className="tb-refold"
              data-no-gesture
              style={{ left: rect.x + rect.w, top: rect.y }}
              aria-label="다시 접기"
              title="다시 접기"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setPlay({ id: b.id, dir: "close", typing: false });
              }}
            >
              <ChevronUp size={15} strokeWidth={2.6} aria-hidden="true" />
            </button>
          ) : null;
        return (
          <Fragment key={b.id}>
            <div
              {...common}
              role={b.link && !editMode ? "link" : undefined}
              aria-disabled={dangling || undefined}
              // 펜 띄워 미리보기 (v0.69): 어디로 가는 링크인지
              data-hover-tip={
                b.link?.type === "page"
                  ? dangling
                    ? "이어진 페이지가 없음"
                    : `${pageNumberLabel(pages, hidden, b.link.pageId) ?? "페이지"}${b.role === "back" ? "로 돌아가기" : "로 가기"}`
                  : b.link?.type === "url"
                    ? "웹 링크"
                    : undefined
              }
              data-hover-sub={b.link?.type === "url" ? b.link.url : undefined}
              title={isAutoPageLink(b) ? boxPlainLabel(b, pages, hidden) : undefined}
              onClick={() => {
                // 펼치는 중에 누르면 바로 다 보인다
                if (playing && play!.dir === "open") return finishTyping(b.id);
                if (!editMode && b.link && !dangling) props.onFollow(b.link);
              }}
              onAnimationEnd={(e) => {
                if (e.target === e.currentTarget && emph?.id === b.id) setEmph(null);
              }}
            >
              {body}
              {toolbar}
              {handles}
              {lockedHere && (
                <span className="lock-badge" aria-label="잠김" title="잠긴 상자 (길게 눌러 잠금 풀기)">
                  <Lock size={11} strokeWidth={2.6} />
                </span>
              )}
              {editMode && b.anim && !b.veil && !playing && (
                <span className="tb-anim-badge" aria-label="애니메이션 있음" title={foldable(b) ? "강의 모드에서 쪽지로 접혀 있다가 누르면 펼쳐짐" : "강의 모드에서 손가락으로 누르면 강조"}>
                  {foldable(b) ? <StickyNote size={11} strokeWidth={2.6} /> : <Sparkles size={11} strokeWidth={2.6} />}
                </span>
              )}
            </div>
            {ghost}
            {peel}
            {refold}
          </Fragment>
        );
      })}
    </div>
  );
}

function BoxToolbar({
  box,
  boxTop,
  boxLeft,
  pageWidth,
  editing,
  selection,
  onPress,
  onEdit,
  onDone,
  onLink,
  onResize,
  fittedSize,
  onFontSize,
  onFormat,
  onColor,
  onBg,
  onBorder,
  onAnim,
  onPreview,
  onVeilColor,
  panel,
  setPanel,
  onStartConnect,
  onCopy,
  onCut,
  onDelete,
  onLock,
}: {
  box: TextBox;
  /** 상자 위쪽 자리 (페이지 px): 막대 높이보다 모자라면 상자 아래에 둔다 */
  boxTop: number;
  /** 상자 왼쪽 위치와 페이지 폭: 막대가 페이지 밖으로 나가지 않게 옆으로 민다 */
  boxLeft: number;
  pageWidth: number;
  /** 글을 입력하는 중 (v0.48): 막대를 눌러도 입력 칸의 커서·키보드가 그대로 (연필 대신 "입력 끝") */
  editing: boolean;
  /** 입력 칸에서 고른 글자 (v0.48): 글자 수와 그 글자들의 색(섞였으면 null). 있으면 글자색은 그 글자에만 */
  selection: { count: number; all: boolean; color: string | null } | null;
  /** 막대를 누를 때 (입력 칸의 고른 글자를 다시 읽음) */
  onPress: () => void;
  onEdit: () => void;
  onDone: () => void;
  onLink: () => void;
  onResize: (step: 1 | -1) => void;
  /** 지금 보이는 글자 크기 (크기가 정해진 상자는 맞춘 크기) */
  fittedSize: number;
  onFontSize: (size: number) => void;
  onFormat: (patch: BoxFormat) => void;
  onColor: (color: string) => void;
  onBg: (bg: string | undefined) => void;
  onBorder: (border: BoxBorder | undefined) => void;
  onAnim: (anim: BoxAnim | undefined) => void;
  /** 접힌 모양부터 펼치기·강조까지 한 번 보여 주기 */
  onPreview: () => void;
  onVeilColor: (color: string) => void;
  /** 펼친 창 (상자 층이 기억: 미리 보기 동안 막대가 잠깐 사라져도 그대로) */
  panel: ToolbarPanel | null;
  setPanel: (panel: ToolbarPanel | null) => void;
  onStartConnect: () => void;
  onCopy: () => void;
  onCut: () => void;
  onDelete: () => void;
  /** 잠그기 (v0.57) */
  onLock: () => void;
}) {
  // 상자를 끌거나 고르는 동작과 겹치지 않게 막대 위의 누름은 상자에 전달하지 않는다
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  // 입력하는 중 (v0.48): 단추를 눌러도 입력 칸에서 포커스가 빠지지 않게 (키보드가 닫히거나 고른 글자가 풀리지 않게). 글 칸·슬라이더·색 고르기는 그대로
  const press = (e: React.PointerEvent | React.MouseEvent) => {
    e.stopPropagation();
    if (editing) onPress();
    if (editing && !(e.target as Element).closest("input, select, textarea")) e.preventDefault();
  };
  // 막대 안 글 칸 등에 있다가 상자 밖으로 나가면 입력 끝
  const leave = (e: React.FocusEvent) => {
    if (!editing) return;
    const to = e.relatedTarget as Node | null;
    if (to && (e.currentTarget as HTMLElement).closest(".text-box")?.contains(to)) return;
    onDone();
  };
  const ref = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(-2);
  // 막대 높이를 재서 상자 위에 들어가지 않으면 아래로 (v0.29: 색 칸·서식 창이 커져서 정해 둔 높이로는 모자랐다)
  const [height, setHeight] = useState(48);
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 48;
    if (h !== height) setHeight(h);
  });
  const below = boxTop < height + 12;

  useLayoutEffect(() => {
    const w = ref.current!.offsetWidth;
    setLeft(Math.max(4 - boxLeft, Math.min(-2, pageWidth - 4 - boxLeft - w)));
  }, [boxLeft, pageWidth, panel]);
  // 확대·좁은 화면에서도 보이고 눌리게 화면 기준으로 (v0.51.1)
  useScreenFit(ref);
  const bg = boxBackground(box);
  // 베일 (v0.28): 베일 위 글 · 색 · 복사 · 잘라내기 · 지우기만
  if (box.veil) {
    return (
      <div
        ref={ref}
        className={`box-toolbar${below ? " below" : ""}`}
        style={{ left }}
        onPointerDown={press}
        onMouseDown={press}
        onPointerUp={stop}
        onClick={stop}
        onBlur={leave}
      >
        {editing ? (
          <button aria-label="입력 끝" title="입력 끝 (Esc)" onClick={onDone}>
            <Check size={16} />
          </button>
        ) : (
          <button aria-label="베일 글 고치기" title="베일 위에 보일 글 (없으면 ?)" onClick={onEdit}>
            <Pencil size={16} />
          </button>
        )}
        <span className="box-sep" />
        <span aria-label="베일 색" className="box-veil-colors">
          <ColorGrid colors={VEIL_COLORS} value={box.veil!.color} onPick={onVeilColor} label={(c) => `베일 색 ${c}`} custom="다른 베일 색" columns={6} />
        </span>
        <span className="box-sep" />
        <button aria-label="상자 복사" title="복사 (Ctrl+C)" onClick={onCopy}>
          <Copy size={16} />
        </button>
        <button aria-label="상자 잘라내기" title="잘라내기 (Ctrl+X)" onClick={onCut}>
          <Scissors size={16} />
        </button>
        <button aria-label="상자 잠그기" title="잠그기 (옮기거나 고치지 않게, 길게 눌러 풀기)" onClick={onLock}>
          <Lock size={16} />
        </button>
        <button aria-label="상자 지우기" title="지우기" onClick={onDelete}>
          <Trash2 size={16} />
        </button>
      </div>
    );
  }
  const anim = box.anim;
  const fold = anim?.reveal === "fold";
  const note = noteOf(anim);
  const notePct = Math.round(note.w * 100);
  return (
    <div
      ref={ref}
      className={`box-toolbar${below ? " below" : ""}${editing ? " typing" : ""}`}
      style={{ left }}
      onPointerDown={press}
      onMouseDown={press}
      onPointerUp={stop}
      onClick={stop}
      onBlur={leave}
    >
      {editing ? (
        <button aria-label="입력 끝" title="입력 끝 (Esc)" onClick={onDone}>
          <Check size={16} />
        </button>
      ) : (
        <button aria-label="글 고치기" title="글 고치기" onClick={onEdit}>
          <Pencil size={16} />
        </button>
      )}
      <button aria-label="링크" title="링크 걸기" className={box.link ? "on" : undefined} onClick={onLink}>
        <Link2 size={16} />
      </button>
      <button aria-label="서식" title="서식: 글꼴·크기·굵게·정렬" className={panel === "format" ? "on" : undefined} onClick={() => setPanel(panel === "format" ? null : "format")}>
        <Type size={16} />
      </button>
      <button aria-label="글자 작게" title="글자 작게" onClick={() => onResize(-1)}>
        <Minus size={16} />
      </button>
      <button aria-label="글자 크게" title="글자 크게" onClick={() => onResize(1)}>
        <Plus size={16} />
      </button>
      <button
        aria-label="글자색"
        title={selection ? `글자색 (고른 글자 ${selection.count}자)` : "글자색"}
        className={`${panel === "color" ? "on" : ""}${selection ? " box-sel-color" : ""}` || undefined}
        onClick={() => setPanel(panel === "color" ? null : "color")}
      >
        <span className="box-glyph" style={{ color: selection ? (selection.color ?? box.color) : box.color, background: bg ?? "transparent" }}>
          가
        </span>
      </button>
      {!box.link && (
        <button aria-label="배경색" title="배경색" className={`box-bg-btn${panel === "bg" ? " on" : ""}`} onClick={() => setPanel(panel === "bg" ? null : "bg")}>
          <PaintBucket size={16} />
          <span className="box-bg-mark" style={{ background: bg ?? "transparent" }} />
        </button>
      )}
      {!box.link && (
        <button aria-label="테두리" title="테두리" className={panel === "border" || box.border ? "on" : undefined} onClick={() => setPanel(panel === "border" ? null : "border")}>
          <Square size={16} />
        </button>
      )}
      {!box.link && (
        <button aria-label="애니메이션" title="애니메이션: 쪽지 접기 · 강조 (강의 모드)" className={panel === "anim" || box.anim ? "on" : undefined} onClick={() => setPanel(panel === "anim" ? null : "anim")}>
          <Sparkles size={16} />
        </button>
      )}
      <button aria-label="화살표" title="화살표 (다음에 누른 곳이나 상자를 가리킴)" onClick={onStartConnect}>
        <MoveUpRight size={16} />
      </button>
      <button aria-label="상자 복사" title="복사 (Ctrl+C)" onClick={onCopy}>
        <Copy size={16} />
      </button>
      <button aria-label="상자 잘라내기" title="잘라내기 (Ctrl+X)" onClick={onCut}>
        <Scissors size={16} />
      </button>
      <button aria-label="상자 잠그기" title="잠그기 (옮기거나 고치지 않게, 길게 눌러 풀기)" onClick={onLock}>
        <Lock size={16} />
      </button>
      <button aria-label="상자 지우기" title="지우기" onClick={onDelete}>
        <Trash2 size={16} />
      </button>
      {panel === "format" && (
        <div className="box-format" aria-label="서식">
          <div className="box-format-row" role="radiogroup" aria-label="글꼴">
            {BOX_FONTS.map((f) => (
              <button
                key={f.label}
                role="radio"
                aria-checked={box.font === f.id}
                aria-label={`글꼴 ${f.label}`}
                className={`box-font-opt${box.font === f.id ? " on" : ""}`}
                style={{ fontFamily: f.family, fontWeight: f.weights[0] }}
                onClick={() => onFormat({ font: f.id })}
              >
                {f.label}
              </button>
            ))}
          </div>
          {/* 글자 크기 (v0.56): 돌리는 다이얼로 아무 크기나 + 자주 쓰는 크기 */}
          <div className="box-format-row box-size-row">
            <div className="box-size-dial">
              <Dial value={Math.round(fittedSize)} {...BOX_SIZE_DIAL} scale="log" label="글자 크기" size={76} onChange={(v) => onFontSize(v)} />
              <NumberInput
                value={Math.round(fittedSize)}
                min={BOX_SIZE_MIN}
                max={BOX_SIZE_MAX}
                label="글자 크기 숫자로"
                onCommit={onFontSize}
                onDone={() => {
                  // 글을 고치던 중이면 쓰던 자리로, 아니면 키보드만 내린다
                  const ta = editing ? ref.current?.parentElement?.querySelector<HTMLTextAreaElement>(":scope textarea") : null;
                  if (ta) ta.focus();
                  else (document.activeElement as HTMLElement | null)?.blur();
                }}
              />
            </div>
            <div className="box-size-presets" role="radiogroup" aria-label="글자 크기">
              {BOX_SIZES.map((v) => {
                const on = Math.abs(v - fittedSize) < 0.5;
                return (
                  <button key={v} role="radio" aria-checked={on} aria-label={`글자 크기 ${v}`} className={`box-size-opt${on ? " on" : ""}`} onClick={() => onFontSize(v)}>
                    {v}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="box-format-row">
            <button aria-label="굵게" aria-pressed={!!box.bold} className={box.bold ? "on" : undefined} onClick={() => onFormat({ bold: !box.bold })}>
              <Bold size={16} />
            </button>
            <button aria-label="기울임" aria-pressed={!!box.italic} className={box.italic ? "on" : undefined} onClick={() => onFormat({ italic: !box.italic })}>
              <Italic size={16} />
            </button>
            <button aria-label="밑줄" aria-pressed={!!box.underline} className={box.underline ? "on" : undefined} onClick={() => onFormat({ underline: !box.underline })}>
              <Underline size={16} />
            </button>
            <span className="box-sep" />
            {/* 기본 맞춤 (v0.66): 양쪽 맞춤 + 한글은 줄 끝까지 이어 쓰기. 새 상자는 이것으로 시작 (왼쪽을 고르면 다음 새 상자도 왼쪽) */}
            {(
              [
                ["justify", "기본 맞춤", <AlignJustify key="j" size={16} />],
                ["left", "왼쪽 맞춤", <AlignLeft key="l" size={16} />],
                ["center", "가운데 맞춤", <AlignCenter key="c" size={16} />],
                ["right", "오른쪽 맞춤", <AlignRight key="r" size={16} />],
              ] as const
            ).map(([v, label, icon]) => {
              const on = (box.align ?? "left") === v;
              return (
                <button key={label} role="radio" aria-checked={on} aria-label={label} title={label} className={on ? "on" : undefined} onClick={() => onFormat({ align: v })}>
                  {icon}
                </button>
              );
            })}
          </div>
          {/* 세로 맞춤 (v0.29): 크기가 정해진 상자에서 위·가운데(기본)·아래. 크기가 안 정해진 상자는 글에 꼭 맞아 차이가 없음 */}
          <div className="box-format-row" role="radiogroup" aria-label="세로 맞춤">
            <span className="box-anim-title">세로</span>
            {(
              [
                ["top", "위 맞춤", <AlignVerticalJustifyStart key="t" size={16} />],
                [undefined, "세로 가운데 맞춤", <AlignVerticalJustifyCenter key="m" size={16} />],
                ["bottom", "아래 맞춤", <AlignVerticalJustifyEnd key="b" size={16} />],
              ] as const
            ).map(([v, label, icon]) => (
              <button
                key={label}
                role="radio"
                aria-checked={box.valign === v}
                aria-label={label}
                title={box.w == null ? `${label} (손잡이로 상자 크기를 정하면 보임)` : label}
                className={box.valign === v ? "on" : undefined}
                onClick={() => onFormat({ valign: v })}
              >
                {icon}
              </button>
            ))}
          </div>
        </div>
      )}
      {panel === "anim" && (
        <div className="box-format box-anim" aria-label="애니메이션">
          <div className="box-format-row" role="radiogroup" aria-label="나타나기">
            <span className="box-anim-title">나타나기</span>
            <button role="radio" aria-checked={!fold} className={`box-bg-opt${!fold ? " on" : ""}`} onClick={() => onAnim({ ...anim, reveal: undefined })}>
              늘 보임
            </button>
            <button
              role="radio"
              aria-checked={fold}
              className={`box-bg-opt${fold ? " on" : ""}`}
              title="강의 모드에서 쪽지로 접혀 있다가, 누르면 펼쳐짐"
              onClick={() => onAnim({ ...anim, reveal: "fold", typing: fold ? anim?.typing : true })}
            >
              <StickyNote size={15} /> 쪽지 접기
            </button>
          </div>
          {fold && (
            <>
              <div className="box-format-row" role="radiogroup" aria-label="쪽지 색">
                <span className="box-anim-title">쪽지</span>
                <ColorGrid colors={NOTE_COLORS} value={note.color} onPick={(c) => onAnim({ ...anim, note: { ...anim?.note, color: c } })} label={(c) => `쪽지 색 ${c}`} custom="다른 쪽지 색" columns={6} />
                <button
                  aria-pressed={!!anim?.typing}
                  className={`box-bg-opt${anim?.typing ? " on" : ""}`}
                  title="펼친 뒤 글자가 한 자씩 입력되듯 나옴"
                  onClick={() => onAnim({ ...anim, typing: !anim?.typing })}
                >
                  <Keyboard size={15} /> 타자 효과
                </button>
              </div>
              <label className="box-format-row">
                <span className="box-anim-title">크기</span>
                <input
                  type="range"
                  min={Math.round(MIN_NOTE_W * 100)}
                  max={Math.round(MAX_NOTE_W * 100)}
                  step={1}
                  value={notePct}
                  aria-label="쪽지 크기"
                  onChange={(e) => onAnim({ ...anim, note: { ...anim?.note, w: Number(e.target.value) / 100 } })}
                />
                <span className="ss-value">{notePct}%</span>
              </label>
              <label className="box-format-row">
                <span className="box-anim-title">쪽지 글</span>
                <input
                  type="text"
                  className="box-anim-label"
                  maxLength={NOTE_LABEL_MAX}
                  defaultValue={anim?.note?.label ?? ""}
                  placeholder="?"
                  aria-label="쪽지에 쓸 글"
                  onChange={(e) => onAnim({ ...anim, note: { ...anim?.note, label: e.target.value } })}
                  onKeyDown={(e) => e.stopPropagation()}
                />
              </label>
            </>
          )}
          <div className="box-format-row" role="radiogroup" aria-label="강조">
            <span className="box-anim-title">강조</span>
            <button role="radio" aria-checked={!anim?.emphasis} className={`box-bg-opt${!anim?.emphasis ? " on" : ""}`} onClick={() => onAnim({ ...anim, emphasis: undefined })}>
              없음
            </button>
            {EMPHASES.map((x) => (
              <button key={x.id} role="radio" aria-checked={anim?.emphasis === x.id} className={`box-bg-opt${anim?.emphasis === x.id ? " on" : ""}`} onClick={() => onAnim({ ...anim, emphasis: x.id })}>
                {x.label}
              </button>
            ))}
          </div>
          <div className="box-format-row">
            <button className="box-bg-opt" aria-label="애니메이션 미리 보기" disabled={!anim} onClick={onPreview}>
              <Play size={15} /> 미리 보기
            </button>
            <span className="box-anim-hint">
              {fold && anim?.emphasis ? "강의 모드: 쪽지를 누르면 펼쳐지고 강조" : fold ? "강의 모드: 쪽지를 누르면 펼쳐짐" : anim?.emphasis ? "강의 모드: 손가락으로 상자를 톡 누르면 강조" : "강의 모드에서 어떻게 보일지 고르세요"}
            </span>
          </div>
        </div>
      )}
      {panel === "color" && (
        <div className="box-palette" aria-label="글자색 고르기">
          {/* v0.48: 입력하며 글자를 고르면 그 글자에만 */}
          <div className="box-color-scope" aria-live="polite">
            {selection ? (selection.all ? "글 전체 (모두 골랐음)" : `고른 글자 ${selection.count}자에만`) : editing ? "글 전체 · 글자를 고르면 그 부분만" : "글 전체 · 글을 고치며 글자를 고르면 그 부분만"}
          </div>
          <ColorGrid
            colors={RICH_COLORS}
            value={selection ? (selection.color ?? undefined) : box.color}
            inactive={!!selection && !selection.color}
            onPick={onColor}
            label={(c) => `글자색 ${c}`}
            custom="다른 글자색"
          />
        </div>
      )}
      {panel === "border" && (
        <div className="box-palette" role="radiogroup" aria-label="테두리 고르기">
          <button role="radio" aria-checked={!box.border} className={`box-bg-opt${!box.border ? " on" : ""}`} onClick={() => onBorder(undefined)}>
            없음
          </button>
          <button
            role="radio"
            aria-checked={box.border?.color === "auto"}
            className={`box-bg-opt${box.border?.color === "auto" ? " on" : ""}`}
            title="글자색과 같게"
            onClick={() => onBorder({ color: "auto", w: box.border?.w ?? 2 })}
          >
            글자색
          </button>
          <span className="box-sep" />
          {([1, 2, 3] as const).map((w) => (
            <button
              key={w}
              role="radio"
              aria-checked={box.border?.w === w}
              className={`box-bg-opt${box.border?.w === w ? " on" : ""}`}
              aria-label={`테두리 ${["얇게", "보통", "굵게"][w - 1]}`}
              onClick={() => onBorder({ color: box.border?.color ?? "auto", w })}
            >
              <span className="box-border-sample" style={{ borderTopWidth: w + 1 }} />
            </button>
          ))}
          <ColorGrid
            colors={RICH_COLORS}
            value={box.border?.color}
            inactive={!box.border || box.border.color === "auto"}
            onPick={(c) => onBorder({ color: c, w: box.border?.w ?? 2 })}
            label={(c) => `테두리 ${c}`}
            custom="다른 테두리 색"
          />
        </div>
      )}
      {panel === "bg" && (
        <div className="box-palette" role="radiogroup" aria-label="배경색 고르기">
          <button role="radio" aria-checked={box.bg === "auto"} className={`box-bg-opt${box.bg === "auto" ? " on" : ""}`} title="글자가 잘 보이는 색을 저절로" onClick={() => onBg("auto")}>
            <Wand2 size={15} /> 자동
          </button>
          <button role="radio" aria-checked={!box.bg} className={`box-bg-opt${!box.bg ? " on" : ""}`} onClick={() => onBg(undefined)}>
            없음
          </button>
          <ColorGrid colors={RICH_BG_COLORS} value={box.bg} inactive={!box.bg || box.bg === "auto"} onPick={(c) => onBg(c)} label={(c) => `배경색 ${c}`} custom="다른 배경색" />
        </div>
      )}
    </div>
  );
}

/** 끝 손잡이 자리: 가리키는 화살표는 촉 끝, 상자로 이은 화살표는 상자를 가리지 않게 촉 끝에서 조금 뒤로 */
function endHandleSpot(s: ArrowShape, toBox: boolean): [number, number] {
  if (!toBox) return s.tip;
  const [ux, uy] = s.endDir;
  return [s.tip[0] - ux * 16, s.tip[1] - uy * 16];
}

/** SVG points 값 */
function ptsAttr(pts: [number, number][]): string {
  return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
}

type ToolbarPanel = "format" | "color" | "bg" | "border" | "anim";


/** 접힌 쪽지 자리: 상자 왼쪽 위 모서리에 살짝 걸쳐 붙음, 한 변 px, 상자마다 조금씩 기울어짐 */
function noteStyle(r: Rect, px: number, note: { color: string }, id: string): CSSProperties {
  return {
    left: r.x - px * 0.12,
    top: r.y - px * 0.16,
    width: px,
    height: px,
    "--note": note.color,
    "--tilt": `${noteTilt(id)}deg`,
  } as CSSProperties;
}

/** 쪽지 위 손글씨 (한 글자면 크게, 길면 작게 여러 줄) */
function NoteLabel({ note, px }: { note: { label: string }; px: number }) {
  const n = [...note.label].length;
  // 4자까지는 한 줄, 그보다 길면 두 줄로
  const k = n <= 1 ? 0.6 : n <= 2 ? 0.36 : n <= 3 ? 0.26 : n <= 4 ? 0.2 : 0.21;
  return (
    <span className="tb-note-label" style={{ fontSize: Math.max(8, px * k), ...(n > 4 ? { "--note-wrap": "normal" } : {}) } as CSSProperties}>
      {note.label}
    </span>
  );
}

/** 베일 자리·색 */
function veilStyle(r: Rect, b: TextBox): CSSProperties {
  return { left: r.x, top: r.y, width: r.w, height: r.h, "--veil": b.veil?.color } as CSSProperties;
}

/** 베일 위 글: 베일 높이·너비에 맞는 크기로 한 줄 (없으면 ?) */
function VeilLabel({ b, rect }: { b: TextBox; rect: Rect }) {
  const label = veilLabel(b);
  const n = Math.max(1, [...label].length);
  const px = clamp(Math.min(rect.h * 0.58, (rect.w * 0.86) / n), 9, 72);
  return (
    <span className="veil-label" style={{ fontSize: px }}>
      {label}
    </span>
  );
}

/**
 * 타자 효과 (v0.26): 두루마리가 다 펼쳐진 뒤(delay) 글자가 한 자씩 입력되듯 나온다 (doc/typing.ts).
 * 아직 안 친 글자도 자리를 차지해(안 보이게) 줄 모양·맞춤이 처음부터 끝까지 같다. 다 치면 커서가 잠깐 깜빡이고 onDone
 */
function TypedText({ lines, segs, delay, onDone }: { lines: string[]; segs: TextSeg[][] | null; delay: number; onDone: () => void }) {
  const text = lines.join("\n");
  const plan = useMemo(() => typingPlan(text.split("\n")), [text]);
  const [frame, setFrame] = useState(-1);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => {
    const t0 = performance.now() + delay;
    let raf = 0;
    const tick = () => {
      const ms = performance.now() - t0;
      if (ms >= plan.total + CARET_LINGER_MS) return doneRef.current();
      setFrame(ms < 0 ? -1 : frameAt(plan, ms));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [plan, delay]);
  const rows = frame < 0 ? plan.lines.map((cs) => ({ shown: "", comp: "", rest: cs.join(""), caret: false })) : typedLines(plan, frame);
  return (
    <span className="text-box-text typing">
      {rows.map((r, i) => (
        <span key={i} className="tb-line">
          {segs?.[i] ? <Segs segs={sliceSegs(segs[i], 0, r.shown.length)} /> : r.shown}
          {r.comp && segs?.[i] ? <Segs segs={sliceSegs(segs[i], r.shown.length, r.shown.length + 1).map((g) => ({ ...g, text: r.comp }))} /> : r.comp}
          {r.caret && <span className="tb-caret" aria-hidden="true" />}
          {r.rest && <span className="tb-rest">{r.rest}</span>}
          {!r.shown && !r.comp && !r.rest && "\u00a0"}
        </span>
      ))}
    </span>
  );
}

/** 색 조각들 (색이 없는 조각은 상자 글자색) */
/** 양쪽 맞춤 줄 (v0.66): 줄 앞 공백(들여쓰기)은 늘이지 않게 따로 감싼다 */
function JustifiedLine({ line, segs }: { line: string; segs?: TextSeg[] }) {
  const lead = leadLength(line);
  const all = segs ?? [{ text: line }];
  if (!lead) return <Segs segs={all} />;
  const head: TextSeg[] = [];
  const tail: TextSeg[] = [];
  let at = 0;
  for (const g of all) {
    const cut = Math.max(0, Math.min(g.text.length, lead - at));
    if (cut > 0) head.push({ ...g, text: g.text.slice(0, cut) });
    if (cut < g.text.length) tail.push({ ...g, text: g.text.slice(cut) });
    at += g.text.length;
  }
  return (
    <>
      <span style={{ wordSpacing: 0, letterSpacing: 0 }}>
        <Segs segs={head} />
      </span>
      <Segs segs={tail} />
    </>
  );
}

function Segs({ segs }: { segs: TextSeg[] }) {
  return (
    <>
      {segs.map((g, k) =>
        g.color ? (
          <span key={k} style={{ color: g.color }}>
            {g.text}
          </span>
        ) : (
          <Fragment key={k}>{g.text}</Fragment>
        ),
      )}
    </>
  );
}

/** 한 줄 색 조각에서 [from, to) 글자만 (타자 효과에서 지금까지 친 글자) */
function sliceSegs(segs: TextSeg[], from: number, to: number): TextSeg[] {
  const out: TextSeg[] = [];
  let at = 0;
  for (const g of segs) {
    const a = Math.max(from, at);
    const e = Math.min(to, at + g.text.length);
    if (a < e) out.push({ ...g, text: g.text.slice(a - at, e - at) });
    at += g.text.length;
  }
  return out;
}

/**
 * 입력 칸 밑의 색 글 (v0.48): 입력 칸과 같은 자리·크기·글꼴·줄바꿈으로 색 조각을 그린다.
 * 입력 칸은 글자를 투명하게(커서·고른 칸만 보임) 두므로, 입력하는 동안에도 따로 칠한 색이 보인다
 */
function TextMirror({ taRef, text, spans, style }: { taRef: React.RefObject<HTMLTextAreaElement | null>; text: string; spans: TextSpan[]; style: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const ta = taRef.current;
    const el = ref.current;
    if (!ta || !el) return;
    const sync = () => {
      el.style.left = `${ta.offsetLeft}px`;
      el.style.top = `${ta.offsetTop}px`;
      el.style.width = `${ta.clientWidth}px`;
      el.style.height = `${ta.clientHeight}px`;
      el.scrollTop = ta.scrollTop;
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(ta);
    ta.addEventListener("scroll", sync);
    return () => {
      ro.disconnect();
      ta.removeEventListener("scroll", sync);
    };
  });
  const { height: _h, maxHeight: _m, ...rest } = style;
  return (
    <div ref={ref} className="tb-mirror" aria-hidden="true" style={rest}>
      <Segs segs={segmentsOf(text, 0, text.length, spans)} />
      {"\u200b"}
    </div>
  );
}

/** 입력 칸에서 옮겨 간 곳이 같은 상자의 막대 안인지 (v0.48) */
function inToolbar(ta: HTMLElement, to: EventTarget | null): boolean {
  const bar = ta.parentElement?.querySelector(".box-toolbar");
  return !!bar && to instanceof Node && bar.contains(to);
}

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

/** 고른 화살표의 막대: 방향 바꾸기 · 양쪽 화살표 · 색 · 지우기 (화살표 가운데 위) */
function ArrowToolbar({
  arrow,
  at,
  avoid,
  pageWidth,
  onFlip,
  onBoth,
  onColor,
  onHead,
  onDelete,
}: {
  arrow: BoxArrow;
  at: { x: number; y: number };
  /** 가리지 않을 자리: 화살 끝 손잡이 (v0.67.1) */
  avoid?: [number, number];
  pageWidth: number;
  onFlip: () => void;
  onBoth: () => void;
  onColor: (color: string) => void;
  onHead: (head: ArrowHead) => void;
  onDelete: () => void;
}) {
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  // 색·촉 모양은 단추를 누르면 펼치는 줄에서 (v0.29 색, v0.30 촉 모양)
  const [open, setOpen] = useState<"color" | "head" | null>(null);
  const colorsOpen = open === "color";
  const head = arrow.head ?? "tri";
  const width = colorsOpen ? 340 : open === "head" ? 290 : 240;
  const left = clamp(at.x - width / 2, 4, Math.max(4, pageWidth - width - 4));
  // 막대 높이를 재서 화살표 가운데(휘기 손잡이) 위에 아랫변을 둔다 — 촉·색 줄을 펴도 화살표를 가리지 않게 (v0.30)
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(46);
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 46;
    if (h !== height) setHeight(h);
  });
  // 화살 끝 손잡이를 덮으면(끝이 가운데보다 위로 가까울 때) 가운데 아래로 (v0.67.1 — 손잡이가 막대 단추 위에 겹쳐 보였다)
  const covers = (t: number) => !!avoid && avoid[0] >= left - 16 && avoid[0] <= left + width + 16 && avoid[1] >= t - 16 && avoid[1] <= t + height + 16;
  const above = at.y - 18 - height;
  const below = at.y + 18;
  const top = above >= 4 && !covers(above) ? above : !covers(below) ? below : above >= 4 ? above : below;
  useScreenFit(ref, { x: at.x, y: at.y, w: 0, h: 0 });
  return (
    <div ref={ref} className="box-toolbar arrow-toolbar" style={{ left, top }} onPointerDown={stop} onPointerUp={stop} onClick={stop}>
      {/* 방향 바꾸기 (v0.30: 아무 곳을 가리키는 화살표도 — 촉이 상자 쪽으로) */}
      <button aria-label="방향 바꾸기" title={arrow.to ? "방향 바꾸기" : "방향 바꾸기 (가리키는 곳 ↔ 상자)"} aria-pressed={arrow.to ? undefined : !!arrow.rev} className={!arrow.to && arrow.rev ? "on" : undefined} onClick={onFlip}>
        <ArrowLeftRight size={16} />
      </button>
      <button aria-label="양쪽 화살표" title="양쪽 화살표" className={arrow.both ? "on" : undefined} onClick={onBoth}>
        <MoveHorizontal size={16} />
      </button>
      <button aria-label="촉 모양" title="촉 모양" className={open === "head" ? "on" : undefined} onClick={() => setOpen(open === "head" ? null : "head")}>
        <HeadIcon head={head} size={24} />
      </button>
      <button aria-label="화살표 색" title="화살표 색" className={colorsOpen ? "on" : undefined} onClick={() => setOpen(colorsOpen ? null : "color")}>
        <span className="arrow-color-dot" style={{ background: arrow.color }} />
      </button>
      <button aria-label="화살표 지우기" title="지우기" onClick={onDelete}>
        <Trash2 size={16} />
      </button>
      {open === "head" && (
        <div className="box-palette" role="radiogroup" aria-label="촉 모양 고르기">
          {ARROW_HEADS.map((h) => (
            <button key={h.id} role="radio" aria-checked={head === h.id} aria-label={`촉 ${h.label}`} title={h.label} className={`head-opt${head === h.id ? " on" : ""}`} onClick={() => {
                onHead(h.id);
                setOpen(null);
              }}>
              <HeadIcon head={h.id} />
            </button>
          ))}
        </div>
      )}
      {colorsOpen && (
        <div className="box-palette" aria-label="화살표 색 고르기">
          <ColorGrid
            colors={RICH_COLORS}
            value={arrow.color}
            onPick={(c) => {
              onColor(c);
              // 고르면 접는다 (펼친 색 칸이 옆 상자를 가리지 않게). 다른 색 창은 고르는 동안 열어 둔다
              if (RICH_COLORS.includes(c)) setOpen(null);
            }}
            label={(c) => `화살표 색 ${c}`}
            custom="다른 화살표 색"
          />
        </div>
      )}
    </div>
  );
}

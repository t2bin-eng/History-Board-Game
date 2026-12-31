import { Check, PenLine, RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { BounceLevel } from "../ink/bounce";
import type { PageSize } from "../ink/geometry";
import {
  BOUNCE_LABELS,
  bounceSeconds,
  GAMMA_MAX,
  GAMMA_MIN,
  gammaWord,
  HOOK_MIN_STROKES,
  jitterWord,
  palmText,
  pressureWord,
  previewStroke,
  previewStrokes,
  readEnds,
  readHand,
  SMALL_PX,
  TRIM_LABELS,
  type EndsReading,
  type HandReading,
  type HandTune,
  type PadWriting,
  type PreviewPen,
  type RawSample,
  type RawStroke,
} from "../ink/handProfile";
import { FINGER_MIN_CONTACTS, PALM_MIN_CONTACTS, readPalm, readWritingSize, type PalmReading, type SizeReading, type TouchTrace } from "../ink/handPalm";
import { fillStroke } from "../ink/inkPaint";
import { endHandJobs, learnLater, matchLater } from "../ink/handJobs";
import { readText, type TextMatch } from "../ink/handMatch";
import { loadLetters, suggestTidy, TIDY_LABELS, type HandLetters, type TidyLevel } from "../ink/handShapes";
import type { P2 } from "../ink/hangul";
import { STABILIZE_LEVELS, type StabilizeLevel, type TrimLevel } from "../ink/smoothing";
import { pointerKind, touchContact } from "../lib/inputState";
import { DEFAULT_PALM, type PalmTuning } from "../lib/palmWatch";
import { LettersPanel, ReadPane, type LearnState } from "./HandLettersView";

// 내 필기에 맞추기 (v0.72, SPEC 6장 "내 필기에 맞추기"): 보기 문장 세 장을 따라 쓰면 누르는 힘·떨림을 재서
// 필압 곡선과 손떨림 보정 세기를 추천하고(v0.73: 시작·끝 갈고리·펜 튐도 세어 다듬기 세기·튐 잇는 시간까지), 방금 쓴 같은 글씨를 지금 설정·맞춘 설정으로 위아래에 그려 견주게 한다.
// v0.74: 쓰는 동안 닿은 손바닥과 넷째 장 "손가락으로 끌어 보기"의 손가락 크기로 손바닥 기준을, 글씨 크기로 작은 획 기준을 추천하고
// 평소 필기로 조금씩 맞추기(필압 곡선만)를 켜고 끌 수 있다.
// v1.7: 쓴 획을 문장의 자모에 맞대어 그 사람의 글씨체를 배운다(handMatch·handShapes) — 넷째~여섯째 장은 글씨를 더 가르치는 장(건너뛸 수 있음).
// 원래 입력(획·손 접촉)은 이 화면 안에서만 쓰고 저장하지 않는다. 남는 것은 숫자 몇 개와 획의 평균 모양.

export const HAND_CARDS: readonly { title: string; text: string; hint: string }[] = [
  { title: "평소 속도로", text: "다람쥐 헌 쳇바퀴에 타고파", hint: "자모가 고루 든 문장입니다. 손바닥을 대고 평소처럼 쓰세요." },
  { title: "판서하듯 빠르게", text: "1919년 3·1 운동, 대한민국 임시 정부", hint: "칠판에 쓰듯 빠르게 — 숫자·가운뎃점·쉼표도 그대로." },
  { title: "작게 메모하듯", text: "갑신정변(1884)", hint: "작게 쓰고 그 밑에 밑줄을 한 번 그으세요." },
  // 글씨를 더 가르치는 장 (v1.7): 여섯 장이면 기본 자음 열넷과 숫자 열 개가 모두 든다
  { title: "더 가르치기 1", text: "흥선 대원군, 병인양요와 척화비", hint: "평소 글씨로 쓰시면 됩니다. 많이 쓸수록 글씨체를 더 정확히 배웁니다." },
  { title: "더 가르치기 2", text: "1876년 강화도 조약, 훈민정음 스물여덟 글자", hint: "칸이 좁으면 줄을 바꿔 쓰세요." },
  { title: "더 가르치기 3", text: "1950년 6·25 전쟁, 영·정조 탕평책과 규장각", hint: "마지막 문장입니다. 줄을 바꿔 써도 됩니다." },
];
/** 여기서부터는 건너뛸 수 있다 */
const MORE_FROM = 3;

interface Card {
  strokes: RawStroke[];
  /** 써 보는 칸 크기 (px) — 원래 입력의 자리는 이 칸 기준 */
  page: PageSize | null;
}

export interface HandApply {
  gamma: number;
  level: StabilizeLevel;
  trim: TrimLevel;
  bounce: BounceLevel;
  /** 손바닥 기준 (v0.74, null이면 기본) · 작은 획 기준 (px) · 평소 필기로 맞추기 */
  palm: PalmTuning | null;
  small: number;
  learn: boolean;
  /** 내 글씨로 다듬기와 배운 글씨 (v1.7, 배우지 못했으면 null — 전에 배운 것 그대로) */
  tidy: TidyLevel;
  letters: HandLetters | null;
  reading: HandReading;
}

interface Props {
  /** 견줄 때 쓸 펜 (펜 바의 지금 펜, 고른 굵기는 뺌) */
  pen: PreviewPen;
  /** 지금 이 기기의 필압 곡선·손떨림 보정 세기·다듬기 세기·튐 잇는 시간 */
  gamma: number;
  level: StabilizeLevel;
  trim: TrimLevel;
  bounce: BounceLevel;
  /** 지금 이 기기의 손바닥 기준(null이면 기본)·작은 획 기준·평소 필기로 맞추기 (v0.74) */
  palm: PalmTuning | null;
  small: number;
  learn: boolean;
  tidy: TidyLevel;
  onApply: (r: HandApply) => void;
  onClose: () => void;
}

/** 캔버스를 화면 배율에 맞추고 비운다 */
function prepare(c: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
  const dpr = window.devicePixelRatio || 1;
  const W = Math.max(1, Math.round(w * dpr));
  const H = Math.max(1, Math.round(h * dpr));
  if (c.width !== W || c.height !== H) {
    c.width = W;
    c.height = H;
  }
  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
  const ctx = c.getContext("2d")!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

const sampleOf = (e: PointerEvent, rect: DOMRect): RawSample => ({ x: e.clientX - rect.left, y: e.clientY - rect.top, t: e.timeStamp, p: e.pressure });

/** 감마 ↔ 슬라이더 (0~100, 로그 눈금 — 1이 가운데 언저리) */
const LN_MIN = Math.log(GAMMA_MIN);
const LN_MAX = Math.log(GAMMA_MAX);
const toSlider = (g: number) => Math.round(((Math.log(g) - LN_MIN) / (LN_MAX - LN_MIN)) * 100);
const fromSlider = (v: number) => {
  const g = Math.round(Math.exp(LN_MIN + ((LN_MAX - LN_MIN) * v) / 100) * 100) / 100;
  return Math.abs(g - 1) < 0.04 ? 1 : g;
};

const TRIMS: readonly TrimLevel[] = [0, 1, 2];
const BOUNCES: readonly BounceLevel[] = [0, 1, 2];
const TIDIES: readonly TidyLevel[] = [0, 1, 2, 3];

/** 설정 한 벌을 말로 (견주는 칸 이름 옆) */
function tuneText(t: HandTune): string {
  return `필압 ${gammaWord(t.gamma)} · 손떨림 보정 ${STABILIZE_LEVELS.find((l) => l.id === t.level)?.label ?? "보통"} · 다듬기 ${TRIM_LABELS[t.trim]} · 튐 잇기 ${BOUNCE_LABELS[t.bounce]}${t.letters && t.tidy ? ` · 내 글씨로 다듬기 ${TIDY_LABELS[t.tidy]}` : ""}`;
}

/** 다 쓴 칸들 (크기를 잰 칸만) */
const padsOf = (cards: Card[]): PadWriting[] => cards.flatMap((c) => (c.page && c.strokes.length ? [{ strokes: c.strokes, page: c.page }] : []));

/** 따라 쓰는 칸: 펜·마우스만 쓴다 (손가락·손바닥은 무시) */
function WritePad({ strokes, pen, tune, onAdd, onPage, onTouch }: { strokes: RawStroke[]; pen: PreviewPen; tune: HandTune; onAdd: (s: RawStroke) => void; onPage: (p: PageSize) => void; onTouch: () => void }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<PageSize | null>(null);
  const cur = useRef<{ id: number; rect: DOMRect; stroke: RawStroke } | null>(null);
  const frame = useRef(0);

  useLayoutEffect(() => {
    const el = wrapRef.current!;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSize((s) => (s && s.width === Math.round(r.width) && s.height === Math.round(r.height) ? s : { width: Math.round(r.width), height: Math.round(r.height) }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (size) onPage(size);
  }, [size, onPage]);

  useEffect(() => {
    if (!size || !baseRef.current) return;
    const ctx = prepare(baseRef.current, size.width, size.height);
    for (const s of previewStrokes(strokes, pen, size, tune)) fillStroke(ctx, s, size);
  }, [strokes, size, pen, tune]);

  const drawLive = useCallback(() => {
    frame.current = 0;
    const c = liveRef.current;
    if (!c || !size) return;
    const ctx = prepare(c, size.width, size.height);
    const g = cur.current;
    if (g) fillStroke(ctx, previewStroke(g.stroke, "live", pen, size, tune.gamma, tune.level, false), size);
  }, [size, pen, tune]);
  const kick = () => {
    if (!frame.current) frame.current = requestAnimationFrame(drawLive);
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "touch") {
      onTouch();
      return;
    }
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (cur.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    cur.current = { id: e.pointerId, rect, stroke: { pointerType: e.pointerType, samples: [sampleOf(e.nativeEvent, rect)] } };
    kick();
  };
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const g = cur.current;
    if (!g || e.pointerId !== g.id) return;
    const evs = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const ev of evs.length ? evs : [e.nativeEvent]) g.stroke.samples.push(sampleOf(ev, g.rect));
    kick();
  };
  const up = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const g = cur.current;
    if (!g || e.pointerId !== g.id) return;
    cur.current = null;
    kick();
    onAdd({ ...g.stroke, up: e.timeStamp });
  };

  return (
    <div className="hc-pad" ref={wrapRef}>
      <canvas ref={baseRef} className="hc-base" />
      <canvas ref={liveRef} className="hc-live" aria-label="따라 쓰는 칸" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
    </div>
  );
}

/** 다듬기 전 모양의 색 */
const GHOST = "#ffb27a";

/** 한 장에 쓴 글씨를 정한 설정으로 (쓴 자리만 잘라, 칸에 다 들어가게 줄여서) */
function ComparePane({ card, pen, tune, onCount }: { card: Card; pen: PreviewPen; tune: HandTune; onCount?: (tidied: number, all: number) => void }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = wrapRef.current!;
    const measure = () => setWidth(Math.round(el.getBoundingClientRect().width));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const page = card.page;
  const box = useMemo(() => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const s of card.strokes)
      for (const q of s.samples) {
        x0 = Math.min(x0, q.x);
        y0 = Math.min(y0, q.y);
        x1 = Math.max(x1, q.x);
        y1 = Math.max(y1, q.y);
      }
    if (!Number.isFinite(x0) || !page) return null;
    const m = 10 + (pen.width * page.width) / 1000;
    return { x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m };
  }, [card, page, pen.width]);
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !box || !page || !width) return;
    const k = Math.min(1, width / box.w);
    const ctx = prepare(c, box.w * k, box.h * k);
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr * k, 0, 0, dpr * k, -box.x * dpr * k, -box.y * dpr * k);
    const mine = previewStrokes(card.strokes, pen, page, tune);
    // 내 글씨로 다듬은 획은 쓴 그대로를 밑에 옅게 깔아 어디가 바뀌었는지 보이게 (v1.7)
    if (tune.tidy && tune.letters) {
      const plain = previewStrokes(card.strokes, pen, page, { ...tune, tidy: 0 });
      let n = 0;
      plain.forEach((s, i) => {
        if (s.points.every((q, k) => q[0] === mine[i].points[k][0] && q[1] === mine[i].points[k][1])) return;
        n++;
        fillStroke(ctx, { ...s, color: GHOST, opacity: undefined }, page);
      });
      onCount?.(n, mine.length);
    } else onCount?.(0, mine.length);
    for (const s of mine) fillStroke(ctx, s, page);
  }, [box, page, width, card, pen, tune, onCount]);
  return (
    <div className="hc-view" ref={wrapRef}>
      <canvas ref={canvasRef} />
    </div>
  );
}

/** 손가락 장: 이만큼(px) 넘게 끈 접촉만 손가락으로 센다 (얹어 둔 손바닥은 거의 움직이지 않는다) */
const FINGER_DRAG_PX = 16;

/**
 * 손 접촉 기록 (v0.74): 화면 어디에 닿든 손(터치) 접촉의 크기를 이벤트마다 적어 둔다.
 * 따라 쓰는 장에서는 펜이 닿아 있는 동안 함께 닿아 있던 접촉만 손바닥으로 (버튼을 누른 손가락은 빼고),
 * 손가락 장에서는 끈 접촉만 손가락으로 모은다. 크기는 inputState.checkPalm과 같게 (긴 쪽, 앱이 닿을 때 알려 준 크기 포함).
 * 기록은 이 화면을 닫으면 버린다.
 */
function useTouchTraces(mode: () => "palm" | "finger" | null, onTrace: (kind: "palm" | "finger", t: TouchTrace) => void) {
  const modeRef = useRef(mode);
  const traceRef = useRef(onTrace);
  modeRef.current = mode;
  traceRef.current = onTrace;
  useEffect(() => {
    type Live = { mode: "palm" | "finger"; t0: number; base: number; x0: number; y0: number; far: number; withPen: boolean; pts: [number, number, number][] };
    const live = new Map<number, Live>();
    let pens = 0;
    const on = (e: PointerEvent) => {
      const kind = pointerKind(e);
      if (kind === "pen") {
        if (e.type === "pointerdown") {
          pens++;
          for (const g of live.values()) g.withPen = true;
        } else if ((e.type === "pointerup" || e.type === "pointercancel") && pens > 0) pens--;
        return;
      }
      if (kind !== "touch") return;
      if (e.type === "pointerdown") {
        const mode = modeRef.current();
        if (!mode) return;
        // 닿을 때 앱이 알려 준 크기 (inputState가 이 이벤트를 먼저 받아 둔다)
        live.set(e.pointerId, { mode, t0: e.timeStamp, base: touchContact(e.pointerId)?.size ?? 0, x0: e.clientX, y0: e.clientY, far: 0, withPen: pens > 0, pts: [] });
      }
      const g = live.get(e.pointerId);
      if (!g) return;
      if (e.type === "pointerup" || e.type === "pointercancel") {
        live.delete(e.pointerId);
        // 결과로 넘어간 뒤 뗀 것은 버린다 (이미 읽었다)
        if (!g.pts.length || !modeRef.current()) return;
        if (g.mode === "palm" ? g.withPen : g.far >= FINGER_DRAG_PX) traceRef.current(g.mode, { dur: e.timeStamp - g.t0, pts: g.pts });
        return;
      }
      const w = e.width || 0;
      const h = e.height || 0;
      g.far = Math.max(g.far, Math.hypot(e.clientX - g.x0, e.clientY - g.y0));
      g.pts.push([Math.round(e.timeStamp - g.t0), Math.max(w, h, g.base), w > 1 && h > 1 ? Math.min(w, h) : 0]);
    };
    const opts = { capture: true, passive: true } as const;
    const types = ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const;
    for (const t of types) window.addEventListener(t, on, opts);
    return () => {
      for (const t of types) window.removeEventListener(t, on, opts);
    };
  }, []);
}

/** 손가락으로 끌어 보는 칸 (v0.74): 끈 자리에 옅은 자국만 남긴다 (펜·마우스는 무시) */
function FingerPad({ count }: { count: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef(new Map<number, [number, number]>());
  const at = (e: ReactPointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType !== "touch") return;
    const c = e.currentTarget;
    const r = c.getBoundingClientRect();
    if (c.width !== Math.round(r.width * (window.devicePixelRatio || 1))) prepare(c, r.width, r.height);
    last.current.set(e.pointerId, at(e));
  };
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const p0 = last.current.get(e.pointerId);
    const ctx = ref.current?.getContext("2d");
    if (!p0 || !ctx) return;
    const p1 = at(e);
    ctx.strokeStyle = "rgba(37, 99, 235, 0.35)";
    ctx.lineWidth = Math.max(8, Math.min(40, e.width || 16));
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.stroke();
    last.current.set(e.pointerId, p1);
  };
  const up = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    last.current.delete(e.pointerId);
  };
  return (
    <div className="hc-pad hc-finger">
      <canvas ref={ref} aria-label="손가락으로 끌어 보는 칸" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
      <span className="hc-count" aria-live="polite">
        {count ? `${count}번 끌었습니다` : "여기를 손가락으로 끌어 보세요"}
      </span>
    </div>
  );
}

/** 갈고리·튐을 센 결과 (추천한 필압 곡선·손떨림 보정으로 만든 앱 획에서) */
function endsOf(cards: Card[], pen: PreviewPen, r: HandReading, gamma0: number, level0: StabilizeLevel): EndsReading {
  return readEnds(padsOf(cards), pen, r.median === null ? gamma0 : r.gamma, r.level ?? level0);
}

/** 한 장을 읽은 것 (v1.7): 앱이 남기는 획(칸 px)과 자모 맞대기 */
interface CardRead {
  /** 이 획들을 읽은 것 (다시 쓰면 새로 읽는다) */
  from: RawStroke[];
  ink: P2[][];
  match: TextMatch;
}

/** 장마다 쓴 글씨를 뒤에서 읽어 둔다: 장을 넘길 때 시작해 결과 화면에서 기다리지 않게 */
function useCardReads(cards: Card[], step: number, pen: PreviewPen, tune: HandTune): (CardRead | null)[] {
  const [reads, setReads] = useState<(CardRead | null)[]>(() => cards.map(() => null));
  const asked = useRef<(RawStroke[] | null)[]>(cards.map(() => null));
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      asked.current = asked.current.map(() => null);
      endHandJobs();
    };
  }, []);
  useEffect(() => {
    cards.forEach((c, i) => {
      if (i === step || !c.page || !c.strokes.length || asked.current[i] === c.strokes) return;
      asked.current[i] = c.strokes;
      const { page, strokes } = c;
      const ink = previewStrokes(strokes, pen, page, tune).map((s) => s.points.map(([x, y]): P2 => [x * page.width, y * page.height]));
      void matchLater(HAND_CARDS[i].text, ink).then((match) => {
        if (alive.current && asked.current[i] === strokes) setReads((r) => r.map((v, k) => (k === i ? { from: strokes, ink, match } : v)));
      });
    });
  }, [cards, step, pen, tune]);
  return reads;
}

/** 마지막 장: 손가락으로 끌어 보기 (v0.74) */
const FINGER_STEP = HAND_CARDS.length;
const STEP_COUNT = HAND_CARDS.length + 1;

export function HandCalibration({ pen: penProp, gamma: gamma0, level: level0, trim: trim0, bounce: bounce0, palm: palm0, small: small0, learn: learn0, tidy: tidyNow, onApply, onClose }: Props) {
  // 여는 동안 펜은 그대로 (편집 화면이 다시 그려져도 칸을 다시 그리지 않게)
  const [pen] = useState(penProp);
  const [step, setStep] = useState(0);
  const [cards, setCards] = useState<Card[]>(() => HAND_CARDS.map(() => ({ strokes: [], page: null })));
  const [touchHint, setTouchHint] = useState(false);
  const done = step > FINGER_STEP;
  // 손 접촉 (v0.74): 따라 쓰는 장의 손바닥 · 손가락 장의 손가락
  const palmTraces = useRef<TouchTrace[]>([]);
  const fingerTraces = useRef<TouchTrace[]>([]);
  const [fingerCount, setFingerCount] = useState(0);
  const [fingerKey, setFingerKey] = useState(0);
  useTouchTraces(
    () => (step < FINGER_STEP ? "palm" : step === FINGER_STEP ? "finger" : null),
    (kind, t) => {
      if (kind === "palm") palmTraces.current.push(t);
      else {
        fingerTraces.current.push(t);
        setFingerCount(fingerTraces.current.length);
      }
    },
  );
  const [palmR, setPalmR] = useState<PalmReading | null>(null);
  const [sizeR, setSizeR] = useState<SizeReading | null>(null);
  const [palmPick, setPalmPick] = useState<PalmTuning | null>(palm0);
  const [small, setSmall] = useState(small0);
  const [learn, setLearn] = useState(learn0);
  const reading = useMemo(() => (done ? readHand(cards.flatMap((c) => c.strokes)) : null), [done, cards]);
  const ends = useMemo(() => (reading ? endsOf(cards, pen, reading, gamma0, level0) : null), [reading, cards, pen, gamma0, level0]);
  const [gamma, setGamma] = useState(gamma0);
  const [level, setLevel] = useState<StabilizeLevel>(level0);
  const [trim, setTrim] = useState<TrimLevel>(trim0);
  const [bounce, setBounce] = useState<BounceLevel>(bounce0);
  // 배운 글씨 (v1.7)
  const [letters0] = useState(loadLetters);
  const [tidyPick, setTidy] = useState<TidyLevel | null>(null);
  const plain0 = useMemo<HandTune>(() => ({ gamma: gamma0, level: level0, trim: trim0, bounce: bounce0 }), [gamma0, level0, trim0, bounce0]);
  const reads = useCardReads(cards, done ? -1 : step, pen, plain0);
  const [learnt, setLearnt] = useState<{ from: (CardRead | null)[]; state: LearnState } | null>(null);
  const readsNow = done && cards.every((c, i) => !c.strokes.length || !c.page || reads[i]?.from === c.strokes);
  useEffect(() => {
    if (!readsNow) return;
    let live = true;
    // 다른 글을 쓴 장은 배우지 않는다 (엉뚱한 모양을 그 자모로 배우지 않게)
    const list = reads.flatMap((r, i) => (r && r.from === cards[i].strokes ? [{ r, read: readText(HAND_CARDS[i].text, r.match) }] : []));
    const total = list.reduce((n, { read }) => n + read.total, 0);
    const good = list.reduce((n, { read }) => n + (read.ok ? read.good : 0), 0);
    const usable = list.filter(({ read }) => read.ok);
    if (!usable.length) {
      setLearnt({ from: reads, state: { letters: null, total, good, failed: true } });
      return;
    }
    void learnLater(
      usable.map(({ r }) => ({ match: r.match, strokes: r.ink })),
      letters0,
    ).then(({ all }) => live && setLearnt({ from: reads, state: { letters: all, total, good, failed: false } }));
    return () => {
      live = false;
    };
  }, [readsNow, reads, cards, letters0]);
  const learnState: LearnState = learnt && learnt.from === reads ? learnt.state : { letters: null, total: 0, good: 0, failed: false };
  const lettersNow = learnState.letters ?? letters0;
  const tidyRec: TidyLevel | null = lettersNow ? suggestTidy(lettersNow) : null;
  const tidy: TidyLevel = tidyPick ?? (letters0 && tidyNow ? tidyNow : (tidyRec ?? 0));
  const tune0 = useMemo<HandTune>(() => ({ ...plain0, tidy: tidyNow, letters: letters0 }), [plain0, tidyNow, letters0]);
  const tune = useMemo<HandTune>(() => ({ gamma, level, trim, bounce, tidy, letters: lettersNow }), [gamma, level, trim, bounce, tidy, lettersNow]);
  const [view, setView] = useState(0);
  const [tidied, setTidied] = useState<[number, number] | null>(null);
  const onCount = useCallback((n: number, all: number) => setTidied((v) => (v && v[0] === n && v[1] === all ? v : [n, all])), []);
  const written = cards.map((c, i) => ({ c, i })).filter(({ c }) => c.strokes.length > 0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  /** 결과로 넘어가면 추천값으로 시작 (못 읽은 것은 지금 설정 그대로) */
  const showResult = () => {
    const r = readHand(cards.flatMap((c) => c.strokes));
    const e = endsOf(cards, pen, r, gamma0, level0);
    setGamma(r.median === null ? gamma0 : r.gamma);
    setLevel(r.level ?? level0);
    setTrim(e.hookStrokes >= HOOK_MIN_STROKES ? e.trim : trim0);
    setBounce(e.bounces > 0 ? e.bounce : bounce0);
    const pr = readPalm(palmTraces.current, fingerTraces.current);
    const sr = readWritingSize(cards.flatMap((c) => c.strokes));
    setPalmR(pr);
    setSizeR(sr);
    setPalmPick(pr.tune ?? palm0);
    setSmall(sr.small ?? small0);
    setLearn(learn0);
    setView(cards.findIndex((c) => c.strokes.length > 0));
    setStep(STEP_COUNT);
  };

  const card = step < FINGER_STEP ? cards[step] : null;
  const addStroke = useCallback((s: RawStroke) => setCards((cs) => cs.map((c, i) => (i === step ? { ...c, strokes: [...c.strokes, s] } : c))), [step]);
  const setPage = useCallback((p: PageSize) => setCards((cs) => cs.map((c, i) => (i === step && (c.page?.width !== p.width || c.page?.height !== p.height) ? { ...c, page: p } : c))), [step]);
  const clearCard = () => {
    if (step === FINGER_STEP) {
      fingerTraces.current = [];
      setFingerCount(0);
      setFingerKey((k) => k + 1);
    } else setCards((cs) => cs.map((c, i) => (i === step ? { ...c, strokes: [] } : c)));
  };
  const restart = () => {
    setCards(HAND_CARDS.map(() => ({ strokes: [], page: null })));
    palmTraces.current = [];
    fingerTraces.current = [];
    setFingerCount(0);
    setLearnt(null);
    setTidy(null);
    setStep(0);
  };
  /** 아직 쓰지 않은 장 (결과에서 "더 가르치기") */
  const blank = cards.findIndex((c) => !c.strokes.length);

  const recGamma = reading && reading.median !== null ? reading.gamma : null;
  const recTrim = ends && ends.hookStrokes >= HOOK_MIN_STROKES ? ends.trim : null;
  const recBounce = ends && ends.bounces > 0 ? ends.bounce : null;
  const shownAt = written.find((w) => w.i === view) ?? written[0];
  const shown = shownAt?.c;
  const shownRead = shownAt && reads[shownAt.i]?.from === shownAt.c.strokes ? reads[shownAt.i] : null;
  // 손바닥·작은 획: 기본과 맞춤 둘 중에서 (맞춤은 추천, 없으면 지금 맞춰 둔 값)
  const palmRec = palmR?.tune ?? null;
  const palmCand = palmRec ?? palm0;
  const smallRec = sizeR?.small ?? null;
  const smallCand = smallRec ?? (small0 > SMALL_PX ? small0 : null);
  const palmSize = (palmPick ?? palmRec ?? DEFAULT_PALM).size;

  return (
    <div className="hc-screen" role="dialog" aria-label="내 필기에 맞추기">
      <header className="hc-head">
        <strong>
          <PenLine size={18} /> 내 필기에 맞추기
        </strong>
        <span className="hc-steps" aria-label={done ? "결과" : `${step + 1} / ${STEP_COUNT}`}>
          {Array.from({ length: STEP_COUNT }, (_, i) => (
            <i key={i} className={i < step ? "done" : i === step ? "on" : ""} />
          ))}
        </span>
        <span className="hc-gap" />
        <button className="hc-icon" aria-label="닫기" onClick={onClose}>
          <X size={20} />
        </button>
      </header>

      {card && (
        <main className="hc-body">
          <p className="hc-title">
            {step + 1}. {HAND_CARDS[step].title}
          </p>
          <p className="hc-sample" aria-label="따라 쓸 문장">
            {HAND_CARDS[step].text}
          </p>
          <WritePad key={step} strokes={card.strokes} pen={pen} tune={tune0} onAdd={addStroke} onPage={setPage} onTouch={() => setTouchHint(true)} />
          <p className="hc-hint">{touchHint && !card.strokes.length ? "손가락으로는 써지지 않습니다 — S펜으로 써 주세요." : HAND_CARDS[step].hint}</p>
        </main>
      )}

      {step === FINGER_STEP && (
        <main className="hc-body">
          <p className="hc-title">{STEP_COUNT}. 손가락으로 끌어 보기</p>
          <p className="hc-lead">화면을 넘길 때처럼 손가락으로 아래 칸을 몇 번 끌어 보세요. 손가락 크기를 재서 손가락은 손바닥으로 보지 않게 맞춥니다.</p>
          <FingerPad key={fingerKey} count={fingerCount} />
          <p className="hc-hint">엄지·검지 등 화면을 넘길 때 쓰는 손가락으로 — 건너뛰어도 됩니다.</p>
        </main>
      )}

      {done && reading && (
        <main className="hc-body hc-result">
          <LettersPanel state={learnState} onMore={blank >= 0 ? () => setStep(blank) : null} />
          <div className="hc-facts">
            <p className="hc-fact">
              <b>누르는 힘</b>
              {reading.median !== null ? (
                <span>
                  {pressureWord(reading.median)} <small>(가운데 {reading.median.toFixed(2)})</small>
                </span>
              ) : (
                <span className="hc-miss">읽지 못함 — S펜으로 써야 잴 수 있어요</span>
              )}
            </p>
            <p className="hc-fact">
              <b>손떨림</b>
              {reading.jitter !== null ? (
                <span>
                  {jitterWord(reading.jitter)} <small>({reading.jitter.toFixed(2)}px)</small>
                </span>
              ) : (
                <span className="hc-miss">천천히 쓴 곳이 적어 재지 못함 — 지금 세기 그대로</span>
              )}
            </p>
            {ends && (
              <p className="hc-fact">
                <b>시작·끝 갈고리</b>
                {ends.hookStrokes >= HOOK_MIN_STROKES ? (
                  <span>
                    보통이 {ends.hookNormal}획 · 강하게가 {ends.hookStrong}획 다듬음 <small>({ends.hookStrokes}획 중)</small>
                  </span>
                ) : (
                  <span className="hc-miss">잴 획이 적어 재지 못함 — 지금 설정 그대로</span>
                )}
              </p>
            )}
            {ends && (
              <p className="hc-fact">
                <b>펜 튐</b>
                {ends.bounces > 0 ? (
                  <span>
                    {ends.bounces}번 <small>(가장 오래 뜬 {(ends.bounceMaxMs / 1000).toFixed(2)}초)</small>
                  </span>
                ) : (
                  <span className="hc-miss">찾지 못함 — 지금 설정 그대로</span>
                )}
              </p>
            )}
            {palmR && (
              <p className="hc-fact">
                <b>손바닥</b>
                {palmR.palms >= PALM_MIN_CONTACTS ? (
                  <span>
                    {palmR.palms}번 닿음 · 가장 클 때 {palmR.palmMax}px
                    {palmR.growMs !== null && (
                      <small>
                        {" "}
                        ({palmSize}px까지 {(palmR.growMs / 1000).toFixed(2)}초)
                      </small>
                    )}
                  </span>
                ) : (
                  <span className="hc-miss">닿은 것이 적어 재지 못함 — 손바닥을 대고 쓰면 잴 수 있어요</span>
                )}
              </p>
            )}
            {palmR && (
              <p className="hc-fact">
                <b>손가락</b>
                {palmR.fingers >= FINGER_MIN_CONTACTS ? (
                  <span>
                    가장 큰 접촉 {palmR.fingerMax}px <small>({palmR.fingers}번{palmR.overlap ? " · 손바닥과 크기가 겹쳐 손가락 쪽으로" : ""})</small>
                  </span>
                ) : (
                  <span className="hc-miss">재지 않음</span>
                )}
              </p>
            )}
            {sizeR && (
              <p className="hc-fact">
                <b>글씨 크기</b>
                {sizeR.common !== null ? (
                  <span>
                    획 대부분 {sizeR.common}px 안 <small>({sizeR.strokes}획)</small>
                  </span>
                ) : (
                  <span className="hc-miss">획이 적어 재지 못함 — 지금 설정 그대로</span>
                )}
              </p>
            )}
          </div>

          {written.length > 1 && (
            <div className="hc-tabs" role="tablist" aria-label="견줄 문장">
              {written.map(({ i }) => (
                <button key={i} role="tab" aria-selected={view === i} className={view === i ? "on" : ""} onClick={() => setView(i)}>
                  {HAND_CARDS[i].title}
                </button>
              ))}
            </div>
          )}
          {shown && (
            <div className="hc-compare">
              {shownRead && (
                <figure className="hc-pane">
                  <figcaption>
                    알아본 자모{" "}
                    <small className="hl-key">
                      <i className="L" /> 초성 <i className="V" /> 모음 <i className="B" /> 받침 <i className="S" /> 숫자·부호
                    </small>
                  </figcaption>
                  <ReadPane ink={shownRead.ink} match={shownRead.match} />
                  {!readText(HAND_CARDS[shownAt.i].text, shownRead.match).ok && <p className="hl-ghost">견본과 많이 달라 이 장에서는 글씨를 배우지 않았습니다.</p>}
                </figure>
              )}
              <figure className="hc-pane">
                <figcaption>
                  지금 설정 <small>{tuneText(tune0)}</small>
                </figcaption>
                <ComparePane card={shown} pen={pen} tune={tune0} />
              </figure>
              <figure className="hc-pane mine">
                <figcaption>
                  맞춘 설정 <small>{tuneText(tune)}</small>
                </figcaption>
                <ComparePane card={shown} pen={pen} tune={tune} onCount={onCount} />
                {!!tidied?.[0] && (
                  <p className="hl-ghost">
                    <i /> 다듬기 전 — {tidied[1]}획 가운데 {tidied[0]}획을 내 평균 모양 쪽으로 조금 옮겼습니다. 나머지는 쓴 그대로
                  </p>
                )}
              </figure>
            </div>
          )}

          <div className="hc-controls">
            {lettersNow && (
              <>
                <div className="hc-control">
                  <span className="hc-label">내 글씨로 다듬기</span>
                  <div className="ts-row ts-targets" role="radiogroup" aria-label="내 글씨로 다듬기">
                    {TIDIES.map((t) => (
                      <button key={t} role="radio" aria-checked={tidy === t} className={`ts-target${tidy === t ? " active" : ""}`} onClick={() => setTidy(t)}>
                        {TIDY_LABELS[t]}
                        {tidyRec === t && <em className="hc-rec">추천</em>}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="hc-note">펜을 뗄 때, 배운 획이면 내 평균 모양 쪽으로 조금만 옮깁니다. 표준 글꼴로 바꾸는 것이 아니에요. 그림·모르는 획은 그대로 둡니다.</p>
              </>
            )}
            <div className="hc-control">
              <span className="hc-label">필압 곡선</span>
              <input
                type="range"
                min={0}
                max={100}
                value={toSlider(gamma)}
                aria-label="필압 곡선"
                aria-valuetext={gammaWord(gamma)}
                onChange={(e) => setGamma(fromSlider(Number(e.target.value)))}
              />
              <span className="hc-value">
                {gammaWord(gamma)}
                {recGamma !== null && gamma === recGamma && <em className="hc-rec">추천</em>}
              </span>
              {recGamma !== null && gamma !== recGamma && (
                <button className="ts-target" onClick={() => setGamma(recGamma)}>
                  추천값
                </button>
              )}
            </div>
            <div className="hc-ends" aria-hidden>
              <span>가볍게 눌러도 굵게</span>
              <span>세게 눌러야 굵게</span>
            </div>
            <div className="hc-control">
              <span className="hc-label">손떨림 보정</span>
              <div className="ts-row ts-targets" role="radiogroup" aria-label="손떨림 보정">
                {STABILIZE_LEVELS.map((l) => (
                  <button key={l.id} role="radio" aria-checked={level === l.id} className={`ts-target${level === l.id ? " active" : ""}`} onClick={() => setLevel(l.id)}>
                    {l.label}
                    {reading.level === l.id && <em className="hc-rec">추천</em>}
                  </button>
                ))}
              </div>
            </div>
            <div className="hc-control">
              <span className="hc-label">시작·끝 다듬기</span>
              <div className="ts-row ts-targets" role="radiogroup" aria-label="시작·끝 다듬기">
                {TRIMS.map((t) => (
                  <button key={t} role="radio" aria-checked={trim === t} className={`ts-target${trim === t ? " active" : ""}`} onClick={() => setTrim(t)}>
                    {TRIM_LABELS[t]}
                    {recTrim === t && <em className="hc-rec">추천</em>}
                  </button>
                ))}
              </div>
            </div>
            <div className="hc-control">
              <span className="hc-label">펜 튐 잇기</span>
              <div className="ts-row ts-targets" role="radiogroup" aria-label="펜 튐 잇기">
                {BOUNCES.map((b) => (
                  <button key={b} role="radio" aria-checked={bounce === b} className={`ts-target${bounce === b ? " active" : ""}`} onClick={() => setBounce(b)}>
                    {BOUNCE_LABELS[b]} <small className="hc-sec">{bounceSeconds(b)}</small>
                    {recBounce === b && <em className="hc-rec">추천</em>}
                  </button>
                ))}
              </div>
            </div>
            {palmCand && (
              <div className="hc-control">
                <span className="hc-label">손바닥 기준</span>
                <div className="ts-row ts-targets" role="radiogroup" aria-label="손바닥 기준">
                  <button role="radio" aria-checked={palmPick === null} className={`ts-target${palmPick === null ? " active" : ""}`} onClick={() => setPalmPick(null)}>
                    기본 <small className="hc-sec">{palmText(DEFAULT_PALM)}</small>
                  </button>
                  <button role="radio" aria-checked={palmPick !== null} className={`ts-target${palmPick !== null ? " active" : ""}`} onClick={() => setPalmPick(palmCand)}>
                    맞춤 <small className="hc-sec">{palmText(palmCand)}</small>
                    {palmRec && <em className="hc-rec">추천</em>}
                  </button>
                </div>
              </div>
            )}
            {smallCand !== null && (
              <div className="hc-control">
                <span className="hc-label">작은 획 기준</span>
                <div className="ts-row ts-targets" role="radiogroup" aria-label="작은 획 기준">
                  <button role="radio" aria-checked={small === SMALL_PX} className={`ts-target${small === SMALL_PX ? " active" : ""}`} onClick={() => setSmall(SMALL_PX)}>
                    기본 <small className="hc-sec">{SMALL_PX}px</small>
                  </button>
                  <button role="radio" aria-checked={small !== SMALL_PX} className={`ts-target${small !== SMALL_PX ? " active" : ""}`} onClick={() => setSmall(smallCand)}>
                    맞춤 <small className="hc-sec">{smallCand}px</small>
                    {smallRec !== null && <em className="hc-rec">추천</em>}
                  </button>
                </div>
              </div>
            )}
            {smallCand !== null && <p className="hc-note">이보다 작은 획은 글씨로 보고 도형으로 바꾸지 않습니다.</p>}
            <div className="hc-control">
              <span className="hc-label">평소 필기로 맞추기</span>
              <div className="ts-row ts-targets" role="radiogroup" aria-label="평소 필기로 맞추기">
                <button role="radio" aria-checked={!learn} className={`ts-target${!learn ? " active" : ""}`} onClick={() => setLearn(false)}>
                  끄기
                </button>
                <button role="radio" aria-checked={learn} className={`ts-target${learn ? " active" : ""}`} onClick={() => setLearn(true)}>
                  켜기
                </button>
              </div>
            </div>
            <p className="hc-note">켜면 펜으로 쓸 때마다 누르는 힘(숫자)과 획의 평균 모양만 이 기기에 모아 조금씩 맞춥니다. 쓴 글은 남기지 않아요.</p>
          </div>
        </main>
      )}

      <footer className="hc-bar">
        {!done ? (
          <>
            <button className="btn" onClick={clearCard} disabled={step === FINGER_STEP ? !fingerCount : !card?.strokes.length}>
              <RotateCcw size={16} /> 지우고 다시
            </button>
            <span className="hc-gap" />
            {step > 0 && (
              <button className="btn" onClick={() => setStep(step - 1)}>
                앞 장
              </button>
            )}
            {step === FINGER_STEP ? (
              <button className="btn primary" onClick={showResult}>
                {fingerCount >= FINGER_MIN_CONTACTS ? "결과 보기" : "건너뛰고 결과 보기"}
              </button>
            ) : (
              <>
                {step >= MORE_FROM && (
                  <button className="btn" onClick={() => setStep(FINGER_STEP)}>
                    여기까지만
                  </button>
                )}
                <button className="btn primary" onClick={() => setStep(step + 1)} disabled={!card?.strokes.length}>
                  다음
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <button className="btn" onClick={restart}>
              <RotateCcw size={16} /> 다시 쓰기
            </button>
            <span className="hc-gap" />
            <button className="btn" onClick={onClose}>
              그대로 두기
            </button>
            <button className="btn primary" onClick={() => reading && onApply({ gamma, level, trim, bounce, palm: palmPick, small, learn, tidy, letters: learnState.letters, reading })}>
              <Check size={16} /> 이걸로 쓰기
            </button>
          </>
        )}
      </footer>
    </div>
  );
}

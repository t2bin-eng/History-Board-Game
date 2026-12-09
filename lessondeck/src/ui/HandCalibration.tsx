import { Check, PenLine, RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { PageSize } from "../ink/geometry";
import {
  GAMMA_MAX,
  GAMMA_MIN,
  gammaWord,
  jitterWord,
  pressureWord,
  previewStroke,
  readHand,
  type HandReading,
  type PreviewPen,
  type RawSample,
  type RawStroke,
} from "../ink/handProfile";
import { fillStroke } from "../ink/inkPaint";
import { STABILIZE_LEVELS, type StabilizeLevel } from "../ink/smoothing";

// 내 필기에 맞추기 (v0.72, SPEC 6장 "내 필기에 맞추기"): 보기 문장 세 장을 따라 쓰면 누르는 힘·떨림을 재서
// 필압 곡선과 손떨림 보정 세기를 추천하고, 방금 쓴 같은 글씨를 지금 설정·맞춘 설정으로 위아래에 그려 견주게 한다.
// 원래 입력은 이 화면 안에서만 쓰고 저장하지 않는다.

export const HAND_CARDS: readonly { title: string; text: string; hint: string }[] = [
  { title: "평소 속도로", text: "다람쥐 헌 쳇바퀴에 타고파", hint: "자모가 고루 든 문장입니다. 손바닥을 대고 평소처럼 쓰세요." },
  { title: "판서하듯 빠르게", text: "1919년 3·1 운동, 대한민국 임시 정부", hint: "칠판에 쓰듯 빠르게 — 숫자·가운뎃점·쉼표도 그대로." },
  { title: "작게 메모하듯", text: "갑신정변(1884)", hint: "작게 쓰고 그 밑에 밑줄을 한 번 그으세요." },
];

interface Card {
  strokes: RawStroke[];
  /** 써 보는 칸 크기 (px) — 원래 입력의 자리는 이 칸 기준 */
  page: PageSize | null;
}

export interface HandApply {
  gamma: number;
  level: StabilizeLevel;
  reading: HandReading;
}

interface Props {
  /** 견줄 때 쓸 펜 (펜 바의 지금 펜, 고른 굵기는 뺌) */
  pen: PreviewPen;
  /** 지금 이 기기의 필압 곡선·손떨림 보정 세기 */
  gamma: number;
  level: StabilizeLevel;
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

/** 따라 쓰는 칸: 펜·마우스만 쓴다 (손가락·손바닥은 무시) */
function WritePad({ strokes, pen, gamma, level, onAdd, onPage, onTouch }: { strokes: RawStroke[]; pen: PreviewPen; gamma: number; level: StabilizeLevel; onAdd: (s: RawStroke) => void; onPage: (p: PageSize) => void; onTouch: () => void }) {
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
    strokes.forEach((s, i) => fillStroke(ctx, previewStroke(s, `s${i}`, pen, size, gamma, level), size));
  }, [strokes, size, pen, gamma, level]);

  const drawLive = useCallback(() => {
    frame.current = 0;
    const c = liveRef.current;
    if (!c || !size) return;
    const ctx = prepare(c, size.width, size.height);
    const g = cur.current;
    if (g) fillStroke(ctx, previewStroke(g.stroke, "live", pen, size, gamma, level, false), size);
  }, [size, pen, gamma, level]);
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
    onAdd(g.stroke);
  };

  return (
    <div className="hc-pad" ref={wrapRef}>
      <canvas ref={baseRef} className="hc-base" />
      <canvas ref={liveRef} className="hc-live" aria-label="따라 쓰는 칸" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
    </div>
  );
}

/** 한 장에 쓴 글씨를 정한 설정으로 (쓴 자리만 잘라, 칸에 다 들어가게 줄여서) */
function ComparePane({ card, pen, gamma, level }: { card: Card; pen: PreviewPen; gamma: number; level: StabilizeLevel }) {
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
    card.strokes.forEach((s, i) => fillStroke(ctx, previewStroke(s, `c${i}`, pen, page, gamma, level), page));
  }, [box, page, width, card, pen, gamma, level]);
  return (
    <div className="hc-view" ref={wrapRef}>
      <canvas ref={canvasRef} />
    </div>
  );
}

export function HandCalibration({ pen: penProp, gamma: gamma0, level: level0, onApply, onClose }: Props) {
  // 여는 동안 펜은 그대로 (편집 화면이 다시 그려져도 칸을 다시 그리지 않게)
  const [pen] = useState(penProp);
  const [step, setStep] = useState(0);
  const [cards, setCards] = useState<Card[]>(() => HAND_CARDS.map(() => ({ strokes: [], page: null })));
  const [touchHint, setTouchHint] = useState(false);
  const done = step >= HAND_CARDS.length;
  const reading = useMemo(() => (done ? readHand(cards.flatMap((c) => c.strokes)) : null), [done, cards]);
  const [gamma, setGamma] = useState(gamma0);
  const [level, setLevel] = useState<StabilizeLevel>(level0);
  const [view, setView] = useState(0);
  const written = cards.map((c, i) => ({ c, i })).filter(({ c }) => c.strokes.length > 0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  /** 결과로 넘어가면 추천값으로 시작 (못 읽은 것은 지금 설정 그대로) */
  const showResult = () => {
    const r = readHand(cards.flatMap((c) => c.strokes));
    setGamma(r.median === null ? gamma0 : r.gamma);
    setLevel(r.level ?? level0);
    setView(cards.findIndex((c) => c.strokes.length > 0));
    setStep(HAND_CARDS.length);
  };

  const card = done ? null : cards[step];
  const addStroke = useCallback((s: RawStroke) => setCards((cs) => cs.map((c, i) => (i === step ? { ...c, strokes: [...c.strokes, s] } : c))), [step]);
  const setPage = useCallback((p: PageSize) => setCards((cs) => cs.map((c, i) => (i === step && (c.page?.width !== p.width || c.page?.height !== p.height) ? { ...c, page: p } : c))), [step]);
  const clearCard = () => setCards((cs) => cs.map((c, i) => (i === step ? { ...c, strokes: [] } : c)));
  const restart = () => {
    setCards(HAND_CARDS.map(() => ({ strokes: [], page: null })));
    setStep(0);
  };

  const recGamma = reading && reading.median !== null ? reading.gamma : null;
  const curLabel = STABILIZE_LEVELS.find((l) => l.id === level0)?.label ?? "보통";
  const shown = written.find((w) => w.i === view)?.c ?? written[0]?.c;

  return (
    <div className="hc-screen" role="dialog" aria-label="내 필기에 맞추기">
      <header className="hc-head">
        <strong>
          <PenLine size={18} /> 내 필기에 맞추기
        </strong>
        <span className="hc-steps" aria-label={done ? "결과" : `${step + 1} / ${HAND_CARDS.length}`}>
          {HAND_CARDS.map((_, i) => (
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
          <WritePad key={step} strokes={card.strokes} pen={pen} gamma={gamma0} level={level0} onAdd={addStroke} onPage={setPage} onTouch={() => setTouchHint(true)} />
          <p className="hc-hint">{touchHint && !card.strokes.length ? "손가락으로는 써지지 않습니다 — S펜으로 써 주세요." : HAND_CARDS[step].hint}</p>
        </main>
      )}

      {done && reading && (
        <main className="hc-body hc-result">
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
              <figure className="hc-pane">
                <figcaption>
                  지금 설정 <small>필압 {gammaWord(gamma0)} · 손떨림 보정 {curLabel}</small>
                </figcaption>
                <ComparePane card={shown} pen={pen} gamma={gamma0} level={level0} />
              </figure>
              <figure className="hc-pane mine">
                <figcaption>
                  맞춘 설정 <small>필압 {gammaWord(gamma)} · 손떨림 보정 {STABILIZE_LEVELS.find((l) => l.id === level)?.label}</small>
                </figcaption>
                <ComparePane card={shown} pen={pen} gamma={gamma} level={level} />
              </figure>
            </div>
          )}

          <div className="hc-controls">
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
          </div>
        </main>
      )}

      <footer className="hc-bar">
        {!done ? (
          <>
            <button className="btn" onClick={clearCard} disabled={!card?.strokes.length}>
              <RotateCcw size={16} /> 지우고 다시
            </button>
            <span className="hc-gap" />
            {step > 0 && (
              <button className="btn" onClick={() => setStep(step - 1)}>
                앞 장
              </button>
            )}
            <button className="btn primary" onClick={() => (step === HAND_CARDS.length - 1 ? showResult() : setStep(step + 1))} disabled={!card?.strokes.length}>
              {step === HAND_CARDS.length - 1 ? "결과 보기" : "다음"}
            </button>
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
            <button className="btn primary" onClick={() => reading && onApply({ gamma, level, reading })}>
              <Check size={16} /> 이걸로 쓰기
            </button>
          </>
        )}
      </footer>
    </div>
  );
}

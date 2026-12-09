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
  pressureWord,
  previewStroke,
  previewStrokes,
  readEnds,
  readHand,
  TRIM_LABELS,
  type EndsReading,
  type HandReading,
  type HandTune,
  type PadWriting,
  type PreviewPen,
  type RawSample,
  type RawStroke,
} from "../ink/handProfile";
import { fillStroke } from "../ink/inkPaint";
import { STABILIZE_LEVELS, type StabilizeLevel, type TrimLevel } from "../ink/smoothing";

// 내 필기에 맞추기 (v0.72, SPEC 6장 "내 필기에 맞추기"): 보기 문장 세 장을 따라 쓰면 누르는 힘·떨림을 재서
// 필압 곡선과 손떨림 보정 세기를 추천하고(v0.73: 시작·끝 갈고리·펜 튐도 세어 다듬기 세기·튐 잇는 시간까지), 방금 쓴 같은 글씨를 지금 설정·맞춘 설정으로 위아래에 그려 견주게 한다.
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
  trim: TrimLevel;
  bounce: BounceLevel;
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

/** 설정 한 벌을 말로 (견주는 칸 이름 옆) */
function tuneText(t: HandTune): string {
  return `필압 ${gammaWord(t.gamma)} · 손떨림 보정 ${STABILIZE_LEVELS.find((l) => l.id === t.level)?.label ?? "보통"} · 다듬기 ${TRIM_LABELS[t.trim]} · 튐 잇기 ${BOUNCE_LABELS[t.bounce]}`;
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

/** 한 장에 쓴 글씨를 정한 설정으로 (쓴 자리만 잘라, 칸에 다 들어가게 줄여서) */
function ComparePane({ card, pen, tune }: { card: Card; pen: PreviewPen; tune: HandTune }) {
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
    for (const s of previewStrokes(card.strokes, pen, page, tune)) fillStroke(ctx, s, page);
  }, [box, page, width, card, pen, tune]);
  return (
    <div className="hc-view" ref={wrapRef}>
      <canvas ref={canvasRef} />
    </div>
  );
}

/** 갈고리·튐을 센 결과 (추천한 필압 곡선·손떨림 보정으로 만든 앱 획에서) */
function endsOf(cards: Card[], pen: PreviewPen, r: HandReading, gamma0: number, level0: StabilizeLevel): EndsReading {
  return readEnds(padsOf(cards), pen, r.median === null ? gamma0 : r.gamma, r.level ?? level0);
}

export function HandCalibration({ pen: penProp, gamma: gamma0, level: level0, trim: trim0, bounce: bounce0, onApply, onClose }: Props) {
  // 여는 동안 펜은 그대로 (편집 화면이 다시 그려져도 칸을 다시 그리지 않게)
  const [pen] = useState(penProp);
  const [step, setStep] = useState(0);
  const [cards, setCards] = useState<Card[]>(() => HAND_CARDS.map(() => ({ strokes: [], page: null })));
  const [touchHint, setTouchHint] = useState(false);
  const done = step >= HAND_CARDS.length;
  const reading = useMemo(() => (done ? readHand(cards.flatMap((c) => c.strokes)) : null), [done, cards]);
  const ends = useMemo(() => (reading ? endsOf(cards, pen, reading, gamma0, level0) : null), [reading, cards, pen, gamma0, level0]);
  const [gamma, setGamma] = useState(gamma0);
  const [level, setLevel] = useState<StabilizeLevel>(level0);
  const [trim, setTrim] = useState<TrimLevel>(trim0);
  const [bounce, setBounce] = useState<BounceLevel>(bounce0);
  const tune0 = useMemo<HandTune>(() => ({ gamma: gamma0, level: level0, trim: trim0, bounce: bounce0 }), [gamma0, level0, trim0, bounce0]);
  const tune = useMemo<HandTune>(() => ({ gamma, level, trim, bounce }), [gamma, level, trim, bounce]);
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
    const e = endsOf(cards, pen, r, gamma0, level0);
    setGamma(r.median === null ? gamma0 : r.gamma);
    setLevel(r.level ?? level0);
    setTrim(e.hookStrokes >= HOOK_MIN_STROKES ? e.trim : trim0);
    setBounce(e.bounces > 0 ? e.bounce : bounce0);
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
  const recTrim = ends && ends.hookStrokes >= HOOK_MIN_STROKES ? ends.trim : null;
  const recBounce = ends && ends.bounces > 0 ? ends.bounce : null;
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
          <WritePad key={step} strokes={card.strokes} pen={pen} tune={tune0} onAdd={addStroke} onPage={setPage} onTouch={() => setTouchHint(true)} />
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
                  지금 설정 <small>{tuneText(tune0)}</small>
                </figcaption>
                <ComparePane card={shown} pen={pen} tune={tune0} />
              </figure>
              <figure className="hc-pane mine">
                <figcaption>
                  맞춘 설정 <small>{tuneText(tune)}</small>
                </figcaption>
                <ComparePane card={shown} pen={pen} tune={tune} />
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
            <button className="btn primary" onClick={() => reading && onApply({ gamma, level, trim, bounce, reading })}>
              <Check size={16} /> 이걸로 쓰기
            </button>
          </>
        )}
      </footer>
    </div>
  );
}

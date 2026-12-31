import { ArrowLeft, ArrowRight, Blinds, Check, Eraser, Eye, FileDown, PenLine, RotateCcw, Shuffle, Trash2, X, ZoomIn } from "lucide-react";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { collectVeils, quizView, readRecord, rectIn, shuffled, type QuizItem, type QuizRecord, type Rect } from "../doc/veilQuiz";
import { pageAspect, type DocState } from "../doc/types";
import type { PageSize } from "../ink/geometry";
import type { Stroke } from "../ink/types";
import { onBackPress } from "../lib/nativeShell";
import { getMeta, setMeta } from "../store/db";
import { regionCanvas } from "../view/pageSnapshot";

// 베일 형성평가 (v1.1, SPEC 6장): 문서의 베일을 모아 한 문제씩 크게 보여 주고, 걷어서 맞았는지 표시한다.
// 화면을 모두 덮는 창이라 교실 TV에 그대로 띄우거나 학생이 태블릿으로 혼자 풀 수 있다

interface Props {
  doc: DocState;
  inkOf: (pageId: string) => Stroke[];
  /** 지금 보던 페이지 ("이 쪽만") */
  currentPageId: string | undefined;
  /** 답 쓰는 칸 (펜 바의 펜으로) */
  renderInk: (a: { strokes: Stroke[]; page: PageSize; erase: boolean; onCommit: (strokes: Stroke[]) => void }) => ReactNode;
  /** 시험지 PDF로 */
  onPaper: (items: QuizItem[], progress: (done: number, total: number) => void) => Promise<void>;
  onGoPage: (pageId: string) => void;
  onClose: () => void;
}

const PREFS = "lessondeck.veilQuiz";
/** 베일이 날아가는 시간 (styles.css tb-lift) */
const LIFT_MS = 620;
const NONE: Stroke[] = [];

interface Prefs {
  shuffle: boolean;
  write: boolean;
}

function loadPrefs(): Prefs {
  try {
    const v = JSON.parse(localStorage.getItem(PREFS) ?? "null") as Partial<Prefs> | null;
    return { shuffle: v?.shuffle === true, write: v?.write !== false };
  } catch {
    return { shuffle: false, write: true };
  }
}

type Mark = "right" | "wrong";

interface Round {
  list: QuizItem[];
  at: number;
  marks: Record<string, Mark>;
  /** 정답을 본 문제 */
  seen: Record<string, true>;
}

const dayText = (t: number) => {
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

export default function VeilQuiz({ doc, inkOf, currentPageId, renderInk, onPaper, onGoPage, onClose }: Props) {
  // 푸는 동안 문서가 바뀌지 않는다 (동기화로 바뀌어도 지금 문제 그대로)
  const [frozen] = useState(doc);
  const { items, skipped } = useMemo(() => collectVeils(frozen), [frozen]);
  const [prefs, setPrefsState] = useState(loadPrefs);
  const setPrefs = (patch: Partial<Prefs>) => {
    const next = { ...prefs, ...patch };
    setPrefsState(next);
    try {
      localStorage.setItem(PREFS, JSON.stringify(next));
    } catch {
      // 기억하지 못해도 이번에는 된다
    }
  };
  const [record, setRecord] = useState<QuizRecord | null>(null);
  useEffect(() => {
    let on = true;
    getMeta<unknown>(`quiz:${frozen.id}`)
      .then((v) => on && setRecord(readRecord(v)))
      .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [frozen.id]);

  const [round, setRound] = useState<Round | null>(null);
  const [done, setDone] = useState(false);
  const start = (list: QuizItem[]) => {
    if (!list.length) return;
    setDone(false);
    setRound({ list: prefs.shuffle ? shuffled(list) : list, at: 0, marks: {}, seen: {} });
  };
  const finish = (r: Round) => {
    const rec: QuizRecord = { at: Date.now(), total: r.list.length, wrong: r.list.filter((it) => r.marks[it.id] !== "right").map((it) => it.id) };
    setRound(r);
    setDone(true);
    setRecord(rec);
    void setMeta(`quiz:${frozen.id}`, rec).catch(() => undefined);
  };

  /** 푸는 중에 나가면: 하나라도 표시했으면 거기까지의 결과를 보여 주고, 아니면 바로 닫는다 */
  const leave = () => {
    if (round && !done && Object.keys(round.marks).length) finish(round);
    else onClose();
  };
  const closeRef = useRef(leave);
  closeRef.current = leave;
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

  return (
    <div className="modal-backdrop vq" role="dialog" aria-label="베일 형성평가" data-no-gesture>
      {round && !done ? (
        <Play key={round.list[0].id + round.list.length} doc={frozen} inkOf={inkOf} round={round} setRound={setRound} write={prefs.write} onWrite={(write) => setPrefs({ write })} renderInk={renderInk} onFinish={finish} onClose={leave} />
      ) : round ? (
        <Result
          doc={frozen}
          inkOf={inkOf}
          round={round}
          onAgain={(wrongOnly) => start(wrongOnly ? round.list.filter((it) => round.marks[it.id] !== "right") : round.list)}
          onSetup={() => setRound(null)}
          onGoPage={onGoPage}
          onClose={onClose}
        />
      ) : (
        <Setup items={items} skipped={skipped} record={record} currentPageId={currentPageId} prefs={prefs} setPrefs={setPrefs} onStart={start} onPaper={onPaper} onClose={onClose} />
      )}
    </div>
  );
}

// ── 고르기 ──

function Setup({
  items,
  skipped,
  record,
  currentPageId,
  prefs,
  setPrefs,
  onStart,
  onPaper,
  onClose,
}: {
  items: QuizItem[];
  skipped: number;
  record: QuizRecord | null;
  currentPageId: string | undefined;
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;
  onStart: (list: QuizItem[]) => void;
  onPaper: Props["onPaper"];
  onClose: () => void;
}) {
  const pages = useMemo(() => {
    const m = new Map<string, { id: string; no: number; count: number }>();
    for (const it of items) {
      const p = m.get(it.pageId);
      if (p) p.count++;
      else m.set(it.pageId, { id: it.pageId, no: it.pageNo, count: 1 });
    }
    return [...m.values()];
  }, [items]);
  const [off, setOff] = useState<ReadonlySet<string>>(() => new Set());
  const chosen = items.filter((it) => !off.has(it.pageId));
  const wrong = record ? items.filter((it) => record.wrong.includes(it.id)) : [];
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const paper = async () => {
    if (busy) return;
    setBusy({ done: 0, total: 1 });
    try {
      await onPaper(chosen, (done, total) => setBusy({ done, total }));
    } finally {
      setBusy(null);
    }
  };
  const here = pages.some((p) => p.id === currentPageId);

  return (
    <section className="modal vq-setup">
      <header className="modal-head">
        <strong>
          <Blinds size={20} /> 베일 형성평가
        </strong>
        <button className="pp-icon" aria-label="닫기" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      {items.length === 0 ? (
        <p className="vq-empty">
          이 문서에는 아직 베일이 없습니다.
          <br />
          펜 바의 <b>베일</b>(블라인드)을 누르고 정답이 적힌 곳을 끌어서 가려 두면, 가린 곳만 모아 문제로 낼 수 있습니다.
          {skipped > 0 && (
            <>
              <br />
              웹앱·동영상 페이지의 베일 {skipped}개는 문제로 만들 수 없습니다.
            </>
          )}
        </p>
      ) : (
        <>
          <p className="vq-lead">
            베일로 가린 곳 <b>{items.length}개</b>를 모았습니다. 한 문제씩 크게 보고, 베일을 걷어 맞았는지 표시합니다.
            {skipped > 0 && ` (웹앱·동영상 페이지의 베일 ${skipped}개는 뺐습니다)`}
          </p>
          {record && (
            <div className="vq-last">
              <span>
                지난 결과 <b>{record.total - record.wrong.length}</b> / {record.total} · {dayText(record.at)}
              </span>
              {wrong.length > 0 && (
                <button className="btn" onClick={() => onStart(wrong)}>
                  <RotateCcw size={16} /> 틀린 {wrong.length}개만
                </button>
              )}
            </div>
          )}
          {pages.length > 1 && (
            <>
              <div className="vq-label">
                낼 쪽
                <span>
                  <button onClick={() => setOff(new Set())}>모두</button>
                  {here && <button onClick={() => setOff(new Set(pages.filter((p) => p.id !== currentPageId).map((p) => p.id)))}>보던 쪽만</button>}
                </span>
              </div>
              <div className="vq-pages">
                {pages.map((p) => (
                  <button
                    key={p.id}
                    aria-pressed={!off.has(p.id)}
                    className={off.has(p.id) ? undefined : "on"}
                    onClick={() =>
                      setOff((prev) => {
                        const next = new Set(prev);
                        if (!next.delete(p.id)) next.add(p.id);
                        return next;
                      })
                    }
                  >
                    {p.no}쪽 <small>{p.count}</small>
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="vq-opts">
            <Option on={prefs.shuffle} onChange={(shuffle) => setPrefs({ shuffle })} icon={<Shuffle size={17} />} label="문제 섞기" />
            <Option on={prefs.write} onChange={(write) => setPrefs({ write })} icon={<PenLine size={17} />} label="답 쓰는 칸" />
          </div>
          <div className="vq-go">
            <button className="btn" disabled={!chosen.length || !!busy} onClick={() => void paper()}>
              <FileDown size={18} /> {busy ? `만드는 중 ${Math.round((busy.done / Math.max(1, busy.total)) * 100)}%` : "시험지 PDF"}
            </button>
            <button className="btn primary" disabled={!chosen.length || !!busy} onClick={() => onStart(chosen)}>
              {chosen.length}문제 시작
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function Option({ on, onChange, icon, label }: { on: boolean; onChange: (on: boolean) => void; icon: ReactNode; label: string }) {
  return (
    <button role="switch" aria-checked={on} className={`ts-toggle${on ? " on" : ""}`} onClick={() => onChange(!on)}>
      <span className="ts-check">{on && <Check size={13} strokeWidth={3} />}</span>
      {icon}
      <span className="ts-toggle-text">{label}</span>
    </button>
  );
}

// ── 풀기 ──

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/** 그린 그림을 몇 장만 들고 있는다 (지금 문제와 다음 문제) */
function useShots(doc: DocState, inkOf: Props["inkOf"]) {
  const cache = useRef(new Map<string, Promise<HTMLCanvasElement | null>>());
  const inkRef = useRef(inkOf);
  inkRef.current = inkOf;
  const get = useCallback(
    (pageId: string, view: Rect, width: number): Promise<HTMLCanvasElement | null> => {
      const key = `${pageId}:${[view.x, view.y, view.w, view.h].map((n) => n.toFixed(4)).join(",")}:${width}`;
      const hit = cache.current.get(key);
      if (hit) {
        cache.current.delete(key);
        cache.current.set(key, hit);
        return hit;
      }
      const page = doc.pages.find((p) => p.id === pageId);
      const job = page ? regionCanvas(page, doc, inkRef.current(pageId), view, width) : Promise.resolve(null);
      cache.current.set(key, job);
      while (cache.current.size > 4) {
        const old = cache.current.keys().next().value!;
        const gone = cache.current.get(old);
        cache.current.delete(old);
        // 화면에 붙어 있는 것은 붙인 쪽이 떼어 낼 때까지 둔다
        void gone?.then((c) => c && !c.isConnected && free(c));
      }
      return job;
    },
    [doc],
  );
  useEffect(() => {
    const map = cache.current;
    return () => {
      for (const job of map.values()) void job.then((c) => c && free(c));
      map.clear();
    };
  }, []);
  return get;
}

function free(c: HTMLCanvasElement) {
  c.width = 0;
  c.height = 0;
}

const pct = (n: number) => `${n * 100}%`;
const place = (r: Rect): CSSProperties => ({ left: pct(r.x), top: pct(r.y), width: pct(r.w), height: pct(r.h) });

function Play({
  doc,
  inkOf,
  round,
  setRound,
  write,
  onWrite,
  renderInk,
  onFinish,
  onClose,
}: {
  doc: DocState;
  inkOf: Props["inkOf"];
  round: Round;
  setRound: (r: Round) => void;
  write: boolean;
  onWrite: (on: boolean) => void;
  renderInk: Props["renderInk"];
  onFinish: (r: Round) => void;
  onClose: () => void;
}) {
  const item = round.list[round.at];
  const page = doc.pages.find((p) => p.id === item.pageId)!;
  const aspect = pageAspect(page, doc.assets);
  const [near, setNear] = useState(false);
  const [stageRef, stage] = useSize<HTMLDivElement>();
  const [padRef, pad] = useSize<HTMLDivElement>();
  const getShot = useShots(doc, inkOf);
  const [shot, setShot] = useState<{ id: string; view: Rect; canvas: HTMLCanvasElement | null } | null>(null);
  const [lifting, setLifting] = useState(false);
  const [answers, setAnswers] = useState<Record<string, Stroke[]>>({});
  const [erase, setErase] = useState(false);
  const open = !!round.seen[item.id];

  const want = stage.height > 0 ? stage.width / stage.height : 1.8;
  const view = useMemo(() => quizView(item.rect, aspect, want, near), [item, aspect, want, near]);
  // 보일 크기: 부분의 비율대로 자리에 꽉 차게
  const ratio = (view.w * aspect) / view.h;
  const width = Math.max(1, Math.floor(Math.min(stage.width, stage.height * ratio)));
  const height = Math.max(1, Math.floor(width / ratio));
  const px = Math.round(Math.min(2600, width * Math.min(2.5, window.devicePixelRatio || 1)));

  useEffect(() => {
    if (stage.width < 40) return;
    let on = true;
    void getShot(item.pageId, view, px).then((canvas) => on && setShot({ id: item.id, view, canvas }));
    // 다음 문제를 미리
    const next = round.list[round.at + 1];
    const np = next && doc.pages.find((p) => p.id === next.pageId);
    if (np) {
      const a = pageAspect(np, doc.assets);
      const v = quizView(next.rect, a, want, near);
      const w = Math.floor(Math.min(stage.width, (stage.height * v.w * a) / v.h));
      void getShot(next.pageId, v, Math.round(Math.min(2600, w * Math.min(2.5, window.devicePixelRatio || 1))));
    }
    return () => {
      on = false;
    };
  }, [getShot, item, view, px, stage.width, stage.height, want, near, round.list, round.at, doc]);

  const liftTimer = useRef(0);
  useEffect(() => () => clearTimeout(liftTimer.current), []);
  const lift = () => {
    if (open || lifting) return;
    setLifting(true);
    clearTimeout(liftTimer.current);
    liftTimer.current = window.setTimeout(() => setLifting(false), LIFT_MS);
    setRound({ ...round, seen: { ...round.seen, [item.id]: true } });
  };
  const go = (at: number, marks = round.marks) => {
    setLifting(false);
    if (at < 0) return;
    if (at >= round.list.length) onFinish({ ...round, marks });
    else setRound({ ...round, at, marks });
  };
  const mark = (m: Mark) => go(round.at + 1, { ...round.marks, [item.id]: m });

  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if ([" ", "enter", "arrowright", "pagedown"].includes(k)) {
      if (e.repeat) return;
      // 이미 표시한 문제로 돌아왔으면 표시를 바꾸지 않고 넘어간다
      if (open && round.marks[item.id]) go(round.at + 1);
      else if (open) mark("right");
      else lift();
    } else if (k === "o" && open) mark("right");
    else if ((k === "x" || k === "backspace") && open) mark("wrong");
    else if (k === "arrowleft" || k === "pageup") go(round.at - 1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, []);

  const ready = shot?.id === item.id && shot.view === view;
  // 같은 그림에 걸친 다른 베일: 이번에 이미 걷어 본 것은 걷힌 채, 아직인 것은 덮어 둔다 (다른 문제의 답이 보이지 않게)
  const others = (page.boxes ?? []).flatMap((b) => {
    if (!b.veil || b.id === item.id || round.seen[b.id]) return [];
    const r = rectIn(view, { x: b.x, y: b.y, w: b.w ?? 0.16, h: b.h ?? 0.05 });
    return r ? [{ id: b.id, r }] : [];
  });
  const at = rectIn(view, item.rect);
  const ink = answers[item.id] ?? NONE;
  const labelPx = at ? Math.max(12, Math.min(64, at.h * height * 0.58, (at.w * width * 0.86) / Math.max(1, [...item.label].length))) : 20;

  return (
    <div className="vq-play">
      <header className="vq-bar">
        <button aria-label="끝내기" title="끝내기 (Esc)" onClick={onClose}>
          <X size={22} />
        </button>
        <strong>
          {round.at + 1} <small>/ {round.list.length}</small>
        </strong>
        <div className="vq-track" aria-hidden="true">
          {round.list.map((it, i) => (
            <i key={it.id} className={`${round.marks[it.id] ?? ""}${i === round.at ? " now" : ""}`} />
          ))}
        </div>
        <span className="vq-where">{item.pageNo}쪽</span>
        <button aria-label="가까이 보기" title="가까이 보기" aria-pressed={near} className={near ? "on" : undefined} onClick={() => setNear((v) => !v)}>
          <ZoomIn size={21} />
        </button>
        <button aria-label="답 쓰는 칸" title="답 쓰는 칸" aria-pressed={write} className={write ? "on" : undefined} onClick={() => onWrite(!write)}>
          <PenLine size={21} />
        </button>
      </header>

      <div className="vq-stage" ref={stageRef}>
        <div className="vq-card" style={{ width, height }}>
          <Shot canvas={ready ? shot.canvas : null} />
          {!ready && <span className="spinner" aria-label="불러오는 중" />}
          {ready && !shot.canvas && <p className="vq-missing">이 쪽의 원본을 아직 받지 못했습니다</p>}
          {others.map((o) => (
            <span key={o.id} className="vq-other" style={place(o.r)} />
          ))}
          {at && (open || lifting) && <span className={`vq-answer${lifting ? " fresh" : ""}`} style={place(at)} />}
          {at && (!open || lifting) && (
            <button className={`tb-veil${lifting ? " lifting" : ""}`} style={{ ...place(at), "--veil": item.color } as CSSProperties} aria-label="베일 걷기" onClick={lift}>
              <span className="veil-label" style={{ fontSize: labelPx }}>
                {item.label}
              </span>
            </button>
          )}
        </div>
      </div>

      {write && (
        <div className="vq-pad" ref={padRef}>
          {pad.width > 0 && (
            <Fragment key={item.id}>
              {renderInk({
                strokes: ink,
                page: pad,
                erase,
                onCommit: (strokes) => setAnswers((prev) => ({ ...prev, [item.id]: strokes })),
              })}
            </Fragment>
          )}
          {!ink.length && <span className="vq-pad-hint">여기에 답을 써 보세요</span>}
          <div className="vq-pad-tools">
            <button aria-label="지우개" aria-pressed={erase} className={erase ? "on" : undefined} onClick={() => setErase((v) => !v)}>
              <Eraser size={18} />
            </button>
            <button aria-label="쓴 답 모두 지우기" disabled={!ink.length} onClick={() => setAnswers((prev) => ({ ...prev, [item.id]: NONE }))}>
              <Trash2 size={18} />
            </button>
          </div>
        </div>
      )}

      <footer className="vq-foot">
        <button className="btn" disabled={round.at === 0} onClick={() => go(round.at - 1)}>
          <ArrowLeft size={18} /> 이전
        </button>
        {open ? (
          <>
            <button className="btn vq-wrong" onClick={() => mark("wrong")}>
              <X size={22} strokeWidth={3} /> 틀렸어요
            </button>
            <button className="btn vq-right" onClick={() => mark("right")}>
              <span className="vq-o" aria-hidden="true" /> 맞았어요
            </button>
          </>
        ) : (
          <button className="btn primary vq-show" onClick={lift}>
            <Eye size={20} /> 정답 보기
          </button>
        )}
        <button className="btn" onClick={() => go(round.at + 1)}>
          {round.at + 1 < round.list.length ? "건너뛰기" : "끝내기"} <ArrowRight size={18} />
        </button>
      </footer>
    </div>
  );
}

/** 그려 둔 캔버스를 그대로 붙인다 */
function Shot({ canvas }: { canvas: HTMLCanvasElement | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (canvas) ref.current!.replaceChildren(canvas);
    else ref.current!.replaceChildren();
  }, [canvas]);
  return <div className="vq-shot" ref={ref} />;
}

// ── 결과 ──

function Result({
  doc,
  inkOf,
  round,
  onAgain,
  onSetup,
  onGoPage,
  onClose,
}: {
  doc: DocState;
  inkOf: Props["inkOf"];
  round: Round;
  onAgain: (wrongOnly: boolean) => void;
  onSetup: () => void;
  onGoPage: (pageId: string) => void;
  onClose: () => void;
}) {
  const right = round.list.filter((it) => round.marks[it.id] === "right").length;
  const wrong = round.list.filter((it) => round.marks[it.id] !== "right");
  const total = round.list.length;
  return (
    <section className="modal vq-result">
      <header className="modal-head">
        <strong>
          <Blinds size={20} /> 형성평가 결과
        </strong>
        <button className="pp-icon" aria-label="닫기" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div className="vq-score">
        <b>{right}</b>
        <span>/ {total}</span>
        <em>{right === total ? "모두 맞았습니다" : `${Math.round((right / total) * 100)}%`}</em>
      </div>
      <div className="vq-meter" aria-hidden="true">
        <i style={{ width: pct(right / total) }} />
      </div>
      {wrong.length > 0 && (
        <>
          <div className="vq-label">다시 볼 것 {wrong.length}개</div>
          <div className="vq-review">
            {wrong.map((it) => (
              <button key={it.id} title={`${it.pageNo}쪽으로 가기`} onClick={() => onGoPage(it.pageId)}>
                <MiniShot doc={doc} strokes={inkOf(it.pageId)} item={it} />
                <span>
                  {it.pageNo}쪽 {round.marks[it.id] === "wrong" ? "틀림" : "건너뜀"} <ArrowRight size={13} />
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      <div className="vq-go">
        <button className="btn" onClick={onSetup}>
          처음 화면
        </button>
        <button className="btn" onClick={() => onAgain(false)}>
          <RotateCcw size={17} /> 전부 다시
        </button>
        {wrong.length > 0 && (
          <button className="btn primary" onClick={() => onAgain(true)}>
            틀린 것만 다시
          </button>
        )}
      </div>
    </section>
  );
}

/** 다시 볼 것의 작은 그림: 정답이 보이게, 그 자리에 표시 */
function MiniShot({ doc, strokes, item }: { doc: DocState; strokes: Stroke[]; item: QuizItem }) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const page = doc.pages.find((p) => p.id === item.pageId)!;
  const view = useMemo(() => quizView(item.rect, pageAspect(page, doc.assets), 2.2, true), [item, page, doc.assets]);
  const drawn = useRef(false);
  useEffect(() => {
    if (drawn.current) return;
    drawn.current = true;
    let made: HTMLCanvasElement | null = null;
    let on = true;
    void regionCanvas(page, doc, strokes, view, 560).then((c) => {
      made = c;
      if (on) setCanvas(c);
      else if (c) free(c);
    });
    return () => {
      on = false;
      drawn.current = false;
      if (made) free(made);
    };
  }, [page, doc, strokes, view]);
  const at = rectIn(view, item.rect);
  return (
    <span className="vq-mini" style={{ aspectRatio: String((view.w * pageAspect(page, doc.assets)) / view.h) }}>
      <Shot canvas={canvas} />
      {at && <span className="vq-answer" style={place(at)} />}
    </span>
  );
}

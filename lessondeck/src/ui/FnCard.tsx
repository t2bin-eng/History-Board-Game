import { AlarmClock, BellOff, Check, CircleCheck, Crop, ExternalLink, Eye, EyeOff, Layers, Link2, ListChecks, Mic, Pin, PinOff, Play, RotateCcw, Square, Trash2, Undo2, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { addDays, dayLabel, fnMeta, nextReview, pageRanges, REVIEW_DAYS, reviewDue, timeLabel } from "../doc/stickerFn";
import type { StickerFn } from "../doc/types";
import { onBackPress } from "../lib/nativeShell";
import { fnIcon } from "../view/FnLayer";

// 기능 스티커의 작은 창 (v1.4, SPEC 6장 "기능 스티커"): 메모와, 그 기능에서 고를 것들

interface Props {
  id: string;
  fn: StickerFn;
  locked: boolean;
  /** 연결한 곳 이름 ("3쪽" · 웹 주소) */
  linkLabel: string | null;
  /** 가리기: 지금 덮여 있는지 (베일이 없으면 null) */
  covered: boolean | null;
  pinned: boolean;
  voice: "rec" | "play" | null;
  hasVoice: boolean;
  /** 완료: 이 문서의 진도 */
  progress: { done: number; total: number; left: number[] } | null;
  onPatch: (patch: Partial<StickerFn>) => void;
  onReviewed: () => void;
  onArea: () => void;
  onLink: () => void;
  onRun: () => void;
  onRerecord: () => void;
  onQuiz: () => void;
  onAlarm: (at: number | null) => void;
  onCollect: () => void;
  onDelete: () => void;
  onClose: () => void;
}

const NOTE_MAX = 200;
const pad = (n: number) => String(n).padStart(2, "0");
const localInput = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export function FnCard(p: Props) {
  const { id, fn } = p;
  const meta = fnMeta(fn.kind);
  const ref = useRef<HTMLElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [note, setNote] = useState(fn.note ?? "");
  const noteRef = useRef(note);
  noteRef.current = note;

  // 메모는 창을 닫을 때(밖을 눌러도) 적는다
  const save = useRef<() => void>(() => undefined);
  save.current = () => {
    const text = noteRef.current.trim().slice(0, NOTE_MAX);
    if (text !== (fn.note ?? "")) p.onPatch({ note: text || undefined });
  };
  useEffect(() => () => save.current(), []);
  const close = useRef(p.onClose);
  close.current = p.onClose;

  // 스티커 옆에: 오른쪽 → 왼쪽 → 화면 안
  useLayoutEffect(() => {
    const el = ref.current;
    const at = document.querySelector<HTMLElement>(`.page.current [data-fn="${CSS.escape(id)}"]`)?.getBoundingClientRect();
    if (!el) return;
    const place = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const a = at ?? new DOMRect(vw / 2, vh / 3, 0, 0);
      const left = a.right + 12 + w <= vw - 8 ? a.right + 12 : a.left - 12 - w >= 8 ? a.left - 12 - w : Math.max(8, Math.min(vw - w - 8, a.left));
      setPos({ left, top: Math.max(8, Math.min(vh - h - 8, a.top - 12)) });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [id]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element;
      if (ref.current?.contains(t) || t.closest?.(".toast")) return;
      close.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close.current();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    const off = onBackPress(() => close.current());
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      off();
    };
  }, []);

  const collects = ["star", "question", "exam", "wrong", "idea", "review", "done"].includes(fn.kind);
  return createPortal(
    <section ref={ref} className="fn-card" role="dialog" aria-label={`${meta.name} 스티커`} style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden" }} data-no-gesture>
      <header>
        <img src={fnIcon(fn.kind)} alt="" />
        <div>
          <strong>{meta.name}</strong>
          <small>{dayLabel(fn.at)} 붙임</small>
        </div>
        <button className="pp-icon" aria-label="닫기" onClick={p.onClose}>
          <X size={18} />
        </button>
      </header>
      <Body {...p} />
      <textarea value={note} rows={2} maxLength={NOTE_MAX} placeholder={PLACEHOLDER[fn.kind] ?? "메모"} aria-label="메모" onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
      <footer>
        {meta.area && (
          <button onClick={p.onArea}>
            <Crop size={16} /> 다시 감싸기
          </button>
        )}
        {collects && (
          <button onClick={p.onCollect}>
            <Layers size={16} /> 모아 보기
          </button>
        )}
        <span />
        {!p.locked && (
          <button className="danger" aria-label="스티커 지우기" title="지우기" onClick={p.onDelete}>
            <Trash2 size={16} />
          </button>
        )}
      </footer>
    </section>,
    document.body,
  );
}

const PLACEHOLDER: Partial<Record<StickerFn["kind"], string>> = {
  question: "무엇이 궁금했나요?",
  clock: "알림에 보일 말",
  wrong: "왜 틀렸는지",
  idea: "떠오른 생각",
};

function Body(p: Props) {
  const { fn } = p;
  const meta = fnMeta(fn.kind);
  switch (fn.kind) {
    case "question":
    case "exam":
    case "wrong":
      return (
        <Row>
          <button className={fn.done ? "on" : "primary"} aria-pressed={!!fn.done} onClick={() => p.onPatch({ done: fn.done ? undefined : Date.now() })}>
            {fn.done ? <Undo2 size={17} /> : <Check size={17} />} {fn.done ? `${meta.doneLabel} (${dayLabel(fn.done)}) · 되돌리기` : meta.doneLabel}
          </button>
        </Row>
      );
    case "review": {
      const next = nextReview(fn);
      const n = fn.review?.n ?? 0;
      const due = reviewDue(fn);
      return (
        <>
          <ol className="fn-steps" aria-label="복습 차례">
            {REVIEW_DAYS.map((d, i) => (
              <li key={d} className={i < n ? "past" : i === n ? "now" : undefined}>
                {i < n ? <Check size={13} strokeWidth={3.4} /> : null}
                {d}일
              </li>
            ))}
          </ol>
          <p className="fn-line">{next === null ? "네 번 모두 복습했습니다" : due ? "오늘 복습할 차례입니다" : `다음 복습은 ${dayLabel(next)}`}</p>
          <Row>
            {next !== null && (
              <button className={due ? "primary" : undefined} onClick={p.onReviewed}>
                <Check size={17} /> {due ? "복습함" : "미리 복습함"}
              </button>
            )}
            {n > 0 && (
              <button onClick={() => p.onPatch({ review: { start: Date.now(), n: 0 } })}>
                <RotateCcw size={16} /> 처음부터
              </button>
            )}
          </Row>
        </>
      );
    }
    case "clock":
      return <Alarm {...p} />;
    case "link":
      return (
        <>
          <p className="fn-line">{p.linkLabel ? `${p.linkLabel}에 연결됨` : "아직 연결한 곳이 없습니다"}</p>
          <Row>
            {p.linkLabel && (
              <button className="primary" onClick={p.onRun}>
                <ExternalLink size={17} /> 가기
              </button>
            )}
            <button className={p.linkLabel ? undefined : "primary"} onClick={p.onLink}>
              <Link2 size={17} /> {p.linkLabel ? "다른 곳에" : "연결하기"}
            </button>
          </Row>
        </>
      );
    case "voice":
      return (
        <Row>
          <button className="primary" onClick={p.onRun}>
            {p.voice === "rec" ? <Square size={15} fill="currentColor" /> : p.voice === "play" ? <Square size={15} fill="currentColor" /> : p.hasVoice ? <Play size={17} /> : <Mic size={17} />}{" "}
            {p.voice === "rec" ? "녹음 마치기" : p.voice === "play" ? "그만 듣기" : p.hasVoice ? "듣기" : "녹음하기"}
          </button>
          {p.hasVoice && !p.voice && (
            <button onClick={p.onRerecord}>
              <Mic size={16} /> 다시 녹음
            </button>
          )}
        </Row>
      );
    case "hide":
      return (
        <>
          {p.covered === null && <p className="fn-line">가린 베일이 없습니다. 다시 감싸면 새로 덮습니다.</p>}
          <Row>
            {p.covered !== null && (
              <button className="primary" onClick={p.onRun}>
                {p.covered ? <Eye size={17} /> : <EyeOff size={17} />} {p.covered ? "걷기" : "덮기"}
              </button>
            )}
            <button onClick={p.onQuiz}>
              <ListChecks size={17} /> 형성평가
            </button>
          </Row>
        </>
      );
    case "pin":
      return (
        <Row>
          <button className="primary" onClick={p.onRun}>
            {p.pinned ? <PinOff size={17} /> : <Pin size={17} />} {p.pinned ? "떼기" : "화면에 고정"}
          </button>
        </Row>
      );
    case "done": {
      const g = p.progress;
      return g ? (
        <div className="fn-progress">
          <span>
            <i style={{ width: `${(g.done / g.total) * 100}%` }} />
          </span>
          <p className="fn-line">
            {g.total}쪽 가운데 <b>{g.done}쪽</b> 완료{g.left.length > 0 && ` · 남은 쪽 ${pageRanges(g.left)}`}
          </p>
        </div>
      ) : null;
    }
    default:
      return null;
  }
}

const Row = ({ children }: { children: ReactNode }) => <div className="fn-actions">{children}</div>;

function Alarm({ fn, onAlarm }: Props) {
  const now = Date.now();
  const set = fn.alarm && fn.alarm > now ? fn.alarm : null;
  const [custom, setCustom] = useState(() => localInput(set ?? now + 3_600_000));
  const morning = new Date(addDays(now, 1)).setHours(8, 0, 0, 0);
  const quick = [
    { label: "10분 뒤", at: () => Date.now() + 600_000 },
    { label: "1시간 뒤", at: () => Date.now() + 3_600_000 },
    { label: "내일 아침 8시", at: () => morning },
    { label: "일주일 뒤", at: () => new Date(addDays(now, 7)).setHours(8, 0, 0, 0) },
  ];
  const chosen = new Date(custom).getTime();
  return (
    <>
      <p className="fn-line">
        <AlarmClock size={15} /> {set ? `${timeLabel(set)}에 알립니다` : fn.alarm ? `${timeLabel(fn.alarm)}에 알렸습니다` : "언제 알릴까요?"}
      </p>
      <div className="fn-chips">
        {quick.map((q) => (
          <button key={q.label} onClick={() => onAlarm(q.at())}>
            {q.label}
          </button>
        ))}
      </div>
      <div className="fn-when">
        <input type="datetime-local" aria-label="알릴 날짜와 시각" value={custom} min={localInput(now)} onChange={(e) => setCustom(e.target.value)} />
        <button className="primary" disabled={!(chosen > now)} onClick={() => onAlarm(chosen)}>
          <CircleCheck size={16} /> 정하기
        </button>
      </div>
      {set && (
        <Row>
          <button onClick={() => onAlarm(null)}>
            <BellOff size={16} /> 알림 끄기
          </button>
        </Row>
      )}
    </>
  );
}

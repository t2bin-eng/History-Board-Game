import { Check, Dices, Minimize2, Minus, Pause, Play, Plus, RotateCcw, Timer, Watch, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  addTime,
  clockText,
  draw,
  elapsed,
  isDone,
  loadPrefs,
  MAX_COUNT,
  MAX_NUMBER,
  newClock,
  parseSkip,
  pause,
  pool,
  readySound,
  remaining,
  savePrefs,
  setClassTools,
  start,
  useClassTools,
  type ClassPrefs,
  type ClassTab,
} from "../lib/classTools";
import { useFloatingDrag } from "../view/useFloatingDrag";

// 수업 도구 창 (v0.79, SPEC 6장 "수업 도구"): 페이지 위에 떠 있고 끌어 옮긴다. 줄이면 시간만 보이는 알약

const TABS: { id: ClassTab; label: string; icon: typeof Timer }[] = [
  { id: "timer", label: "타이머", icon: Timer },
  { id: "stopwatch", label: "초시계", icon: Watch },
  { id: "picker", label: "번호 뽑기", icon: Dices },
];
const PRESETS = [1, 3, 5, 10, 15];
/** 뽑는 동안 숫자가 바뀌는 시간 (ms) */
const ROLL_MS = 700;

export function ClassTools() {
  const s = useClassTools();
  return s.open ? <Panel /> : null;
}

function Panel() {
  const s = useClassTools();
  const [prefs, setPrefsState] = useState(loadPrefs);
  const setPrefs = (patch: Partial<ClassPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefsState(next);
    savePrefs(next);
  };
  const float = useFloatingDrag<HTMLDivElement>({
    storageKey: "lessondeck.classToolsPos",
    canStart: (t) => !t.closest("button, input, label"),
    onTap: () => s.small && setClassTools({ small: false }),
  });
  const clock = prefs.tab === "stopwatch" ? s.watch : s.timer;
  const running = clock.startedAt !== null;
  const now = useNow(running);
  const done = isDone(s.timer, now);
  const text = prefs.tab === "stopwatch" ? clockText(elapsed(s.watch, now), true) : clockText(remaining(s.timer, now), false);

  const close = () => {
    // 닫으면 시계도 멈추고 처음으로 (보이지 않는 채 울리지 않게)
    setClassTools({ open: false, small: false, timer: newClock(prefs.minutes * 60_000), watch: newClock(null), drawn: [], last: [] });
  };
  const small = s.small && prefs.tab !== "picker";
  const cls = `class-tools${small ? " small" : ""}${done && prefs.tab === "timer" ? " done" : ""}${float.dragging ? " dragging" : ""}`;

  if (small)
    return (
      <div ref={float.ref} className={cls} style={float.style} role="timer" aria-label={`남은 시간 ${text}`} title="누르면 크게 · 끌어서 옮기기" data-no-gesture {...float.handlers}>
        <span className="ct-time">{text}</span>
      </div>
    );

  return (
    <div ref={float.ref} className={cls} style={float.style} role="dialog" aria-label="수업 도구" data-no-gesture {...float.handlers}>
      <div className="ct-head">
        <div className="ct-tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={prefs.tab === t.id} className={prefs.tab === t.id ? "on" : undefined} onClick={() => setPrefs({ tab: t.id })}>
              <t.icon size={16} /> {t.label}
            </button>
          ))}
        </div>
        {prefs.tab !== "picker" && (
          <button className="ct-icon" aria-label="작게" title="시간만 작게" onClick={() => setClassTools({ small: true })}>
            <Minimize2 size={18} />
          </button>
        )}
        <button className="ct-icon" aria-label="수업 도구 닫기" title="닫기" onClick={close}>
          <X size={20} />
        </button>
      </div>
      {prefs.tab === "picker" ? (
        <Picker prefs={prefs} setPrefs={setPrefs} />
      ) : (
        <>
          <div className="ct-time" role="timer" aria-live={done ? "assertive" : "off"}>
            {text}
          </div>
          {prefs.tab === "timer" && (
            <div className="ct-row" role="group" aria-label="시간">
              {PRESETS.map((m) => (
                <button
                  key={m}
                  className={`ts-target${prefs.minutes === m ? " active" : ""}`}
                  onClick={() => {
                    setPrefs({ minutes: m });
                    setClassTools({ timer: newClock(m * 60_000) });
                  }}
                >
                  {m}분
                </button>
              ))}
              <button className="ts-target" title="1분 더하기" onClick={() => setClassTools({ timer: addTime(s.timer, 60_000, Date.now()) })}>
                +1분
              </button>
            </div>
          )}
          <div className="ct-row">
            <button
              className="btn primary ct-main"
              disabled={prefs.tab === "timer" && done}
              onClick={() => {
                readySound();
                const next = (running ? pause : start)(clock, Date.now());
                setClassTools(prefs.tab === "stopwatch" ? { watch: next } : { timer: next });
              }}
            >
              {running ? <Pause size={18} /> : <Play size={18} />}
              {running ? "멈춤" : clock.spent > 0 && !done ? "계속" : "시작"}
            </button>
            <button className="btn" onClick={() => setClassTools(prefs.tab === "stopwatch" ? { watch: newClock(null) } : { timer: newClock(prefs.minutes * 60_000) })}>
              <RotateCcw size={16} /> 처음으로
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Picker({ prefs, setPrefs }: { prefs: ClassPrefs; setPrefs: (p: Partial<ClassPrefs>) => void }) {
  const s = useClassTools();
  /** 뽑는 동안 보이는 아무 번호 */
  const [rolling, setRolling] = useState<number[] | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  useEffect(() => () => clearInterval(timer.current), []);
  const [skipText, setSkipText] = useState(prefs.skip.join(", "));
  const left = pool(prefs, s.drawn).length;

  const go = () => {
    const picked = draw(prefs, s.drawn);
    if (!picked.length || rolling) return;
    const settle = () => {
      clearInterval(timer.current);
      setRolling(null);
      setClassTools({ last: picked, drawn: prefs.again ? s.drawn : [...s.drawn, ...picked] });
    };
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      settle();
      return;
    }
    const until = Date.now() + ROLL_MS;
    const any = () => picked.map(() => 1 + Math.floor(Math.random() * prefs.max));
    setRolling(any());
    timer.current = setInterval(() => (Date.now() >= until ? settle() : setRolling(any())), 60);
  };
  const shown = rolling ?? s.last;

  return (
    <>
      <div className={`ct-picked${rolling ? " rolling" : ""}${shown.length > 5 ? " many" : ""}`} aria-live={rolling ? "off" : "polite"}>
        {shown.length ? shown.map((n, i) => <span key={i}>{n}</span>) : <small>1~{prefs.max}번 가운데 뽑습니다</small>}
      </div>
      <div className="ct-row ct-steps">
        <Stepper label="끝 번호" value={prefs.max} min={2} max={MAX_NUMBER} onChange={(max) => setPrefs({ max, skip: prefs.skip.filter((n) => n <= max) })} />
        <Stepper label="뽑을 수" value={prefs.count} min={1} max={MAX_COUNT} onChange={(count) => setPrefs({ count })} />
      </div>
      <label className="ct-skip">
        뺄 번호
        <input
          type="text"
          inputMode="numeric"
          value={skipText}
          placeholder="결번·결석: 7, 13"
          onChange={(e) => {
            setSkipText(e.target.value);
            setPrefs({ skip: parseSkip(e.target.value, prefs.max) });
          }}
          onBlur={() => setSkipText(prefs.skip.join(", "))}
        />
      </label>
      <button role="switch" aria-checked={prefs.again} className={`ts-toggle${prefs.again ? " on" : ""}`} onClick={() => setPrefs({ again: !prefs.again })}>
        <span className="ts-check">{prefs.again && <Check size={13} strokeWidth={3} />}</span>
        <span className="ts-toggle-text">
          뽑은 번호도 다시 뽑기
          <small>{prefs.again ? "늘 모두 가운데서" : `남은 번호 ${left}개`}</small>
        </span>
      </button>
      <div className="ct-row">
        <button className="btn primary ct-main" disabled={!left || !!rolling} onClick={go}>
          <Dices size={18} /> {left ? "뽑기" : "모두 뽑았습니다"}
        </button>
        <button className="btn" disabled={!s.drawn.length && !s.last.length} onClick={() => setClassTools({ drawn: [], last: [] })}>
          <RotateCcw size={16} /> 처음으로
        </button>
      </div>
      {s.drawn.length > 0 && <div className="ct-drawn">뽑은 번호: {s.drawn.join(" · ")}</div>}
    </>
  );
}

function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="ct-step" role="group" aria-label={label}>
      <small>{label}</small>
      <button aria-label={`${label} 줄이기`} disabled={value <= min} onClick={() => onChange(value - 1)}>
        <Minus size={16} />
      </button>
      <strong>{value}</strong>
      <button aria-label={`${label} 늘리기`} disabled={value >= max} onClick={() => onChange(value + 1)}>
        <Plus size={16} />
      </button>
    </div>
  );
}

/** 흐르는 동안만 0.2초마다 지금 시각 */
function useNow(running: boolean): number {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => tick((n) => n + 1), 200);
    return () => clearInterval(t);
  }, [running]);
  return Date.now();
}

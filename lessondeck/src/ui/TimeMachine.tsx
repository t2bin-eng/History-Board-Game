import { AudioLines, CopyPlus, Ellipsis, FastForward, History, Pause, Play, SkipBack, SkipForward, StepBack, StepForward, Trash2, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Frame } from "../doc/pageCut";
import { buildHistory, drawTime, erasedAt, makeAxis, partOf, posAt, realAt, stepAt, strokesAt, whenLabel, withMarks, type InkEvent, type InkVersion } from "../ink/inkLog";
import { isHiddenIn, visibleStrokes, type LayerMask } from "../doc/layers";
import type { Stroke } from "../ink/types";
import { onBackPress } from "../lib/nativeShell";
import { offsetOf, recordingAt } from "../lib/recordings";
import { setReplayFrame } from "../lib/timeMachine";
import { useFloatingDrag } from "../view/useFloatingDrag";
import { clearInkLog, inkLogOn, readInkLog, setInkLogOn } from "../store/inkLogStore";
import type { PanelItem } from "./RecordingPanel";

// 필기 타임머신 (v1.3, SPEC 6장): 화면 아래 시간 막대로 지금 페이지의 필기를 어느 때로든 돌려 보고 재생한다. 보기만 하고 필기는 바꾸지 않는다.

interface Props {
  docId: string;
  pageId: string;
  /** 지금 필기 */
  present: Stroke[];
  /** 감춘 레이어 (v1.6): 보여 줄 때만 뺀다 — 기록·되돌리기는 온 필기로 */
  hidden: LayerMask;
  frame: Frame;
  /** 페이지의 가로÷세로 */
  aspect: number;
  /** 옛 틀에서 적힌 획을 지금 틀의 자리로 */
  remap: (list: Stroke[], from: Frame) => Stroke[];
  recordings: PanelItem[];
  /** 그때의 필기로 된 복사본을 바로 뒤에 */
  onSavePage: (strokes: Stroke[], when: string) => void;
  /** 지금 필기를 이것으로 (실행 취소 됨) */
  onCommit: (strokes: Stroke[], message: string) => void;
  onClose: () => void;
  notify: (msg: string) => void;
}

const SPEEDS = [1, 2, 4, 8];
const SETTINGS_KEY = "lessondeck.timeMachine";
const TEN_MIN = 10 * 60_000;

function loadSettings(): { speed: number; skip: boolean; sound: boolean } {
  try {
    const v = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") as Record<string, unknown>;
    return { speed: SPEEDS.includes(v.speed as number) ? (v.speed as number) : 2, skip: v.skip !== false, sound: v.sound === true };
  } catch {
    return { speed: 2, skip: true, sound: false };
  }
}

export default function TimeMachine(props: Props) {
  const { docId, pageId, present, hidden, frame, aspect, remap, recordings, notify, onClose } = props;
  const [log, setLog] = useState<InkEvent[] | null>(null);
  const [settings, setSettings] = useState(loadSettings);
  const [playing, setPlaying] = useState(false);
  const [ghostOn, setGhostOn] = useState(false);
  const [more, setMore] = useState(false);
  const [logging, setLogging] = useState(inkLogOn);
  const [view, setView] = useState<{ k: number; real: number; end: boolean }>({ k: -1, real: 0, end: true });
  const pos = useRef(Infinity);
  /** 긋는 중인 모습이 보이는지 */
  const drawing = useRef(false);
  const range = useRef<HTMLInputElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const float = useFloatingDrag<HTMLElement>({ storageKey: "lessondeck.timePos", canStart: (t) => !t.closest("button, input") });

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // 기억하지 못해도 된다
    }
  }, [settings]);

  // 기록 읽기: 페이지를 바꾸거나 필기가 바뀌면(되살리기 등) 다시. 편집 화면이 방금 바뀐 것을 적은 다음에 읽는다
  const [loaded, setLoaded] = useState<{ present: Stroke[]; pageId: string } | null>(null);
  useEffect(() => {
    let off = false;
    const timer = setTimeout(() => {
      readInkLog(docId, pageId)
        .catch((err) => {
          console.error(err);
          return [];
        })
        .then((events) => {
          if (off) return;
          setLog(events);
          setLoaded({ present, pageId });
        });
    }, 0);
    return () => {
      off = true;
      clearTimeout(timer);
    };
  }, [docId, pageId, present]);

  const remapRef = useRef(remap);
  remapRef.current = remap;
  const { x, y, w, h } = frame;
  // 이 페이지에 쓰는 동안 녹음한 것
  const recs = useMemo(() => {
    const times = [...(log ?? []).map((e) => e.t), ...present.map((s) => s.t ?? 0)];
    return recordings.filter((r) => r.url && times.some((t) => recordingAt([r.rec], t, 0))).map((r) => r.rec);
  }, [recordings, log, present]);
  const hasSound = recs.length > 0;
  const sound = settings.sound && hasSound;
  const marks = useMemo(() => (sound ? recs.flatMap((r) => r.parts.flatMap(([s, len]) => [s, s + len])) : []), [sound, recs]);
  const history = useMemo(
    () => (log && loaded?.pageId === pageId ? buildHistory(withMarks(log, marks), loaded.present, { x, y, w, h }, (list, from) => remapRef.current(list, from)) : null),
    [log, loaded, pageId, x, y, w, h, marks],
  );
  const axis = useMemo(
    () =>
      makeAxis(
        history?.steps.map((s) => s.t) ?? [],
        settings.skip,
        sound
          ? (a, b) => recs.some((r) => r.parts.some(([s, len]) => a >= s && b <= s + len))
          : undefined,
      ),
    [history, settings.skip, sound, recs],
  );
  /** 일 하나로 획 하나만 새로 생긴 것 → 그 획 (긋는 모습으로 보일 것) */
  const single = useMemo(() => {
    const at = new Map<number, InkVersion | null>();
    for (const v of history?.versions ?? []) if (v.born >= 0) at.set(v.born, at.has(v.born) || history!.steps[v.born].del ? null : v);
    return at;
  }, [history]);
  const empty = !!history && !history.steps.some((s) => s.add || s.del);

  /** 재생 시간 p의 모습을 그리고 막대·시각을 맞춘다 */
  const lastView = useRef(0);
  const show = useCallback(
    (p: number, force = true) => {
      if (!history) return;
      const at = Math.max(0, Math.min(axis.length, p));
      pos.current = at;
      const k = stepAt(axis, at);
      const next = single.get(k + 1);
      let live: Stroke | null = null;
      if (next && k + 1 < axis.pos.length) {
        const room = axis.pos[k + 1] - (k >= 0 ? axis.pos[k] : 0);
        const dur = drawTime(next.s, aspect, room);
        if (dur > 0) live = partOf(next.s, 1 - (axis.pos[k + 1] - at) / dur);
      }
      drawing.current = !!live;
      const seen = !live || !isHiddenIn(hidden, live);
      setReplayFrame({ pageId, strokes: visibleStrokes(strokesAt(history, k), hidden), live: seen ? live : null, ghosts: ghostOn ? visibleStrokes(erasedAt(history, k), hidden) : [] });
      if (range.current) range.current.value = String(at);
      const now = performance.now();
      if (!force && now - lastView.current < 90) return;
      lastView.current = now;
      setView({ k, real: realAt(axis, at), end: at >= axis.length - 1e-6 });
    },
    [history, axis, single, aspect, pageId, ghostOn, hidden],
  );

  // 막대의 눈금이 바뀌면(공백 건너뛰기 등) 보고 있던 시각 그대로
  const shown = useRef<{ axis: typeof axis; page: string } | null>(null);
  useEffect(() => {
    if (!history) return;
    const prev = shown.current;
    const atEnd = !prev || prev.page !== pageId || pos.current >= prev.axis.length - 1e-6;
    show(atEnd ? axis.length : prev.axis === axis ? pos.current : posAt(axis, realAt(prev.axis, pos.current)));
    shown.current = { axis, page: pageId };
  }, [show, history, axis, pageId]);
  useEffect(() => () => setReplayFrame(null), []);
  useEffect(() => setPlaying(false), [pageId]);

  // ── 녹음과 함께: 재생하는 자리의 시각에 맞춰 튼다 ──
  const track = useRef<{ id: string; ready: boolean; since: number } | null>(null);
  const hush = useCallback(() => audio.current?.pause(), []);
  /** 소리를 자리에 맞춘다. 아직 준비 중이면 false (그동안 그림도 기다린다) */
  const syncSound = useCallback(
    (real: number, speed: number): boolean => {
      const el = audio.current;
      if (!el) return true;
      const rec = recordingAt(recs, real, 0);
      const url = rec && recordings.find((r) => r.rec.id === rec.id)?.url;
      if (!rec || !url) {
        el.pause();
        return true;
      }
      if (track.current?.id !== rec.id) {
        track.current = { id: rec.id, ready: false, since: performance.now() };
        el.src = url;
        el.load();
      }
      if (!track.current.ready) return performance.now() - track.current.since > 2500;
      const want = offsetOf(rec, real) / 1000;
      if (Math.abs(el.currentTime - want) > 0.35 + 0.1 * speed) el.currentTime = want;
      el.playbackRate = speed;
      if (el.paused) void el.play().catch(() => undefined);
      return true;
    },
    [recs, recordings],
  );
  /** 길이를 모르는 녹음(webm)은 끝까지 한 번 가 봐야 자리를 옮길 수 있다 */
  const onMeta = () => {
    const el = audio.current;
    if (!el || !track.current || track.current.ready) return;
    if (Number.isFinite(el.duration)) track.current.ready = true;
    else if (el.currentTime < 1e6) el.currentTime = 1e9;
  };

  useEffect(() => {
    if (!playing || !history) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(200, now - last);
      last = now;
      const ready = !sound || syncSound(realAt(axis, pos.current), settings.speed);
      if (ready) show(pos.current + dt * settings.speed, false);
      if (pos.current >= axis.length - 1e-6) {
        show(axis.length);
        setPlaying(false);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      hush();
    };
  }, [playing, history, axis, show, settings.speed, sound, syncSound, hush]);

  const toggle = useCallback(() => {
    if (!history?.steps.length) return;
    if (!playing && pos.current >= axis.length - 1e-6) show(0);
    setPlaying(!playing);
  }, [history, playing, axis, show]);
  const go = useCallback(
    (p: number) => {
      setPlaying(false);
      show(p);
    },
    [show],
  );
  const step = useCallback(
    (by: 1 | -1) => {
      const k = stepAt(axis, pos.current);
      // 녹음의 시작·끝은 획이 아니므로 지나친다
      const still = (i: number) => !!history?.steps[i] && !history.steps[i].add && !history.steps[i].del;
      let to = by > 0 ? k + 1 : k;
      while (still(to)) to += by;
      // 긋는 중인 획이 보이면 뒤로는 그 획을 긋기 전까지만
      if (by < 0 && !drawing.current) to--;
      go(to < 0 ? 0 : (axis.pos[to] ?? axis.length));
    },
    [axis, go, history],
  );
  const back10 = () => {
    const real = realAt(axis, pos.current);
    const first = axis.t[0];
    if (real - TEN_MIN <= first) {
      go(0);
      notify("10분 전에는 기록이 없어 처음으로 갑니다");
    } else go(posAt(axis, real - TEN_MIN));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector(".ctx-menu, .modal-backdrop") || (e.target as HTMLElement | null)?.closest?.("input:not([type=range]), textarea, [contenteditable=true]")) return;
      if (e.key === "Escape") onClose();
      else if (e.key === " ") toggle();
      else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(axis.length);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    const offBack = onBackPress(onClose);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      offBack();
    };
  }, [onClose, toggle, step, go, axis]);

  const ticks = useMemo(() => {
    if (!history) return { add: "", del: "" };
    const at = (i: number) => Math.round((axis.pos[i] / axis.length) * 10000) / 10;
    let add = "";
    let del = "";
    let lastAdd = -1;
    let lastDel = -1;
    history.steps.forEach((s, i) => {
      const px = at(i);
      // 촘촘한 눈금은 솎는다
      if (s.del && px - lastDel >= 1) del += `M${(lastDel = px)} 0V1`;
      else if (s.add && !s.del && px - lastAdd >= 1) add += `M${(lastAdd = px)} 0V1`;
    });
    return { add, del };
  }, [history, axis]);

  const now = history && !empty ? strokesAt(history, view.k) : present;
  const erased = history && ghostOn ? erasedAt(history, view.k) : [];
  const label = empty || !history ? "" : view.k < 0 ? `처음 (${whenLabel(axis.t[0])} 전)` : view.end ? "지금" : whenLabel(view.real);

  return (
    <section ref={float.ref} className={`tm-panel${float.dragging ? " dragging" : ""}`} style={float.style} {...float.handlers} role="dialog" aria-label="필기 타임머신" data-no-gesture>
      <header>
        <History size={18} aria-hidden="true" />
        <strong className="tm-when" aria-live="off">
          {label || "필기 타임머신"}
          {!empty && history && view.k >= 0 && !view.end && <small> {new Date(view.real).getSeconds()}초</small>}
        </strong>
        {!empty && history && <small className="tm-count">획 {now.length}개</small>}
        <span className="tm-spacer" />
        {!empty && history && (
          <>
            <button type="button" className={`tm-chip${ghostOn ? " on" : ""}`} aria-pressed={ghostOn} onClick={() => setGhostOn(!ghostOn)}>
              지운 필기
            </button>
            <button type="button" className={`tm-chip${settings.skip ? " on" : ""}`} aria-pressed={settings.skip} onClick={() => setSettings({ ...settings, skip: !settings.skip })}>
              <FastForward size={15} aria-hidden="true" /> 공백 건너뛰기
            </button>
            {hasSound && (
              <button type="button" className={`tm-chip${settings.sound ? " on" : ""}`} aria-pressed={settings.sound} onClick={() => setSettings({ ...settings, sound: !settings.sound })}>
                <AudioLines size={15} aria-hidden="true" /> 녹음과 함께
              </button>
            )}
          </>
        )}
        <button type="button" className="tm-icon" aria-label="타임머신 더보기" aria-expanded={more} onClick={() => setMore(!more)}>
          <Ellipsis size={19} />
        </button>
        <button type="button" className="tm-icon" aria-label="타임머신 닫기" onClick={onClose}>
          <X size={19} />
        </button>
      </header>
      {more && (
        <div className="tm-more">
          <button type="button" className={`tm-chip${logging ? " on" : ""}`} role="switch" aria-checked={logging} onClick={() => {
            setInkLogOn(!logging);
            setLogging(!logging);
            notify(logging ? "이제 필기 과정을 기록하지 않습니다" : "이제부터 필기 과정을 기록합니다");
          }}>
            필기 과정 기록 {logging ? "켬" : "끔"}
          </button>
          <button type="button" className="tm-chip danger" disabled={empty} onClick={() => {
            if (!window.confirm("이 페이지의 필기 과정 기록을 지울까요?\n지금 필기는 그대로 남고, 지웠던 필기는 다시 볼 수 없습니다.")) return;
            setPlaying(false);
            void clearInkLog(docId, pageId).then(() => {
              setLog([]);
              setMore(false);
              notify("필기 과정 기록을 지웠습니다");
            });
          }}>
            <Trash2 size={15} aria-hidden="true" /> 이 페이지 기록 지우기
          </button>
          <small>기록은 이 기기에만 있고, 동기화·내보내기에 들어가지 않습니다.</small>
        </div>
      )}
      {!history ? (
        <p className="tm-empty">필기 과정을 불러오는 중…</p>
      ) : empty ? (
        <p className="tm-empty">
          이 페이지에는 아직 기록된 과정이 없습니다. {logging ? "지금부터 쓰는 필기가 기록됩니다." : "⋯에서 필기 과정 기록을 켜면 그때부터 기록됩니다."}
        </p>
      ) : (
        <>
          <div className="tm-track">
            <svg viewBox="0 0 1000 1" preserveAspectRatio="none" aria-hidden="true">
              <path className="tm-add" d={ticks.add} />
              <path className="tm-del" d={ticks.del} />
            </svg>
            <input
              ref={range}
              type="range"
              min={0}
              max={axis.length}
              step="any"
              defaultValue={axis.length}
              aria-label="필기 시간"
              aria-valuetext={label}
              onPointerDown={() => setPlaying(false)}
              onChange={(e) => go(Number(e.target.value))}
            />
          </div>
          <div className="tm-controls">
            <button type="button" className="tm-icon" aria-label="처음으로" disabled={view.k < 0} onClick={() => go(0)}>
              <SkipBack size={19} />
            </button>
            <button type="button" className="tm-icon" aria-label="앞 획" disabled={view.k < 0} onClick={() => step(-1)}>
              <StepBack size={19} />
            </button>
            <button type="button" className="tm-play" aria-label={playing ? "일시정지" : "재생"} onClick={toggle}>
              {playing ? <Pause size={21} /> : <Play size={21} />}
            </button>
            <button type="button" className="tm-icon" aria-label="다음 획" disabled={view.end} onClick={() => step(1)}>
              <StepForward size={19} />
            </button>
            <button type="button" className="tm-icon" aria-label="지금으로" disabled={view.end} onClick={() => go(axis.length)}>
              <SkipForward size={19} />
            </button>
            <button type="button" className="tm-chip" disabled={view.k < 0} onClick={back10}>
              10분 전
            </button>
            <button type="button" className="tm-chip tm-speed" aria-label={`빠르기 ${settings.speed}배`} onClick={() => setSettings({ ...settings, speed: SPEEDS[(SPEEDS.indexOf(settings.speed) + 1) % SPEEDS.length] })}>
              {settings.speed}배
            </button>
            <span className="tm-spacer" />
            {ghostOn && (
              <button type="button" className="tm-chip" disabled={!erased.length} onClick={() => {
                setPlaying(false);
                const have = new Set(present.map((s) => s.id));
                const add = erased.filter((s) => !have.has(s.id));
                if (!add.length) return notify("지금 필기에 이미 있는 획입니다");
                pos.current = Infinity;
                shown.current = null;
                props.onCommit([...present, ...add], `지운 필기 ${add.length}획을 되살렸습니다`);
              }}>
                <Undo2 size={15} aria-hidden="true" /> 되살리기{erased.length ? ` (${erased.length})` : ""}
              </button>
            )}
            {!view.end && (
              <>
                <button type="button" className="tm-chip" onClick={() => {
                  setPlaying(false);
                  props.onSavePage(now, label);
                }}>
                  <CopyPlus size={15} aria-hidden="true" /> 새 페이지로
                </button>
                <button type="button" className="tm-chip" onClick={() => {
                  setPlaying(false);
                  shown.current = null;
                  props.onCommit(now, `${label}의 필기로 되돌렸습니다`);
                }}>
                  <History size={15} aria-hidden="true" /> 이때로 되돌리기
                </button>
              </>
            )}
          </div>
        </>
      )}
      <audio ref={audio} preload="auto" onLoadedMetadata={onMeta} onDurationChange={onMeta} onTimeUpdate={onMeta} />
    </section>
  );
}

import { Headphones, Mic, Pause, Pencil, Play, RotateCcw, RotateCw, Square, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Recording } from "../doc/types";
import type { RecState } from "../lib/recorder";
import { clock, epochAt, offsetOf, recordingAt } from "../lib/recordings";
import { onReplayTap, setReplay } from "../lib/replay";
import { NameDialog } from "./FolderDialogs";

// 필기와 함께 녹음 (v0.63, SPEC 6장 "녹음"): 녹음하는 동안 화면 위 막대, 녹음 목록·재생 창.
// 재생하면 그 자리보다 나중에 쓴 필기는 흐리게(필기 따라 보기), 필기를 누르면 그 필기를 쓸 때부터(필기 눌러 듣기).

/** 녹음하는 동안 화면 위 막대: 빨간 점 · 녹음 시간 · 일시정지/계속 · 마치기 */
export function RecordBar({ state, onPause, onResume, onStop }: { state: RecState; onPause: () => void; onResume: () => void; onStop: () => void }) {
  const paused = state.phase === "paused";
  return (
    <div className={`record-bar${paused ? " paused" : ""}`} role="status" aria-live="polite">
      <span className="record-dot" aria-hidden="true" />
      <strong>{state.phase === "starting" ? "마이크 켜는 중…" : paused ? "일시정지" : "녹음 중"}</strong>
      <span className="record-time">{clock(state.elapsed)}</span>
      {state.phase !== "starting" && (
        <>
          <button type="button" className="pp-icon" aria-label={paused ? "녹음 계속" : "녹음 일시정지"} onClick={paused ? onResume : onPause}>
            {paused ? <Mic size={18} /> : <Pause size={18} />}
          </button>
          <button type="button" className="record-stop" aria-label="녹음 마치기" onClick={onStop}>
            <Square size={14} fill="currentColor" /> 마치기
          </button>
        </>
      )}
    </div>
  );
}

export interface PanelItem {
  rec: Recording;
  /** 재생할 주소 (원본을 아직 못 받았으면 null) */
  url: string | null;
}

const RATES = [1, 1.25, 1.5, 2];

/** 녹음 목록·재생 창 */
export function RecordingsPanel({
  items,
  onRename,
  onDelete,
  onClose,
  notify,
}: {
  items: PanelItem[];
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
  notify: (msg: string) => void;
}) {
  const [sel, setSel] = useState<string | null>(items[items.length - 1]?.rec.id ?? null);
  const cur = items.find((i) => i.rec.id === sel) ?? items[items.length - 1] ?? null;
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  /** 녹음 이름 고치기 창 (v0.76.1: window.prompt는 안드로이드 앱에서 기존 이름이 비어 나왔다) */
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [pos, setPos] = useState(0);
  const [rate, setRate] = useState(1);
  const [follow, setFollow] = useState(true);
  const [listen, setListen] = useState(true);
  /** 원본을 불러온 뒤 갈 자리 (ms)와 바로 재생할지 */
  const pending = useRef<{ ms: number; play: boolean } | null>(null);
  /** webm 길이를 알아내는 중 (MediaRecorder 파일은 길이 정보가 없어 끝까지 한 번 가 본다) */
  const priming = useRef(false);
  const total = cur ? cur.rec.parts.reduce((s, [, l]) => s + l, 0) : 0;

  // 필기 따라 보기 · 필기 눌러 듣기 → 필기층
  useEffect(() => {
    setReplay({ fadeAfter: follow && cur && (playing || pos > 0) ? epochAt(cur.rec, pos) : null, listen });
  }, [follow, listen, cur, playing, pos]);
  useEffect(() => () => setReplay({ fadeAfter: null, listen: false }), []);

  const seek = (ms: number, play = false) => {
    const a = audio.current;
    const at = Math.max(0, Math.min(total, ms));
    setPos(at);
    if (!a || priming.current || a.readyState < 1) {
      pending.current = { ms: at, play };
      return;
    }
    a.currentTime = at / 1000;
    if (play) void a.play().catch(() => undefined);
  };

  // 필기 누름 → 그 필기를 쓸 때부터 (1.5초 앞에서)
  useEffect(() => {
    onReplayTap((t) => {
      if (t === null) {
        notify("녹음하는 동안 쓴 필기를 누르면 그때부터 들립니다");
        return;
      }
      const r = recordingAt(
        items.map((i) => i.rec),
        t,
      );
      if (!r) {
        notify("이 필기를 쓸 때 녹음한 것이 없습니다");
        return;
      }
      const ms = Math.max(0, offsetOf(r, t) - 1500);
      if (r.id !== cur?.rec.id) {
        pending.current = { ms, play: true };
        setPos(ms);
        setSel(r.id);
      } else seek(ms, true);
    });
    return () => onReplayTap(null);
  });

  const onLoaded = () => {
    const a = audio.current;
    if (!a) return;
    a.playbackRate = rate;
    if (!Number.isFinite(a.duration)) {
      // 길이를 모르는 webm: 끝으로 한 번 보내 길이를 알게 한 뒤 원래 자리로
      priming.current = true;
      a.currentTime = 1e9;
      return;
    }
    applyPending();
  };
  const applyPending = () => {
    const a = audio.current;
    const p = pending.current;
    pending.current = null;
    if (!a) return;
    a.currentTime = (p?.ms ?? pos) / 1000;
    if (p?.play) void a.play().catch(() => undefined);
  };

  if (!cur) return null;
  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) {
      if (pos >= total - 200) seek(0, true);
      else void a.play().catch(() => notify("녹음을 재생하지 못했습니다"));
    } else a.pause();
  };

  return (
    <section className="rec-panel" aria-label="녹음">
      <header>
        <Headphones size={18} />
        {items.length > 1 ? (
          <select value={cur.rec.id} aria-label="녹음 고르기" onChange={(e) => {
            audio.current?.pause();
            setPos(0);
            setSel(e.target.value);
          }}>
            {items.map((i) => (
              <option key={i.rec.id} value={i.rec.id}>
                {i.rec.title} ({clock(i.rec.parts.reduce((s, [, l]) => s + l, 0))})
              </option>
            ))}
          </select>
        ) : (
          <strong className="rec-title">{cur.rec.title}</strong>
        )}
        <button
          type="button"
          className="pp-icon"
          aria-label="녹음 이름 바꾸기"
          onClick={() => setRenaming({ id: cur.rec.id, title: cur.rec.title })}
        >
          <Pencil size={16} />
        </button>
        <button
          type="button"
          className="pp-icon"
          aria-label="녹음 지우기"
          onClick={() => {
            if (!window.confirm(`‘${cur.rec.title}’ 녹음을 지울까요?\n필기는 그대로 남습니다.`)) return;
            audio.current?.pause();
            setSel(null);
            setPos(0);
            onDelete(cur.rec.id);
          }}
        >
          <Trash2 size={16} />
        </button>
        <button type="button" className="pp-icon" aria-label="녹음 창 닫기" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      {cur.url ? (
        <audio
          key={cur.rec.id}
          ref={audio}
          src={cur.url}
          preload="auto"
          onLoadedMetadata={onLoaded}
          onTimeUpdate={() => {
            const a = audio.current;
            if (!a) return;
            if (priming.current) {
              if (Number.isFinite(a.duration)) {
                priming.current = false;
                applyPending();
              }
              return;
            }
            setPos(Math.min(total, a.currentTime * 1000));
          }}
          onDurationChange={() => {
            const a = audio.current;
            if (a && priming.current && Number.isFinite(a.duration)) {
              priming.current = false;
              applyPending();
            }
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setPos(total);
          }}
        />
      ) : (
        <p className="rec-missing">녹음 파일을 아직 받지 못했습니다 (동기화가 끝나면 들을 수 있습니다)</p>
      )}
      <div className="rec-controls">
        <button type="button" className="pp-icon" aria-label="10초 뒤로" disabled={!cur.url} onClick={() => seek(pos - 10_000)}>
          <RotateCcw size={18} />
        </button>
        <button type="button" className="rec-play" aria-label={playing ? "일시정지" : "재생"} disabled={!cur.url} onClick={toggle}>
          {playing ? <Pause size={20} /> : <Play size={20} />}
        </button>
        <button type="button" className="pp-icon" aria-label="10초 앞으로" disabled={!cur.url} onClick={() => seek(pos + 10_000)}>
          <RotateCw size={18} />
        </button>
        <span className="rec-time">
          {clock(pos)} / {clock(total)}
        </span>
        <input
          type="range"
          className="rec-seek"
          min={0}
          max={Math.max(1, total)}
          step={100}
          value={pos}
          aria-label="재생 위치"
          disabled={!cur.url}
          onChange={(e) => seek(Number(e.target.value))}
        />
        <button
          type="button"
          className="rec-rate"
          aria-label={`재생 속도 ${rate}배`}
          onClick={() => {
            const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
            setRate(next);
            if (audio.current) audio.current.playbackRate = next;
          }}
        >
          {rate}×
        </button>
      </div>
      <div className="rec-options">
        <label>
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> 필기 따라 보기 <small>(아직 안 쓴 필기는 흐리게)</small>
        </label>
        <label>
          <input type="checkbox" checked={listen} onChange={(e) => setListen(e.target.checked)} /> 필기 눌러 듣기 <small>(누르면 그 필기를 쓸 때부터)</small>
        </label>
      </div>
      {/* 녹음 창은 transform으로 가운데 맞춰 있어, 그 안의 fixed 창은 화면을 덮지 못한다 → body에 */}
      {renaming &&
        createPortal(
          <NameDialog
            title="녹음 이름"
            initial={renaming.title}
            submitLabel="저장"
            onClose={() => setRenaming(null)}
            onSubmit={(t) => {
              setRenaming(null);
              if (t !== renaming.title) onRename(renaming.id, t);
            }}
          />,
          document.body,
        )}
    </section>
  );
}

import { Check, Mic, Square, Volume2 } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { areaInPage, dayLabel, fnMeta, fnOf, fnSvg, isFnArt, nextReview, REVIEW_DAYS, reviewDue, timeLabel, type Area } from "../doc/stickerFn";
import { svgUrl } from "../doc/stickerPack";
import { stickersOf } from "../doc/stickers";
import { mediaAsset, type Asset, type FnKind, type Page, type Sticker } from "../doc/types";
import type { PageSize } from "../ink/geometry";
import { shownBox } from "./stickerGeometry";

// 기능 스티커 (v1.4, SPEC 6장): 그림은 스티커 층(필기 아래)이 그리고, 여기서는 누르는 자리와 상태 표시만 필기 위에 얹는다.
// 앱이 만든 기능 스티커는 스티커 전체가, 보통 스티커에 기능을 붙인 것은 오른쪽 아래 작은 표시가 누르는 자리다 (큰 메모지 위에 필기할 수 있게)

export interface VoiceState {
  id: string;
  mode: "rec" | "play";
  /** 재생한 시간 (초) */
  t?: number;
}

interface Props {
  page: Page;
  assets: Record<string, Asset>;
  size: PageSize;
  live?: Sticker | null;
  interactive: boolean;
  /** 창을 열어 둔 스티커: 모을 자리를 보여 준다 */
  openId: string | null;
  pinned: readonly string[];
  voice: VoiceState | null;
  flash: { pageId: string; area: Area; n: number } | null;
  /** 음성 메모의 길이 (초) */
  voiceLength: (rec: string) => number | null;
  onTap: (id: string) => void;
  onMove: (id: string, x: number, y: number) => void;
}

const TAP_SLOP = 10;
const icons = new Map<FnKind, string>();
/** 기능 그림 주소 */
export function fnIcon(kind: FnKind): string {
  let url = icons.get(kind);
  if (!url) icons.set(kind, (url = svgUrl(fnSvg(kind))));
  return url;
}

const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const pct = (v: number) => `${v * 100}%`;

export function FnLayer({ page, assets, size, live, interactive, openId, pinned, voice, flash, voiceLength, onTap, onMove }: Props) {
  const list = stickersOf(page).filter((s) => fnOf(s));
  const press = useRef<{ id: string; pointer: number; x: number; y: number; sx: number; sy: number; moved: boolean; dead: boolean } | null>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  // 길게 누르면 메뉴가 열리므로 그 누름으로는 아무 일도 하지 않는다
  useEffect(() => {
    const onLong = () => {
      if (press.current) press.current.dead = true;
      setDrag(null);
    };
    window.addEventListener("lessondeck:longpress", onLong);
    return () => window.removeEventListener("lessondeck:longpress", onLong);
  }, []);
  const lit = flash?.pageId === page.id ? flash : null;
  if (!list.length && !lit) return null;

  const onDown = (s: Sticker, e: ReactPointerEvent) => {
    if (e.button > 0) return;
    press.current = { id: s.id, pointer: e.pointerId, x: e.clientX, y: e.clientY, sx: s.x, sy: s.y, moved: false, dead: false };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 잡을 수 없는 포인터면 그냥 둔다
    }
  };
  const onDrag = (s: Sticker, e: ReactPointerEvent) => {
    const p = press.current;
    if (!p || p.id !== s.id || p.pointer !== e.pointerId || p.dead) return;
    if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) <= TAP_SLOP) return;
    p.moved = true;
    const r = layerRef.current?.getBoundingClientRect();
    if (!r?.width || s.locked || !isFnArt(s)) return;
    const h = (s.w * r.width) / r.height;
    setDrag({ id: s.id, x: clamp(p.sx + (e.clientX - p.x) / r.width, 0, 1 - s.w), y: clamp(p.sy + (e.clientY - p.y) / r.height, 0, 1 - h) });
  };
  const onUp = (s: Sticker, e: ReactPointerEvent) => {
    const p = press.current;
    if (!p || p.id !== s.id || p.pointer !== e.pointerId) return;
    if (p.moved || e.type !== "pointerup") p.dead = true;
    if (p.moved && drag?.id === s.id && e.type === "pointerup") onMove(s.id, drag.x, drag.y);
    setDrag(null);
  };
  const onClick = (s: Sticker) => {
    const p = press.current;
    press.current = null;
    if (!p?.dead) onTap(s.id);
  };

  const opened = openId ? areaInPage(fnOf(list.find((s) => s.id === openId))?.area) : null;
  return (
    <div ref={layerRef} className={`fn-layer${interactive ? " interactive" : ""}`}>
      {opened && <span className="fn-area" style={{ left: pct(opened.x), top: pct(opened.y), width: pct(opened.w), height: pct(opened.h) }} />}
      {lit && <span key={lit.n} className="fn-flash" style={{ left: pct(lit.area.x), top: pct(lit.area.y), width: pct(lit.area.w), height: pct(lit.area.h) }} />}
      {list.map((s0) => {
        const s = live?.id === s0.id ? live : s0;
        const fn = fnOf(s)!;
        const meta = fnMeta(fn.kind);
        const b = shownBox(s, mediaAsset(assets, s.asset), size);
        const art = isFnArt(s);
        const moving = drag?.id === s.id;
        const dx = moving ? (drag.x - s.x) * size.width : 0;
        const dy = moving ? (drag.y - s.y) * size.height : 0;
        // 보통 스티커에 붙인 표시: 돌아간 스티커의 오른쪽 아래 귀퉁이
        const mini = clamp(Math.min(b.width, b.height) * 0.36, 20, 34);
        const cos = Math.cos(b.angle);
        const sin = Math.sin(b.angle);
        const cx = art ? b.cx : b.cx + (cos * b.width - sin * b.height) / 2;
        const cy = art ? b.cy : b.cy + (sin * b.width + cos * b.height) / 2;
        const d = art ? Math.max(b.width, b.height) : mini;
        const hit = Math.max(d, 34);
        const { mark, chip, busy } = stateOf(s.id, fn, pinned, voice, voiceLength);
        return (
          <button
            key={s.id}
            type="button"
            className={`fn-hit${art ? "" : " mini"}${moving ? " moving" : ""}${busy ? ` ${busy}` : ""}`}
            style={{ left: cx - hit / 2 + dx, top: cy - hit / 2 + dy, width: hit, height: hit }}
            tabIndex={interactive ? 0 : -1}
            data-fn={s.id}
            data-fn-kind={fn.kind}
            data-no-gesture={interactive ? true : undefined}
            aria-label={`${meta.name} 스티커${chip ? `, ${chip}` : ""}`}
            title={[meta.name, chip, fn.note].filter(Boolean).join(" · ")}
            onPointerDown={(e) => onDown(s, e)}
            onPointerMove={(e) => onDrag(s, e)}
            onPointerUp={(e) => onUp(s, e)}
            onPointerCancel={(e) => onUp(s, e)}
            onClick={(e) => {
              e.stopPropagation();
              onClick(s);
            }}
          >
            {(moving || !art) && <img src={art ? (mediaAsset(assets, s.asset)?.url ?? fnIcon(fn.kind)) : fnIcon(fn.kind)} alt="" draggable={false} style={{ width: d, height: d }} />}
            {mark && <span className={`fn-mark ${mark.cls}`}>{mark.body}</span>}
            {chip && d >= 26 && <span className="fn-chip">{chip}</span>}
          </button>
        );
      })}
    </div>
  );
}

function stateOf(
  id: string,
  fn: NonNullable<ReturnType<typeof fnOf>>,
  pinned: readonly string[],
  voice: VoiceState | null,
  voiceLength: (rec: string) => number | null,
): { mark?: { cls: string; body: ReactNode }; chip?: string; busy?: string } {
  const ok = { cls: "ok", body: <Check size={11} strokeWidth={4} /> };
  switch (fn.kind) {
    case "question":
    case "exam":
    case "wrong":
      return fn.done ? { mark: ok } : {};
    case "review": {
      const next = nextReview(fn);
      if (next === null) return { mark: ok };
      return reviewDue(fn) ? { mark: { cls: "due", body: "!" }, chip: "오늘 복습" } : { chip: `${dayLabel(next)} · ${(fn.review?.n ?? 0) + 1}/${REVIEW_DAYS.length}` };
    }
    case "clock":
      return !fn.alarm ? {} : fn.alarm > Date.now() ? { chip: timeLabel(fn.alarm) } : { mark: ok };
    case "voice": {
      if (voice?.id === id) return voice.mode === "rec" ? { mark: { cls: "due", body: <Square size={8} fill="currentColor" /> }, chip: "녹음 중", busy: "rec" } : { mark: { cls: "info", body: <Volume2 size={11} /> }, chip: mmss(voice.t ?? 0), busy: "play" };
      const len = fn.rec ? voiceLength(fn.rec) : null;
      return len != null ? { chip: mmss(len) } : { mark: { cls: "info", body: <Mic size={10} /> } };
    }
    case "pin":
      return pinned.includes(id) ? { busy: "pinned" } : {};
    default:
      return {};
  }
}

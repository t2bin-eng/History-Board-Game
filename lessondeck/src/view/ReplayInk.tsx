import { useEffect, useRef } from "react";
import type { PageSize } from "../ink/geometry";
import { fillStroke, HIGHLIGHT_LAYER_STYLE, isHighlighter } from "../ink/inkPaint";
import { shiftStroke } from "../ink/shift";
import type { Stroke } from "../ink/types";
import { onReplayFrame, replayFrame, useReplaying } from "../lib/timeMachine";
import { onViewSettled } from "./viewMotion";

// 타임머신으로 보는 필기 (v1.3): 지금 페이지의 필기층 자리에 그때의 필기를 그린다. 진짜 필기층은 이것이 있는 동안 CSS로 감춘다
// (.page:has(> .tm-ink)). 앞으로 재생할 때는 새로 생긴 획만 덧그려 획이 많은 페이지에서도 끊기지 않게 한다.

const MAX_PIXELS = 12_000_000;
const GHOST = "#e03131";
const ghosts = new WeakMap<Stroke, Stroke>();
const ghostOf = (s: Stroke) => {
  let g = ghosts.get(s);
  if (!g) ghosts.set(s, (g = { ...s, color: GHOST, opacity: undefined }));
  return g;
};

interface Props {
  page: PageSize;
  pageId: string;
  /** 웹앱 페이지가 스크롤된 만큼 (0~1) */
  shift: () => { x: number; y: number };
}

export function ReplayInk(props: Props) {
  return useReplaying(props.pageId) ? <Layers {...props} /> : null;
}

function Layers({ page, pageId, shift }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const shiftRef = useRef(shift);
  shiftRef.current = shift;
  useEffect(() => {
    const [hl, base, live, ghost] = Array.from(root.current!.querySelectorAll("canvas"));
    const ctx = (c: HTMLCanvasElement) => c.getContext("2d")!;
    let scale = 0;
    /** 바탕 두 층에 이미 그린 획 (옮기기 전 것) */
    let drawn: Stroke[] = [];
    let drawnShift = "";
    let ghostDrawn: Stroke[] = [];
    const clear = (c: HTMLCanvasElement) => {
      const x = ctx(c);
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.clearRect(0, 0, c.width, c.height);
      x.setTransform(scale, 0, 0, scale, 0, 0);
    };
    const paint = (force = false) => {
      const f = replayFrame();
      if (!f || f.pageId !== pageId) return;
      const sh = shiftRef.current();
      const at = `${sh.x},${sh.y}`;
      const put = (s: Stroke) => shiftStroke(s, -sh.x, -sh.y);
      const again = force || at !== drawnShift || f.strokes.length < drawn.length || drawn.some((s, i) => f.strokes[i] !== s);
      if (again) {
        clear(hl);
        clear(base);
        drawn = [];
      }
      for (const s of f.strokes.slice(drawn.length)) fillStroke(ctx(isHighlighter(s) ? hl : base), put(s), page);
      drawn = f.strokes;
      if (f.live || live.dataset.on) {
        clear(live);
        if (f.live) {
          Object.assign(live.style, isHighlighter(f.live) ? { mixBlendMode: HIGHLIGHT_LAYER_STYLE.mixBlendMode, opacity: String(HIGHLIGHT_LAYER_STYLE.opacity) } : { mixBlendMode: "", opacity: "" });
          fillStroke(ctx(live), put(f.live), page, false);
        }
        live.dataset.on = f.live ? "1" : "";
      }
      if (force || at !== drawnShift || f.ghosts.length !== ghostDrawn.length || f.ghosts.some((s, i) => ghostDrawn[i] !== s)) {
        clear(ghost);
        for (const s of f.ghosts) fillStroke(ctx(ghost), put(ghostOf(s)), page);
        ghostDrawn = f.ghosts;
      }
      drawnShift = at;
    };
    /** 확대한 만큼 선명하게 (픽셀 수 상한까지) */
    const fit = () => {
      const zoom = (root.current?.getBoundingClientRect().width ?? 0) / Math.max(1, page.width) || 1;
      const next = Math.min((window.devicePixelRatio || 1) * Math.max(1, zoom), Math.sqrt(MAX_PIXELS / Math.max(1, page.width * page.height)));
      if (Math.abs(next - scale) < scale * 0.02) return paint();
      scale = next;
      for (const c of [hl, base, live, ghost]) {
        c.width = Math.max(1, Math.round(page.width * scale));
        c.height = Math.max(1, Math.round(page.height * scale));
      }
      paint(true);
    };
    fit();
    const offs = [onReplayFrame(() => paint()), onViewSettled(fit)];
    return () => offs.forEach((off) => off());
  }, [page.width, page.height, pageId]);
  const full = { width: page.width, height: page.height };
  return (
    <div ref={root} className="ink-layer passthrough tm-ink" aria-hidden="true">
      <div className="ink-hl" style={HIGHLIGHT_LAYER_STYLE}>
        <canvas className="ink-canvas" style={full} />
      </div>
      <canvas className="ink-canvas" style={full} />
      <canvas className="ink-canvas" style={full} />
      <canvas className="ink-canvas tm-ghost" style={full} />
    </div>
  );
}

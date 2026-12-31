import { ChevronLeft, ChevronRight, FilePlus2, Grid3x3, Lasso, NotebookPen, PanelRightClose, Redo2, SquareArrowLeft, Trash2, Undo2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { PageSize } from "../ink/geometry";
import { lassoSelect, strokeAtPx, strokesBounds } from "../ink/selection";
import type { Stroke } from "../ink/types";
import { palmActive, pointerKind } from "../lib/inputState";
import { onBackPress } from "../lib/nativeShell";
import { penNear } from "../lib/penNear";
import { showToast } from "../lib/platform";
import { addSheet, closePad, dropSheet, holdEdge, openPad, PAD_MAX_SHEETS, PAD_MIN_W, PAD_PAPERS, padInk, padUsed, padWidth, setPadPrefs, turnPad, usePad, usePadPrefs, type PadPrefs } from "../lib/scratchPad";
import { useSettledZoom, viewMoved } from "../view/viewMotion";

// 임시 연습장 (v1.8, SPEC 6장): 화면 오른쪽 가장자리에서 끌어내 계산·낙서를 하고, 버리거나 필요한 것만 본문에 넣는다.
// 필기층은 편집 화면이 그려 준다(render) — 펜 바의 지금 펜·지우개가 그대로 쓰인다

export interface PadInk {
  strokes: Stroke[];
  page: PageSize;
  /** 펜 굵기 배율: 본문에 쓸 때와 같은 굵기로 보이게 */
  scale: number;
  /** 골라 넣기: 지금 도구 대신 올가미 */
  picking: boolean;
  onCommit: (strokes: Stroke[]) => void;
  onLasso: (poly: [number, number][], tap: boolean) => void;
}

interface Props {
  render: (p: PadInk) => ReactNode;
  /** 본문에 넣기 (읽기 모드면 없음). from: 종이 크기, shut: 창이 본문을 가린 폭 */
  onInsert?: (strokes: Stroke[], from: PageSize, covered: number) => void;
  /** 화면에 보이는 본문 페이지의 폭 (px) */
  pageWidth: () => number;
}

/** 이만큼 끌어내면 열린다 */
const PULL_OPEN = 48;
const TAP_SLOP = 8;

export function ScratchPad({ render, onInsert, pageWidth }: Props) {
  const pad = usePad();
  const prefs = usePadPrefs();
  const hostRef = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState<PageSize>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = hostRef.current?.parentElement;
    if (!el) return;
    const read = () => setArea({ width: el.clientWidth, height: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 손잡이 끌기: 끌어낸 만큼 창이 따라 나온다. 열린 창의 왼쪽 가장자리는 폭 (바닥까지 밀어 넣으면 닫힘)
  const [pull, setPull] = useState<number | null>(null);
  const grab = useRef<{ id: number; x: number; from: number; moved: boolean; opening: boolean } | null>(null);
  const width = padWidth(prefs.w, area.width);
  const shown = pull ?? (pad.open ? width : 0);
  const start = (e: ReactPointerEvent, opening: boolean) => {
    if (e.button > 0) return;
    // 쓰는 손이 가장자리에 얹힌 것은 끌기가 아니다
    if (opening && pointerKind(e.nativeEvent) === "touch" && (palmActive() || penNear())) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    grab.current = { id: e.pointerId, x: e.clientX, from: opening ? 0 : width, moved: false, opening };
  };
  const move = (e: ReactPointerEvent) => {
    const g = grab.current;
    if (!g || g.id !== e.pointerId) return;
    const d = g.x - e.clientX;
    if (!g.moved && Math.abs(d) < TAP_SLOP) return;
    g.moved = true;
    setPull(Math.max(0, Math.min(area.width - 56, g.from + d)));
  };
  const end = (e: ReactPointerEvent) => {
    const g = grab.current;
    if (!g || g.id !== e.pointerId) return;
    grab.current = null;
    setPull(null);
    if (e.type === "pointercancel") return;
    if (g.opening) {
      if (!g.moved || (pull ?? 0) >= PULL_OPEN) openPad(area);
      // 평소 폭보다 더 끌어냈으면 그 폭으로
      if (g.moved && (pull ?? 0) > width) setPadPrefs({ w: Math.round(pull!) });
    } else if (g.moved) {
      if ((pull ?? width) < PAD_MIN_W * 0.6) closePad();
      else setPadPrefs({ w: Math.round(Math.max(PAD_MIN_W, pull ?? width)) });
    }
  };
  const tabRef = useRef<HTMLButtonElement>(null);
  const tabShown = !pad.open && prefs.tab && area.width > 0;
  useLayoutEffect(() => {
    const r = tabShown ? tabRef.current?.getBoundingClientRect() : null;
    holdEdge(r ? { left: r.left - 24, top: r.top - 8, right: window.innerWidth, bottom: r.bottom + 8 } : null);
    return () => holdEdge(null);
  }, [tabShown, area.width, area.height]);
  // 넘기기 바·선택 막대가 연습장에 가리지 않게 알린다
  const covered = pad.open ? width : 0;
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (covered) root.style.setProperty("--pad-w", `${covered}px`);
    else root.style.removeProperty("--pad-w");
    viewMoved();
    return () => void root.style.removeProperty("--pad-w");
  }, [covered]);
  // 남은 폭이 좁아 넘기기 바가 연습장 아래쪽을 덮으면(세로 화면의 강의 모드) 그만큼 올린다
  const [lift, setLift] = useState(0);
  useLayoutEffect(() => {
    const host = hostRef.current;
    const nav = covered ? host?.parentElement?.querySelector(".page-nav")?.getBoundingClientRect() : null;
    const r = host?.getBoundingClientRect();
    const over = !!nav && !!r && nav.width > 0 && nav.right > r.right - covered && nav.top > r.bottom - 120;
    setLift(over ? Math.round(r.bottom - nav.top + 4) : 0);
  });
  const drag = { onPointerMove: move, onPointerUp: end, onPointerCancel: end };

  const opening = !pad.open && pull !== null;
  return (
    <div ref={hostRef} className="pad-host" data-no-gesture>
      {tabShown && (
        <button
          ref={tabRef}
          type="button"
          className={`pad-tab${opening ? " pulling" : ""}${padUsed(pad) ? " used" : ""}`}
          style={{ right: opening ? shown : 0 }}
          aria-label={`연습장 열기${padUsed(pad) ? " (쓰던 것 있음)" : ""}`}
          title="끌어내거나 눌러서 연습장 열기"
          onPointerDown={(e) => start(e, true)}
          {...drag}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") openPad(area);
          }}
        >
          <NotebookPen size={15} />
        </button>
      )}
      {(pad.open || opening) && area.width > 0 && (
        <section className={`scratch-pad${pull !== null ? " pulling" : ""}`} style={{ width: opening ? Math.max(width, shown) : shown, paddingBottom: lift, transform: opening ? `translateX(${Math.max(width, shown) - shown}px)` : undefined }} role="dialog" aria-label="연습장">
          {pad.open && pad.size && (
            <>
              <span className="pad-grip" role="separator" aria-orientation="vertical" aria-label="연습장 폭 바꾸기 (밀어 넣으면 닫기)" onPointerDown={(e) => start(e, false)} {...drag} />
              <Pad prefs={prefs} render={render} width={shown} size={pad.size} pageWidth={pageWidth} onInsert={onInsert && ((s) => onInsert(s, pad.size!, shown))} />
            </>
          )}
        </section>
      )}
    </div>
  );
}

function Pad({ prefs, render, width, size, pageWidth, onInsert }: { prefs: PadPrefs; render: Props["render"]; width: number; size: PageSize; pageWidth: () => number; onInsert?: (strokes: Stroke[]) => void }) {
  const pad = usePad();
  const sheet = pad.sheets[pad.at];
  const { present } = sheet.ink;
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<{ sheet: number; ids: string[] } | null>(null);
  const zoom = useSettledZoom();
  const [scale, setScale] = useState(1);
  const widthOf = useRef(pageWidth);
  widthOf.current = pageWidth;
  useLayoutEffect(() => setScale((widthOf.current() || size.width) / size.width), [zoom, size.width, width]);
  useEffect(() => onBackPress(closePad), []);

  const chosen = picked?.sheet === sheet.id ? present.filter((s) => picked.ids.includes(s.id)) : [];
  const box = chosen.length ? strokesBounds(chosen, size) : null;
  const commit = (strokes: Stroke[]) => {
    setPicked(null);
    padInk(sheet.id, { type: "commit", strokes });
  };
  const onLasso = (poly: [number, number][], tap: boolean) => {
    const hit = tap ? strokeAtPx(present, poly[0][0], poly[0][1], size, 10) : null;
    const ids = tap ? (hit ? [hit.id] : []) : lassoSelect(present, poly, size);
    setPicked(ids.length ? { sheet: sheet.id, ids } : null);
    if (!ids.length && !tap) showToast("둘러싼 곳에 고를 필기가 없습니다");
  };
  const insert = (strokes: Stroke[]) => {
    onInsert?.(strokes);
    setPicked(null);
    setPicking(false);
  };
  const discard = () => {
    setPicked(null);
    setPicking(false);
    const back = dropSheet();
    showToast("연습장 한 장을 버렸습니다", { label: "되돌리기", run: back });
  };
  const paper = PAD_PAPERS[(PAD_PAPERS.findIndex((p) => p.id === prefs.paper) + 1) % PAD_PAPERS.length];
  const top = box ? (box.y0 > 60 ? box.y0 - 50 : box.y1 + 10) : 0;

  return (
    <>
      <header className="pad-head">
        <button aria-label="연습장 닫기" title="닫기 (쓴 것은 앱을 끌 때까지 남습니다)" onClick={closePad}>
          <PanelRightClose size={19} />
        </button>
        <strong>연습장</strong>
        {pad.sheets.length > 1 && (
          <span className="pad-turn">
            <button aria-label="앞 장" disabled={pad.at === 0} onClick={() => turnPad(pad.at - 1)}>
              <ChevronLeft size={18} />
            </button>
            {pad.at + 1}/{pad.sheets.length}
            <button aria-label="다음 장" disabled={pad.at === pad.sheets.length - 1} onClick={() => turnPad(pad.at + 1)}>
              <ChevronRight size={18} />
            </button>
          </span>
        )}
        <i />
        <button aria-label="연습장 실행 취소" title="실행 취소" disabled={!sheet.ink.past.length} onClick={() => padInk(sheet.id, { type: "undo" })}>
          <Undo2 size={18} />
        </button>
        <button aria-label="연습장 다시 실행" title="다시 실행" disabled={!sheet.ink.future.length} onClick={() => padInk(sheet.id, { type: "redo" })}>
          <Redo2 size={18} />
        </button>
        <button aria-label={`바탕: ${paper.label}로`} title={`바탕: ${paper.label}로`} onClick={() => setPadPrefs({ paper: paper.id })}>
          <Grid3x3 size={18} />
        </button>
        <button aria-label="새 장" title="새 장" disabled={!present.length || pad.sheets.length >= PAD_MAX_SHEETS} onClick={() => addSheet()}>
          <FilePlus2 size={18} />
        </button>
      </header>
      <div className={`pad-sheet ${prefs.paper}${picking ? " picking" : ""}`}>
        <div style={{ width: size.width, height: size.height }}>
          <div key={sheet.id} className="pad-ink">
            {render({ strokes: present, page: size, scale, picking, onCommit: commit, onLasso })}
          </div>
          {box && <span className="pad-pick" style={{ left: box.x0, top: box.y0, width: box.x1 - box.x0, height: box.y1 - box.y0 }} />}
          {box && (
            <div className="pad-pickbar" style={{ left: Math.max(8, Math.min(width - 214, (box.x0 + box.x1) / 2 - 104)), top }}>
              {onInsert && (
                <button className="primary" onClick={() => insert(chosen)}>
                  <SquareArrowLeft size={17} />
                  본문에 넣기
                </button>
              )}
              <button aria-label="고른 것 지우기" onClick={() => commit(present.filter((s) => !chosen.includes(s)))}>
                <Trash2 size={17} />
                지우기
              </button>
            </div>
          )}
        </div>
        {!present.length && <p className="pad-hint">계산이나 낙서를 해 보세요. 저장되지 않습니다.</p>}
        {picking && !box && <p className="pad-hint top">본문에 넣을 것을 둘러싸세요</p>}
      </div>
      <footer className="pad-foot">
        {onInsert && (
          <>
            <button className={picking ? "on" : undefined} aria-pressed={picking} disabled={!present.length} onClick={() => (setPicking((v) => !v), setPicked(null))}>
              <Lasso size={17} />
              골라 넣기
            </button>
            <button disabled={!present.length} onClick={() => insert(present)}>
              <SquareArrowLeft size={17} />
              모두 넣기
            </button>
          </>
        )}
        <i />
        <button className="danger" disabled={!present.length} onClick={discard}>
          <Trash2 size={17} />
          버리기
        </button>
      </footer>
    </>
  );
}

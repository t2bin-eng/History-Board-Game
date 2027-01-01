import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { frameOf } from "../doc/pageCut";
import { inCut, uncovered, wordAtPoint, wordsAcross, wordsIn, wordsInRuns, type Measure, type PageWord, type Spot } from "../doc/pickWords";
import type { PageCut } from "../doc/types";
import type { Words } from "../doc/words";
import { lookup } from "../lib/dict";
import { palmActive, penRecentlyActive, pointerKind } from "../lib/inputState";
import { pdfRuns } from "../lib/markText";
import { keysOf, sweepWords, tapWord, termOf, type PickState } from "../lib/wordPick";
import { useDict } from "../ui/useDict";

// 본문에서 낱말 고르기 (v1.14, SPEC 6장): 쪽 위에 얹는 투명한 층. 톡 = 고르기/빼기, 펜·마우스로 쓸기 = 지나간 낱말 모두.
// 손가락은 그대로 화면을 옮기고 확대하고 넘긴다(data-finger-pan). 손가락 필기를 켰으면 손가락도 펜처럼

interface Props {
  pageId: string;
  /** PDF 쪽이면 그 원본 */
  pdf?: { doc: PDFDocumentProxy; index: number };
  cut?: PageCut;
  size: { width: number; height: number };
  /** 글상자가 바뀌면 다시 읽는다 */
  boxes: unknown;
  state: PickState;
  kept?: Words;
  fingerDraw: boolean;
  onEdit: (f: (s: PickState) => PickState) => void;
}

const TAP_PX = 9;
const FINGER_TAP_PX = 12;

let ctx: CanvasRenderingContext2D | null = null;
const measure: Measure = (text, font) => {
  ctx ??= document.createElement("canvas").getContext("2d");
  if (!ctx) return text.length;
  ctx.font = `100px ${font}`;
  return ctx.measureText(text).width;
};

/** 화면에 그려진 글상자들의 영어 낱말과, 아래 글자를 덮는 것(베일·바탕이 있는 상자) */
function readBoxes(page: Element): { words: PageWord[]; covers: Spot[] } {
  const p = page.getBoundingClientRect();
  const spot = (r: DOMRect): Spot => ({ x0: (r.left - p.left) / p.width, x1: (r.right - p.left) / p.width, y0: (r.top - p.top) / p.height, y1: (r.bottom - p.top) / p.height });
  const covers = [...page.querySelectorAll<HTMLElement>(".veil-box, .tb-veil, .text-box")].filter((el) => !el.matches(".text-box:not(.veil-box)") || !!el.style.background).map((el) => spot(el.getBoundingClientRect()));
  const words: PageWord[] = [];
  for (const line of page.querySelectorAll(".text-box:not(.veil-box) .tb-line")) {
    const nodes: { node: Text; at: number }[] = [];
    let text = "";
    const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      nodes.push({ node: n as Text, at: text.length });
      text += n.nodeValue;
    }
    /** 글 속의 자리 → 그 글자가 든 글 마디 (끝은 앞 마디의 끝으로) */
    const place = (i: number, end: boolean) => nodes.findLast((n) => (end ? n.at < i : n.at <= i))!;
    for (const w of wordsIn(text)) {
      const a = place(w.start, false);
      const b = place(w.end, true);
      const range = document.createRange();
      range.setStart(a.node, w.start - a.at);
      range.setEnd(b.node, w.end - b.at);
      const r = range.getBoundingClientRect();
      if (w.text.length > 1 && r.width > 0) words.push({ text: w.text, at: [spot(r)] });
    }
  }
  return { words, covers };
}

export function WordPicker({ pageId, pdf, cut, size, boxes, state, kept, fingerDraw, onEdit }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const loaded = useDict();
  const dict = loaded === "failed" ? null : loaded;
  const [runs, setRuns] = useState<Awaited<ReturnType<typeof pdfRuns>> | null>(null);
  const file = pdf?.doc;
  const index = pdf?.index ?? 0;
  useEffect(() => {
    if (!file) return setRuns([]);
    let on = true;
    pdfRuns(file, index)
      .catch(() => [])
      .then((r) => on && setRuns(r));
    return () => {
      on = false;
    };
  }, [file, index]);
  const [box, setBox] = useState<ReturnType<typeof readBoxes> | null>(null);
  useEffect(() => {
    let on = true;
    const read = () => {
      const page = ref.current?.closest(".page");
      if (on && page) setBox(readBoxes(page));
    };
    const raf = requestAnimationFrame(read);
    void document.fonts.ready.then(read);
    return () => {
      on = false;
      cancelAnimationFrame(raf);
    };
  }, [boxes, size.width, size.height]);

  const ready = !!loaded && !!runs && !!box;
  const frame = frameOf({ cut });
  const aspect = (size.width / frame.w / (size.height / frame.h)) || 1;
  const fromPdf = useMemo(() => (runs && loaded ? inCut(wordsInRuns(runs, aspect, measure, dict ? (w) => !!lookup(dict, w) : undefined), cut) : []), [runs, aspect, loaded, dict, cut]);
  const words = useMemo(() => [...(box?.words ?? []), ...uncovered(fromPdf, box?.covers ?? [])], [box, fromPdf]);
  /** 낱말마다 단어장의 키: 담을 꼴과, 바꿔 담을 수 있는 꼴 (striking·strike) */
  const keys = useMemo(() => {
    const seen = new Map<string, string[]>();
    return words.map((w) => {
      let k = seen.get(w.text);
      if (!k) seen.set(w.text, (k = keysOf(termOf(dict, w.text))));
      return k;
    });
  }, [words, dict]);

  const [hover, setHover] = useState(-1);
  /** 쓰는 중에 지나간 낱말들 */
  const [swept, setSwept] = useState<number[]>([]);
  const press = useRef<{ id: number; x: number; y: number; last: { x: number; y: number }; finger: boolean; moved: boolean; hits: number[]; t: number } | null>(null);

  const at = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  /** 살짝 빗나가도 가장 가까운 낱말: 펜 7px, 손가락 16px 안 */
  const find = (e: { clientX: number; clientY: number }, finger: boolean) => {
    const r = ref.current!.getBoundingClientRect();
    const px = finger ? 16 : 7;
    const p = at(e);
    return wordAtPoint(words, p.x, p.y, { x: px / r.width, y: px / r.height });
  };
  const stop = () => {
    press.current = null;
    setSwept([]);
  };

  const onDown = (e: ReactPointerEvent) => {
    if (e.button > 0) return;
    const finger = pointerKind(e.nativeEvent) === "touch";
    if (press.current) {
      // 둘째 손가락: 확대이지 고르기가 아니다
      if (finger) stop();
      return;
    }
    if (finger && (palmActive() || penRecentlyActive())) return;
    const p = at(e);
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, last: p, finger, moved: false, hits: [], t: performance.now() };
    setHover(-1);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 잡을 수 없는 포인터면 그냥 둔다
    }
  };
  const onMove = (e: ReactPointerEvent) => {
    const s = press.current;
    if (!s) {
      if (e.pointerType !== "touch") setHover(find(e, false));
      return;
    }
    if (s.id !== e.pointerId) return;
    if (!s.moved && Math.hypot(e.clientX - s.x, e.clientY - s.y) >= (s.finger ? FINGER_TAP_PX : TAP_PX)) s.moved = true;
    if (!s.moved || (s.finger && !fingerDraw)) return;
    const p = at(e);
    const more = wordsAcross(words, s.last, p).filter((i) => !s.hits.includes(i));
    s.last = p;
    if (more.length) {
      s.hits.push(...more);
      setSwept([...s.hits]);
    }
  };
  const onUp = (e: ReactPointerEvent) => {
    const s = press.current;
    if (!s || s.id !== e.pointerId) return;
    stop();
    if (s.hits.length) {
      const order = [...s.hits].sort((a, b) => a - b);
      const joined = order[order.length - 1] - order[0] + 1 === order.length;
      onEdit((st) => sweepWords(st, dict, pageId, order.map((i) => words[i]), joined));
      return;
    }
    if (s.moved || (s.finger && performance.now() - s.t > 500)) return;
    const i = find(e, s.finger);
    if (i >= 0) onEdit((st) => tapWord(st, dict, pageId, words[i]));
  };

  const mine = state.picks.filter((p) => p.pageId === pageId);
  const on = new Set(state.picks.flatMap(keysOf));
  const mark = (s: Spot, cls: string, key: string) => <i key={key} className={cls} style={{ left: `${s.x0 * 100}%`, top: `${s.y0 * 100}%`, width: `${(s.x1 - s.x0) * 100}%`, height: `${(s.y1 - s.y0) * 100}%` }} />;
  return (
    <div
      ref={ref}
      className={`word-picker${hover >= 0 ? " hit" : ""}`}
      data-no-gesture
      data-finger-pan
      data-tap-picks
      data-words={ready ? words.length : undefined}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={stop}
      onPointerLeave={() => setHover(-1)}
    >
      {words.map((w, i) => {
        const cls = keys[i].some((k) => on.has(k)) ? "same" : keys[i].some((k) => kept?.[k] && !kept[k].deleted) ? "kept" : "";
        return cls && w.at.map((s, j) => mark(s, cls, `${i}-${j}`));
      })}
      {mine.map((p) => p.spots.map((s, j) => mark(s, "on", `${p.key}-${j}`)))}
      {swept.map((i) => words[i]?.at.map((s, j) => mark(s, "on", `s${i}-${j}`)))}
      {hover >= 0 && words[hover]?.at.map((s, j) => mark(s, "hover", `h${j}`))}
      {ready && !words.length && <p>이 쪽에는 고를 수 있는 영어 글자가 없습니다{pdf ? " (사진이나 스캔한 글자는 읽지 못합니다)" : ""}</p>}
    </div>
  );
}

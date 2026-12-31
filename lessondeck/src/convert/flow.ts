import type { TextRun } from "./types";

// 길게 이어진 HTML을 쪽으로 나누기 (v0.82): 글줄·표의 행·그림을 가운데서 자르지 않는다

/** 자르면 안 되는 구간 (위에서부터) */
export interface Span {
  top: number;
  bottom: number;
}

export interface Slice {
  top: number;
  bottom: number;
}

/** height보다 길지 않게 자를 곳을 정한다. spans는 자르면 안 되는 구간 */
export function cutPages(spans: Span[], start: number, end: number, height: number, maxPages = Infinity): Slice[] {
  const list = spans.filter((s) => s.bottom > s.top + 0.5).sort((a, b) => a.top - b.top || b.bottom - a.bottom);
  const out: Slice[] = [];
  let top = start;
  let first = 0;
  while (out.length < maxPages) {
    if (end - top <= height + 0.5) {
      out.push({ top, bottom: Math.max(end, top) });
      break;
    }
    while (first < list.length && list[first].bottom <= top + 0.5) first++;
    let cut = top + height;
    for (;;) {
      let up = cut;
      for (let i = first; i < list.length && list[i].top < cut - 0.5; i++) {
        const s = list[i];
        if (s.bottom > cut + 0.5 && s.bottom - s.top <= height && s.top < up) up = s.top;
      }
      if (up >= cut - 0.01) break;
      cut = up;
    }
    // 한 쪽보다 긴 것뿐이면 어쩔 수 없이 그 자리에서 자른다
    if (cut <= top + height * 0.12) cut = top + height;
    out.push({ top, bottom: cut });
    // 다음 쪽은 다음 내용부터 (사이의 빈칸은 넘긴다)
    let next = cut;
    while (first < list.length && list[first].bottom <= cut + 0.5) first++;
    if (first >= list.length) {
      if (end - cut <= 1) break;
    } else if (list[first].top > cut) next = list[first].top;
    top = next;
  }
  return out;
}

const UNBREAKABLE = new Set(["IMG", "SVG", "CANVAS", "VIDEO", "HR", "MATH"]);

/** 자르면 안 되는 구간과 글자를 모은다 (문서 위쪽에서 잰 자리) */
export function measure(root: Element, height: number, originX: number, originY: number): { spans: Span[]; runs: TextRun[] } {
  const spans: Span[] = [];
  const runs: TextRun[] = [];
  const view = root.ownerDocument.defaultView!;
  const range = root.ownerDocument.createRange();
  const push = (r: DOMRect) => {
    if (r.width > 0 && r.height > 0) spans.push({ top: r.top - originY, bottom: r.bottom - originY });
  };
  const addText = (node: Text) => {
    const text = node.data;
    if (!text.trim()) return;
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    if (!rects.length) return;
    rects.forEach(push);
    const size = parseFloat(view.getComputedStyle(node.parentElement!).fontSize) || 12;
    const add = (t: string, r: DOMRect) => {
      if (t.trim() && r.width > 0) runs.push({ text: t.replace(/\s+/g, " "), x: r.left - originX, y: r.top - originY + (r.height - size) / 2 + size * 0.86, w: r.width, size });
    };
    if (rects.length === 1) return add(text, rects[0]);
    // 여러 줄: 낱말이 놓인 줄마다 묶는다
    let line: { text: string; box: DOMRect } | null = null;
    for (const m of text.matchAll(/\S+\s*/g)) {
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].trimEnd().length);
      for (const [i, r] of [...range.getClientRects()].entries()) {
        const t = i === 0 ? m[0] : "";
        if (line && Math.abs(line.box.top - r.top) < r.height * 0.5) {
          line.text += t;
          line.box = new DOMRect(line.box.left, line.box.top, Math.max(line.box.right, r.right) - line.box.left, line.box.height);
        } else {
          if (line) add(line.text, line.box);
          line = { text: t, box: r };
        }
      }
    }
    if (line) add(line.text, line.box);
  };
  const walk = (node: Node, inRow: boolean) => {
    if (node.nodeType === 3) return addText(node as Text);
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (tag === "STYLE" || tag === "SCRIPT") return;
    if (UNBREAKABLE.has(tag)) return push(el.getBoundingClientRect());
    if (tag === "TR" && !inRow) {
      const r = el.getBoundingClientRect();
      if (r.height <= height) push(r);
    } else if ((tag === "TD" || tag === "TH") && (el as HTMLTableCellElement).rowSpan > 1) {
      const r = el.getBoundingClientRect();
      if (r.height <= height) push(r);
    } else if (el.dataset?.keep !== undefined) {
      const r = el.getBoundingClientRect();
      if (r.height <= height) push(r);
    }
    for (const c of el.childNodes) walk(c, false);
  };
  walk(root, false);
  return { spans, runs };
}

/** 그 쪽에 있는 글자만 (쪽 위에서 잰 자리로 옮겨서) */
export function runsIn(runs: TextRun[], slice: Slice, dx: number, dy: number, scale = 1): TextRun[] {
  const out: TextRun[] = [];
  for (const r of runs) {
    const mid = r.y - r.size * 0.35;
    if (mid >= slice.top && mid < slice.bottom) out.push({ text: r.text, x: r.x * scale + dx, y: (r.y - slice.top) * scale + dy, w: r.w * scale, size: r.size * scale });
  }
  return out;
}

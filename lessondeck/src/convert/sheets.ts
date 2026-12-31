import { cutPages, measure, runsIn, type Slice, type Span } from "./flow";
import { PagePdf } from "./pagePdf";
import { encodeSheet, makeSheet } from "./raster";
import { drawHtml, el, type Stage } from "./stage";
import { breathe, MAX_PAGES, PAGE_PX, throwIfAborted, type Converted, type ConvertJob, type TextRun } from "./types";

// 글이 이어지는 문서(워드·엑셀·글)를 쪽으로 짜서 PDF로 (v0.82).
// <section>(종이: 폭·최소 높이·여백) 안의 <article> 글을 종이 높이에 맞춰 나눈다

export interface Sheet {
  section: HTMLElement;
  slice: Slice;
  /** 넘친 쪽을 줄인 배율 */
  scale: number;
  layout: Layout;
  /** 종이 크기 (화면 단위) */
  paper: { width: number; height: number };
}

interface Layout {
  width: number;
  height: number;
  top: number;
  blocks: { node: HTMLElement; wrap: HTMLElement | null; top: number; bottom: number; left: number; width: number }[];
  fixed: { node: HTMLElement; top: number; left: number; width: number; height: number }[];
  runs: TextRun[];
  fixedRuns: TextRun[];
}

/** 짜 둔 쪽들을 그려 PDF로 */
export async function printSheets(stage: Stage, sheets: Sheet[], css: string, name: string, job: ConvertJob): Promise<Converted> {
  const count = Math.min(sheets.length, MAX_PAGES);
  const pdf = await PagePdf.create(name);
  const canvas = makeSheet();
  for (let i = 0; i < count; i++) {
    throwIfAborted(job.signal);
    job.onProgress(i, count);
    const s = sheets[i];
    const { width, height } = s.layout;
    await drawHtml(canvas, compose(stage.doc, s), css, width, height, PAGE_PX);
    const runs = [...runsIn(s.layout.runs, s.slice, (width * (1 - s.scale)) / 2, s.layout.top, s.scale), ...s.layout.fixedRuns];
    pdf.add(await encodeSheet(canvas), s.paper.width, s.paper.height, runs.map((r) => shrink(r, s.paper.width / width)));
    await breathe();
  }
  job.onProgress(count, count);
  return { pdf: await pdf.finish(), pages: count, total: sheets.length, hidden: [] };
}

const shrink = (r: TextRun, k: number): TextRun => (k === 1 ? r : { text: r.text, x: r.x * k, y: r.y * k, w: r.w * k, size: r.size * k });

/** squeeze: 이만큼까지 넘치면 줄여서 한 쪽에. paper: 종이 크기가 짜는 크기와 다를 때(축소) */
export function layOut(stage: Stage, section: HTMLElement, squeeze = 1, paper?: { width: number; height: number }): Sheet[] {
  const view = stage.doc.defaultView!;
  const cs = view.getComputedStyle(section);
  const box = section.getBoundingClientRect();
  const px = (v: string) => parseFloat(v) || 0;
  const width = box.width;
  const height = px(cs.minHeight) || width * Math.SQRT2;
  const top = px(cs.paddingTop);
  const room = Math.max(80, height - top - px(cs.paddingBottom));

  const blocks: Layout["blocks"] = [];
  const fixed: Layout["fixed"] = [];
  const fixedRuns: TextRun[] = [];
  const spans: Span[] = [];
  const runs: TextRun[] = [];
  const add = (node: HTMLElement, wrap: HTMLElement | null) => {
    const r = node.getBoundingClientRect();
    if (r.height <= 0 && !node.textContent) return;
    blocks.push({ node, wrap, top: r.top - box.top, bottom: r.bottom - box.top, left: r.left - box.left, width: r.width });
    const m = measure(node, room, box.left, box.top);
    spans.push(...m.spans);
    runs.push(...m.runs);
  };
  for (const child of [...section.children] as HTMLElement[]) {
    if (child.tagName === "HEADER" || child.tagName === "FOOTER") {
      const r = child.getBoundingClientRect();
      // 바닥글은 글이 넘친 만큼 내려가 있으므로 종이 아래에서 잰다
      const at = child.tagName === "HEADER" ? r.top - box.top : height - (box.bottom - r.top);
      fixed.push({ node: child, top: at, left: r.left - box.left, width: r.width, height: r.height });
      const m = measure(child, room, box.left, r.top);
      fixedRuns.push(...m.runs.map((t) => ({ ...t, y: t.y + at })));
      continue;
    }
    // 단이 나뉘었거나 글이 그림을 감싸 흐르는 곳은 통째로 옮겨야 모양이 같다
    const whole = child.tagName !== "ARTICLE" || view.getComputedStyle(child).columnCount !== "auto" || floats(view, child);
    if (whole) add(child, null);
    else {
      const list = [...child.children] as HTMLElement[];
      list.forEach((b, i) => {
        add(b, child);
        // 제목만 쪽 아래에 남지 않게 다음 글의 첫 줄과 붙인다
        if (/^H[1-6]$/.test(b.tagName) && list[i + 1]) {
          const [a, c] = [b.getBoundingClientRect(), list[i + 1].getBoundingClientRect()];
          spans.push({ top: a.top - box.top, bottom: Math.min(c.bottom, c.top + 48) - box.top });
        }
      });
    }
  }
  const start = top;
  // 끝: 마지막 글·그림, 테두리나 바탕이 있는 상자는 그 바닥까지 (빈 문단은 세지 않는다)
  let end = top + 1;
  for (const s of spans) end = Math.max(end, s.bottom);
  for (const b of blocks) if (/^(?:TABLE|PRE|BLOCKQUOTE)$/.test(b.node.tagName)) end = Math.max(end, b.bottom);
  const layout: Layout = { width, height, top, blocks, fixed, runs, fixedRuns };
  const size = paper ?? { width, height };
  const ratio = (end - start) / room;
  if (ratio > 1 && ratio <= squeeze) return [{ section, slice: { top: start, bottom: end }, scale: 1 / ratio, layout, paper: size }];
  return cutPages(spans, start, end, room, MAX_PAGES + 1).map((slice) => ({ section, slice, scale: 1, layout, paper: size }));
}

function floats(view: Window, root: HTMLElement): boolean {
  for (const e of root.querySelectorAll("img, div, span, svg")) if (view.getComputedStyle(e).float !== "none") return true;
  return false;
}

/** 표의 겉 테두리가 반쯤 잘리지 않게 조금 넉넉히 */
const EDGE = 1;

/** 한 쪽을 새로 짠다: 머리글·바닥글 + 그 쪽에 걸친 글만 */
function compose(doc: Document, { section, slice, scale, layout }: Sheet): HTMLElement {
  const page = section.cloneNode(false) as HTMLElement;
  page.style.cssText += `;position:relative;display:block;width:${layout.width}px;height:${layout.height}px;min-height:0;padding:0;margin:0;overflow:hidden`;
  for (const f of layout.fixed) {
    const at = el(doc, "div", `position:absolute;left:${f.left}px;top:${f.top}px;width:${f.width}px;height:${f.height}px`);
    const copy = f.node.cloneNode(true) as HTMLElement;
    copy.style.margin = "0";
    at.append(copy);
    page.append(at);
  }
  const clip = el(doc, "div", `position:absolute;left:0;top:${layout.top - EDGE}px;width:${layout.width}px;height:${slice.bottom - slice.top + EDGE * 2}px;overflow:hidden;transform:scale(${scale});transform-origin:50% 0`);
  for (const b of layout.blocks) {
    if (b.bottom <= slice.top + 0.5 || b.top >= slice.bottom - 0.5) continue;
    const at = el(doc, "div", `position:absolute;left:${b.left}px;top:${b.top - slice.top + EDGE}px;width:${b.width}px`);
    const copy = b.node.cloneNode(true) as HTMLElement;
    copy.style.marginTop = "0";
    copy.style.marginLeft = "0";
    copy.style.marginRight = "0";
    if (b.wrap) {
      const wrap = b.wrap.cloneNode(false) as HTMLElement;
      wrap.append(copy);
      at.append(wrap);
    } else at.append(copy);
    clip.append(at);
  }
  page.append(clip);
  return page;
}


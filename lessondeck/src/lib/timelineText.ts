import { boxesOf } from "../doc/boxes";
import { boxesSignature, chunksOf, eventsOnPage, type Chunk, type PageFound, type TimelinePrefs, type TimeSource } from "../doc/timeline";
import { pageAspect, type Asset, type DocState, type Page } from "../doc/types";
import { openPdf } from "../pdf/pdfjs";
import { getAsset } from "../store/docStore";
import type { DocRecord } from "../store/db";
import { boxRectPx } from "../view/boxGeometry";
import { pdfRuns } from "./markText";
import { loadTextCache, textKey } from "./textSearch";

// 살아 있는 연표 (v1.13)의 글자 모으기: 글상자는 바로, PDF는 쪽마다 읽어 사건만 뽑는다.
// 찾은 것은 앱이 켜져 있는 동안만 기억하고 저장하지 않는다

export interface TimeDoc {
  id: string;
  title: string;
  pages: Page[];
  hidden: string[];
  timeline?: TimelinePrefs;
  aspectOf: (p: Page) => number;
  /** 원래 PDF 쪽의 가로÷세로 */
  pdfAspect: (asset: string, index: number) => number;
}

export const liveTimeDoc = (d: DocState): TimeDoc => ({
  id: d.id,
  title: d.title,
  pages: d.pages,
  hidden: d.hidden,
  ...(d.timeline ? { timeline: d.timeline } : {}),
  aspectOf: (p) => pageAspect(p, d.assets),
  pdfAspect: (id, i) => {
    const a = d.assets[id];
    return (a?.kind === "pdf" && a.aspects[i]) || 0.7;
  },
});

export function storedTimeDoc(rec: DocRecord): TimeDoc {
  // 비율에 쓰는 것(aspects·width·height)은 저장된 정보에 그대로 있다
  const assets = Object.fromEntries(Object.entries(rec.manifest.assets).map(([id, m]) => [id, { ...m, kind: m.type, id }])) as unknown as Record<string, Asset>;
  return {
    id: rec.id,
    title: rec.title,
    pages: rec.manifest.pages,
    hidden: rec.manifest.hidden,
    ...(rec.manifest.timeline ? { timeline: rec.manifest.timeline } : {}),
    aspectOf: (p) => pageAspect(p, assets),
    pdfAspect: (id, i) => {
      const a = rec.manifest.assets[id];
      return (a?.type === "pdf" && a.aspects[i]) || 0.7;
    },
  };
}

// ── 글상자 ──

const boxCache = new Map<string, { sign: string; found: PageFound[] }>();
/** 글상자에서 찾은 사건 (베일·돌아가기 링크는 빼고) */
export function boxEvents(doc: TimeDoc, page: Page): PageFound[] {
  const boxes = boxesOf(page).filter((b) => !b.veil && b.role !== "back" && /\d/.test(b.text));
  if (!boxes.length) return [];
  const key = `${doc.id}:${page.id}`;
  const sign = boxesSignature(page);
  const old = boxCache.get(key);
  if (old?.sign === sign) return old.found;
  const size = { width: 1000, height: 1000 / doc.aspectOf(page) };
  const chunks: Chunk[] = boxes.flatMap((b) => {
    const r = boxRectPx(b, b.text, size, true);
    const lines = b.text.split("\n");
    const tall = r.h / lines.length;
    // 줄마다의 자리는 상자를 줄 수로 나눈 것
    return lines.flatMap((text, i) => (text.trim() ? [{ text, box: b.id, x0: r.x / size.width, x1: (r.x + r.w) / size.width, y0: (r.y + tall * i) / size.height, y1: (r.y + tall * (i + 1)) / size.height }] : []));
  });
  const found = eventsOnPage(chunks);
  boxCache.set(key, { sign, found });
  return found;
}

// ── PDF ──

/** 원래 PDF 쪽에서 찾은 것 (원본은 바뀌지 않는다) */
const pdfCache = new Map<string, PageFound[]>();
const pdfKey = (docId: string, asset: string, index: number) => `${docId}:${asset}:${index}`;
const NONE: PageFound[] = [];

/** 이 쪽에서 지금까지 찾은 것. 아직 읽지 않은 PDF면 undefined */
function pdfEvents(doc: TimeDoc, page: Page): PageFound[] | undefined {
  if (page.kind !== "pdf") return NONE;
  const found = pdfCache.get(pdfKey(doc.id, page.asset, page.pageIndex));
  if (!found || !page.cut) return found;
  // 자르거나 늘린 쪽이면 틀의 자리로, 잘려 나간 것은 뺀다
  const f = page.cut.frame;
  return found.flatMap((e) => {
    const area = { x: (e.area.x - f.x) / f.w, y: (e.area.y - f.y) / f.h, w: e.area.w / f.w, h: e.area.h / f.h };
    const [cx, cy] = [area.x + area.w / 2, area.y + area.h / 2];
    return cx < 0 || cx > 1 || cy < 0 || cy > 1 ? [] : [{ ...e, area }];
  });
}

/** 지금까지 찾은 것으로 연표의 재료를 */
export const timeSource = (doc: TimeDoc): TimeSource => ({
  doc,
  found: new Map(doc.pages.map((p) => [p.id, [...boxEvents(doc, p), ...(pdfEvents(doc, p) ?? NONE)]])),
});

/** 아직 읽지 않은 PDF (문서·원본마다 쪽들) */
function unread(docs: readonly TimeDoc[]): { doc: TimeDoc; asset: string; pages: number[] }[] {
  return docs.flatMap((doc) => {
    const by = new Map<string, Set<number>>();
    for (const p of doc.pages) {
      if (p.kind !== "pdf" || pdfCache.has(pdfKey(doc.id, p.asset, p.pageIndex))) continue;
      by.set(p.asset, (by.get(p.asset) ?? new Set()).add(p.pageIndex));
    }
    return [...by].map(([asset, pages]) => ({ doc, asset, pages: [...pages] }));
  });
}

const HAS_YEAR = /\d{3}|기원전|B\.?\s?C/i;

/** 아직 읽지 않은 PDF를 읽는다. 찾을 때마다 onFound(남은 PDF 수). 색인에 연도가 없는 쪽은 열지 않는다 */
export async function readTimePdfs(docs: readonly TimeDoc[], onFound: (left: number) => void, stop: () => boolean): Promise<void> {
  const index = await loadTextCache().catch(() => new Map<string, string[]>());
  const jobs = unread(docs).flatMap((j) => {
    const texts = index.get(textKey(j.doc.id, j.asset));
    const pages = j.pages.filter((i) => {
      if (texts?.[i] === undefined || HAS_YEAR.test(texts[i])) return true;
      pdfCache.set(pdfKey(j.doc.id, j.asset, i), NONE);
      return false;
    });
    return pages.length ? [{ ...j, pages }] : [];
  });
  onFound(jobs.length);
  for (let n = 0; n < jobs.length; n++) {
    if (stop()) return;
    const { doc, asset, pages } = jobs[n];
    const skip = () => pages.forEach((i) => pdfCache.set(pdfKey(doc.id, asset, i), pdfCache.get(pdfKey(doc.id, asset, i)) ?? NONE));
    const blob = await getAsset(doc.id, asset).catch(() => undefined);
    // 이 기기에 아직 없는 원본은 다음에 다시 본다
    if (blob) {
      try {
        const pdf = await openPdf(await blob.arrayBuffer());
        try {
          let shown = performance.now();
          for (const i of pages) {
            if (stop()) return;
            const runs = await pdfRuns(pdf, i).catch(() => []);
            const found = eventsOnPage(chunksOf(runs, doc.pdfAspect(asset, i)));
            pdfCache.set(pdfKey(doc.id, asset, i), found);
            if (performance.now() - shown > 350) {
              shown = performance.now();
              onFound(jobs.length - n);
              await new Promise((r) => setTimeout(r, 0));
            }
          }
        } finally {
          void pdf.loadingTask.destroy();
        }
      } catch (err) {
        console.warn("연표를 만들 PDF를 읽지 못했습니다", err);
        skip();
      }
    }
    onFound(jobs.length - n - 1);
  }
}

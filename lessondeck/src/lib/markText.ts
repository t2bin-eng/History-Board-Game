import { textUnder, type BookItem } from "../doc/book";
import type { FontRun } from "../doc/pickWords";
import { openPdf } from "../pdf/pdfjs";
import { getAsset } from "../store/docStore";

// 형광펜이 덮은 PDF 글자 (v1.5 단권화 노트의 중복 확인). 쪽의 글자와 그 자리를 그때 읽어 쓰고 저장하지 않는다

/** 원래 PDF 쪽의 글자 토막들 (쪽 가로·세로 0~1). 글꼴(font·face)은 글자 폭을 어림할 때 (v1.14) */
export async function pdfRuns(pdf: Awaited<ReturnType<typeof openPdf>>, pageIndex: number): Promise<FontRun[]> {
  const page = await pdf.getPage(pageIndex + 1);
  try {
    const vp = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const out: FontRun[] = [];
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const [a, b, c, d, e, f] = item.transform as number[];
      const [m0, m1, m2, m3, m4, m5] = vp.transform as number[];
      // 화면 좌표의 글줄 방향·높이 방향
      const dirX = m0 * a + m2 * b;
      const dirY = m1 * a + m3 * b;
      const upY = m1 * c + m3 * d;
      const len = Math.hypot(dirX, dirY) || 1;
      // 기울거나 세로로 쓴 글은 뺀다
      if (Math.abs(dirY) > 0.1 * len || dirX < 0) continue;
      const x = m0 * e + m2 * f + m4;
      const base = m1 * e + m3 * f + m5;
      const tall = Math.abs(upY);
      out.push({ text: item.str, x0: x / vp.width, x1: (x + item.width) / vp.width, y0: (base - tall * 0.85) / vp.height, y1: (base + tall * 0.2) / vp.height, font: content.styles[item.fontName]?.fontFamily, face: item.fontName });
    }
    return out;
  } finally {
    page.cleanup();
  }
}

/** 자리마다 덮은 글자. 글자가 없으면(스캔·손글씨) 빠진다. stop이 참이면 그만 읽는다 */
export async function markTexts(items: readonly BookItem[], aspectOf: (it: BookItem) => number, stop: () => boolean): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const byAsset = new Map<string, BookItem[]>();
  for (const it of items) {
    if (it.page.kind !== "pdf") continue;
    const key = `${it.docId}\u0000${it.page.asset}`;
    byAsset.set(key, [...(byAsset.get(key) ?? []), it]);
  }
  for (const [key, list] of byAsset) {
    if (stop()) break;
    const [docId, assetId] = key.split("\u0000");
    const blob = await getAsset(docId, assetId);
    if (!blob) continue;
    let pdf: Awaited<ReturnType<typeof openPdf>>;
    try {
      pdf = await openPdf(await blob.arrayBuffer());
    } catch (err) {
      console.warn("PDF 글자를 읽지 못했습니다", err);
      continue;
    }
    try {
      const pages = new Map<number, FontRun[]>();
      for (const it of list) {
        if (stop()) break;
        if (it.page.kind !== "pdf") continue;
        const { pageIndex, cut } = it.page;
        let runs = pages.get(pageIndex);
        if (!runs) pages.set(pageIndex, (runs = await pdfRuns(pdf, pageIndex).catch(() => [])));
        // 자르거나 늘린 쪽이면 틀의 자리로, 그리고 "페이지 가로 = 1000" 단위로
        const f = cut?.frame ?? { x: 0, y: 0, w: 1, h: 1 };
        const tall = 1000 / aspectOf(it);
        const X = (v: number) => ((v - f.x) / f.w) * 1000;
        const Y = (v: number) => ((v - f.y) / f.h) * tall;
        const text = textUnder(
          it.lines,
          runs.map((r) => ({ text: r.text, x0: X(r.x0), x1: X(r.x1), y0: Y(r.y0), y1: Y(r.y1) })),
        );
        if (text) out.set(it.key, text);
      }
    } finally {
      void pdf.loadingTask.destroy();
    }
  }
  return out;
}

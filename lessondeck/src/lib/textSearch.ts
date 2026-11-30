import { useEffect, useSyncExternalStore } from "react";
import { boxesOf, pageNumberLabel } from "../doc/boxes";
import { openPdf } from "../pdf/pdfjs";
import { db, setMeta, type DocRecord } from "../store/db";
import { getAsset } from "../store/docStore";

// 문서 안 글자 찾기 (v0.60, SPEC 5장 "문서 글자 색인" · 6장 "찾기"):
// 글상자 글은 manifest에서, PDF 글자는 쪽마다 한 번 읽어 meta "text:<docId>:<assetId>"에 둔 것에서 찾는다.

export interface TextEntry {
  v: 1;
  pages: string[];
}

export const textKey = (docId: string, assetId: string) => `text:${docId}:${assetId}`;

/** 글자 색인 (앱을 켜 둔 동안 기억) */
const cache = new Map<string, string[]>();
let cacheLoaded = false;
/** 읽는 중인 상태: 남은 PDF 수 */
let pending = 0;
let version = 0;
const listeners = new Set<() => void>();
const notify = () => {
  version++;
  for (const fn of listeners) fn();
};

/** 색인이 바뀔 때마다 (찾기 결과를 다시 계산) */
export function useTextIndexVersion(): { version: number; pending: number } {
  const v = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => version,
  );
  return { version: v, pending };
}

/** 저장된 색인을 모두 읽어 둔다 (한 번) */
export async function loadTextCache(): Promise<Map<string, string[]>> {
  if (cacheLoaded) return cache;
  const d = await db();
  const range = IDBKeyRange.bound("text:", "text:￿");
  const [keys, values] = await Promise.all([d.getAllKeys("meta", range), d.getAll("meta", range)]);
  keys.forEach((k, i) => {
    const e = values[i] as TextEntry | undefined;
    if (typeof k === "string" && e && Array.isArray(e.pages)) cache.set(k, e.pages);
  });
  cacheLoaded = true;
  notify();
  return cache;
}

/** PDF 한 파일의 쪽마다 글자 (쪽마다 쉬어 화면이 멈추지 않게) */
export async function extractPdfText(data: ArrayBuffer): Promise<string[]> {
  const pdf = await openPdf(data);
  try {
    const out: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      let text = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        text += item.str + (item.hasEOL ? "\n" : " ");
      }
      out.push(text.replace(/[ \t]+/g, " ").trim());
      page.cleanup();
      await new Promise((r) => setTimeout(r, 0));
    }
    return out;
  } finally {
    void pdf.loadingTask.destroy();
  }
}

/** 이번 실행에서 읽어 본 것 (못 읽어도 되풀이하지 않게) */
const tried = new Set<string>();

/** 홈이 보이는 동안 아직 읽지 않은 PDF를 하나씩 읽는다 */
export function useTextIndexer(docs: DocRecord[] | null) {
  useEffect(() => {
    if (!docs) return;
    let cancelled = false;
    void (async () => {
      await loadTextCache();
      const todo = docs.flatMap((d) =>
        Object.entries(d.manifest.assets)
          .filter(([assetId, meta]) => meta.type === "pdf" && !cache.has(textKey(d.id, assetId)) && !tried.has(textKey(d.id, assetId)))
          .map(([assetId]) => ({ docId: d.id, assetId })),
      );
      pending = todo.length;
      if (todo.length) notify();
      for (const job of todo) {
        if (cancelled) break;
        const key = textKey(job.docId, job.assetId);
        tried.add(key);
        try {
          const blob = await getAsset(job.docId, job.assetId);
          // 원본을 아직 받지 못함 (드라이브): 다음 실행에
          if (blob) {
            const pages = await extractPdfText(await blob.arrayBuffer()).catch((err) => {
              console.warn("PDF 글자를 읽지 못했습니다", err);
              return [] as string[];
            });
            cache.set(key, pages);
            await setMeta(key, { v: 1, pages } satisfies TextEntry);
          }
        } catch (err) {
          console.warn("글자 색인을 저장하지 못했습니다", err);
        }
        pending = Math.max(0, pending - 1);
        notify();
      }
      if (cancelled && pending) {
        pending = 0;
        notify();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [docs]);
}

export interface TextHit {
  docId: string;
  pageId: string;
  /** "12쪽" · "숨긴 쪽" */
  page: string;
  source: "box" | "pdf";
  before: string;
  match: string;
  after: string;
}

/** 찾을 말 → 글자 사이 띄어쓰기·줄바꿈을 무시하는 정규식 (대소문자 무시). 글자가 없으면 null */
export function queryPattern(query: string): RegExp | null {
  const chars = [...query.replace(/\s+/g, "")];
  if (!chars.length) return null;
  return new RegExp(chars.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*"), "iu");
}

const squash = (s: string) => s.replace(/\s+/g, " ");

function hitIn(text: string, re: RegExp): Pick<TextHit, "before" | "match" | "after"> | null {
  const m = re.exec(text);
  if (!m) return null;
  const start = m.index;
  const end = start + m[0].length;
  const before = squash(text.slice(Math.max(0, start - 24), start)).trimStart();
  const after = squash(text.slice(end, end + 40)).trimEnd();
  return { before: (start > 24 ? "…" : "") + before, match: squash(m[0]), after: after + (end + 40 < text.length ? "…" : "") };
}

/** 문서 안 글자 찾기: 문서마다 3곳까지, 모두 limit곳까지 (문서 순서대로) */
export function searchText(docs: DocRecord[], query: string, index: Map<string, string[]>, perDoc = 3, limit = 40): TextHit[] {
  const re = queryPattern(query);
  if (!re || query.replace(/\s+/g, "").length < 2) return [];
  const out: TextHit[] = [];
  for (const d of docs) {
    let n = 0;
    const hidden = d.manifest.hidden ?? [];
    for (const page of d.manifest.pages) {
      if (n >= perDoc || out.length >= limit) break;
      const label = pageNumberLabel(d.manifest.pages, hidden, page.id) ?? "";
      for (const b of boxesOf(page)) {
        if (n >= perDoc) break;
        const h = hitIn(b.text, re);
        if (h) {
          out.push({ docId: d.id, pageId: page.id, page: label, source: "box", ...h });
          n++;
        }
      }
      if (n < perDoc && page.kind === "pdf") {
        const text = index.get(textKey(d.id, page.asset))?.[page.pageIndex];
        const h = text ? hitIn(text, re) : null;
        if (h) {
          out.push({ docId: d.id, pageId: page.id, page: label, source: "pdf", ...h });
          n++;
        }
      }
    }
    if (out.length >= limit) break;
  }
  return out.slice(0, limit);
}

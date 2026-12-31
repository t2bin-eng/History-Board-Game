import type { Book, BookSource } from "../doc/book";
import { gatherMarks } from "../doc/book";
import { pageAspect, type Asset, type DocState } from "../doc/types";
import type { Stroke } from "../ink/types";
import type { DocRecord } from "./db";
import { getDoc, listDocs, loadInk } from "./docStore";
import { isTrashed } from "./folders";
import { loadLibrary } from "./library";

// 단권화 노트 (v1.5): 문서들의 형광펜 획을 읽는다. 원본(PDF·그림)은 열지 않아 가볍다

export interface LiveSource {
  doc: DocState;
  inkOf: (pageId: string) => readonly Stroke[];
}

const fromLive = (l: LiveSource): BookSource => ({ id: l.doc.id, title: l.doc.title, pages: l.doc.pages, hidden: l.doc.hidden, aspectOf: (p) => pageAspect(p, l.doc.assets), inkOf: l.inkOf });

async function fromStore(rec: DocRecord): Promise<BookSource> {
  const ink = await loadInk(rec.id);
  // 비율에 쓰는 것(aspects·width·height)은 저장된 정보에 그대로 있다
  const assets = Object.fromEntries(Object.entries(rec.manifest.assets).map(([id, m]) => [id, { ...m, kind: m.type, id }])) as unknown as Record<string, Asset>;
  return { id: rec.id, title: rec.title, pages: rec.manifest.pages, hidden: rec.manifest.hidden, aspectOf: (p) => pageAspect(p, assets), inkOf: (id) => ink[id] ?? [] };
}

/** 이 단권화의 문서들 (휴지통에 있거나 이 기기에 없는 것은 빼고, 적은 순서대로) */
export async function bookSources(book: Pick<Book, "docs">, live?: LiveSource): Promise<BookSource[]> {
  const lib = await loadLibrary();
  const out: BookSource[] = [];
  for (const id of book.docs) {
    if (isTrashed(lib, id)) continue;
    if (live?.doc.id === id) {
      out.push(fromLive(live));
      continue;
    }
    const rec = await getDoc(id);
    if (rec) out.push(await fromStore(rec));
  }
  return out;
}

export interface DocChoice {
  id: string;
  title: string;
  pageCount: number;
}

/** 고를 수 있는 문서들 (최근에 고친 순) */
export async function bookDocs(): Promise<DocChoice[]> {
  const [docs, lib] = await Promise.all([listDocs(), loadLibrary()]);
  return docs.filter((d) => !isTrashed(lib, d.id)).map((d) => ({ id: d.id, title: d.title, pageCount: d.pageCount }));
}

/** 이 문서에 칠한 자리 수 */
export async function countMarks(docId: string, live?: LiveSource): Promise<number> {
  if (live?.doc.id === docId) return gatherMarks([fromLive(live)]).length;
  const rec = await getDoc(docId);
  return rec ? gatherMarks([await fromStore(rec)]).length : 0;
}

/** 이 문서를 모으는 단권화가 있으면, 이 형광펜 색의 뜻을 알려 줄 것 */
export function bookFor(books: Record<string, Book> | undefined, docId: string): Book | null {
  const mine = Object.values(books ?? {}).filter((b) => !b.deleted && b.docs.includes(docId));
  return mine.sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null;
}

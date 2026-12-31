import { useEffect, useSyncExternalStore } from "react";
import { cleanBookName, type Book } from "../doc/book";
import { addWords, editWord, markWords, type AddResult, type NewWord, type Word } from "../doc/words";
import { newId } from "../doc/types";
import { getMeta, setMeta } from "./db";
import { deleteDoc, listDocs } from "./docStore";
import { applyInfo, copiedInfo, type InfoDraft } from "./docInfo";
import { editTagList, eventKey, expiredTrash, libraryKey, mergeLibrary, parseLibrary, viewLibrary, type EventLink, type Library, type LibraryView } from "./folders";

// 홈의 폴더 정리 저장 (meta "library" 한 건). 문서 내용과 따로 두어 문서 updatedAt·동기화 충돌과 무관하다.

type ChangeKind = "local" | "remote";

let current: Library | null = null;
let view: LibraryView | null = null;
let loading: Promise<Library> | null = null;
let writing: Promise<void> = Promise.resolve();
const viewSubscribers = new Set<() => void>();
const listeners = new Set<(kind: ChangeKind) => void>();

function setCurrent(lib: Library) {
  current = lib;
  view = viewLibrary(lib);
  for (const fn of viewSubscribers) fn();
}

export function loadLibrary(): Promise<Library> {
  if (current) return Promise.resolve(current);
  loading ??= getMeta<unknown>("library").then((raw) => {
    if (!current) setCurrent(parseLibrary(raw));
    return current!;
  });
  return loading;
}

/** 폴더 정리가 바뀌면 알림 (동기화 예약) */
export function onLibraryChange(fn: (kind: ChangeKind) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useLibraryView(): LibraryView | null {
  const v = useSyncExternalStore(
    (fn) => {
      viewSubscribers.add(fn);
      return () => viewSubscribers.delete(fn);
    },
    () => view,
  );
  useEffect(() => {
    void loadLibrary();
  }, []);
  return v;
}

async function commit(next: Library, kind: ChangeKind) {
  setCurrent(next);
  writing = writing.then(() => setMeta("library", next)).catch((err) => console.error("폴더 정리를 저장하지 못했습니다", err));
  await writing;
  for (const fn of listeners) fn(kind);
}

async function change(edit: (lib: Library, view: LibraryView, now: number) => void) {
  await loadLibrary();
  // 기다리는 사이 다른 변경이 끝났을 수 있으니 지금 것을 고친다
  const lib = structuredClone(current!);
  edit(lib, viewLibrary(lib), Date.now());
  await commit(lib, "local");
}

export async function createFolder(name: string, parentId: string | null, color?: string): Promise<string> {
  const id = newId("folder");
  await change((lib, _v, now) => {
    lib.folders[id] = { id, name, parentId, ...(color ? { color } : {}), createdAt: now, updatedAt: now };
  });
  return id;
}

export async function editFolder(id: string, patch: { name?: string; color?: string }) {
  await change((lib, _v, now) => {
    const f = lib.folders[id];
    if (f) lib.folders[id] = { ...f, ...patch, updatedAt: now };
  });
}

/** 문서·폴더를 target 폴더로 옮긴다. 폴더를 자기 안으로는 옮기지 않는다. 옮긴 개수 */
export async function moveItems(docIds: string[], folderIds: string[], target: string | null): Promise<number> {
  let moved = 0;
  await change((lib, v, now) => {
    for (const docId of docIds) {
      if (v.folderOfDoc(docId) === target) continue;
      lib.placements[docId] = { folderId: target, updatedAt: now };
      moved++;
    }
    for (const id of folderIds) {
      const f = lib.folders[id];
      if (!f || f.deleted || v.parentOf(id) === target) continue;
      if (target != null && v.subtree(id).has(target)) continue;
      lib.folders[id] = { ...f, parentId: target, updatedAt: now };
      moved++;
    }
  });
  return moved;
}

/** 새로 만든 문서를 폴더에 넣는다 */
export async function placeDoc(docId: string, folderId: string | null) {
  if (folderId == null && !(await loadLibrary()).placements[docId]) return;
  await change((lib, _v, now) => {
    lib.placements[docId] = { folderId, updatedAt: now };
  });
}

/** 문서 카드 표지 바꾸기 ("auto" · "#rrggbb" · "page"). 꽂힌 썸네일 페이지는 그대로 */
export async function setDocCovers(docIds: string[], cover: string) {
  const lib = await loadLibrary();
  if (docIds.every((id) => (lib.covers[id]?.cover ?? "auto") === cover)) return;
  await change((l, _v, now) => {
    for (const docId of docIds) {
      const page = l.covers[docId]?.page;
      l.covers[docId] = { cover, ...(page ? { page } : {}), updatedAt: now };
    }
  });
}

/** 표지 아래 꽂을 썸네일 페이지 (null = 빼기). 표지 색은 그대로 */
export async function setDocThumbPage(docIds: string[], pageId: string | null) {
  const lib = await loadLibrary();
  if (docIds.every((id) => (lib.covers[id]?.page ?? null) === pageId)) return;
  await change((l, _v, now) => {
    for (const docId of docIds) {
      const cover = l.covers[docId]?.cover ?? "auto";
      l.covers[docId] = { cover, ...(pageId ? { page: pageId } : {}), updatedAt: now };
    }
  });
}

/** 지금 고른 썸네일 페이지 */
export async function docThumbPage(docId: string): Promise<string | undefined> {
  return (await loadLibrary()).covers[docId]?.page;
}

export async function docFolder(docId: string): Promise<string | null> {
  return viewLibrary(await loadLibrary()).folderOfDoc(docId);
}

/**
 * 폴더 지우기.
 * keep: 폴더만 지운다 — 안의 문서·폴더는 화면에서 살아 있는 윗 폴더에 보인다(옮겨 적지 않으므로,
 *       다른 기기가 그 뒤에 폴더를 고쳤으면 안의 것과 함께 되살아난다).
 * all: 안의 폴더까지 지우고 그 안의 문서를 모두 삭제한다. 삭제한 문서 수
 */
export async function deleteFolders(ids: string[], mode: "keep" | "all"): Promise<number> {
  const v = viewLibrary(await loadLibrary());
  const doomed = new Set<string>();
  for (const id of ids) {
    if (!v.folders.has(id)) continue;
    if (mode === "all") for (const sub of v.subtree(id)) doomed.add(sub);
    else doomed.add(id);
  }
  const docIds = mode === "all" ? (await listDocs()).map((d) => d.id).filter((docId) => doomed.has(v.folderOfDoc(docId) ?? "")) : [];
  await change((lib, _v, now) => {
    for (const id of doomed) lib.folders[id] = { ...lib.folders[id], deleted: true, updatedAt: now };
    // 안의 문서는 휴지통으로 (v0.60)
    for (const docId of docIds) if (lib.trash[docId]?.at == null) lib.trash[docId] = { at: now, updatedAt: now };
  });
  return docIds.length;
}

// ── 즐겨찾기 고정 · 휴지통 (v0.60, SPEC 5장 pins · trash) ──

export async function setPinned(docIds: string[], on: boolean) {
  await change((lib, _v, now) => {
    for (const id of docIds) if ((lib.pins[id]?.on === true) !== on) lib.pins[id] = { on, updatedAt: now };
  });
}

/** 문서를 휴지통으로 (내용·원본·드라이브 사본은 그대로) */
export async function trashDocs(docIds: string[]) {
  await change((lib, _v, now) => {
    for (const id of docIds) if (lib.trash[id]?.at == null) lib.trash[id] = { at: now, updatedAt: now };
  });
}

/** 휴지통에서 되살리기 (원래 폴더로) */
export async function restoreDocs(docIds: string[]) {
  await change((lib, _v, now) => {
    for (const id of docIds) if (lib.trash[id]?.at != null) lib.trash[id] = { at: null, updatedAt: now };
  });
}

/** 영구 삭제: 기기에서 지우고(드라이브 사본은 다음 동기화 때) 휴지통 표시도 지운다 */
export async function purgeDocs(docIds: string[]) {
  for (const id of docIds) await deleteDoc(id);
  await change((lib) => {
    for (const id of docIds) {
      delete lib.trash[id];
      delete lib.pins[id];
      delete lib.tags?.[id];
      delete lib.info?.[id];
    }
  });
}

/** 30일이 지난 휴지통 문서를 영구 삭제. 지운 수 */
export async function purgeExpiredTrash(now = Date.now()): Promise<number> {
  const lib = await loadLibrary();
  const ids = expiredTrash(lib, now);
  if (!ids.length) return 0;
  const present = new Set((await listDocs()).map((d) => d.id));
  // 이 기기에 없는 문서는 표시만 지운다
  await purgeDocs(ids);
  return ids.filter((id) => present.has(id)).length;
}

// ── 태그 (v0.70, SPEC 5장 tags) ──

/** 문서들에 태그 붙이고 떼기 */
export async function editTags(docIds: string[], add: string[], remove: string[]) {
  await change((lib, _v, now) => {
    for (const id of docIds) {
      const next = editTagList(lib.tags?.[id]?.list ?? [], add, remove);
      if (next) (lib.tags ??= {})[id] = { list: next, updatedAt: now };
    }
  });
}

/** 문서 복제 (v0.70): 원래 문서의 폴더·표지·태그를 사본에도 (즐겨찾기 고정은 빼고) */
export async function copyOrganization(fromId: string, toId: string) {
  await change((lib, view, now) => {
    lib.placements[toId] = { folderId: view.folderOfDoc(fromId), updatedAt: now };
    const cover = lib.covers[fromId];
    if (cover) lib.covers[toId] = { ...cover, updatedAt: now };
    const tags = lib.tags?.[fromId]?.list;
    if (tags?.length) (lib.tags ??= {})[toId] = { list: [...tags], updatedAt: now };
    const info = copiedInfo(lib.info?.[fromId], now);
    if (info) (lib.info ??= {})[toId] = info;
  });
}

// ── 문서 정보 (v0.81, SPEC 5장 info) ──

export async function saveDocInfo(docId: string, draft: InfoDraft) {
  // 바뀐 것이 없으면 쓰지 않는다 (창을 열었다 닫기만 해도 동기화하지 않게)
  if (!applyInfo((await loadLibrary()).info?.[docId], draft, 0)) return;
  await change((lib, _v, now) => {
    const next = applyInfo(lib.info?.[docId], draft, now);
    if (next) (lib.info ??= {})[docId] = next;
  });
}

// ── 캘린더 일정에 연결한 문서 (v0.81, SPEC 5장 events) ──

/** target 없음 = 연결 풀기 */
export async function setEventLink(title: string, target?: EventLink["target"]) {
  const key = eventKey(title);
  if (!key) return;
  await change((lib, _v, now) => {
    (lib.events ??= {})[key] = { ...(target ? { target } : {}), updatedAt: now };
  });
}

// ── 단권화 노트 (v1.5, SPEC 5장 books) ──

export async function createBook(name: string, docs: string[]): Promise<string> {
  const id = newId("book");
  await change((lib, _v, now) => {
    (lib.books ??= {})[id] = { id, name: cleanBookName(name) || "단권화 노트", docs, createdAt: now, updatedAt: now };
  });
  return id;
}

export async function saveBook(id: string, edit: (book: Book) => Partial<Book>) {
  await change((lib, _v, now) => {
    const book = lib.books?.[id];
    if (!book || book.deleted) return;
    const next = { ...book, ...edit(book), id, updatedAt: now };
    // 비운 것은 적지 않는다
    if (!next.order?.length) delete next.order;
    if (!next.out?.length) delete next.out;
    if (next.labels && !Object.keys(next.labels).length) delete next.labels;
    lib.books![id] = next;
  });
}

export async function deleteBook(id: string) {
  await change((lib, _v, now) => {
    const book = lib.books?.[id];
    if (book) lib.books![id] = { id, name: "", docs: [], createdAt: book.createdAt, updatedAt: now, deleted: true };
  });
}

/** 드라이브에서 받은 정리를 합친다. 바뀐 것이 있으면 true */
export async function mergeRemoteLibrary(remote: Library): Promise<boolean> {
  await loadLibrary();
  const local = current!;
  const merged = mergeLibrary(local, remote);
  if (libraryKey(merged) === libraryKey(local)) return false;
  await commit(merged, "remote");
  return true;
}

// ── 영어 단어장 (v1.12, SPEC 5장 words) ──

export async function keepWords(list: readonly NewWord[]): Promise<AddResult> {
  let out: AddResult = { added: [], again: [] };
  await change((lib, _v, now) => {
    out = addWords((lib.words ??= {}), list, now);
  });
  return out;
}

/** 외운 단어로 · 다시 외울 단어로 */
export async function setWordsDone(keys: readonly string[], done: boolean) {
  await change((lib, _v, now) => void markWords((lib.words ??= {}), keys, done, now));
}

/** 낱말·뜻 고치기. 이미 있는 낱말로는 바꿀 수 없다 (false) */
export async function saveWord(key: string, next: { w: string; m: string }): Promise<boolean> {
  let ok = false;
  await change((lib, _v, now) => {
    ok = editWord((lib.words ??= {}), key, next, now) !== null;
  });
  return ok;
}

export async function deleteWords(keys: readonly string[]) {
  await change((lib, _v, now) => {
    for (const k of keys) if (lib.words?.[k] && !lib.words[k].deleted) lib.words[k] = { w: "", m: "", at: 0, updatedAt: now, deleted: true };
  });
}

/** 지운 것 되돌리기 (알림의 "실행 취소") */
export async function restoreWords(words: Record<string, Word>) {
  await change((lib, _v, now) => {
    for (const [k, x] of Object.entries(words)) (lib.words ??= {})[k] = { ...x, updatedAt: now };
  });
}

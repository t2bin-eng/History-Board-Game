import { readTools, type DocTools } from "../doc/docTools";
import { timelineOf } from "../doc/timelinePrefs";
import type { Asset, DocState } from "../doc/types";
import { emptyHistory, type InkBook } from "../ink/history";
import type { Stroke } from "../ink/types";
import { openPdf } from "../pdf/pdfjs";
import { dropInkLog } from "./inkLogStore";
import { db, type AssetMeta, type DocRecord, type Manifest, type SyncRecord } from "./db";

// 문서 저장·불러오기. 화면(App)은 DocState로 일하고, 여기서 Manifest·Blob·필기 레코드로 바꿔 저장한다.

/** thumb: 홈 카드 그림만 바뀜 (동기화할 내용 아님) */
type ChangeKind = "local" | "remote" | "deleted" | "thumb";
type Listener = (docId: string, kind: ChangeKind) => void;
const listeners = new Set<Listener>();

/** 문서가 바뀌면 알림 (동기화 예약, 열린 문서 다시 불러오기 등) */
export function onDocChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emitDocChange(docId: string, kind: ChangeKind) {
  for (const fn of listeners) fn(docId, kind);
}

export async function listDocs(): Promise<DocRecord[]> {
  const all = await (await db()).getAll("docs");
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** 문서마다 드라이브 동기화 기록 (v0.60 동기화 상태 표시) */
export async function listSyncRecords(): Promise<SyncRecord[]> {
  return (await db()).getAll("sync");
}

export async function getDoc(id: string): Promise<DocRecord | undefined> {
  return (await db()).get("docs", id);
}

export interface NewDocInput {
  id: string;
  manifest: Manifest;
  assets: Record<string, Blob>;
  ink?: Record<string, Stroke[]>;
  createdAt?: number;
  updatedAt?: number;
  /** 문서 기본 서식 (v0.58): 이 기기에 그 문서의 서식이 이미 있으면 그것을 남긴다 */
  tools?: DocTools;
}

/** 새 문서(또는 드라이브·파일에서 받은 문서)를 통째로 쓴다. 같은 id가 있으면 바꿔 쓴다. */
export async function writeDoc(input: NewDocInput, kind: ChangeKind = "local"): Promise<DocRecord> {
  const d = await db();
  const now = Date.now();
  const record: DocRecord = {
    id: input.id,
    title: input.manifest.title,
    createdAt: input.createdAt ?? now,
    updatedAt: input.updatedAt ?? now,
    pageCount: input.manifest.pages.length,
    manifest: input.manifest,
  };
  const tx = d.transaction(["docs", "assets", "ink"], "readwrite");
  const old = await tx.objectStore("docs").get(input.id);
  if (old?.thumb) record.thumb = old.thumb;
  if (old?.thumbPage) record.thumbPage = old.thumbPage;
  // 문서 기본 서식 (v0.58): 이 기기 것이 먼저, 없을 때만 받은 것
  const tools = old?.tools ?? input.tools;
  if (tools) record.tools = tools;
  // 바꿔 쓰는 경우 예전 필기는 지운다 (원본 Blob은 같은 id면 덮어쓴다)
  for (const key of await tx.objectStore("ink").index("byDoc").getAllKeys(input.id)) await tx.objectStore("ink").delete(key);
  for (const [assetId, data] of Object.entries(input.assets)) {
    await tx.objectStore("assets").put({ docId: input.id, assetId, data });
  }
  for (const [pageId, strokes] of Object.entries(input.ink ?? {})) {
    if (strokes.length) await tx.objectStore("ink").put({ docId: input.id, pageId, strokes });
  }
  await tx.objectStore("docs").put(record);
  await tx.done;
  emitDocChange(input.id, kind);
  return record;
}

export async function putAsset(docId: string, assetId: string, data: Blob): Promise<void> {
  await (await db()).put("assets", { docId, assetId, data });
}

/** 원본 파일 하나 지우기 (v0.63 녹음 지우기) */
export async function deleteAsset(docId: string, assetId: string): Promise<void> {
  await (await db()).delete("assets", [docId, assetId]);
}

/**
 * 녹음 하나를 저장된 문서에 넣는다 (v0.63): 편집 화면이 닫힌 뒤 마친 녹음·되살린 녹음.
 * 원본 파일을 쓰고, 저장된 manifest에 원본·녹음을 더한다
 */
export async function appendRecording(docId: string, assetId: string, blob: Blob, meta: AssetMeta, rec: NonNullable<Manifest["recordings"]>[number]): Promise<void> {
  await putAsset(docId, assetId, blob);
  const doc = await getDoc(docId);
  if (!doc) return;
  if (doc.manifest.recordings?.some((r) => r.id === rec.id)) return;
  await saveManifest(docId, { ...doc.manifest, assets: { ...doc.manifest.assets, [assetId]: meta }, recordings: [...(doc.manifest.recordings ?? []), rec] });
}

export async function getAsset(docId: string, assetId: string): Promise<Blob | undefined> {
  return (await (await db()).get("assets", [docId, assetId]))?.data;
}

export async function hasAsset(docId: string, assetId: string): Promise<boolean> {
  return (await (await db()).getKey("assets", [docId, assetId])) !== undefined;
}

/** 페이지 구성·제목 저장 */
export async function saveManifest(docId: string, manifest: Manifest): Promise<void> {
  const d = await db();
  const tx = d.transaction("docs", "readwrite");
  const rec = await tx.store.get(docId);
  if (!rec) return;
  await tx.store.put({ ...rec, manifest, title: manifest.title, pageCount: manifest.pages.length, updatedAt: Date.now() });
  await tx.done;
  emitDocChange(docId, "local");
}

/** 문서 기본 서식 저장 (v0.58): 내용 변경이 아니므로 updatedAt·알림 없음 (동기화하지 않음) */
export async function saveDocTools(docId: string, tools: DocTools): Promise<void> {
  const d = await db();
  const tx = d.transaction("docs", "readwrite");
  const rec = await tx.store.get(docId);
  if (rec) await tx.store.put({ ...rec, tools });
  await tx.done;
}

/** 한 페이지의 필기 저장 (획이 끝날 때마다) */
export async function saveInk(docId: string, pageId: string, strokes: Stroke[]): Promise<void> {
  const d = await db();
  const tx = d.transaction(["ink", "docs"], "readwrite");
  if (strokes.length) await tx.objectStore("ink").put({ docId, pageId, strokes });
  else await tx.objectStore("ink").delete([docId, pageId]);
  const rec = await tx.objectStore("docs").get(docId);
  if (rec) await tx.objectStore("docs").put({ ...rec, updatedAt: Date.now() });
  await tx.done;
  emitDocChange(docId, "local");
}

export async function loadInk(docId: string): Promise<Record<string, Stroke[]>> {
  const rows = await (await db()).getAllFromIndex("ink", "byDoc", docId);
  return Object.fromEntries(rows.map((r) => [r.pageId, r.strokes]));
}

export async function renameDoc(docId: string, title: string): Promise<void> {
  const rec = await getDoc(docId);
  if (!rec) return;
  await saveManifest(docId, { ...rec.manifest, title });
}

/** 홈 카드 그림만 바꾼다 (내용 변경이 아니므로 updatedAt은 그대로, 동기화도 안 함) */
export async function setThumb(docId: string, thumb: string | undefined, pageId?: string): Promise<void> {
  const d = await db();
  const tx = d.transaction("docs", "readwrite");
  const rec = await tx.store.get(docId);
  const changed = !!rec && (rec.thumb !== thumb || rec.thumbPage !== pageId);
  if (rec && changed) {
    const { thumb: _t, thumbPage: _p, ...rest } = rec;
    await tx.store.put({ ...rest, ...(thumb ? { thumb } : {}), ...(thumb && pageId ? { thumbPage: pageId } : {}) });
  }
  await tx.done;
  if (changed) emitDocChange(docId, "thumb");
}

/** 문서 삭제. 드라이브에 올라간 적이 있으면 다음 동기화 때 드라이브에서도 지우도록 표시한다 */
export async function deleteDoc(docId: string, kind: ChangeKind = "deleted"): Promise<void> {
  const d = await db();
  const tx = d.transaction(["docs", "assets", "ink", "sync", "tombstones", "meta"], "readwrite");
  for (const key of await tx.objectStore("assets").index("byDoc").getAllKeys(docId)) await tx.objectStore("assets").delete(key);
  // 문서 글자 색인 (v0.60)
  await tx.objectStore("meta").delete(IDBKeyRange.bound(`text:${docId}:`, `text:${docId}:\uffff`));
  // 필기 과정 기록 (v1.3)
  dropInkLog(docId);
  await tx.objectStore("meta").delete(IDBKeyRange.bound(`inklog:${docId}:`, `inklog:${docId}:\uffff`));
  // 베일 형성평가의 지난 결과 (v1.1)
  await tx.objectStore("meta").delete(`quiz:${docId}`);
  for (const key of await tx.objectStore("ink").index("byDoc").getAllKeys(docId)) await tx.objectStore("ink").delete(key);
  const sync = await tx.objectStore("sync").get(docId);
  if (sync?.docFileId && kind === "deleted") {
    await tx.objectStore("tombstones").put({
      docId,
      fileIds: [sync.docFileId, ...Object.values(sync.assetFiles)],
      deletedAt: Date.now(),
    });
  }
  await tx.objectStore("sync").delete(docId);
  await tx.objectStore("docs").delete(docId);
  await tx.done;
  emitDocChange(docId, kind);
}

// ── 화면용 문서(DocState) ↔ 저장용(Manifest) ────────────────────

export function assetMeta(asset: Asset): AssetMeta {
  switch (asset.kind) {
    case "pdf":
      return { type: "pdf", name: asset.name, pageCount: asset.pageCount, aspects: asset.aspects };
    case "html":
      return { type: "html", name: asset.name, warnings: asset.warnings };
    case "image":
      return { type: "image", name: asset.name, mime: asset.mime, width: asset.width, height: asset.height };
    case "video":
      return {
        type: "video",
        name: asset.name,
        mime: asset.mime,
        width: asset.width,
        height: asset.height,
        duration: asset.duration,
        poster: asset.poster,
      };
    case "audio":
      return { type: "audio", name: asset.name, mime: asset.mime, duration: asset.duration };
  }
}

export function toManifest(doc: DocState): Manifest {
  return {
    version: 1,
    title: doc.title,
    assets: Object.fromEntries(Object.entries(doc.assets).map(([id, a]) => [id, assetMeta(a)])),
    pages: doc.pages,
    hidden: doc.hidden,
    ...(doc.recordings?.length ? { recordings: doc.recordings } : {}),
    ...(doc.classLayers ? { classLayers: doc.classLayers } : {}),
    ...(doc.map ? { map: doc.map } : {}),
    ...(doc.timeline ? { timeline: doc.timeline } : {}),
  };
}

export interface OpenedDoc {
  doc: DocState;
  ink: InkBook;
  /** 원본 파일이 없는 것(드라이브에서 아직 다 못 받음 등) */
  missingAssets: string[];
  /** 문서 기본 서식 (v0.58). 없으면 이 기기에서 마지막으로 쓴 서식으로 연다 */
  tools?: DocTools;
}

/** 저장된 문서를 열어 화면용 상태로 만든다 (PDF 열기, 이미지·동영상 URL 만들기) */
export async function openDoc(docId: string): Promise<OpenedDoc | null> {
  const rec = await getDoc(docId);
  if (!rec) return null;
  const assets: Record<string, Asset> = {};
  const missingAssets: string[] = [];
  for (const [id, meta] of Object.entries(rec.manifest.assets)) {
    const blob = await getAsset(docId, id);
    if (!blob) {
      missingAssets.push(id);
      continue;
    }
    try {
      assets[id] = await toRuntimeAsset(id, meta, blob);
    } catch (err) {
      console.error("원본을 열지 못했습니다", id, err);
      missingAssets.push(id);
    }
  }
  const inkRows = await loadInk(docId);
  const ink: InkBook = Object.fromEntries(Object.entries(inkRows).map(([pageId, strokes]) => [pageId, { ...emptyHistory, present: strokes }]));
  return {
    doc: {
      id: docId,
      title: rec.title,
      assets,
      pages: rec.manifest.pages,
      hidden: rec.manifest.hidden ?? [],
      ...(rec.manifest.recordings?.length ? { recordings: rec.manifest.recordings } : {}),
      ...(rec.manifest.classLayers ? { classLayers: rec.manifest.classLayers } : {}),
      ...(rec.manifest.map ? { map: rec.manifest.map } : {}),
      ...timelineOf(rec.manifest),
    },
    ink,
    missingAssets,
    tools: readTools(rec.tools),
  };
}

/** 저장된 원본(Blob)을 화면용 원본으로 (PDF 열기, 이미지·동영상 URL 만들기) */
export async function toRuntimeAsset(id: string, meta: AssetMeta, blob: Blob): Promise<Asset> {
  switch (meta.type) {
    case "pdf": {
      const doc = await openPdf(await blob.arrayBuffer());
      return { kind: "pdf", id, name: meta.name, doc, pageCount: meta.pageCount, aspects: meta.aspects };
    }
    case "html":
      return { kind: "html", id, name: meta.name, html: await blob.text(), warnings: meta.warnings };
    case "image":
    case "video":
      return {
        kind: meta.type,
        id,
        name: meta.name,
        mime: meta.mime,
        width: meta.width,
        height: meta.height,
        duration: meta.type === "video" ? meta.duration : undefined,
        poster: meta.type === "video" ? meta.poster : undefined,
        url: URL.createObjectURL(blob),
      };
    case "audio":
      return { kind: "audio", id, name: meta.name, mime: meta.mime, duration: meta.duration, url: URL.createObjectURL(blob) };
  }
}

/** 문서를 닫을 때 PDF·object URL을 정리한다 */
export function releaseDoc(doc: DocState) {
  for (const a of Object.values(doc.assets)) {
    if (a.kind === "pdf") a.doc.loadingTask.destroy();
    else if (a.kind === "image" || a.kind === "video" || a.kind === "audio") URL.revokeObjectURL(a.url);
  }
}

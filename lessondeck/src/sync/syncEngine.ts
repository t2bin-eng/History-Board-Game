import { useSyncExternalStore } from "react";
import { readTools, type DocTools } from "../doc/docTools";
import { newId } from "../doc/types";
import type { Stroke } from "../ink/types";
import { db, getMeta, setMeta, type DocRecord, type Manifest, type SyncRecord } from "../store/db";
import { deleteDoc, getAsset, getDoc, hasAsset, listDocs, loadInk, onDocChange, writeDoc } from "../store/docStore";
import { hasOrganization, libraryKey, parseLibrary } from "../store/folders";
import { docFolder, loadLibrary, mergeRemoteLibrary, onLibraryChange, placeDoc } from "../store/library";
import { AuthRequiredError, driveAvailability, getAccessToken, invalidateToken, revokeAccess } from "./auth";
import { aboutEmail, createFile, deleteFile, downloadFile, listAppFiles, updateFile, type DriveFile } from "./drive";
import { tokenClient } from "./tokenInfo";

// 구글 드라이브 백업·동기화
// 드라이브 앱 전용 숨김 폴더에 문서마다
//   - doc-<docId>.json.gz : 페이지 구성(manifest) + 모든 페이지 필기 (자주 바뀜, 압축)
//   - asset-<docId>-<assetId> : PDF·HTML·이미지·동영상 원본 (한 번만 올림)
// 그리고 계정에 하나 library.json.gz (홈의 폴더 정리)
// 을 둔다. 어느 기기에서든 같은 구글 계정을 연결하면 문서를 모두 받아 오고, 이후 자동으로 맞춘다.

export type SyncPhase = "off" | "unavailable" | "idle" | "syncing" | "offline" | "needs-auth" | "error";

export interface SyncState {
  phase: SyncPhase;
  email?: string;
  lastSyncAt?: number;
  message?: string;
  /** 연결된 Google Cloud 프로젝트 번호 (동기화 창의 연결 정보, v0.34.2) */
  project?: string;
  /** 마지막 동기화를 마쳤을 때 드라이브에 있는 문서 수 */
  remoteDocs?: number;
}

interface DriveMeta {
  connected: boolean;
  email?: string;
  lastSyncAt?: number;
  /** 토큰을 준 OAuth 클라이언트의 Google Cloud 프로젝트 번호 (v0.34.2, SPEC 5장 "연결된 프로젝트 기억") */
  project?: string;
}

async function saveDriveMeta(patch: Partial<DriveMeta>) {
  const prev = (await getMeta<DriveMeta>("drive")) ?? { connected: false };
  await setMeta("drive", { ...prev, ...patch } satisfies DriveMeta);
}

/** 드라이브의 폴더 정리 파일과 마지막으로 맞춘 상태 */
interface LibrarySyncMeta {
  fileId?: string;
  remoteUpdatedAt?: number;
  /** 그때 드라이브에 있던 내용 (libraryKey) */
  remoteKey?: string;
}

interface DocPayload {
  format: "lessondeck-sync";
  version: 1;
  docId: string;
  createdAt: number;
  updatedAt: number;
  manifest: Manifest;
  ink: Record<string, Stroke[]>;
  /** 문서 기본 서식 (v0.58): 내용을 올릴 때 함께. 받는 기기에 그 문서 서식이 있으면 그것이 먼저 */
  tools?: DocTools;
}

/** 고친 뒤 이만큼 조용하면 올린다 */
const CHANGE_DELAY = 15_000;
/** 열려 있는 동안 이 간격으로 다른 기기의 변경을 확인한다 */
const POLL_INTERVAL = 3 * 60_000;

// ── 상태 (화면 표시용) ───────────────────────────────────

let state: SyncState = { phase: "off" };
const subscribers = new Set<() => void>();

function setState(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  for (const fn of subscribers) fn();
}

export function getSyncState(): SyncState {
  return state;
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(
    (fn) => {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
    () => state,
  );
}

// ── 연결 ─────────────────────────────────────────────────

let connected = false;

export async function initSync(): Promise<void> {
  const avail = driveAvailability();
  const meta = await getMeta<DriveMeta>("drive");
  if (!meta?.connected) {
    setState(avail.ok ? { phase: "off" } : { phase: "unavailable", message: avail.reason });
    return;
  }
  connected = true;
  setState({ phase: "idle", email: meta.email, lastSyncAt: meta.lastSyncAt, project: meta.project, message: undefined });
  startAuto();
  scheduleSync(1500);
}

/** 구글 계정 연결 (동의 화면) → 바로 첫 동기화 */
export async function connectDrive(): Promise<void> {
  setState({ phase: "syncing", message: "구글 계정 연결 중…" });
  try {
    await getAccessToken(true);
    let email: string | undefined;
    try {
      email = await aboutEmail();
    } catch {
      // 옛 토큰이 거절됐거나(Google Cloud 클라이언트를 옮긴 뒤 등) 새 클라이언트에 동의가 필요하면:
      // 토큰을 (안드로이드가 기억한 것까지) 버리고 동의 화면부터 한 번 더 (v0.34.1)
      await invalidateToken();
      await getAccessToken(true);
      email = await aboutEmail();
    }
    await saveDriveMeta({ connected: true, email });
    connected = true;
    setState({ phase: "idle", email, message: undefined });
    startAuto();
    await syncNow();
  } catch (err) {
    console.error(err);
    setState({ phase: connected ? "needs-auth" : "off", message: err instanceof Error ? err.message : "연결하지 못했습니다" });
  }
}

/** 이 기기의 연결을 끊는다 (기기 안 문서와 드라이브 백업은 그대로 둔다) */
export async function disconnectDrive(): Promise<void> {
  connected = false;
  stopAuto();
  await revokeAccess();
  const d = await db();
  await d.clear("sync");
  await d.clear("tombstones");
  await setMeta("librarySync", null);
  await setMeta("drive", { connected: false } satisfies DriveMeta);
  setState({ phase: "off", email: undefined, lastSyncAt: undefined, message: undefined, project: undefined, remoteDocs: undefined });
}

// ── 자동 동기화 ──────────────────────────────────────────

let timer: ReturnType<typeof setTimeout> | undefined;
let poll: ReturnType<typeof setInterval> | undefined;
let offChange: (() => void) | undefined;
let offLibrary: (() => void) | undefined;

function scheduleSync(delay: number) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), delay);
}

const onVisibility = () => {
  if (document.visibilityState === "hidden") void syncNow();
  else scheduleSync(1000);
};
const onOnline = () => scheduleSync(1000);

function startAuto() {
  stopAuto();
  offChange = onDocChange((_id, kind) => {
    if (kind !== "remote" && kind !== "thumb") scheduleSync(CHANGE_DELAY);
  });
  offLibrary = onLibraryChange((kind) => {
    if (kind === "local") scheduleSync(CHANGE_DELAY);
  });
  poll = setInterval(() => void syncNow(), POLL_INTERVAL);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("online", onOnline);
}

function stopAuto() {
  clearTimeout(timer);
  clearInterval(poll);
  offChange?.();
  offChange = undefined;
  offLibrary?.();
  offLibrary = undefined;
  document.removeEventListener("visibilitychange", onVisibility);
  window.removeEventListener("online", onOnline);
}

let running: Promise<void> | null = null;
let again = false;

/** 지금 동기화 (이미 도는 중이면 끝난 뒤 한 번 더) */
export function syncNow(): Promise<void> {
  if (!connected) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = runSync().finally(() => {
    running = null;
    if (again) {
      again = false;
      scheduleSync(500);
    }
  });
  return running;
}

// ── 동기화 본체 ──────────────────────────────────────────

interface Remote {
  docs: Map<string, DriveFile>;
  assets: Map<string, DriveFile>;
  library: DriveFile[];
  /** 이번 동기화가 끝났을 때 드라이브에 있는 문서 (연결 정보의 "백업 문서 N개") */
  backed: Set<string>;
}

const assetKey = (docId: string, assetId: string) => `${docId}/${assetId}`;

async function runSync(): Promise<void> {
  if (!navigator.onLine) {
    setState({ phase: "offline", message: "인터넷에 연결되면 동기화합니다" });
    return;
  }
  setState({ phase: "syncing", message: "드라이브 확인 중…" });
  try {
    await getAccessToken(false);
  } catch (err) {
    setState({
      phase: "needs-auth",
      message: err instanceof AuthRequiredError ? "구글 계정을 다시 연결해 주세요" : err instanceof Error ? err.message : String(err),
    });
    return;
  }

  const errors: string[] = [];
  try {
    const files = await listAppFiles();
    const remote = indexRemote(files);
    // 목록을 받은 토큰(401이면 그사이 새로 받은 것)이 어느 프로젝트 것인지 — 다른 숨김 폴더면 동기화 기록부터 비운다
    const project = await checkProject(await getAccessToken(false));
    if (project === "changed" || (project === "unknown" && (await syncedElsewhere(files)))) await resetSyncRecords();
    const d = await db();

    // 1) 이 기기에서 지운 문서 → 드라이브에서도 삭제
    for (const t of await d.getAll("tombstones")) {
      const ids = new Set(t.fileIds);
      const r = remote.docs.get(t.docId);
      if (r) ids.add(r.id);
      for (const [key, f] of remote.assets) if (key.startsWith(`${t.docId}/`)) ids.add(f.id);
      for (const id of ids) await deleteFile(id);
      remote.docs.delete(t.docId);
      await d.delete("tombstones", t.docId);
    }
    for (const id of remote.docs.keys()) remote.backed.add(id);

    // 2) 폴더 정리 (문서보다 먼저: 충돌 사본을 원래 문서의 지금 폴더에 두려고)
    let libraryFiles: DriveFile[] | null = null;
    try {
      libraryFiles = await syncLibrary(remote.library);
    } catch (err) {
      console.error("폴더 정리 동기화 실패", err);
      errors.push(`폴더 정리: ${err instanceof Error ? err.message : err}`);
    }
    const libraryBefore = libraryKey(await loadLibrary());

    // 3) 이 기기의 문서
    const syncRecs = new Map((await d.getAll("sync")).map((s) => [s.docId, s]));
    for (const doc of await listDocs()) {
      try {
        await syncDoc(doc, syncRecs.get(doc.id), remote);
      } catch (err) {
        console.error("동기화 실패", doc.title, err);
        errors.push(`${doc.title}: ${err instanceof Error ? err.message : err}`);
      }
      remote.docs.delete(doc.id);
    }

    // 4) 다른 기기에만 있는 문서 → 받아 오기
    for (const r of remote.docs.values()) {
      try {
        await download(r, remote, false);
      } catch (err) {
        console.error("받기 실패", r.name, err);
        errors.push(`${r.name}: ${err instanceof Error ? err.message : err}`);
      }
    }

    setState({ remoteDocs: remote.backed.size });

    // 5) 충돌 사본을 폴더에 두는 등 문서를 맞추며 정리가 바뀌었으면 바로 올린다
    if (libraryFiles && libraryKey(await loadLibrary()) !== libraryBefore) {
      try {
        await syncLibrary(libraryFiles);
      } catch (err) {
        console.error("폴더 정리 동기화 실패", err);
        errors.push(`폴더 정리: ${err instanceof Error ? err.message : err}`);
      }
    }
  } catch (err) {
    console.error(err);
    if (err instanceof AuthRequiredError) {
      // 드라이브가 토큰을 거절했고(401) 새 토큰도 동의 없이는 못 받음 (클라이언트를 옮긴 뒤 등) → "다시 연결" 단추 (v0.34.2)
      setState({ phase: "needs-auth", message: "구글 계정을 다시 연결해 주세요" });
      return;
    }
    errors.push(err instanceof Error ? err.message : String(err));
  }

  const lastSyncAt = Date.now();
  if (errors.length) {
    setState({ phase: "error", message: errors[0], lastSyncAt: state.lastSyncAt });
  } else {
    // 동기화하는 사이에 연결을 끊었으면 연결 정보를 되살리지 않는다
    if (connected) await saveDriveMeta({ connected: true, email: state.email, lastSyncAt });
    setState({ phase: "idle", message: undefined, lastSyncAt });
  }
}

/**
 * 연결된 Google Cloud 프로젝트 확인 (v0.34.2, SPEC 5장 "연결된 프로젝트 기억").
 * 숨김 폴더는 프로젝트마다 따로라, 프로젝트가 바뀌면 예전 폴더에서 맞춘 기록이 "드라이브에서 지워짐"으로 보여
 * 이 기기 문서를 지우게 된다. "same" 기억한 프로젝트 그대로 · "changed" 바뀜 ·
 * "unknown" 프로젝트를 알아내지 못했거나 처음 기억함(0.34.1 이하에서 올라옴 — 기록이 어느 폴더 것인지 모름)
 */
async function checkProject(token: string): Promise<"same" | "changed" | "unknown"> {
  const client = await tokenClient(token);
  if (!client) return "unknown";
  setState({ project: client.project });
  const meta = await getMeta<DriveMeta>("drive");
  if (meta?.project === client.project) return "same";
  await saveDriveMeta({ project: client.project });
  if (!meta?.project) return "unknown";
  console.warn(`드라이브 연결 프로젝트가 바뀜: ${meta.project} → ${client.project}`);
  return "changed";
}

/**
 * 프로젝트로 확인하지 못했을 때의 안전망: 이 기기가 맞춘 문서 파일이 드라이브 목록에 하나도 없으면 다른 숨김 폴더로 본다.
 * (같은 폴더라면 적어도 하나는 남아 있다. 다른 기기에서 문서를 모두 지웠을 때도 이렇게 보이지만, 그때는 이 기기 문서가 다시 올라갈 뿐 잃는 것은 없다)
 */
async function syncedElsewhere(files: DriveFile[]): Promise<boolean> {
  const synced = (await (await db()).getAll("sync")).filter((r) => r.docFileId);
  if (!synced.length) return false;
  const ids = new Set(files.map((f) => f.id));
  return !synced.some((r) => ids.has(r.docFileId!));
}

/** 다른 숨김 폴더: 맞춘 기록을 비우고 처음 연결처럼 맞춘다 (이 기기 문서는 그 폴더로 올라가고 그 폴더 문서는 받아 온다) */
async function resetSyncRecords() {
  console.warn("드라이브 숨김 폴더가 바뀜: 동기화 기록을 비우고 처음 연결처럼 맞춥니다");
  await (await db()).clear("sync");
  await setMeta("librarySync", null);
}

function indexRemote(files: DriveFile[]): Remote {
  const docs = new Map<string, DriveFile>();
  const assets = new Map<string, DriveFile>();
  const library: DriveFile[] = [];
  for (const f of files) {
    const p = f.appProperties ?? {};
    if (p.kind === "doc" && p.docId) {
      const prev = docs.get(p.docId);
      if (!prev || Number(p.updatedAt) > Number(prev.appProperties?.updatedAt)) docs.set(p.docId, f);
    } else if (p.kind === "asset" && p.docId && p.assetId) {
      assets.set(assetKey(p.docId, p.assetId), f);
    } else if (p.kind === "library") {
      library.push(f);
    }
  }
  return { docs, assets, library, backed: new Set() };
}

async function syncDoc(doc: DocRecord, st: SyncRecord | undefined, remote: Remote) {
  const r = remote.docs.get(doc.id);
  const localDirty = !st || st.syncedLocalUpdatedAt == null || doc.updatedAt > st.syncedLocalUpdatedAt;
  if (!r) {
    if (st?.docFileId && !localDirty) {
      // 다른 기기에서 지운 문서
      await deleteDoc(doc.id, "remote");
      return;
    }
    await upload(doc, st, remote);
    return;
  }
  const remoteUpdated = Number(r.appProperties?.updatedAt ?? 0);
  const remoteChanged = !st || remoteUpdated !== st.remoteUpdatedAt;
  if (localDirty && remoteChanged) {
    if (remoteUpdated === doc.updatedAt) {
      // 같은 내용 (예: 연결을 끊었다 다시 연결)
      await putSync({ docId: doc.id, docFileId: r.id, remoteUpdatedAt: remoteUpdated, syncedLocalUpdatedAt: doc.updatedAt, assetFiles: assetFilesOf(doc.id, doc.manifest, remote) });
      return;
    }
    // 두 기기에서 모두 고침 → 다른 기기 쪽을 사본으로 남기고 이 기기 내용을 올린다
    setState({ message: `${doc.title}: 다른 기기의 변경을 사본으로 받는 중…` });
    const copyId = await download(r, remote, true);
    await upload(doc, { ...(st ?? { docId: doc.id, assetFiles: {} }), docFileId: r.id }, remote);
    // 사본도 바로 올려 다른 기기에서도 두 판을 모두 볼 수 있게 한다
    const copy = copyId && (await getDoc(copyId));
    if (copy) {
      // 사본은 원래 문서와 같은 폴더에
      await placeDoc(copy.id, await docFolder(doc.id));
      await upload(copy, undefined, remote);
    }
    return;
  }
  if (localDirty) await upload(doc, { ...(st ?? { docId: doc.id, assetFiles: {} }), docFileId: r.id }, remote);
  else if (remoteChanged) await download(r, remote, false);
}

function assetFilesOf(docId: string, manifest: Manifest, remote: Remote): Record<string, string> {
  const out: Record<string, string> = {};
  for (const assetId of Object.keys(manifest.assets)) {
    const f = remote.assets.get(assetKey(docId, assetId));
    if (f) out[assetId] = f.id;
  }
  return out;
}

async function putSync(rec: SyncRecord) {
  await (await db()).put("sync", rec);
}

async function upload(docBefore: DocRecord, st: SyncRecord | undefined, remote: Remote) {
  // 올리는 도중 고치면 updatedAt이 커져 다음 동기화 때 다시 올라간다
  const doc = (await getDoc(docBefore.id)) ?? docBefore;
  const updatedAt = doc.updatedAt;
  const assetFiles = { ...(st?.assetFiles ?? {}), ...assetFilesOf(doc.id, doc.manifest, remote) };

  for (const [assetId, meta] of Object.entries(doc.manifest.assets)) {
    if (assetFiles[assetId]) continue;
    const blob = await getAsset(doc.id, assetId);
    if (!blob) continue;
    setState({ message: `${doc.title}: ${meta.name} 올리는 중…` });
    assetFiles[assetId] = await createFile(
      {
        name: `asset-${doc.id}-${assetId}`,
        mimeType: blob.type || "application/octet-stream",
        appProperties: { kind: "asset", docId: doc.id, assetId },
      },
      blob,
    );
  }

  setState({ message: `${doc.title} 올리는 중…` });
  const payload: DocPayload = {
    format: "lessondeck-sync",
    version: 1,
    docId: doc.id,
    createdAt: doc.createdAt,
    updatedAt,
    manifest: doc.manifest,
    ink: await loadInk(doc.id),
    ...(doc.tools ? { tools: doc.tools } : {}),
  };
  const data = await gzipJson(payload);
  const meta = { appProperties: { kind: "doc", docId: doc.id, updatedAt: String(updatedAt) } };
  const docFileId = st?.docFileId
    ? await updateFile(st.docFileId, meta, data)
    : await createFile({ ...meta, name: `doc-${doc.id}.json.gz`, mimeType: "application/gzip" }, data);
  await putSync({ docId: doc.id, docFileId, remoteUpdatedAt: updatedAt, syncedLocalUpdatedAt: updatedAt, assetFiles });
  remote.backed.add(doc.id);
}

/** 받아서 쓴 문서 id (이 기기에서 그사이 고쳐 건너뛰었으면 undefined) */
async function download(r: DriveFile, remote: Remote, asCopy: boolean): Promise<string | undefined> {
  const payload = await gunzipJson<DocPayload>(await downloadFile(r.id));
  if (payload.format !== "lessondeck-sync") throw new Error("알 수 없는 파일 형식");
  const sourceId = payload.docId;
  const targetId = asCopy ? newId("doc") : sourceId;
  setState({ message: `${payload.manifest.title} 받는 중…` });

  const assets: Record<string, Blob> = {};
  const assetFiles: Record<string, string> = {};
  for (const [assetId, meta] of Object.entries(payload.manifest.assets)) {
    const f = remote.assets.get(assetKey(sourceId, assetId));
    if (f) assetFiles[assetId] = f.id;
    const have = await hasAsset(targetId, assetId);
    if (have) continue;
    if (!f && !asCopy) continue;
    // 사본은 원래 문서의 원본을 기기 안에서 그대로 복사한다
    const local = asCopy ? await getAsset(sourceId, assetId) : undefined;
    if (local) assets[assetId] = local;
    else if (f) {
      setState({ message: `${payload.manifest.title}: ${meta.name} 받는 중…` });
      assets[assetId] = await downloadFile(f.id, f.mimeType);
    }
  }

  if (!asCopy) {
    // 받는 사이에 이 기기에서 고쳤으면 덮어쓰지 않는다 (다음 동기화 때 충돌로 처리)
    const st = await (await db()).get("sync", targetId);
    const local = await getDoc(targetId);
    if (local && st && local.updatedAt > (st.syncedLocalUpdatedAt ?? 0)) return undefined;
  }

  const manifest = asCopy ? { ...payload.manifest, title: `${payload.manifest.title} (다른 기기)` } : payload.manifest;
  await writeDoc(
    {
      id: targetId,
      manifest,
      assets,
      ink: payload.ink,
      createdAt: payload.createdAt,
      updatedAt: asCopy ? Date.now() : payload.updatedAt,
      tools: readTools(payload.tools),
    },
    "remote",
  );
  if (!asCopy) {
    const remoteUpdated = Number(r.appProperties?.updatedAt ?? payload.updatedAt);
    await putSync({ docId: targetId, docFileId: r.id, remoteUpdatedAt: remoteUpdated, syncedLocalUpdatedAt: payload.updatedAt, assetFiles });
  }
  return targetId;
}

/**
 * 폴더 정리: 다른 기기가 바꿨으면 받아 합치고, 합친 것이 드라이브 것과 다르면 올린다.
 * 폴더·배치마다 더 최근 것을 고르는 합치기라 충돌 사본이 생기지 않는다.
 * 맞춘 뒤 드라이브에 남은 정리 파일 (같은 동기화 안에서 다시 부를 때 쓴다)
 */
async function syncLibrary(files: DriveFile[]): Promise<DriveFile[]> {
  const st = (await getMeta<LibrarySyncMeta | null>("librarySync")) ?? {};
  const updatedOf = (f: DriveFile) => Number(f.appProperties?.updatedAt ?? 0);
  // 하나만 남긴다. 두 기기가 동시에 정리해도 같은 파일을 남기도록 id 순으로 고른다
  const sorted = [...files].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const [main, ...extras] = sorted;

  let remoteKey = main && main.id === st.fileId && updatedOf(main) === st.remoteUpdatedAt ? st.remoteKey : undefined;
  if (main && (remoteKey === undefined || extras.length)) {
    setState({ message: "폴더 정리 받는 중…" });
    for (const f of sorted) {
      const remoteLib = parseLibrary(await gunzipJson<unknown>(await downloadFile(f.id)));
      await mergeRemoteLibrary(remoteLib);
      if (f === main) remoteKey = libraryKey(remoteLib);
    }
  }

  const local = await loadLibrary();
  const localKey = libraryKey(local);
  let fileId = main?.id;
  let remoteUpdatedAt = main ? updatedOf(main) : undefined;
  if (localKey !== remoteKey && (main || hasOrganization(local))) {
    setState({ message: "폴더 정리 올리는 중…" });
    const updatedAt = Date.now();
    const data = await gzipJson(local);
    const meta = { appProperties: { kind: "library", updatedAt: String(updatedAt) } };
    fileId = main ? await updateFile(main.id, meta, data) : await createFile({ ...meta, name: "library.json.gz", mimeType: "application/gzip" }, data);
    remoteUpdatedAt = updatedAt;
    remoteKey = localKey;
  }
  for (const f of extras) await deleteFile(f.id);
  await setMeta("librarySync", { fileId, remoteUpdatedAt, remoteKey } satisfies LibrarySyncMeta);
  return fileId
    ? [{ id: fileId, name: "library.json.gz", mimeType: "application/gzip", appProperties: { kind: "library", updatedAt: String(remoteUpdatedAt) } }]
    : [];
}

// ── 압축 ─────────────────────────────────────────────────

async function gzipJson(value: unknown): Promise<Blob> {
  const stream = new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Blob([await new Response(stream).arrayBuffer()], { type: "application/gzip" });
}

async function gunzipJson<T>(blob: Blob): Promise<T> {
  const stream = blob.stream().pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text()) as T;
}

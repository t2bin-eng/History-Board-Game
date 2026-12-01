import { useSyncExternalStore } from "react";
import { deleteMeta, getMeta, setMeta } from "../store/db";

// 필기와 함께 녹음 (v0.63, SPEC 5장 "녹음"·6장 "녹음"): 마이크 소리를 MediaRecorder로 받는다.
// 일시정지로 나뉜 구간(parts: [시작 시각, 길이])을 적고, 10초마다 지금까지의 소리를 기기에 적어 둬(recpending:<docId>)
// 앱이 갑자기 꺼져도 다음에 그 문서를 열 때 되살린다.

export type RecPhase = "idle" | "starting" | "recording" | "paused";

export interface RecState {
  phase: RecPhase;
  docId: string | null;
  /** 녹음한 길이 (ms, 일시정지 빼고) */
  elapsed: number;
}

export interface RecResult {
  blob: Blob;
  mime: string;
  parts: [number, number][];
}

interface Pending {
  mime: string;
  parts: [number, number][];
  data: Blob;
}

const PENDING = (docId: string) => `recpending:${docId}`;
/** 이만큼(ms)마다 지금까지의 소리를 기기에 적어 둔다 */
const PERSIST_MS = 10_000;

let state: RecState = { phase: "idle", docId: null, elapsed: 0 };
const listeners = new Set<() => void>();
const set = (patch: Partial<RecState>) => {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
};

let recorder: MediaRecorder | null = null;
let stream: MediaStream | null = null;
let chunks: Blob[] = [];
let parts: [number, number][] = [];
let mime = "";
let ticker = 0;
let lastPersist = 0;

export function useRecorder(): RecState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );
}

export const recorderState = () => state;

/** 지금 이 문서를 녹음하고 있는지 (일시정지 아님) — 쓰는 획에 시각을 붙인다 */
export const recordingNow = () => state.phase === "recording";

/** 열린 구간의 길이까지 셈한 구간들 */
function currentParts(now = Date.now()): [number, number][] {
  return parts.map(([s, len], i) => (i === parts.length - 1 && state.phase === "recording" ? [s, now - s] : [s, len]));
}

const total = (ps: [number, number][]) => ps.reduce((sum, [, len]) => sum + len, 0);

/** 기기가 녹음할 수 있는지 (브라우저·웹뷰) */
export function canRecord(): boolean {
  return typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
}

function pickMime(): string {
  for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported?.(m)) return m;
  }
  return "";
}

function persist(force = false) {
  const docId = state.docId;
  if (!docId || !chunks.length) return;
  const now = Date.now();
  if (!force && now - lastPersist < PERSIST_MS) return;
  lastPersist = now;
  const pending: Pending = { mime, parts: currentParts(now), data: new Blob(chunks, { type: mime }) };
  void setMeta(PENDING(docId), pending).catch((err) => console.error("녹음을 기기에 적어 두지 못했습니다", err));
}

/** 녹음 시작. 마이크를 쓸 수 없으면 알기 쉬운 말로 오류 */
export async function startRecording(docId: string): Promise<void> {
  if (state.phase !== "idle") return;
  if (!canRecord()) throw new Error("이 기기(브라우저)에서는 녹음할 수 없습니다");
  set({ phase: "starting", docId, elapsed: 0 });
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (err) {
    set({ phase: "idle", docId: null });
    const name = err instanceof DOMException ? err.name : "";
    if (name === "NotAllowedError" || name === "SecurityError") throw new Error("마이크를 쓸 수 없습니다. 설정에서 레슨덱의 마이크 권한을 허용해 주세요");
    if (name === "NotFoundError") throw new Error("마이크를 찾지 못했습니다");
    throw new Error("마이크를 열지 못했습니다");
  }
  mime = pickMime();
  recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 48_000 } : undefined);
  mime = recorder.mimeType || mime || "audio/webm";
  chunks = [];
  lastPersist = Date.now();
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
    persist();
  };
  recorder.start(1000);
  parts = [[Date.now(), 0]];
  set({ phase: "recording" });
  clearInterval(ticker);
  ticker = window.setInterval(() => set({ elapsed: total(currentParts()) }), 250);
}

export function pauseRecording() {
  if (state.phase !== "recording" || !recorder) return;
  recorder.pause();
  const now = Date.now();
  const last = parts[parts.length - 1];
  last[1] = now - last[0];
  set({ phase: "paused", elapsed: total(parts) });
  persist(true);
}

export function resumeRecording() {
  if (state.phase !== "paused" || !recorder) return;
  recorder.resume();
  parts.push([Date.now(), 0]);
  set({ phase: "recording" });
}

/** 녹음 마치기: 소리 파일과 구간. 녹음 중이 아니면 null. 기기에 적어 둔 것은 문서에 넣은 뒤 clearPending으로 지운다 */
export async function stopRecording(): Promise<RecResult | null> {
  const rec = recorder;
  if (!rec || (state.phase !== "recording" && state.phase !== "paused")) return null;
  const now = Date.now();
  const final = currentParts(now);
  clearInterval(ticker);
  const done = new Promise<void>((resolve) => {
    rec.onstop = () => resolve();
  });
  rec.stop();
  await done;
  for (const t of stream?.getTracks() ?? []) t.stop();
  const blob = new Blob(chunks, { type: mime });
  recorder = null;
  stream = null;
  chunks = [];
  parts = [];
  set({ phase: "idle", elapsed: 0 });
  // docId는 문서에 넣을 때까지 남겨 둔다
  return { blob, mime, parts: final };
}

/** 앱이 꺼져 남은 녹음 (그 문서를 다시 열 때 되살림) */
export async function pendingRecording(docId: string): Promise<RecResult | null> {
  const p = await getMeta<Pending>(PENDING(docId)).catch(() => undefined);
  if (!p || !p.data?.size || !p.parts?.length) return null;
  return { blob: p.data, mime: p.mime, parts: p.parts };
}

export async function clearPending(docId: string) {
  await deleteMeta(PENDING(docId)).catch(() => undefined);
  if (state.docId === docId && state.phase === "idle") set({ docId: null });
}

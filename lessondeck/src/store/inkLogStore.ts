import type { InkEvent } from "../ink/inkLog";
import { db } from "./db";

// 필기 과정 기록 저장 (v1.3, SPEC 5장 "필기 과정 기록"): 이 기기의 meta에만, 페이지마다 토막으로 나눠 둔다.
// 획을 쓸 때마다 저장하지 않고 잠깐 모았다가 마지막 토막만 다시 쓴다.

export const INK_LOG_KEY = "lessondeck.inkLog";
const DELAY = 1500;
const MAX_EVENTS = 200;
const MAX_BYTES = 256 * 1024;
const MAX_CHUNKS = 24;

interface Chunk {
  v: 1;
  e: InkEvent[];
}

interface PageLog {
  /** 쓰기를 차례로 */
  queue: Promise<void>;
  /** 아직 쓰지 않은 일 */
  waiting: InkEvent[];
  timer?: ReturnType<typeof setTimeout>;
  /** 마지막 토막 (null = 아직 읽지 않음) */
  last: { no: number; chunk: Chunk; bytes: number } | null;
}

const logs = new Map<string, PageLog>();
const prefix = (docId: string, pageId: string) => `inklog:${docId}:${pageId}:`;
const range = (p: string) => IDBKeyRange.bound(p, `${p}\uffff`);
const keyOf = (docId: string, pageId: string, no: number) => prefix(docId, pageId) + String(no).padStart(6, "0");

/** 어림한 크기: 점 하나 24바이트 */
const sizeOf = (e: InkEvent) => 60 + 24 * (e.a?.length ?? 0) + (e.d ?? []).reduce((n, [, s]) => n + 200 + 24 * s.points.length + 8 * (s.rings ?? []).reduce((m, r) => m + r.length, 0), 0);

export function inkLogOn(): boolean {
  try {
    return localStorage.getItem(INK_LOG_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setInkLogOn(on: boolean) {
  try {
    localStorage.setItem(INK_LOG_KEY, on ? "1" : "0");
  } catch {
    // 기억하지 못하면 켜진 채로
  }
}

function logOf(docId: string, pageId: string): PageLog {
  const key = prefix(docId, pageId);
  const have = logs.get(key);
  if (have) return have;
  const made: PageLog = { queue: Promise.resolve(), waiting: [], last: null };
  logs.set(key, made);
  return made;
}

export function recordInk(docId: string, pageId: string, event: InkEvent) {
  const log = logOf(docId, pageId);
  log.waiting.push(event);
  clearTimeout(log.timer);
  log.timer = setTimeout(() => void write(docId, pageId), DELAY);
}

function write(docId: string, pageId: string): Promise<void> {
  const log = logOf(docId, pageId);
  clearTimeout(log.timer);
  log.queue = log.queue
    .then(async () => {
      const add = log.waiting;
      if (!add.length) return;
      log.waiting = [];
      const tx = (await db()).transaction("meta", "readwrite");
      const store = tx.store;
      if (!log.last) {
        const keys = await store.getAllKeys(range(prefix(docId, pageId)));
        const key = keys[keys.length - 1];
        const chunk = key ? ((await store.get(key)) as Chunk | undefined) : undefined;
        log.last = chunk?.e
          ? { no: Number(key.slice(-6)), chunk: { v: 1, e: chunk.e }, bytes: chunk.e.reduce((n, e) => n + sizeOf(e), 0) }
          : { no: key ? Number(key.slice(-6)) + 1 : 0, chunk: { v: 1, e: [] }, bytes: 0 };
      }
      let last = log.last;
      let dirty = false;
      for (const e of add) {
        const size = sizeOf(e);
        if (last.chunk.e.length && (last.chunk.e.length >= MAX_EVENTS || last.bytes + size > MAX_BYTES)) {
          if (dirty) await store.put(last.chunk, keyOf(docId, pageId, last.no));
          last = { no: last.no + 1, chunk: { v: 1, e: [] }, bytes: 0 };
        }
        last.chunk.e.push(e);
        last.bytes += size;
        dirty = true;
      }
      log.last = last;
      await store.put(last.chunk, keyOf(docId, pageId, last.no));
      // 너무 많으면 가장 오래된 토막부터
      const keys = await store.getAllKeys(range(prefix(docId, pageId)));
      for (const key of keys.slice(0, Math.max(0, keys.length - MAX_CHUNKS))) await store.delete(key);
      await tx.done;
    })
    .catch((err) => {
      // 기록은 덤이다: 못 적어도 필기에는 아무 일이 없다
      log.last = null;
      console.error("필기 과정을 적지 못했습니다", err);
    });
  return log.queue;
}

/** 모아 둔 것을 바로 쓴다 (화면을 나갈 때·타임머신을 열 때) */
export async function flushInkLog(docId: string): Promise<void> {
  const p = `inklog:${docId}:`;
  await Promise.all([...logs].filter(([key, log]) => key.startsWith(p) && log.waiting.length).map(([key]) => write(docId, key.slice(p.length, -1))));
}

/** 이 페이지의 기록 (오래된 것부터) */
export async function readInkLog(docId: string, pageId: string): Promise<InkEvent[]> {
  await write(docId, pageId);
  const chunks = (await (await db()).getAll("meta", range(prefix(docId, pageId)))) as Chunk[];
  return chunks.flatMap((c) => (Array.isArray(c?.e) ? c.e : []));
}

export async function clearInkLog(docId: string, pageId: string): Promise<void> {
  const log = logOf(docId, pageId);
  clearTimeout(log.timer);
  log.waiting = [];
  await log.queue;
  log.last = null;
  await (await db()).delete("meta", range(prefix(docId, pageId)));
}

/** 없어진 페이지의 기록을 지운다 (문서를 열 때) */
export async function pruneInkLog(docId: string, pageIds: readonly string[]): Promise<void> {
  const p = `inklog:${docId}:`;
  const keep = new Set(pageIds);
  const d = await db();
  const gone = (await d.getAllKeys("meta", range(p))).filter((key) => !keep.has(key.slice(p.length, -7)));
  if (!gone.length) return;
  const tx = d.transaction("meta", "readwrite");
  for (const key of gone) await tx.store.delete(key);
  await tx.done;
}

/** 문서를 지울 때: 모아 둔 것도 버린다 */
export function dropInkLog(docId: string) {
  for (const [key, log] of logs)
    if (key.startsWith(`inklog:${docId}:`)) {
      clearTimeout(log.timer);
      logs.delete(key);
    }
}

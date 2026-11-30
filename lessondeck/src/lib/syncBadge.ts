import type { SyncRecord } from "../store/db";
import type { SyncPhase } from "../sync/syncEngine";

// 동기화 상태 표시 (v0.60, SPEC 5장 "동기화 상태 표시"): 문서마다 sync 기록 · updatedAt · 동기화 단계로

/** ok 백업됨 · pending 올릴 것 있음 · uploading 올리는 중 · never 백업 안 됨 · failed 올리지 못함 */
export type SyncBadge = "ok" | "pending" | "uploading" | "never" | "failed";

export const SYNC_BADGE_LABEL: Record<SyncBadge, string> = {
  ok: "드라이브에 백업됨",
  pending: "드라이브에 올릴 것 있음",
  uploading: "드라이브에 올리는 중",
  never: "아직 드라이브에 백업 안 됨",
  failed: "드라이브에 올리지 못함",
};

/** 드라이브를 연결하지 않았으면 null */
export function syncBadge(updatedAt: number, rec: Pick<SyncRecord, "docFileId" | "syncedLocalUpdatedAt"> | undefined, phase: SyncPhase): SyncBadge | null {
  if (phase === "off" || phase === "unavailable") return null;
  const state: SyncBadge = !rec?.docFileId ? "never" : updatedAt > (rec.syncedLocalUpdatedAt ?? 0) ? "pending" : "ok";
  if (state === "ok") return "ok";
  if (phase === "syncing") return "uploading";
  if (phase === "error" || phase === "offline" || phase === "needs-auth") return "failed";
  return state;
}

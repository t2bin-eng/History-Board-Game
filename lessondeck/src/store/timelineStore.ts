import type { TimelinePrefs } from "../doc/timelinePrefs";
import { storedTimeDoc, type TimeDoc } from "../lib/timelineText";
import { getDoc, listDocs, saveManifest } from "./docStore";
import { isTrashed } from "./folders";
import { loadLibrary } from "./library";

// 살아 있는 연표 (v1.13): 이 기기의 문서들과, 열려 있지 않은 문서에 손댄 것 적기

/** 휴지통에 있는 것은 뺀 모든 문서 (최근에 고친 순) */
export async function timeDocs(): Promise<TimeDoc[]> {
  const [docs, lib] = await Promise.all([listDocs(), loadLibrary()]);
  return docs.filter((d) => !isTrashed(lib, d.id)).map(storedTimeDoc);
}

export async function saveTimeline(docId: string, f: (p: TimelinePrefs) => TimelinePrefs | undefined): Promise<void> {
  const rec = await getDoc(docId);
  if (!rec) return;
  const { timeline: was, ...rest } = rec.manifest;
  const next = f(was ?? {});
  await saveManifest(docId, next ? { ...rest, timeline: next } : rest);
}

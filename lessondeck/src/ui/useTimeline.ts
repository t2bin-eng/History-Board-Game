import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildTimeline, tidyPrefs, type Timeline, type TimelinePrefs } from "../doc/timeline";
import type { DocState } from "../doc/types";
import { liveTimeDoc, readTimePdfs, timeSource, type TimeDoc } from "../lib/timelineText";
import { saveTimeline, timeDocs } from "../store/timelineStore";

export type PatchTimeline = (f: (p: TimelinePrefs) => TimelinePrefs | undefined) => void;

/** 연표 (v1.13): 문서들에서 찾은 사건. PDF는 읽는 대로 늘어난다 */
export function useTimeline(live: DocState | undefined, all: boolean, onPatch?: PatchTimeline): { timeline: Timeline | null; left: number; edit: (docIds: readonly string[], f: (p: TimelinePrefs) => TimelinePrefs) => void } {
  const [saved, setSaved] = useState<TimeDoc[] | null>(null);
  const load = useCallback(() => {
    timeDocs().then(setSaved, (err) => {
      console.error(err);
      setSaved([]);
    });
  }, []);
  const needAll = !live || all;
  useEffect(() => {
    if (needAll) load();
  }, [needAll, load]);

  const docs = useMemo((): TimeDoc[] | null => {
    if (!live) return saved;
    const here = liveTimeDoc(live);
    if (!all) return [here];
    return saved && [here, ...saved.filter((s) => s.id !== live.id)];
  }, [live, all, saved]);

  // 읽을 PDF는 문서·원본이 달라질 때만 다시 본다
  const [read, setRead] = useState({ version: 0, left: 0 });
  const docsRef = useRef(docs);
  docsRef.current = docs;
  const what = docs?.map((d) => `${d.id}:${d.pages.map((p) => (p.kind === "pdf" ? `${p.asset}.${p.pageIndex}` : "")).join()}`).join("|");
  useEffect(() => {
    if (!docsRef.current) return;
    let on = true;
    readTimePdfs(
      docsRef.current,
      (left) => {
        if (on) setRead((r) => ({ version: r.version + 1, left }));
      },
      () => !on,
    ).catch((err) => {
      console.error(err);
      if (on) setRead((r) => ({ version: r.version + 1, left: 0 }));
    });
    return () => {
      on = false;
    };
  }, [what]);

  const timeline = useMemo(() => docs && buildTimeline(docs.map(timeSource)), [docs, read.version]);
  const patchRef = useRef(onPatch);
  patchRef.current = onPatch;
  const liveId = live?.id;
  const edit = useCallback(
    (docIds: readonly string[], f: (p: TimelinePrefs) => TimelinePrefs) => {
      const tidy = (p: TimelinePrefs) => tidyPrefs(f(p));
      const rest = [...new Set(docIds)].filter((id) => {
        if (id !== liveId) return true;
        patchRef.current?.(tidy);
        return false;
      });
      if (rest.length) void Promise.all(rest.map((id) => saveTimeline(id, tidy))).then(load, (err) => console.error(err));
    },
    [liveId, load],
  );
  return { timeline, left: read.left, edit };
}

import { useCallback, useEffect, useRef, useState } from "react";
import { loadDict, readyDict } from "../lib/dict";
import { showToast } from "../lib/platform";
import { dropPick, joinWords, swapPick, termOf, type PickState } from "../lib/wordPick";
import { keepWords } from "../store/library";

const EMPTY: PickState = { picks: [], join: null };

/** 본문에서 낱말 고르기 (v1.14). 고른 것은 담기 전까지 여기(메모리)에만 있다 */
export function useWordPick({ docId, openBook, onStart }: { docId: string; openBook: () => void; onStart: () => void }) {
  const [state, setState] = useState<PickState | null>(null);
  const ref = useRef(state);
  ref.current = state;
  const begin = useRef(onStart);
  begin.current = onStart;

  const start = useCallback((from: PickState = EMPTY) => {
    begin.current();
    setState(from);
  }, []);
  const edit = useCallback((f: (s: PickState) => PickState) => setState((s) => s && f(s)), []);
  const cancel = useCallback(() => {
    const was = ref.current;
    setState(null);
    if (was?.picks.length) showToast(`고른 낱말 ${was.picks.length}개를 담지 않았습니다`, { label: "다시 고르기", run: () => start(was) });
  }, [start]);
  const keep = useCallback(async () => {
    const picks = ref.current?.picks ?? [];
    if (!picks.length) return;
    setState(null);
    const r = await keepWords(picks.map((p) => ({ w: p.w, m: p.m, from: { doc: docId, page: p.pageId } })));
    showToast(r.added.length ? `단어장에 ${r.added.length}개를 담았습니다${r.again.length ? ` (${r.again.length}개는 이미 있음)` : ""}` : "모두 이미 단어장에 있는 낱말입니다", { label: "단어장", run: openBook });
  }, [docId, openBook]);
  /** 길게 누른 낱말 하나를 바로 */
  const keepOne = useCallback(
    async (text: string, pageId: string | undefined) => {
      const t = termOf(await loadDict().catch(() => null), text);
      const r = await keepWords([{ w: t.w, m: t.m, from: pageId ? { doc: docId, page: pageId } : undefined }]);
      const more = { label: "더 고르기", run: () => start() };
      showToast(r.added.length ? `단어장에 담았습니다: ${t.w}` : `이미 단어장에 있습니다: ${t.w}`, more);
    },
    [docId, start],
  );
  // 문서를 나가면 그만둔다
  useEffect(() => () => setState(null), []);

  return { on: !!state, state: state ?? EMPTY, start, edit, cancel, keep, keepOne, drop: (key: string) => edit((s) => dropPick(s, key)), swap: (key: string) => edit((s) => swapPick(s, readyDict(), key)), join: () => edit(joinWords) };
}

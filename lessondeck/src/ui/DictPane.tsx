import { Search } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef } from "react";
import { byKorean, cleanLookup, isKorean, lookup, suggest, type DictEntry } from "../lib/dict";
import type { Word } from "../doc/words";
import { briefOf, DictEntryCard, DictSources, SpeakButton } from "./DictEntryCard";
import { useDict } from "./useDict";

// 검색창의 "영어사전" (v1.12, SPEC 6장): 쓰는 대로 바로 찾는다. 인터넷을 쓰지 않는다

interface Props {
  /** 칸에 쓴 말 */
  text: string;
  /** 다른 낱말로 (칸의 말도 바꾼다) */
  onWord: (w: string) => void;
  /** 사전에 없을 때 인터넷에서 */
  onWeb: () => void;
  from?: Word["from"];
  onBook?: () => void;
}

export function DictPane({ text, onWord, onWeb, from, onBook }: Props) {
  const dict = useDict();
  const q = useDeferredValue(text.replace(/\s+/g, " ").trim());
  const result = useMemo(() => {
    if (!dict || dict === "failed" || !q) return null;
    if (isKorean(q)) return { found: null, list: byKorean(dict, q), korean: true };
    const found = lookup(dict, q);
    const list = suggest(dict, q, 14).filter((e) => e.w !== found?.entry.w);
    return { found, list: list.slice(0, found ? 8 : 14), korean: false };
  }, [dict, q]);
  const top = useRef<HTMLDivElement>(null);
  const shown = result?.found?.entry.w ?? q;
  // 새 크로미움의 scrollTo는 Promise를 돌려준다: 효과의 정리 함수로 새지 않게 묶는다
  useEffect(() => {
    top.current?.scrollTo({ top: 0 });
  }, [shown]);

  return (
    <div className="dict-pane" ref={top} data-scroll>
      {dict === "failed" ? (
        <p className="dp-note">사전을 열지 못했습니다. 웹 버전은 처음 한 번 인터넷이 있어야 합니다.</p>
      ) : !dict ? (
        <p className="dp-note">
          <span className="spinner" role="status" aria-label="사전을 여는 중" />
        </p>
      ) : !result ? (
        <div className="dp-note">
          <p>
            영어 낱말이나 우리말 뜻을 쓰면 바로 찾습니다.
            <br />
            인터넷이 없어도 됩니다.
          </p>
          <p>쪽의 영어 낱말을 길게 눌러도 찾을 수 있습니다.</p>
        </div>
      ) : (
        <>
          {result.found && <DictEntryCard found={result.found} onWord={onWord} from={from} onBook={onBook} />}
          {result.list.length > 0 && (
            <section className="dp-list" aria-label={result.found ? "이어지는 낱말" : "찾은 낱말"}>
              {result.found && <h4>‘{cleanLookup(q)}’로 시작하는 말</h4>}
              <ul>
                {result.list.map((e) => (
                  <Row key={e.w} e={e} onWord={onWord} />
                ))}
              </ul>
            </section>
          )}
          {!result.found && !result.list.length && (
            <div className="dp-note">
              <p>
                사전에 없는 말입니다: <b>{q}</b>
              </p>
              <button type="button" className="btn" onClick={onWeb}>
                <Search size={16} /> 구글에서 찾기
              </button>
            </div>
          )}
        </>
      )}
      <DictSources onBook={onBook} />
    </div>
  );
}

function Row({ e, onWord }: { e: DictEntry; onWord: (w: string) => void }) {
  return (
    <li>
      <button type="button" onClick={() => onWord(e.w)}>
        <b lang="en">{e.w}</b>
        <span>{briefOf(e)}</span>
      </button>
      <SpeakButton text={e.w} small />
    </li>
  );
}

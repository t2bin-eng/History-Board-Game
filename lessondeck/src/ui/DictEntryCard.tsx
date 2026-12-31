import { BookMarked, Check, Plus, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { wordKey, type Word } from "../doc/words";
import { loadDetail, meaningOf, POS_NAMES, type DictDetail, type DictEntry, type Lookup } from "../lib/dict";
import { showToast } from "../lib/platform";
import { canSpeak, speak } from "../lib/speak";
import { keepWords, useLibraryView } from "../store/library";

// 사전에서 찾은 낱말 하나 (v1.12): 검색창의 영어사전과 단어장이 함께 쓴다

export function SpeakButton({ text, small }: { text: string; small?: boolean }) {
  if (!canSpeak) return null;
  return (
    <button
      type="button"
      className={`dc-speak${small ? " small" : ""}`}
      aria-label={`${text} 발음 듣기`}
      title="발음 듣기"
      onClick={(e) => {
        e.stopPropagation();
        void speak(text);
      }}
    >
      <Volume2 size={small ? 17 : 20} />
    </button>
  );
}

/** 담기 단추. 이미 있으면 어디에 있는지 */
export function KeepButton({ word, meaning, from, onBook }: { word: string; meaning: string; from?: Word["from"]; onBook?: () => void }) {
  const have = useLibraryView()?.lib.words?.[wordKey(word)];
  const kept = have && !have.deleted ? have : undefined;
  if (kept && kept.done == null)
    return (
      <button type="button" className="dc-keep on" onClick={onBook} disabled={!onBook}>
        <Check size={17} /> 외울 단어에 있음
      </button>
    );
  return (
    <button
      type="button"
      className="dc-keep"
      onClick={async () => {
        await keepWords([{ w: word, m: meaning, from }]);
        showToast(kept ? `다시 외울 단어로 옮겼습니다: ${word}` : `단어장에 담았습니다: ${word}`, onBook && { label: "단어장", run: onBook });
      }}
    >
      <Plus size={18} /> {kept ? "외운 단어 · 다시 담기" : "단어장에 담기"}
    </button>
  );
}

interface Props {
  found: Lookup;
  /** 다른 낱말로 */
  onWord: (w: string) => void;
  from?: Word["from"];
  onBook?: () => void;
  /** 단어장 안에서 펼친 것 (낱말·담기 단추는 줄에 이미 있다) */
  inline?: boolean;
}

export function DictEntryCard({ found, onWord, from, onBook, inline }: Props) {
  const e = found.entry;
  const [detail, setDetail] = useState<DictDetail | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    setDetail(undefined);
    loadDetail(e.w).then(
      (d) => on && setDetail(d),
      (err) => {
        console.warn(err);
        if (on) setDetail(null);
      },
    );
    return () => {
      on = false;
    };
  }, [e.w]);
  const korean = detail ? [...detail.korean].slice(0, 6) : [];
  return (
    <article className={`dict-card${inline ? " inline" : ""}`}>
      {!inline && (
        <header>
          <h3 lang="en">{e.w}</h3>
          {e.ipa && <span className="dc-ipa">[{e.ipa}]</span>}
          <SpeakButton text={e.w} />
        </header>
      )}
      {!inline && found.from && (
        <p className="dc-from">
          <b lang="en">{found.from}</b> → 원형 <b lang="en">{e.w}</b>
        </p>
      )}
      {found.also.length > 0 && (
        <p className="dc-from">
          {found.also.map((w) => (
            <button key={w} type="button" onClick={() => onWord(w)}>
              다른 원형 <b lang="en">{w}</b> 보기 ›
            </button>
          ))}
        </p>
      )}
      <Meanings entry={e} />
      {!inline && <KeepButton word={e.w} meaning={meaningOf(e)} from={from} onBook={onBook} />}
      {detail && detail.senses.length > 0 && (
        <section>
          <h4>영어 풀이</h4>
          <ol className="dc-senses" lang="en">
            {detail.senses.map((s, i) => (
              <li key={i}>
                <i lang="ko">{POS_NAMES[s.pos]}</i>
                {s.text}
                {s.example && (
                  <q>
                    {s.example}
                    <SpeakButton text={s.example} small />
                  </q>
                )}
                {s.similar.length > 0 && (
                  <span className="dc-similar">
                    <em lang="ko">비슷한 말</em>
                    {s.similar.map((w) => (
                      <button key={w} type="button" onClick={() => onWord(w)}>
                        {w}
                      </button>
                    ))}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
      {korean.length > 0 && (
        <section>
          <h4>우리말 풀이</h4>
          <dl className="dc-korean">
            {korean.map(([w, d]) => (
              <div key={w}>
                <dt>{w}</dt>
                <dd>{d}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {detail === undefined && <p className="dc-wait">풀이를 여는 중…</p>}
    </article>
  );
}

export function Meanings({ entry: e }: { entry: DictEntry }) {
  return (
    <div className="dc-meanings">
      {e.groups.map((g) => (
        <p key={g.pos}>
          <i>{POS_NAMES[g.pos]}</i>
          <span>{g.list.join(", ")}</span>
        </p>
      ))}
      {e.more.length > 0 && (
        <p className={e.groups.length ? "more" : undefined}>
          {e.groups.length > 0 && <i>더 있는 뜻</i>}
          <span>{e.more.join(", ")}</span>
        </p>
      )}
    </div>
  );
}

/** 목록에 보일 짧은 뜻 */
export const briefOf = (e: DictEntry) => meaningOf(e);

export function DictSources({ onBook }: { onBook?: () => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <footer className="dc-sources">
      <p>
        뜻 국립국어원 한국어기초사전(CC BY-SA 2.0 KR) · Kengdic(MPL 2.0) · 레슨덱, 영어 풀이 Princeton WordNet
        <button
          type="button"
          onClick={async () => {
            if (text !== null) return setText(null);
            try {
              setText(await (await fetch(`${import.meta.env.BASE_URL}dict/LICENSE.txt`)).text());
            } catch {
              setText("이용 조건을 열지 못했습니다");
            }
          }}
          aria-expanded={text !== null}
        >
          출처·이용 조건
        </button>
      </p>
      {text !== null && <pre>{text}</pre>}
      {onBook && (
        <button type="button" className="dc-book" onClick={onBook}>
          <BookMarked size={17} /> 내 단어장
        </button>
      )}
    </footer>
  );
}

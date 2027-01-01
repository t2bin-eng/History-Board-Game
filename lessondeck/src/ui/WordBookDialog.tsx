import { ArrowLeft, Check, ChevronDown, ClipboardPaste, Copy, Eye, Highlighter, Languages, Pencil, Play, Plus, Shuffle, TextSelect, Trash2, Volume2, X } from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { countWords, listWords, parsePaste, wordKey, wordsAsTable, type Word, type WordRow, type WordSort } from "../doc/words";
import { gatherMarks } from "../doc/book";
import { byKorean, entryOf, isKorean, lookup, meaningOf, suggest, wordsInMarks, type Dict } from "../lib/dict";
import type { Place } from "../lib/goTo";
import { markTexts } from "../lib/markText";
import { onBackPress } from "../lib/nativeShell";
import { hideToast, showToast } from "../lib/platform";
import { hush, speak } from "../lib/speak";
import { bookSources } from "../store/bookStore";
import { getDoc } from "../store/docStore";
import { deleteWords, keepWords, restoreWords, saveWord, setWordsDone, useLibraryView } from "../store/library";
import type { LiveDoc } from "../view/snippets";
import { DictEntryCard, DictSources, SpeakButton } from "./DictEntryCard";
import { useDict } from "./useDict";

// 영어 단어장 (v1.12, SPEC 6장): 외우고 싶어 직접 담은 낱말. 외울 단어 ↔ 외운 단어, 가리고 외우기, 카드로 외우기

const KEY = "lessondeck.words";
interface Prefs {
  /** 이 문서에서 담은 것만 */
  here: boolean;
  hide: "" | "m" | "w";
  sort: WordSort;
  /** 카드 앞면 */
  ask: "w" | "m";
  speak: boolean;
}

export function parseWordPrefs(raw: string | null): Prefs {
  let v: Partial<Record<keyof Prefs, unknown>> = {};
  try {
    v = (JSON.parse(raw ?? "null") as typeof v | null) ?? {};
  } catch {
    // 처음처럼
  }
  return {
    here: v.here === true,
    hide: v.hide === "m" || v.hide === "w" ? v.hide : "",
    sort: v.sort === "abc" || v.sort === "mix" ? v.sort : "new",
    ask: v.ask === "m" ? "m" : "w",
    speak: v.speak !== false,
  };
}
const loadPrefs = () => {
  try {
    return parseWordPrefs(localStorage.getItem(KEY));
  } catch {
    return parseWordPrefs(null);
  }
};

interface Props {
  /** 편집 화면에 떠 있는 문서와 보던 쪽 */
  live?: LiveDoc;
  pageId?: string;
  /** 한꺼번에 담을 글 (글상자의 낱말들) */
  draft?: string;
  /** 본문에서 고르기 (v1.14, 편집 화면) */
  onPick?: () => void;
  onGo: (to: Place) => void;
  onClose: () => void;
}

/** 한 번에 그리는 줄 수 */
const CHUNK = 150;

export default function WordBookDialog({ live, pageId, draft, onPick, onGo, onClose }: Props) {
  const lib = useLibraryView()?.lib;
  const words = lib?.words;
  const dict = useDict();
  const ready = dict && dict !== "failed" ? dict : null;
  const liveId = live?.doc.id;
  const [prefs, setPrefs] = useState(loadPrefs);
  const choose = (patch: Partial<Prefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(live ? next : { ...next, here: loadPrefs().here }));
    } catch {
      // 기억하지 못해도 이번에는 된다
    }
  };
  const [done, setDone] = useState(false);
  const [mode, setMode] = useState<"list" | "cards" | "many">(draft ? "many" : "list");
  const [seed, setSeed] = useState(() => Date.now() & 0xffff);
  const [open, setOpen] = useState<string | null>(null);
  const [peek, setPeek] = useState<ReadonlySet<string>>(new Set());
  const [limit, setLimit] = useState(CHUNK);
  const [many, setMany] = useState(draft ?? "");

  const doc = live && prefs.here ? liveId : undefined;
  const rows = useMemo(() => listWords(words, { done, doc, sort: prefs.sort, seed }), [words, done, doc, prefs.sort, seed]);
  const counts = countWords(words, doc);
  const from = live && pageId ? { doc: live.doc.id, page: pageId } : undefined;

  const back = () => {
    hush();
    if (mode !== "list") setMode("list");
    else if (open) setOpen(null);
    else onClose();
  };
  const backRef = useRef(back);
  backRef.current = back;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      backRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    const off = onBackPress(() => backRef.current());
    return () => {
      window.removeEventListener("keydown", onKey, true);
      off();
      hush();
    };
  }, []);

  const mark = async (row: WordRow, to: boolean) => {
    await setWordsDone([row.key], to);
    showToast(to ? `외운 단어로 옮겼습니다: ${row.w}` : `다시 외울 단어로 옮겼습니다: ${row.w}`, { label: "실행 취소", run: () => void setWordsDone([row.key], !to) });
  };
  const remove = async (row: WordRow) => {
    const { key, ...old } = row;
    await deleteWords([key]);
    setOpen(null);
    showToast(`단어장에서 지웠습니다: ${row.w}`, { label: "실행 취소", run: () => void restoreWords({ [key]: old }) });
  };

  const [reading, setReading] = useState(false);
  /** 이 문서에서 형광펜으로 칠한 PDF 글자의 영어 낱말들 */
  const fromMarks = async () => {
    if (!live || !ready || reading) return;
    setReading(true);
    try {
      const sources = await bookSources({ docs: [live.doc.id] }, live);
      const items = gatherMarks(sources);
      const texts = await markTexts(items, (it) => sources[0].aspectOf(it.page), () => false);
      const list = wordsInMarks(ready, items.flatMap((it) => texts.get(it.key) ?? [])).filter((w) => !words?.[wordKey(w)] || words[wordKey(w)].deleted);
      if (!list.length) showToast(texts.size ? "형광펜으로 칠한 곳에 새로 담을 영어 낱말이 없습니다" : "이 문서에는 형광펜으로 칠한 영어 글자가 없습니다 (글자가 있는 PDF에서만 읽습니다)");
      else {
        setMany(list.join("\n"));
        setMode("many");
      }
    } catch (err) {
      console.error(err);
      showToast("형광펜으로 칠한 글자를 읽지 못했습니다");
    }
    setReading(false);
  };

  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(wordsAsTable(rows));
      showToast(`낱말 ${rows.length}개를 복사했습니다. 엑셀에 붙여넣을 수 있습니다`);
    } catch {
      showToast("복사하지 못했습니다");
    }
  };

  const total = counts.todo + counts.done;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal collect wordbook" role="dialog" aria-label="영어 단어장" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          {mode !== "list" && (
            <button className="pp-icon" aria-label="목록으로" onClick={back}>
              <ArrowLeft size={19} />
            </button>
          )}
          <strong>
            {mode === "list" && <Languages size={18} />} {mode === "cards" ? (done ? "외운 단어 확인하기" : "카드로 외우기") : mode === "many" ? "한꺼번에 담기" : "영어 단어장"}
          </strong>
          {live && mode === "list" ? (
            <div className="cl-scope" role="radiogroup" aria-label="범위">
              <button role="radio" aria-checked={prefs.here} onClick={() => choose({ here: true })}>
                이 문서
              </button>
              <button role="radio" aria-checked={!prefs.here} onClick={() => choose({ here: false })}>
                모든 단어
              </button>
            </div>
          ) : (
            <span className="wb-gap" />
          )}
          <button className="pp-icon" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        {mode === "cards" ? (
          <Cards key={seed} rows={rows} words={words ?? {}} dict={ready} done={done} prefs={prefs} onPrefs={choose} onEnd={() => setMode("list")} />
        ) : mode === "many" ? (
          <Many
            text={many}
            onText={setMany}
            dict={ready}
            words={words ?? {}}
            onKeep={async (list) => {
              const r = await keepWords(list.map((x) => ({ ...x, from })));
              setMany("");
              setDone(false);
              setMode("list");
              showToast(`단어장에 ${r.added.length}개를 담았습니다${r.again.length ? ` (이미 있던 ${r.again.length}개는 외울 단어로)` : ""}`);
            }}
          />
        ) : (
          <>
            <AddBar dict={ready} words={words ?? {}} from={from} onAdded={() => setDone(false)} />
            <div className="wb-more">
              {onPick && (
                <button type="button" onClick={onPick}>
                  <TextSelect size={16} /> 본문에서 고르기
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMany("");
                  setMode("many");
                }}
              >
                <ClipboardPaste size={16} /> 엑셀에서 붙여넣기
              </button>
              {live && (
                <button type="button" onClick={() => void fromMarks()} disabled={!ready || reading}>
                  <Highlighter size={16} /> {reading ? "읽는 중…" : "형광펜으로 칠한 낱말"}
                </button>
              )}
              {rows.length > 0 && (
                <button type="button" onClick={() => void copyAll()}>
                  <Copy size={16} /> 목록 복사
                </button>
              )}
            </div>
            <div className="wb-bar">
              <div className="cl-scope wb-tabs" role="tablist" aria-label="단어 갈래">
                <button role="tab" aria-selected={!done} aria-checked={!done} onClick={() => setDone(false)}>
                  외울 단어 <b>{counts.todo}</b>
                </button>
                <button role="tab" aria-selected={done} aria-checked={done} onClick={() => setDone(true)}>
                  외운 단어 <b>{counts.done}</b>
                </button>
              </div>
              <Pick
                label="가리기"
                value={prefs.hide}
                options={[
                  ["", "다 보기"],
                  ["m", "뜻 가리기"],
                  ["w", "낱말 가리기"],
                ]}
                onPick={(hide) => {
                  setPeek(new Set());
                  choose({ hide });
                }}
              />
              <Pick
                label="차례"
                value={prefs.sort}
                options={[
                  ["new", done ? "외운 순" : "담은 순"],
                  ["abc", "ABC 순"],
                  ["mix", "섞기"],
                ]}
                onPick={(sort) => {
                  setPeek(new Set());
                  choose({ sort });
                }}
              />
              {prefs.sort === "mix" && (
                <button className="pp-icon" aria-label="다시 섞기" title="다시 섞기" onClick={() => setSeed((s) => s + 1)}>
                  <Shuffle size={17} />
                </button>
              )}
              <button
                className="btn primary wb-go"
                disabled={!rows.length}
                onClick={() => {
                  hideToast();
                  setSeed((s) => s + 1);
                  setMode("cards");
                }}
              >
                <Play size={16} /> {done ? "카드로 확인" : "카드로 외우기"}
              </button>
            </div>
            <div className="cl-body wb-body">
              {!rows.length ? (
                <div className="cl-empty">
                  {total ? (
                    <p>{done ? "아직 외운 단어가 없습니다. 외운 낱말의 동그라미를 누르면 여기로 옵니다." : "외울 단어를 모두 외웠습니다."}</p>
                  ) : (
                    <p>
                      외우고 싶은 낱말을 골라 담는 나만의 단어장입니다.
                      <br />
                      위 칸에 낱말을 쓰면 뜻은 사전에서 채워집니다.
                    </p>
                  )}
                  {live && prefs.here && <button onClick={() => choose({ here: false })}>모든 단어 보기</button>}
                </div>
              ) : (
                <ul className="wb-list">
                  {rows.slice(0, limit).map((row) => (
                    <Row
                      key={row.key}
                      row={row}
                      dict={ready}
                      hide={peek.has(row.key) ? "" : prefs.hide}
                      open={open === row.key}
                      live={live}
                      onPeek={() => setPeek(new Set([...peek, row.key]))}
                      onOpen={() => setOpen(open === row.key ? null : row.key)}
                      onDone={() => void mark(row, !done)}
                      onRemove={() => void remove(row)}
                      onKey={setOpen}
                      onGo={onGo}
                      from={from}
                    />
                  ))}
                </ul>
              )}
              {rows.length > limit && (
                <button className="btn wb-next" onClick={() => setLimit(limit + CHUNK * 2)}>
                  {rows.length - limit}개 더 보기
                </button>
              )}
              <DictSources />
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function Pick<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <label className="wb-pick">
      <select aria-label={label} value={value} onChange={(e) => onPick(e.target.value as T)}>
        {options.map(([v, name]) => (
          <option key={v} value={v}>
            {name}
          </option>
        ))}
      </select>
      <ChevronDown size={15} />
    </label>
  );
}

const has = (words: Record<string, Word>, w: string) => {
  const x = words[wordKey(w)];
  return !!x && !x.deleted;
};

/** 한 낱말 담기: 낱말을 쓰면 뜻이 사전에서 채워진다 */
function AddBar({ dict, words, from, onAdded }: { dict: Dict | null; words: Record<string, Word>; from?: Word["from"]; onAdded: () => void }) {
  const [w, setW] = useState("");
  const [m, setM] = useState<string | null>(null);
  const q = useDeferredValue(w.trim());
  const input = useRef<HTMLInputElement>(null);
  const { auto, picks } = useMemo(() => {
    if (!dict || !q) return { auto: "", picks: [] };
    if (isKorean(q)) return { auto: "", picks: byKorean(dict, q, 6) };
    const hit = lookup(dict, q);
    const list = suggest(dict, q, 7).filter((e) => e.w.toLowerCase() !== q.toLowerCase() && e.w !== hit?.entry.w);
    return { auto: hit ? meaningOf(hit.entry) : "", picks: [...(hit?.from ? [hit.entry] : []), ...list].slice(0, 6) };
  }, [dict, q]);
  const english = /[A-Za-z]/.test(w);
  const meaning = m ?? auto;
  const add = async () => {
    if (!english) return;
    const r = await keepWords([{ w, m: meaning, from }]);
    if (r.again.length) showToast(`이미 있는 낱말입니다: ${w.trim()}`);
    setW("");
    setM(null);
    onAdded();
    input.current?.focus();
  };
  return (
    <form
      className="wb-add"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <input
        ref={input}
        value={w}
        placeholder="외울 낱말"
        aria-label="외울 낱말"
        lang="en"
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
        maxLength={60}
        onChange={(e) => {
          setW(e.target.value);
          setM(null);
        }}
      />
      <input value={meaning} placeholder={q && dict && english && !auto ? "사전에 없는 말 — 뜻을 써 주세요" : "뜻 (사전에서 채워집니다)"} aria-label="뜻" maxLength={200} onChange={(e) => setM(e.target.value)} />
      <button type="submit" className="btn primary" disabled={!english}>
        <Plus size={17} /> 담기
      </button>
      {picks.length > 0 && (
        <div className="wb-picks" aria-label="이 낱말인가요">
          {picks.map((e) => (
            <button
              key={e.w}
              type="button"
              onClick={() => {
                setW(e.w);
                setM(null);
                input.current?.focus();
              }}
            >
              <b lang="en">{e.w}</b> {meaningOf(e).split(", ").slice(0, 2).join(", ")}
              {has(words, e.w) && <Check size={13} />}
            </button>
          ))}
        </div>
      )}
    </form>
  );
}

/** 여러 개 담기: 엑셀에서 붙여넣거나 형광펜으로 칠한 낱말 */
function Many({ text, onText, dict, words, onKeep }: { text: string; onText: (t: string) => void; dict: Dict | null; words: Record<string, Word>; onKeep: (list: { w: string; m: string }[]) => Promise<void> }) {
  const deferred = useDeferredValue(text);
  /** 담지 않기로 한 낱말 */
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const list = useMemo(() => {
    const seen = new Set<string>();
    // 낱말 목록이 아니라 글이면 그 속의 낱말들 (아주 쉬운 말은 빼고 원형으로)
    const lines = deferred.split(/\r\n?|\n/).flatMap((line) => {
      const got = parsePaste(line);
      const prose = !got.length || got.some((x) => !x.m && x.w.split(" ").length > 2 && !(dict && entryOf(dict, x.w)));
      return prose && dict ? wordsInMarks(dict, [line]).map((w) => ({ w, m: "" })) : got;
    });
    return lines.flatMap((x) => {
      const key = wordKey(x.w);
      if (seen.has(key)) return [];
      seen.add(key);
      const hit = !x.m && dict ? lookup(dict, x.w) : null;
      return [{ w: x.w, m: x.m || (hit ? meaningOf(hit.entry) : ""), auto: !x.m }];
    });
  }, [deferred, dict]);
  const on = list.filter((x) => !off.has(wordKey(x.w)));
  const fresh = on.filter((x) => !has(words, x.w)).length;
  return (
    <div className="wb-many">
      <div className="wb-many-in">
        <p>엑셀의 낱말·뜻 칸이나 영어 글을 붙여넣으세요. 뜻이 없으면 사전에서 채웁니다.</p>
        <textarea value={text} onChange={(e) => onText(e.target.value)} aria-label="담을 낱말들" spellCheck={false} autoCapitalize="off" placeholder={"treaty\t조약\nreform\t개혁\nindependence"} />
      </div>
      <div className="wb-many-out">
        <p>
          {list.length ? (
            <>
              낱말 <b>{on.length}</b>개{on.length > fresh && ` · 이미 있는 것 ${on.length - fresh}개`} · 누르면 빠집니다
            </>
          ) : (
            "담을 낱말이 여기에 보입니다"
          )}
        </p>
        <ul>
          {list.slice(0, 400).map((x) => (
            <li key={wordKey(x.w)} className={x.m ? undefined : "bare"}>
              <button
                role="checkbox"
                aria-checked={!off.has(wordKey(x.w))}
                onClick={() => {
                  const next = new Set(off);
                  if (!next.delete(wordKey(x.w))) next.add(wordKey(x.w));
                  setOff(next);
                }}
              >
                <i>
                  <Check size={13} strokeWidth={3} />
                </i>
                <b lang="en">{x.w}</b>
                <span>{x.m || "사전에 없는 말 — 뜻 없이 담깁니다"}</span>
                {has(words, x.w) && <em>있음</em>}
              </button>
            </li>
          ))}
        </ul>
        <button className="btn primary" disabled={!on.length} onClick={() => void onKeep(on)}>
          <Plus size={17} /> {on.length ? `${on.length}개 담기` : "담기"}
        </button>
      </div>
    </div>
  );
}

interface RowProps {
  row: WordRow;
  dict: Dict | null;
  hide: Prefs["hide"];
  open: boolean;
  live?: LiveDoc;
  from?: Word["from"];
  onPeek: () => void;
  onOpen: () => void;
  onDone: () => void;
  onRemove: () => void;
  onKey: (key: string) => void;
  onGo: (to: Place) => void;
}

function Row({ row, dict, hide, open, live, from, onPeek, onOpen, onDone, onRemove, onKey, onGo }: RowProps) {
  const found = useMemo(() => (dict ? lookup(dict, row.w) : null), [dict, row.w]);
  const exact = found && !found.from ? found.entry : null;
  return (
    <li className={open ? "open" : undefined} data-word={row.key}>
      <div className="wb-line">
        <button className={`wb-check${row.done != null ? " on" : ""}`} role="checkbox" aria-checked={row.done != null} aria-label={row.done != null ? `${row.w} 다시 외우기` : `${row.w} 외웠어요`} onClick={onDone}>
          <Check size={16} strokeWidth={3} />
        </button>
        {hide === "w" ? (
          <button className="wb-hidden word" onClick={onPeek}>
            <Eye size={14} /> 낱말 보기
          </button>
        ) : (
          <button className="wb-word" onClick={onOpen} aria-expanded={open}>
            <b lang="en">{row.w}</b>
            {exact?.ipa && <small>[{exact.ipa}]</small>}
          </button>
        )}
        {hide === "m" ? (
          <button className="wb-hidden" onClick={onPeek}>
            <Eye size={14} /> 뜻 보기
          </button>
        ) : (
          <button className="wb-mean" onClick={onOpen} tabIndex={-1}>
            {row.m || <i>뜻을 적지 않았습니다</i>}
          </button>
        )}
        {hide !== "w" && <SpeakButton text={row.w} small />}
      </div>
      {open && hide === "" && <Opened row={row} found={found} live={live} from={from} onRemove={onRemove} onKey={onKey} onGo={onGo} />}
    </li>
  );
}

function Opened({ row, found, live, from, onRemove, onKey, onGo }: Pick2<RowProps, "row" | "live" | "from" | "onRemove" | "onKey" | "onGo"> & { found: ReturnType<typeof lookup> }) {
  const [edit, setEdit] = useState<{ w: string; m: string } | null>(null);
  const [place, setPlace] = useState<{ title: string; no: number } | null>(null);
  useEffect(() => {
    const at = row.from;
    if (!at) return;
    let on = true;
    const find = async () => {
      const src = live?.doc.id === at.doc ? { title: live.doc.title, pages: live.doc.pages } : await getDoc(at.doc).then((r) => r && { title: r.title, pages: r.manifest.pages });
      const i = src ? src.pages.findIndex((p) => p.id === at.page) : -1;
      if (on) setPlace(src && i >= 0 ? { title: src.title, no: i + 1 } : null);
    };
    find().catch(() => undefined);
    return () => {
      on = false;
    };
  }, [row.from, live]);
  const save = async () => {
    if (!edit) return;
    if (!(await saveWord(row.key, edit))) return showToast(edit.w.trim() ? `이미 있는 낱말입니다: ${edit.w.trim()}` : "낱말을 써 주세요");
    onKey(wordKey(edit.w));
    setEdit(null);
  };
  const toWord = useCallback(
    async (w: string) => {
      const r = await keepWords([{ w, m: "", from }]);
      if (r.again.length) showToast(`이미 단어장에 있습니다: ${w}`);
    },
    [from],
  );
  return (
    <div className="wb-open">
      {edit ? (
        <form
          className="wb-edit"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <input value={edit.w} aria-label="낱말 고치기" lang="en" maxLength={60} autoCapitalize="off" spellCheck={false} onChange={(e) => setEdit({ ...edit, w: e.target.value })} />
          <input value={edit.m} aria-label="뜻 고치기" maxLength={200} autoFocus onChange={(e) => setEdit({ ...edit, m: e.target.value })} />
          <button type="submit" className="btn primary">
            저장
          </button>
          <button type="button" className="btn" onClick={() => setEdit(null)}>
            취소
          </button>
        </form>
      ) : (
        <div className="wb-acts">
          {place && (
            <button onClick={() => onGo({ docId: row.from!.doc, pageId: row.from!.page })}>
              {place.title} {place.no}쪽으로 ›
            </button>
          )}
          <button onClick={() => setEdit({ w: row.w, m: row.m })}>
            <Pencil size={15} /> 고치기
          </button>
          <button onClick={onRemove}>
            <Trash2 size={15} /> 지우기
          </button>
        </div>
      )}
      {found ? <DictEntryCard inline found={found} onWord={(w) => void toWord(w)} /> : <p className="dc-wait">사전에 없는 말입니다</p>}
    </div>
  );
}
type Pick2<T, K extends keyof T> = { [P in K]: T[P] };

/** 카드로 외우기: 한 바퀴 돌고, 아직인 것만 다시 */
function Cards({ rows, words, dict, done, prefs, onPrefs, onEnd }: { rows: WordRow[]; words: Record<string, Word>; dict: Dict | null; done: boolean; prefs: Prefs; onPrefs: (p: Partial<Prefs>) => void; onEnd: () => void }) {
  // 시작할 때의 낱말들 (외웠다고 하면 목록에서 빠지므로 붙들어 둔다)
  const [queue, setQueue] = useState(() => rows.map((r) => r.key));
  const [at, setAt] = useState(0);
  const [flip, setFlip] = useState(false);
  const [yes, setYes] = useState<string[]>([]);
  const [no, setNo] = useState<string[]>([]);
  const key = queue[at];
  const word = key ? words[key] : undefined;
  const entry = useMemo(() => (dict && word ? lookup(dict, word.w) : null), [dict, word]);
  const next = () => {
    setFlip(false);
    setAt((i) => i + 1);
  };
  const answer = (ok: boolean) => {
    if (!key) return;
    (ok ? setYes : setNo)((l) => [...l, key]);
    // 외울 단어를 외웠으면 외운 단어로, 외운 단어를 잊었으면 외울 단어로
    if (ok !== done) void setWordsDone([key], ok);
    next();
  };
  // 낱말이 보일 때 읽어 주기
  const say = prefs.speak && word && !word.deleted && (prefs.ask === "w") !== flip ? word.w : "";
  useEffect(() => {
    if (say) void speak(say, true);
  }, [say, at]);
  const act = useRef({ answer, flip: () => setFlip((f) => !f) });
  act.current = { answer, flip: () => setFlip((f) => !f) };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.("input, select, textarea")) return;
      if (e.key === " " || e.key === "ArrowUp" || e.key === "ArrowDown") act.current.flip();
      else if (e.key === "ArrowRight") act.current.answer(true);
      else if (e.key === "ArrowLeft") act.current.answer(false);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  if (!word || word.deleted) {
    if (key) return <Skip onSkip={next} />;
    return (
      <div className="wb-end">
        <strong>{done ? (no.length ? `${no.length}개를 외울 단어로 되돌렸습니다` : "모두 기억하고 있습니다") : no.length ? `${yes.length}개를 외웠습니다` : "모두 외웠습니다"}</strong>
        <p>{done ? `기억난 단어 ${yes.length}개` : no.length ? `아직 못 외운 ${no.length}개는 외울 단어에 그대로 있습니다` : `${yes.length}개를 외운 단어로 옮겼습니다`}</p>
        <div>
          {no.length > 0 && !done && (
            <button
              className="btn primary"
              onClick={() => {
                setQueue(no);
                setNo([]);
                setYes([]);
                setAt(0);
              }}
            >
              아직인 {no.length}개 다시
            </button>
          )}
          <button className={`btn${no.length > 0 && !done ? "" : " primary"}`} onClick={onEnd}>
            목록으로
          </button>
        </div>
      </div>
    );
  }
  const wordSide = (prefs.ask === "w") !== flip;
  return (
    <div className="wb-cards">
      <div className="wb-track">
        <i style={{ width: `${(at / queue.length) * 100}%` }} />
      </div>
      <div className="wb-cardbar">
        <span>
          <b>{at + 1}</b> / {queue.length}
        </span>
        <Pick
          label="앞면"
          value={prefs.ask}
          options={[
            ["w", "낱말을 보고 뜻"],
            ["m", "뜻을 보고 낱말"],
          ]}
          onPick={(ask) => {
            setFlip(false);
            onPrefs({ ask });
          }}
        />
        <button className={`wb-say${prefs.speak ? " on" : ""}`} aria-pressed={prefs.speak} onClick={() => onPrefs({ speak: !prefs.speak })}>
          <Volume2 size={16} /> 읽어 주기
        </button>
      </div>
      <button className={`wb-card${flip ? " flip" : ""}`} key={`${key}-${at}`} onClick={() => setFlip(!flip)} aria-label="카드 뒤집기">
        {wordSide ? (
          <>
            <b lang="en">{word.w}</b>
            {entry && !entry.from && entry.entry.ipa && <small>[{entry.entry.ipa}]</small>}
          </>
        ) : (
          <span>{word.m || "뜻을 적지 않았습니다"}</span>
        )}
        {flip && <em>{wordSide ? word.m : word.w}</em>}
        {!flip && <i>누르면 {wordSide ? "뜻" : "낱말"}이 보입니다</i>}
      </button>
      <div className="wb-answers">
        <button className="no" onClick={() => answer(false)}>
          {done ? "잊었어요" : "아직"}
        </button>
        <button className="yes" onClick={() => answer(true)}>
          <Check size={20} /> {done ? "기억나요" : "외웠어요"}
        </button>
      </div>
    </div>
  );
}

/** 외우는 사이 지워진 낱말 (다른 기기에서) */
function Skip({ onSkip }: { onSkip: () => void }) {
  const run = useRef(onSkip);
  useEffect(() => run.current(), []);
  return null;
}

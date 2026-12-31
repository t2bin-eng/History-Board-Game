import { ArrowDown, ArrowUp, BookMarked, Check, ChevronDown, Copy, FileDown, FilePlus2, FolderPlus, GripVertical, MoreVertical, Pencil, RotateCcw, Trash2, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { cleanLabel, gatherMarks, HUES, hueMeta, inOrder, isOut, labelOf, movedOrder, sameGroups, wideArea, type Book, type BookItem, type BookSource, type Hue } from "../doc/book";
import { safeFileName, shareOrDownload } from "../lib/files";
import { goToPlace, type Place } from "../lib/goTo";
import { markTexts } from "../lib/markText";
import { onBackPress } from "../lib/nativeShell";
import { showToast } from "../lib/platform";
import { bookDocs, bookFor, bookSources, countMarks, type DocChoice } from "../store/bookStore";
import { getDoc } from "../store/docStore";
import { createBook, deleteBook, saveBook, useLibraryView } from "../store/library";
import { Snippets, type LiveDoc } from "../view/snippets";

// 단권화 노트 (v1.5, SPEC 6장): 여러 문서에서 형광펜으로 칠한 곳을 색별로. 모은 것은 볼 때마다 획에서 만든다

const KEY = "lessondeck.book";
type Tab = "all" | "same" | Hue;
interface Prefs {
  id: string | null;
  tab: Tab;
  /** 전체 칸: 색별 / 문서 순서 */
  by: "hue" | "doc";
  wide: boolean;
}

function loadPrefs(): Prefs {
  let v: Partial<Record<keyof Prefs, unknown>> = {};
  try {
    v = (JSON.parse(localStorage.getItem(KEY) ?? "null") as typeof v | null) ?? {};
  } catch {
    // 처음처럼
  }
  return {
    id: typeof v.id === "string" ? v.id : null,
    tab: HUES.find((h) => h.id === v.tab)?.id ?? "all",
    by: v.by === "doc" ? "doc" : "hue",
    wide: v.wide === true,
  };
}

interface Props {
  /** 편집 화면에 떠 있는 문서 */
  live?: LiveDoc;
  onGo: (to: Place) => void;
  onClose: () => void;
}

const sourceOf = (it: BookItem) => `${it.title} · ${it.pageNo ? `${it.pageNo}쪽` : "숨긴 쪽"}`;

export default function BookDialog({ live, onGo, onClose }: Props) {
  const lib = useLibraryView()?.lib;
  const books = useMemo(() => Object.values(lib?.books ?? {}).filter((b) => !b.deleted).sort((a, b) => b.createdAt - a.createdAt), [lib]);
  const liveId = live?.doc.id;
  const [prefs, setPrefs] = useState(loadPrefs);
  const choose = (patch: Partial<Prefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...next, tab: next.tab === "same" ? "all" : next.tab }));
    } catch {
      // 기억하지 못해도 이번에는 된다
    }
  };
  // 처음 열 때: 마지막에 본 것. 편집 화면에서는 이 문서가 든 것을 먼저
  const [picked, setPicked] = useState<string | null>(null);
  const book: Book | null = useMemo(() => {
    const by = (id: string | null) => books.find((b) => b.id === id) ?? null;
    const last = by(prefs.id);
    if (picked) return by(picked) ?? last ?? books[0] ?? null;
    if (liveId && last && !last.docs.includes(liveId)) return bookFor(lib?.books, liveId) ?? last;
    return last ?? (liveId ? bookFor(lib?.books, liveId) : null) ?? books[0] ?? null;
  }, [books, lib, picked, prefs.id, liveId]);
  const [mode, setMode] = useState<"list" | "docs" | "new" | "labels" | "name">("list");
  const [menu, setMenu] = useState<"books" | "more" | null>(null);

  const liveRef = useRef(live);
  liveRef.current = live;
  const [sources, setSources] = useState<BookSource[] | null>(null);
  const docsKey = book?.docs.join("|");
  useEffect(() => {
    if (!book) return;
    let on = true;
    setSources(null);
    bookSources(book, liveRef.current).then(
      (s) => on && setSources(s),
      (err) => {
        console.error(err);
        if (on) setSources([]);
      },
    );
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book?.id, docsKey]);

  const marks = useMemo(() => (sources ? gatherMarks(sources) : []), [sources]);
  const all = useMemo(() => inOrder(marks, book?.order), [marks, book?.order]);
  const shown = useMemo(() => all.filter((i) => !isOut(i, book?.out)), [all, book?.out]);
  const outs = useMemo(() => all.filter((i) => isOut(i, book?.out)), [all, book?.out]);

  // 덮은 글자: 중복 확인에. 창이 뜬 뒤 천천히 읽는다
  const [texts, setTexts] = useState<ReadonlyMap<string, string> | null>(null);
  useEffect(() => {
    setTexts(null);
    if (!sources) return;
    let on = true;
    const aspect = new Map(sources.map((s) => [s.id, s.aspectOf]));
    markTexts(marks, (it) => aspect.get(it.docId)!(it.page), () => !on).then(
      (t) => on && setTexts(t),
      (err) => {
        console.error(err);
        if (on) setTexts(new Map());
      },
    );
    return () => {
      on = false;
    };
  }, [marks, sources]);
  const same = useMemo(() => (texts ? sameGroups(shown, texts) : []), [shown, texts]);
  const sameCount = same.reduce((n, g) => n + g.length - 1, 0);

  const [snippets, setSnippets] = useState<Snippets | null>(null);
  useEffect(() => {
    const s = new Snippets(liveRef.current);
    setSnippets(s);
    return () => s.close();
  }, []);

  const back = () => {
    if (menu) setMenu(null);
    else if (mode !== "list" && book) setMode("list");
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
    };
  }, []);

  const tab: Tab = prefs.tab === "same" && !same.length ? "all" : prefs.tab;
  const move = (list: BookItem[], key: string, before: string | null) => {
    if (book) void saveBook(book.id, () => ({ order: movedOrder(all, list, key, before) }));
  };
  const take = (list: BookItem[]) => {
    if (!book) return;
    const keys = list.map((i) => i.key);
    void saveBook(book.id, (b) => ({ out: [...(b.out ?? []), ...keys] }));
    showToast(list.length > 1 ? `${list.length}곳을 이 노트에서 뺐습니다` : "이 노트에서 뺐습니다 (원본은 그대로)", {
      label: "되돌리기",
      run: () => void saveBook(book.id, (b) => ({ out: b.out?.filter((k) => !keys.includes(k)) })),
    });
  };
  const putBack = (it: BookItem) => book && void saveBook(book.id, (b) => ({ out: b.out?.filter((k) => !it.ids.includes(k)) }));

  const area = (it: BookItem) => (prefs.wide ? wideArea(it.area) : it.area);
  const groups = useMemo((): { title: string; hue?: Hue; items: BookItem[] }[] => {
    if (tab === "same") return same.map((g) => ({ title: `“${texts?.get(g[0].key) ?? ""}”`, items: g }));
    if (tab !== "all") return [{ title: labelOf(book, tab), hue: tab, items: shown.filter((i) => i.hue === tab) }];
    if (prefs.by === "doc") {
      const keep = new Set(shown);
      const list = marks.filter((i) => keep.has(i));
      return [...new Set(list.map((i) => i.docId))].map((id) => ({ title: list.find((i) => i.docId === id)!.title, items: list.filter((i) => i.docId === id) }));
    }
    return HUES.map((h) => ({ title: labelOf(book, h.id), hue: h.id, items: shown.filter((i) => i.hue === h.id) })).filter((g) => g.items.length);
  }, [tab, same, texts, book, shown, marks, prefs.by]);
  const canMove = tab !== "same" && !(tab === "all" && prefs.by === "doc");

  const [making, setMaking] = useState<string | null>(null);
  const make = async (as: "pdf" | "note") => {
    if (!snippets || !book || making) return;
    const n = groups.reduce((s, g) => s + g.items.length, 0);
    setMaking("0%");
    try {
      const { buildBookPaper } = await import("../view/bookPaper");
      const title = tab === "all" || tab === "same" ? book.name : `${book.name} — ${labelOf(book, tab)}`;
      const docs = new Set(groups.flatMap((g) => g.items.map((i) => i.docId))).size;
      const { bytes, sheets } = await buildBookPaper(
        groups.map((g) => ({
          title: `${g.title} ${g.items.length}`,
          color: g.hue && hueMeta(g.hue).hex,
          items: g.items.map((it) => ({ spot: { docId: it.docId, page: { id: it.page.id }, area: area(it) }, color: hueMeta(it.hue).hex, source: sourceOf(it) })),
        })),
        snippets,
        { title, sub: `문서 ${docs}개 · ${n}곳 · ${new Date().toLocaleDateString("ko-KR")}`, onProgress: (d, t) => setMaking(`${Math.round((d / t) * 100)}%`) },
      );
      const pdf = new Blob([bytes as BlobPart], { type: "application/pdf" });
      if (as === "pdf") {
        await shareOrDownload(pdf, `${safeFileName(title)}.pdf`);
        showToast(`단권화 노트를 PDF로 만들었습니다 (${n}곳 · ${sheets}장)`);
      } else {
        const { createDocFromPdf } = await import("../store/create");
        const id = await createDocFromPdf(pdf, `${safeFileName(title)}.pdf`);
        const first = (await getDoc(id))?.manifest.pages[0]?.id;
        showToast(`‘${title}’ 문서를 만들었습니다 (${sheets}쪽)`, first ? { label: "열기", run: () => goToPlace({ docId: id, pageId: first }) } : undefined);
      }
    } catch (err) {
      console.error(err);
      showToast(as === "pdf" ? "PDF를 만들지 못했습니다" : "문서를 만들지 못했습니다");
    }
    setMaking(null);
  };

  const [showOut, setShowOut] = useState(false);
  const total = shown.length;
  const missing = book && liveId && !book.docs.includes(liveId);
  const editing = !book || mode === "new" ? "new" : mode;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal book" role="dialog" aria-label="단권화 노트" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          {editing === "new" || !book ? (
            <strong>
              <BookMarked size={18} /> 새 단권화 노트
            </strong>
          ) : (
            <div className="bk-pick">
              <button className="bk-name" aria-haspopup="menu" aria-expanded={menu === "books"} onClick={() => setMenu(menu === "books" ? null : "books")}>
                <BookMarked size={18} /> <strong>{book.name}</strong> <ChevronDown size={16} />
              </button>
              {menu === "books" && (
                <Menu onClose={() => setMenu(null)}>
                  {books.map((b) => (
                    <button
                      key={b.id}
                      role="menuitemradio"
                      aria-checked={b.id === book.id}
                      onClick={() => {
                        setMenu(null);
                        setMode("list");
                        setPicked(b.id);
                        choose({ id: b.id, tab: "all" });
                      }}
                    >
                      <span>{b.id === book.id && <Check size={16} />}</span> {b.name} <small>문서 {b.docs.length}</small>
                    </button>
                  ))}
                  <button
                    role="menuitem"
                    onClick={() => {
                      setMenu(null);
                      setMode("new");
                    }}
                  >
                    <span>
                      <FilePlus2 size={16} />
                    </span>
                    새 단권화 노트…
                  </button>
                </Menu>
              )}
            </div>
          )}
          {editing === "list" && book && (
            <button className="bk-docs" onClick={() => setMode("docs")}>
              <FolderPlus size={16} /> 문서 {sources?.length ?? book.docs.length}개
            </button>
          )}
          <span className="bk-gap" />
          {editing === "list" && book && (
            <div className="bk-pick">
              <button className="pp-icon" aria-label="더보기" aria-haspopup="menu" aria-expanded={menu === "more"} onClick={() => setMenu(menu === "more" ? null : "more")}>
                <MoreVertical size={18} />
              </button>
              {menu === "more" && (
                <Menu right onClose={() => setMenu(null)}>
                  <button role="menuitem" onClick={() => (setMenu(null), setMode("name"))}>
                    <span>
                      <Pencil size={16} />
                    </span>
                    이름 고치기
                  </button>
                  <button role="menuitem" onClick={() => (setMenu(null), setMode("labels"))}>
                    <span>
                      <i className="bk-dots" />
                    </span>
                    색 이름 바꾸기
                  </button>
                  <button role="menuitem" disabled={!book.order?.length} onClick={() => (setMenu(null), void saveBook(book.id, () => ({ order: undefined })))}>
                    <span>
                      <RotateCcw size={16} />
                    </span>
                    문서 순서로 되돌리기
                  </button>
                  <button
                    role="menuitem"
                    className="danger"
                    onClick={() => {
                      setMenu(null);
                      if (!window.confirm(`‘${book.name}’ 단권화 노트를 지울까요?\n문서와 형광펜은 그대로 남습니다.`)) return;
                      setPicked(null);
                      void deleteBook(book.id);
                    }}
                  >
                    <span>
                      <Trash2 size={16} />
                    </span>
                    지우기
                  </button>
                </Menu>
              )}
            </div>
          )}
          <button className="pp-icon" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </header>

        {editing === "new" || editing === "docs" || !book ? (
          <DocsForm
            key={editing}
            live={live}
            book={editing === "docs" ? book : null}
            onCancel={book ? () => setMode("list") : undefined}
            onDone={async (name, docs) => {
              if (editing === "docs" && book) await saveBook(book.id, () => ({ docs }));
              else {
                const id = await createBook(name, docs);
                setPicked(id);
                choose({ id, tab: "all" });
              }
              setMode("list");
            }}
          />
        ) : editing === "labels" ? (
          <LabelsForm book={book} onDone={() => setMode("list")} />
        ) : editing === "name" ? (
          <NameForm book={book} onDone={() => setMode("list")} />
        ) : (
          <>
            {missing && (
              <p className="bk-tip">
                <span>‘{live!.doc.title}’은(는) 아직 이 노트에 모으지 않습니다.</span>
                <button onClick={() => void saveBook(book.id, (b) => ({ docs: [...b.docs, liveId] }))}>이 문서도 모으기</button>
              </p>
            )}
            <div className="sp-tabs" role="tablist" aria-label="색">
              <button role="tab" aria-selected={tab === "all"} data-tab="all" onClick={() => choose({ tab: "all" })}>
                전체 {total > 0 && <b>{total}</b>}
              </button>
              {HUES.map((h) => {
                const n = shown.filter((i) => i.hue === h.id).length;
                return (
                  <button key={h.id} role="tab" aria-selected={tab === h.id} data-tab={h.id} title={h.color} onClick={() => choose({ tab: h.id })}>
                    <i className="bk-dot" style={{ background: h.hex }} /> {labelOf(book, h.id)} {n > 0 && <b>{n}</b>}
                  </button>
                );
              })}
              {sameCount > 0 && (
                <button role="tab" aria-selected={tab === "same"} data-tab="same" onClick={() => choose({ tab: "same" })}>
                  <Copy size={15} /> 중복 <b>{sameCount}</b>
                </button>
              )}
            </div>
            {total > 0 && (
              <div className="bk-view">
                {tab === "all" && (
                  <div className="cl-scope" role="radiogroup" aria-label="묶는 법">
                    <button role="radio" aria-checked={prefs.by === "hue"} onClick={() => choose({ by: "hue" })}>
                      색별
                    </button>
                    <button role="radio" aria-checked={prefs.by === "doc"} onClick={() => choose({ by: "doc" })}>
                      문서 순서
                    </button>
                  </div>
                )}
                <label className="bk-wide">
                  <input type="checkbox" checked={prefs.wide} onChange={(e) => choose({ wide: e.target.checked })} /> 줄 전체 보기
                </label>
              </div>
            )}
            <div className="cl-body bk-body">
              {!sources ? (
                <p className="cl-empty">형광펜을 모으는 중…</p>
              ) : !marks.length ? (
                <p className="cl-empty">
                  <i className="bk-dots big" />
                  모으는 문서에 아직 형광펜으로 칠한 곳이 없습니다.
                  <br />
                  형광펜으로 칠하면 색별로 저절로 모입니다.
                </p>
              ) : !groups.some((g) => g.items.length) ? (
                <p className="cl-empty">
                  {tab !== "all" && tab !== "same" && <i className="bk-dot big" style={{ background: hueMeta(tab).hex }} />}
                  {tab !== "all" && tab !== "same" ? `${hueMeta(tab).color} 형광펜으로 칠한 곳이 여기에 모입니다.` : "남은 것이 없습니다."}
                </p>
              ) : (
                groups.map((g, i) => (
                  <section key={g.hue ?? `${i}-${g.title}`} className="bk-group">
                    {(tab === "all" || tab === "same") && (
                      <h3>
                        {g.hue && <i className="bk-dot" style={{ background: hueMeta(g.hue).hex }} />} {g.title} <small>{g.items.length}</small>
                        {tab === "same" && <button onClick={() => take(g.items.slice(1))}>하나만 남기기</button>}
                      </h3>
                    )}
                    <Rows items={g.items} snippets={snippets} area={area} wide={prefs.wide} onGo={(it) => onGo({ docId: it.docId, pageId: it.page.id, area: it.area })} onMove={canMove ? (key, before) => move(g.items, key, before) : undefined} onTake={(it) => take([it])} />
                  </section>
                ))
              )}
              {outs.length > 0 && tab !== "same" && (
                <>
                  <button className="cl-past" aria-expanded={showOut} onClick={() => setShowOut((v) => !v)}>
                    <ChevronDown size={16} /> 뺀 것 {outs.length}
                  </button>
                  {showOut && <Rows out items={outs} snippets={snippets} area={area} wide={prefs.wide} onGo={(it) => onGo({ docId: it.docId, pageId: it.page.id, area: it.area })} onTake={putBack} />}
                </>
              )}
            </div>
            {groups.some((g) => g.items.length) && (
              <footer className="sp-foot">
                {making && <span className="bk-making">만드는 중 {making}</span>}
                <button disabled={!!making} title="이대로 새 문서를 만들어 그 위에 필기합니다" onClick={() => void make("note")}>
                  <FilePlus2 size={18} /> 노트로
                </button>
                <button disabled={!!making} onClick={() => void make("pdf")}>
                  <FileDown size={18} /> PDF로
                </button>
              </footer>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function Menu({ right, onClose, children }: { right?: boolean; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.(".bk-pick")) onClose();
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [onClose]);
  return (
    <div ref={ref} className={`bk-menu${right ? " right" : ""}`} role="menu">
      {children}
    </div>
  );
}

// ── 줄 ──

interface RowsProps {
  items: BookItem[];
  snippets: Snippets | null;
  area: (it: BookItem) => BookItem["area"];
  wide: boolean;
  out?: boolean;
  onGo: (it: BookItem) => void;
  /** key를 before 앞으로 (null이면 맨 뒤로). 없으면 순서를 바꿀 수 없다 */
  onMove?: (key: string, before: string | null) => void;
  onTake: (it: BookItem) => void;
}

function Rows({ items, snippets, area, wide, out, onGo, onMove, onTake }: RowsProps) {
  const ref = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<{ key: string; before: string | null } | null>(null);
  const live = useRef<{ id: number; key: string; before: string | null; x: number; y: number; raf: number } | null>(null);

  // 놓을 자리: 줄을 바꿔 두 칸으로 놓인 것은 가로로, 한 줄을 다 차지하는 것은 위아래로 견준다
  const spot = useCallback((x: number, y: number): string | null => {
    const full = ref.current?.clientWidth ?? 0;
    for (const li of ref.current?.children ?? []) {
      const r = li.getBoundingClientRect();
      if (y < r.top || (r.width > full * 0.6 ? y < r.top + r.height / 2 : y < r.bottom && x < r.left + r.width / 2)) return (li as HTMLElement).dataset.key ?? null;
    }
    return null;
  }, []);
  const follow = () => {
    const d = live.current;
    if (!d) return;
    // 위아래 끝에 가면 목록을 굴린다
    const box = ref.current?.closest<HTMLElement>(".cl-body");
    if (box) {
      const r = box.getBoundingClientRect();
      const push = d.y < r.top + 48 ? d.y - r.top - 48 : d.y > r.bottom - 48 ? d.y - r.bottom + 48 : 0;
      if (push) box.scrollTop += Math.max(-14, Math.min(14, push / 3));
    }
    const before = spot(d.x, d.y);
    if (before !== d.before) {
      d.before = before;
      setDrag({ key: d.key, before });
    }
    d.raf = requestAnimationFrame(follow);
  };
  const start = (e: ReactPointerEvent<HTMLElement>, key: string) => {
    if (e.button > 0 || live.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const before = spot(e.clientX, e.clientY);
    live.current = { id: e.pointerId, key, before, x: e.clientX, y: e.clientY, raf: 0 };
    setDrag({ key, before });
    live.current.raf = requestAnimationFrame(follow);
  };
  const end = (e: ReactPointerEvent, drop: boolean) => {
    const d = live.current;
    if (!d || d.id !== e.pointerId) return;
    cancelAnimationFrame(d.raf);
    live.current = null;
    setDrag(null);
    const i = items.findIndex((x) => x.key === d.key);
    const next = items[i + 1]?.key ?? null;
    if (drop && d.before !== d.key && d.before !== next) onMove?.(d.key, d.before);
  };
  useEffect(() => () => cancelAnimationFrame(live.current?.raf ?? 0), []);

  return (
    <ul ref={ref} className={`bk-list${drag && drag.before === null ? " drop-end" : ""}${out ? " out" : ""}`}>
      {items.map((it, i) => (
        <li key={it.key} data-key={it.key} className={`${artWidth(area(it)) > ART_MAX ? "full" : ""}${drag?.key === it.key ? " moving" : drag?.before === it.key ? " drop-before" : ""}`} style={{ borderLeftColor: hueMeta(it.hue).hex }}>
          {onMove && (
            <span
              className="bk-grip"
              role="presentation"
              title="끌어서 순서 바꾸기"
              onPointerDown={(e) => start(e, it.key)}
              onPointerMove={(e) => {
                if (live.current?.id !== e.pointerId) return;
                live.current.x = e.clientX;
                live.current.y = e.clientY;
              }}
              onPointerUp={(e) => end(e, true)}
              onPointerCancel={(e) => end(e, false)}
            >
              <GripVertical size={18} />
            </span>
          )}
          <div className="bk-main">
            <Art it={it} area={area(it)} snippets={snippets} wide={wide} onGo={() => onGo(it)} />
            <button className="bk-src" onClick={() => onGo(it)}>
              {sourceOf(it)}
            </button>
          </div>
          <div className="bk-do">
            {onMove && (
              <>
                <button aria-label="위로" disabled={!i} onClick={() => onMove(it.key, items[i - 1].key)}>
                  <ArrowUp size={16} />
                </button>
                <button aria-label="아래로" disabled={i === items.length - 1} onClick={() => onMove(it.key, items[i + 2]?.key ?? null)}>
                  <ArrowDown size={16} />
                </button>
              </>
            )}
            <button aria-label={out ? "다시 넣기" : "빼기"} title={out ? "다시 넣기" : "이 노트에서 빼기"} onClick={() => onTake(it)}>
              {out ? <Undo2 size={16} /> : <X size={16} />}
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** 목록에서 쪽 폭 전체가 차지하는 폭 (px). 어느 자리든 같은 배율로 보인다 */
const PAGE_W = 880;
/** 이보다 넓으면 한 줄을 다 쓴다 */
const ART_MAX = 270;
const artWidth = (a: BookItem["area"]) => Math.max(48, Math.round(a.w * PAGE_W));

function Art({ it, area, snippets, wide, onGo }: { it: BookItem; area: BookItem["area"]; snippets: Snippets | null; wide: boolean; onGo: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [art, setArt] = useState<{ url: string | null; wide: boolean } | null>(null);
  const shown = artWidth(area);
  // 보일 때 그린다 (문서를 여는 것이 무겁다)
  useEffect(() => {
    const el = ref.current;
    if (!el || !snippets) return;
    let on = true;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        const w = Math.round(shown * Math.min(2, Math.max(1.25, window.devicePixelRatio || 1)));
        void snippets.image({ docId: it.docId, page: { id: it.page.id }, area }, w).then((url) => on && setArt({ url, wide }));
      },
      { root: el.closest(".cl-body"), rootMargin: "300px" },
    );
    io.observe(el);
    return () => {
      on = false;
      io.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snippets, it.docId, it.page.id, area.x, area.y, area.w, area.h]);
  return (
    <button ref={ref} className="bk-art" style={{ width: shown }} onClick={onGo} aria-label={`${sourceOf(it)}으로 가기`}>
      {art?.url ? <img src={art.url} alt="" draggable={false} /> : <span className={art ? "cl-none" : "cl-wait"}>{art ? "그림을 만들지 못했습니다" : ""}</span>}
    </button>
  );
}

// ── 고르기 창들 ──

function DocsForm({ live, book, onCancel, onDone }: { live?: LiveDoc; book: Book | null; onCancel?: () => void; onDone: (name: string, docs: string[]) => Promise<void> }) {
  const [name, setName] = useState("단권화 노트");
  const [list, setList] = useState<DocChoice[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  // 모으던 문서는 있던 순서대로, 새로 고른 것은 뒤에
  const [docs, setDocs] = useState<string[]>(() => book?.docs ?? (live ? [live.doc.id] : []));
  const liveRef = useRef(live);
  useEffect(() => {
    let on = true;
    void (async () => {
      const all = await bookDocs();
      const first = new Set(docs);
      all.sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)));
      if (!on) return;
      setList(all);
      for (const d of all) {
        const n = await countMarks(d.id, liveRef.current).catch(() => 0);
        if (!on) return;
        setCounts((c) => ({ ...c, [d.id]: n }));
      }
    })();
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [busy, setBusy] = useState(false);
  const present = list?.filter((d) => docs.includes(d.id)).length ?? docs.length;
  return (
    <form
      className="bk-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!docs.length || busy) return;
        setBusy(true);
        void onDone(name, docs).finally(() => setBusy(false));
      }}
    >
      {!book && (
        <>
          <ul className="bk-legend">
            {HUES.map((h) => (
              <li key={h.id}>
                <i className="bk-dot" style={{ background: h.hex }} /> {h.color} <b>{h.label}</b>
              </li>
            ))}
          </ul>
          <label className="bk-field">
            이름
            <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} />
          </label>
        </>
      )}
      <p className="bk-sub">형광펜을 모을 문서</p>
      <ul className="bk-choose">
        {!list && <li className="bk-wait">문서를 훑는 중…</li>}
        {list?.map((d) => {
          const n = counts[d.id];
          return (
            <li key={d.id}>
              <label>
                <input type="checkbox" checked={docs.includes(d.id)} onChange={(e) => setDocs((v) => (e.target.checked ? [...v, d.id] : v.filter((x) => x !== d.id)))} />
                <span>{d.title}</span>
                <small className={n ? "has" : undefined}>{n === undefined ? "…" : n ? `칠한 곳 ${n}` : "없음"}</small>
              </label>
            </li>
          );
        })}
      </ul>
      <footer className="dialog-actions">
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            취소
          </button>
        )}
        <button type="submit" className="btn primary" disabled={!docs.length || busy}>
          {book ? "저장" : "모으기"} {present > 0 && `(${present})`}
        </button>
      </footer>
    </form>
  );
}

function NameForm({ book, onDone }: { book: Book; onDone: () => void }) {
  const [name, setName] = useState(book.name);
  return (
    <form
      className="bk-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() && name !== book.name) void saveBook(book.id, () => ({ name: name.trim() }));
        onDone();
      }}
    >
      <label className="bk-field">
        이름
        <input autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      </label>
      <footer className="dialog-actions">
        <button type="button" className="btn" onClick={onDone}>
          취소
        </button>
        <button type="submit" className="btn primary" disabled={!name.trim()}>
          저장
        </button>
      </footer>
    </form>
  );
}

function LabelsForm({ book, onDone }: { book: Book; onDone: () => void }) {
  const [names, setNames] = useState<Record<Hue, string>>(() => Object.fromEntries(HUES.map((h) => [h.id, labelOf(book, h.id)])) as Record<Hue, string>);
  return (
    <form
      className="bk-form"
      onSubmit={(e) => {
        e.preventDefault();
        const labels: Book["labels"] = {};
        for (const h of HUES) {
          const v = cleanLabel(names[h.id]);
          if (v && v !== h.label) labels[h.id] = v;
        }
        void saveBook(book.id, () => ({ labels }));
        onDone();
      }}
    >
      {HUES.map((h) => (
        <label key={h.id} className="bk-field">
          <span>
            <i className="bk-dot" style={{ background: h.hex }} /> {h.color}
          </span>
          <input value={names[h.id]} maxLength={20} placeholder={h.label} onChange={(e) => setNames((v) => ({ ...v, [h.id]: e.target.value }))} />
        </label>
      ))}
      <footer className="dialog-actions">
        <button type="button" className="btn" onClick={onDone}>
          취소
        </button>
        <button type="submit" className="btn primary">
          저장
        </button>
      </footer>
    </form>
  );
}

import { Check, ChevronDown, FileDown, Layers, Tag, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collectFns, dayLabel, fnMeta, nextReview, pageRanges, progressOf, reviewDue, reviewed, type Area, type FnItem, type FnSource } from "../doc/stickerFn";
import type { TagItem } from "../doc/objectTags";
import type { FnKind, StickerFn } from "../doc/types";
import { safeFileName, shareOrDownload } from "../lib/files";
import type { Place } from "../lib/goTo";
import { onBackPress } from "../lib/nativeShell";
import { showToast } from "../lib/platform";
import { fnSources, saveFn } from "../store/fnStore";
import { fnIcon } from "../view/FnLayer";
import { Snippets, type LiveDoc } from "../view/snippets";
import { TagShelf } from "./TagShelf";

// 모아 보기 (v1.4, SPEC 6장): 태그를 붙인 자료(v1.11, TagShelf)와 기능 스티커로 감싼 자리들을 종류별로. 편집 화면에서는 이 문서 / 모든 문서, 홈에서는 모든 문서

const TABS: { kind: FnKind; empty: string }[] = [
  { kind: "review", empty: "복습 스티커를 붙이면 1·3·7·14일 뒤에 여기에 나옵니다." },
  { kind: "star", empty: "중요 스티커로 감싼 곳이 모입니다." },
  { kind: "question", empty: "질문 스티커를 붙인 곳이 모입니다. 풀리면 ‘해결함’으로 표시하세요." },
  { kind: "exam", empty: "시험 스티커로 감싼 곳이 모입니다. 시험 직전에 여기만 보면 됩니다." },
  { kind: "wrong", empty: "오답 스티커로 감싼 문제가 모입니다." },
  { kind: "idea", empty: "아이디어 스티커를 붙인 생각이 모입니다." },
  { kind: "done", empty: "다 한 쪽에 완료 스티커를 붙이면 문서마다 진도가 나옵니다." },
];
const KEY = "lessondeck.collect";
export type CollectTab = FnKind | "tag";

function loadPrefs(): { all: boolean; tab: CollectTab } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as { all?: unknown; tab?: unknown } | null;
    return { all: v?.all === true, tab: TABS.find((t) => t.kind === v?.tab)?.kind ?? "tag" };
  } catch {
    return { all: false, tab: "tag" };
  }
}

interface Props {
  /** 편집 화면에 떠 있는 문서. 없으면(홈) 모든 문서만 */
  live?: LiveDoc;
  start?: CollectTab;
  /** 처음 고를 자료 태그 */
  tag?: string;
  onGo: (to: Place) => void;
  /** 떠 있는 문서의 스티커 고치기 */
  onPatch?: (stickerId: string, fn: StickerFn) => void;
  /** 떠 있는 문서의 자료 태그 고치기 (v1.11) */
  onRetag?: (ids: ReadonlySet<string>, add: string[], remove: string[]) => void;
  /** 모은 자료를 지금 쪽에 넣기 (v1.11) */
  onInsert?: (it: TagItem) => void;
  onClose: () => void;
}

const isPast = (fn: StickerFn) => (fn.kind === "review" ? nextReview(fn) === null : !!fn.done);

export default function CollectDialog({ live, start, tag, onGo, onPatch, onRetag, onInsert, onClose }: Props) {
  const [prefs, setPrefs] = useState(() => {
    const p = loadPrefs();
    return { all: !live || p.all, tab: start ?? p.tab };
  });
  const choose = (patch: Partial<typeof prefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(live ? next : { ...next, all: loadPrefs().all }));
    } catch {
      // 기억하지 못해도 이번에는 된다
    }
  };
  const [saved, setSaved] = useState<FnSource[] | null>(null);
  const load = useCallback(() => {
    fnSources().then(setSaved, (err) => {
      console.error(err);
      setSaved([]);
    });
  }, []);
  useEffect(load, [load]);

  const liveDoc = live?.doc;
  const sources = useMemo((): FnSource[] | null => {
    if (!liveDoc) return saved;
    if (!prefs.all) return [liveDoc];
    return saved && [liveDoc, ...saved.filter((s) => s.id !== liveDoc.id)];
  }, [prefs.all, saved, liveDoc]);
  const items = useMemo(() => (sources ? collectFns(sources) : []), [sources]);
  const progress = useMemo(() => (sources ?? []).flatMap((s) => ({ src: s, p: progressOf(s) })).filter((x) => x.p), [sources]);

  // 문서를 여닫는 그림 뽑기: 창과 함께 닫는다. 떠 있는 문서는 창을 연 때의 모습으로
  const [snippets, setSnippets] = useState<Snippets | null>(null);
  const liveRef = useRef(live);
  liveRef.current = live;
  useEffect(() => {
    const s = new Snippets(liveRef.current);
    setSnippets(s);
    return () => s.close();
  }, []);

  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 위에 뜬 태그 창이 먼저 닫힌다
      if (e.key !== "Escape" || document.querySelector(".tag-dialog")) return;
      e.stopPropagation();
      closeRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    const off = onBackPress(() => closeRef.current());
    return () => {
      window.removeEventListener("keydown", onKey, true);
      off();
    };
  }, []);

  const patch = async (it: FnItem, fn: StickerFn) => {
    if (liveDoc && it.docId === liveDoc.id) onPatch?.(it.sticker.id, fn);
    else {
      await saveFn(it, fn);
      load();
    }
  };

  const tags = prefs.tab === "tag";
  const tab = TABS.find((t) => t.kind === prefs.tab) ?? TABS[0];
  const here = items.filter((i) => i.fn.kind === tab.kind);
  const now = here.filter((i) => !isPast(i.fn));
  const past = here.filter((i) => isPast(i.fn));
  const due = tab.kind === "review" ? now.filter((i) => reviewDue(i.fn)) : [];
  const later = tab.kind === "review" ? now.filter((i) => !reviewDue(i.fn)).sort((a, b) => nextReview(a.fn)! - nextReview(b.fn)!) : [];
  const [showPast, setShowPast] = useState(false);
  const count = (k: FnKind) => (k === "done" ? progress.length : items.filter((i) => i.fn.kind === k && (k === "review" ? reviewDue(i.fn) : !isPast(i.fn))).length);

  const [making, setMaking] = useState<string | null>(null);
  const toPdf = async () => {
    if (!snippets || making) return;
    const list = tab.kind === "review" ? [...due, ...later] : now.length ? now : past;
    const name = `${fnMeta(tab.kind).name} 모음`;
    setMaking("0%");
    try {
      const { buildCollectPaper } = await import("../view/collectPaper");
      const sub = `${prefs.all ? "모든 문서" : liveDoc!.title} · ${list.length}곳 · ${new Date().toLocaleDateString("ko-KR")}`;
      const { bytes, sheets } = await buildCollectPaper(list.map((it) => ({ spot: it, source: sourceLabel(it), note: it.fn.note })), snippets, { title: name, sub, color: fnMeta(tab.kind).color, onProgress: (d, n) => setMaking(`${Math.round((d / n) * 100)}%`) });
      await shareOrDownload(new Blob([bytes as BlobPart], { type: "application/pdf" }), `${safeFileName(prefs.all ? "레슨덱" : liveDoc!.title)} ${name}.pdf`);
      showToast(`${name}을 PDF로 만들었습니다 (${list.length}곳 · ${sheets}장)`);
    } catch (err) {
      console.error(err);
      showToast("PDF를 만들지 못했습니다");
    }
    setMaking(null);
  };

  const cards = (list: FnItem[]) => (
    <ul className="cl-list">
      {list.map((it) => (
        <Card key={it.sticker.id} it={it} snippets={snippets} showDoc={prefs.all} onGo={() => onGo({ docId: it.docId, pageId: it.page.id, area: it.area as Area })} onPatch={(fn) => void patch(it, fn)} />
      ))}
    </ul>
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal collect" role="dialog" aria-label="모아 보기" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <strong>
            <Layers size={18} /> 모아 보기
          </strong>
          {live && (
            <div className="cl-scope" role="radiogroup" aria-label="범위">
              <button role="radio" aria-checked={!prefs.all} onClick={() => choose({ all: false })}>
                이 문서
              </button>
              <button role="radio" aria-checked={prefs.all} onClick={() => choose({ all: true })}>
                모든 문서
              </button>
            </div>
          )}
          <button className="pp-icon" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="sp-tabs" role="tablist" aria-label="종류">
          <button role="tab" aria-selected={tags} data-tab="tag" onClick={() => choose({ tab: "tag" })}>
            <Tag size={17} /> 태그
          </button>
          {TABS.map((t) => {
            const n = sources ? count(t.kind) : 0;
            return (
              <button key={t.kind} role="tab" aria-selected={!tags && tab.kind === t.kind} data-tab={t.kind} onClick={() => choose({ tab: t.kind })}>
                <img src={fnIcon(t.kind)} alt="" /> {t.kind === "done" ? "진도" : fnMeta(t.kind).name}
                {n > 0 && t.kind !== "done" && <b>{n}</b>}
              </button>
            );
          })}
        </div>
        {tags ? (
          <TagShelf
            sources={sources}
            liveId={liveDoc?.id}
            all={prefs.all}
            title={liveDoc?.title}
            start={tag}
            snippets={snippets}
            onAll={live && (() => choose({ all: true }))}
            onGo={onGo}
            onRetag={onRetag}
            onInsert={onInsert}
            onChanged={load}
          />
        ) : (
          <>
        <div className="cl-body">
          {!sources ? (
            <p className="cl-empty">문서를 훑는 중…</p>
          ) : tab.kind === "done" ? (
            progress.length ? (
              <ul className="cl-progress">
                {progress.map(({ src, p }) => (
                  <li key={src.id}>
                    <strong>{src.title}</strong>
                    <span className="cl-rate">{Math.round((p!.done / p!.total) * 100)}%</span>
                    <span className="cl-bar">
                      <i style={{ width: `${(p!.done / p!.total) * 100}%` }} />
                    </span>
                    <small>
                      {p!.done}/{p!.total}쪽 완료{p!.left.length > 0 && ` · 남은 쪽 ${pageRanges(p!.left)}`}
                    </small>
                    {p!.left.length > 0 && (
                      <button
                        onClick={() => {
                          const shown = src.pages.filter((x) => !src.hidden?.includes(x.id));
                          onGo({ docId: src.id, pageId: shown[p!.left[0] - 1].id });
                        }}
                      >
                        {p!.left[0]}쪽부터 이어서
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="cl-empty">
                <img src={fnIcon("done")} alt="" />
                {tab.empty}
              </p>
            )
          ) : !here.length ? (
            <p className="cl-empty">
              <img src={fnIcon(tab.kind)} alt="" />
              {tab.empty}
              {live && !prefs.all && <button onClick={() => choose({ all: true })}>모든 문서에서 보기</button>}
            </p>
          ) : (
            <>
              {tab.kind === "review" ? (
                <>
                  {due.length > 0 && <h3>오늘 볼 것 {due.length}</h3>}
                  {cards(due)}
                  {later.length > 0 && <h3>다음에 볼 것 {later.length}</h3>}
                  {cards(later)}
                </>
              ) : (
                <>
                  {!now.length && <p className="cl-line">남은 것이 없습니다.</p>}
                  {cards(now)}
                </>
              )}
              {past.length > 0 && (
                <>
                  <button className="cl-past" aria-expanded={showPast} onClick={() => setShowPast((v) => !v)}>
                    <ChevronDown size={16} /> 끝낸 것 {past.length}
                  </button>
                  {showPast && cards(past)}
                </>
              )}
            </>
          )}
        </div>
        {tab.kind !== "done" && here.length > 0 && (
          <footer className="sp-foot">
            <button disabled={!!making} onClick={() => void toPdf()}>
              <FileDown size={18} /> {making ? `PDF 만드는 중 ${making}` : "PDF로"}
            </button>
          </footer>
        )}
          </>
        )}
      </section>
    </div>
  );
}

const sourceLabel = (it: FnItem) => `${it.title} · ${it.pageNo ? `${it.pageNo}쪽` : "숨긴 쪽"}`;
/** 카드 그림의 폭 (px): 화면 배율까지 */
const CARD_W = 560;

function Card({ it, snippets, showDoc, onGo, onPatch }: { it: FnItem; snippets: Snippets | null; showDoc: boolean; onGo: () => void; onPatch: (fn: StickerFn) => void }) {
  const ref = useRef<HTMLLIElement>(null);
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const { fn, area } = it;
  // 보일 때 그린다 (문서를 여는 것이 무겁다)
  useEffect(() => {
    const el = ref.current;
    if (!el || !snippets) return;
    let on = true;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        void snippets.image({ docId: it.docId, page: { id: it.page.id }, area }, CARD_W).then((u) => on && setUrl(u));
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => {
      on = false;
      io.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snippets, it.docId, it.page.id, area.x, area.y, area.w, area.h]);
  const meta = fnMeta(fn.kind);
  const next = nextReview(fn);
  return (
    <li ref={ref} className={isPast(fn) ? "past" : undefined}>
      <button className="cl-art" onClick={onGo} aria-label={`${sourceLabel(it)}으로 가기`}>
        {url ? <img src={url} alt="" draggable={false} /> : <span className={url === null ? "cl-none" : "cl-wait"}>{url === null ? "그림을 만들지 못했습니다" : ""}</span>}
      </button>
      {fn.note && <p>{fn.note}</p>}
      <div className="cl-meta">
        <button onClick={onGo}>{showDoc ? sourceLabel(it) : it.pageNo ? `${it.pageNo}쪽` : "숨긴 쪽"}</button>
        <small>{fn.kind === "review" && next !== null && !reviewDue(fn) ? dayLabel(next) : dayLabel(fn.done ?? fn.at)}</small>
        {meta.doneLabel && (
          <button className="cl-do" aria-pressed={!!fn.done} onClick={() => onPatch({ ...fn, done: fn.done ? undefined : Date.now() })}>
            {fn.done ? <Undo2 size={15} /> : <Check size={15} />} {fn.done ? "되돌리기" : meta.doneLabel}
          </button>
        )}
        {fn.kind === "review" && next !== null && reviewDue(fn) && (
          <button className="cl-do" onClick={() => onPatch(reviewed(fn))}>
            <Check size={15} /> 복습함
          </button>
        )}
      </div>
    </li>
  );
}

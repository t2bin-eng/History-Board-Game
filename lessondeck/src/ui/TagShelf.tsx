import { Check, FileDown, ListChecks, Plus, Tag } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { collectTagged, knownTags, objectTagText, pickTagged, tagCounts, TAGGED_KINDS, tagsToast, type TagItem, type TaggedKind, type TagSource } from "../doc/objectTags";
import { safeFileName, shareOrDownload } from "../lib/files";
import type { Place } from "../lib/goTo";
import { showToast } from "../lib/platform";
import { saveTags } from "../store/tagStore";
import type { Snippets } from "../view/snippets";
import { TagDialog } from "./DocDialogs";

// 모아 보기의 "태그" 칸 (v1.11, SPEC 6장 "태그로 모아 보기"): 글상자·그림·팝업 그림·동영상·수식을 붙인 태그로 모은다

/** 한 번에 보이는 카드 수 (더 보기로 이만큼씩) */
const STEP = 60;
const CARD_W = 560;
const kindName = (k: TaggedKind) => TAGGED_KINDS.find((x) => x.kind === k)!.name;

interface Props {
  sources: TagSource[] | null;
  /** 편집 화면에 떠 있는 문서 (그 문서의 태그는 onRetag로) */
  liveId?: string;
  all: boolean;
  /** 이 문서만 볼 때의 이름 */
  title?: string;
  /** 처음 고른 태그 */
  start?: string;
  snippets: Snippets | null;
  onAll?: () => void;
  onGo: (to: Place) => void;
  onRetag?: (ids: ReadonlySet<string>, add: string[], remove: string[]) => void;
  /** 지금 쪽에 넣기 (편집 화면에서만) */
  onInsert?: (it: TagItem) => void;
  /** 다른 문서의 태그를 고친 뒤 */
  onChanged: () => void;
}

export function TagShelf({ sources, liveId, all, title, start, snippets, onAll, onGo, onRetag, onInsert, onChanged }: Props) {
  const items = useMemo(() => (sources ? collectTagged(sources) : []), [sources]);
  const [picked, setPicked] = useState<string[]>(start ? [start] : []);
  const [bareOn, setBare] = useState(false);
  const [kind, setKind] = useState<TaggedKind | null>(null);
  const [shown, setShown] = useState(STEP);
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [editing, setEditing] = useState<TagItem[] | null>(null);

  const everything = useMemo(() => tagCounts(items), [items]);
  const bareCount = useMemo(() => items.filter((i) => !i.tags.length).length, [items]);
  // 고른 태그가 없어지면(마지막 것을 떼면) 고르지 않은 것으로
  const tags = picked.filter((t) => everything.some((x) => x.tag === t));
  const bare = bareOn && bareCount > 0;
  const base = useMemo(() => pickTagged(items, { tags, bare }), [items, bare, tags.join("\n")]); // eslint-disable-line react-hooks/exhaustive-deps
  /** 고른 태그와 함께 붙은 것은 더 좁히고(남은 수), 함께 붙은 곳이 없는 태그는 흐리게 — 누르면 그 태그로 바꾼다 */
  const together = new Map((bare || !tags.length ? everything : tagCounts(base)).map((t) => [t.tag, t.count]));
  const kinds = TAGGED_KINDS.map((k) => ({ ...k, count: base.filter((i) => i.kind === k.kind).length })).filter((k) => k.count);
  const kindOn = kinds.length > 1 && kinds.some((k) => k.kind === kind) ? kind : null;
  const list = kindOn ? base.filter((i) => i.kind === kindOn) : base;
  const tagged = items.length - bareCount;

  const look = (next: { tags?: string[]; bare?: boolean; kind?: TaggedKind | null }) => {
    if (next.tags) setPicked(next.tags);
    setBare(next.bare ?? false);
    if (next.kind !== undefined) setKind(next.kind);
    setShown(STEP);
    setChosen((c) => c && new Set());
  };

  const save = async (add: string[], remove: string[]) => {
    const of = editing!;
    setEditing(null);
    setChosen(null);
    const byDoc = new Map<string, Set<string>>();
    for (const it of of) byDoc.set(it.docId, (byDoc.get(it.docId) ?? new Set()).add(it.id));
    try {
      for (const [docId, ids] of byDoc) {
        if (docId === liveId) onRetag?.(ids, add, remove);
        else await saveTags(docId, ids, add, remove);
      }
      showToast(`${of.length > 1 ? `${of.length}개에 ` : ""}${tagsToast(add, remove)}`);
    } catch (err) {
      console.error(err);
      showToast("태그를 저장하지 못했습니다");
    }
    onChanged();
  };

  const [making, setMaking] = useState<string | null>(null);
  const toPdf = async () => {
    if (!snippets || making) return;
    const name = bare ? "태그 없는 자료" : tags.length ? tags.map((t) => `#${t}`).join(" ") : "태그한 자료";
    const from = all ? "모든 문서" : (title ?? "");
    setMaking("0%");
    try {
      const { buildCollectPaper } = await import("../view/collectPaper");
      const { bytes, sheets } = await buildCollectPaper(
        list.map((it) => ({ spot: spotOf(it), source: sourceLabel(it), w: it.sticker?.popup ? it.sticker.w : undefined })),
        snippets,
        { title: name, sub: `${from} · ${list.length}개 · ${new Date().toLocaleDateString("ko-KR")}`, color: "#e8590c", onProgress: (d, n) => setMaking(`${Math.round((d / n) * 100)}%`) },
      );
      await shareOrDownload(new Blob([bytes as BlobPart], { type: "application/pdf" }), `${safeFileName(`${all ? "레슨덱" : title} ${name}`)}.pdf`);
      showToast(`PDF로 만들었습니다 (${list.length}개 · ${sheets}장)`);
    } catch (err) {
      console.error(err);
      showToast("PDF를 만들지 못했습니다");
    }
    setMaking(null);
  };

  if (!sources) return <p className="cl-empty">문서를 훑는 중…</p>;
  const flip = (id: string) =>
    setChosen((c) => {
      const next = new Set(c);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const marked = chosen ? list.filter((i) => chosen.has(i.id)) : [];

  return (
    <>
      {(everything.length > 0 || bareCount > 0) && (
        <div className="ts-tags" role="group" aria-label="태그 고르기">
          {everything.map(({ tag, count }) => {
            const on = !bare && tags.includes(tag);
            const left = together.get(tag);
            return (
              <button key={tag} className={`ts-tag${left ? "" : " apart"}`} aria-pressed={on} onClick={() => look({ tags: bare || !left ? [tag] : on ? tags.filter((t) => t !== tag) : [...tags, tag] })}>
                #{tag} <b>{left ?? count}</b>
              </button>
            );
          })}
          {bareCount > 0 && (
            <button className="ts-tag bare" aria-pressed={bare} onClick={() => look({ tags: [], bare: !bare })}>
              태그 없음 <b>{bareCount}</b>
            </button>
          )}
        </div>
      )}
      {kinds.length > 1 && (
        <div className="ts-kinds" role="radiogroup" aria-label="종류">
          <button role="radio" aria-checked={!kindOn} onClick={() => look({ kind: null, bare })}>
            전체
          </button>
          {kinds.map((k) => (
            <button key={k.kind} role="radio" aria-checked={kindOn === k.kind} onClick={() => look({ kind: k.kind, bare })}>
              {k.name} {k.count}
            </button>
          ))}
        </div>
      )}
      <div className="cl-body">
        {!list.length ? (
          <div className="cl-empty">
            <Tag size={44} strokeWidth={1.4} />
            <span>
              {tagged ? "이 태그가 붙은 자료가 없습니다." : "글상자·그림·팝업 그림을 길게 눌러 ‘태그’를 붙이면 여기에 모입니다."}
            </span>
            {bareCount > 0 && !tagged && (
              <button
                onClick={() => {
                  look({ tags: [], bare: true });
                  setChosen(new Set());
                }}
              >
                자료 {bareCount}개에서 골라 태그 붙이기
              </button>
            )}
            {!all && onAll && <button onClick={onAll}>모든 문서에서 보기</button>}
          </div>
        ) : (
          <>
            <ul className={`cl-list ts-list${chosen ? " picking" : ""}`}>
              {list.slice(0, shown).map((it) => (
                <Card
                  key={it.id}
                  it={it}
                  snippets={snippets}
                  showDoc={all}
                  chosen={chosen ? chosen.has(it.id) : null}
                  onPress={async () => {
                    if (chosen) flip(it.id);
                    else onGo({ docId: it.docId, pageId: it.page.id, area: (await snippets?.area(spotOf(it))) ?? undefined });
                  }}
                  onTag={() => setEditing([it])}
                  onInsert={onInsert && (() => onInsert(it))}
                />
              ))}
            </ul>
            {list.length > shown && (
              <button className="ts-more" onClick={() => setShown((n) => n + STEP)}>
                더 보기 ({list.length - shown}개 남음)
              </button>
            )}
          </>
        )}
      </div>
      {list.length > 0 && (
        <footer className="sp-foot ts-foot">
          {chosen ? (
            <>
              <button onClick={() => setChosen(null)}>그만</button>
              <button onClick={() => setChosen(marked.length === list.length ? new Set() : new Set(list.map((i) => i.id)))}>{marked.length === list.length ? "모두 풀기" : "모두 고르기"}</button>
              <button className="primary" disabled={!marked.length} onClick={() => setEditing(marked)}>
                <Tag size={18} /> {marked.length ? `${marked.length}개에 태그` : "태그 붙일 것을 누르세요"}
              </button>
            </>
          ) : (
            <>
              <button onClick={() => setChosen(new Set())}>
                <ListChecks size={18} /> 여러 개 고르기
              </button>
              <button disabled={!!making} onClick={() => void toPdf()}>
                <FileDown size={18} /> {making ? `PDF 만드는 중 ${making}` : "PDF로"}
              </button>
            </>
          )}
        </footer>
      )}
      {editing &&
        createPortal(
          <TagDialog
            titles={editing.map((i) => kindName(i.kind))}
            docTags={editing.map((i) => i.tags)}
            known={knownTags(everything.map((t) => t.tag))}
            about={objectTagText(editing.length === 1 ? kindName(editing[0].kind) : `자료 ${editing.length}개`, editing.length > 1)}
            onClose={() => setEditing(null)}
            onSave={(add, remove) => void save(add, remove)}
          />,
          document.body,
        )}
    </>
  );
}

const spotOf = (it: TagItem) => ({ docId: it.docId, page: { id: it.page.id }, item: it.id });
const pageLabel = (it: TagItem) => (it.pageNo ? `${it.pageNo}쪽` : "숨긴 쪽");
const sourceLabel = (it: TagItem) => `${it.title} · ${pageLabel(it)}`;

function Card({ it, snippets, showDoc, chosen, onPress, onTag, onInsert }: { it: TagItem; snippets: Snippets | null; showDoc: boolean; chosen: boolean | null; onPress: () => void; onTag: () => void; onInsert?: () => void }) {
  const ref = useRef<HTMLLIElement>(null);
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  // 보일 때 그린다 (문서를 여는 것이 무겁다)
  useEffect(() => {
    const el = ref.current;
    if (!el || !snippets) return;
    let on = true;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        void snippets.image({ docId: it.docId, page: { id: it.page.id }, item: it.id }, CARD_W).then((u) => on && setUrl(u));
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => {
      on = false;
      io.disconnect();
    };
  }, [snippets, it.docId, it.page.id, it.id]);
  const where = showDoc ? sourceLabel(it) : pageLabel(it);
  return (
    <li ref={ref} className={chosen ? "chosen" : undefined}>
      <button className="cl-art" onClick={onPress} aria-pressed={chosen ?? undefined} aria-label={chosen === null ? `${sourceLabel(it)}의 ${kindName(it.kind)}으로 가기` : `${sourceLabel(it)}의 ${kindName(it.kind)} 고르기`}>
        {url ? <img src={url} alt="" draggable={false} /> : <span className={url === null ? "cl-none" : "cl-wait"}>{url === null ? "그림을 만들지 못했습니다" : ""}</span>}
        {chosen !== null && <i className="ts-check">{chosen && <Check size={16} strokeWidth={3} />}</i>}
      </button>
      {it.tags.length > 0 && <p className="ts-names">{it.tags.map((t) => `#${t}`).join(" ")}</p>}
      <div className="cl-meta">
        <span className="ts-where">
          {where} · {kindName(it.kind)}
        </span>
        {chosen === null && (
          <span className="ts-acts">
            <button className="cl-do" onClick={onTag} aria-label="태그 고치기">
              <Tag size={15} />
            </button>
            {onInsert && (
              <button className="cl-do" onClick={onInsert} title="지금 보던 쪽에 하나 더 넣기">
                <Plus size={15} /> 이 쪽에 넣기
              </button>
            )}
          </span>
        )}
      </div>
    </li>
  );
}

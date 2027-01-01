import { ArrowRight, ChevronDown, Eye, FileDown, GitCommitHorizontal, Link2, MapPin, MoreHorizontal, Plus, Trash2, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { byTime, dayText, dropOwn, ghosts, regionColor, regionInfo, REGIONS, spotLabel, whenText, withFix, withLink, withOut, withOwn, yearLabel, type EventFix, type OwnEvent, type Region, type Spot, type TimeEvent, type TimeLink } from "../doc/timeline";
import { groupYears } from "../doc/timelineView";
import { newId } from "../doc/types";
import { safeFileName, shareOrDownload } from "../lib/files";
import type { Place } from "../lib/goTo";
import { onBackPress } from "../lib/nativeShell";
import { showToast } from "../lib/platform";
import { Snippets, type LiveDoc } from "../view/snippets";
import { docsOf, LANES_MAX, lanesOf, linkedTo, LinkLines, RegionDots, SpotArt, type Hide } from "./timelineBits";
import { TimelineForm, type FormValue, type TimeDraft } from "./TimelineForm";
import { TimelineMap } from "./TimelineMap";
import { TimelineOrder } from "./TimelineOrder";
import { useTimeline, type PatchTimeline } from "./useTimeline";

// 살아 있는 연표 (v1.13, SPEC 6장): 노트에 적힌 연도와 사건이 저절로 모인다. 흐름 · 나라별 · 지도 · 순서 맞추기

const KEY = "lessondeck.timeline";
const TABS = [
  { id: "flow", name: "흐름" },
  { id: "side", name: "나라별" },
  { id: "map", name: "지도" },
  { id: "order", name: "순서 맞추기" },
] as const;
type Tab = (typeof TABS)[number]["id"];
interface Prefs {
  all: boolean;
  tab: Tab;
  hide: Hide;
  /** 같은 때 다른 나라 */
  ref: boolean;
}

export function parseTimePrefs(raw: string | null): Prefs {
  let v: Partial<Record<keyof Prefs, unknown>> = {};
  try {
    v = (JSON.parse(raw ?? "null") as typeof v | null) ?? {};
  } catch {
    // 처음처럼
  }
  return { all: v.all === true, tab: TABS.find((t) => t.id === v.tab)?.id ?? "flow", hide: v.hide === "y" || v.hide === "t" ? v.hide : "", ref: v.ref === true };
}
const loadPrefs = () => {
  try {
    return parseTimePrefs(localStorage.getItem(KEY));
  } catch {
    return parseTimePrefs(null);
  }
};

interface Props {
  /** 편집 화면에 떠 있는 문서와 보던 쪽. 없으면(홈) 모든 문서만 */
  live?: LiveDoc;
  pageId?: string;
  /** 필기 자리를 고르고 돌아왔을 때 이어서 쓸 것 */
  draft?: TimeDraft;
  onPatch?: PatchTimeline;
  /** 쪽에서 필기 자리 고르기 */
  onPick?: (d: TimeDraft) => void;
  onGo: (to: Place) => void;
  onClose: () => void;
}

const NEW: TimeDraft = { t: "", when: "", r: [], p: "" };
const draftOf = (e: TimeEvent): TimeDraft => ({ ...(e.own ? { id: e.own.id } : {}), t: e.t, when: whenText(e), r: e.r, p: e.p ?? "", ...(e.own && e.spots[0] ? { spot: e.spots[0] } : {}) });

export default function TimelineDialog({ live, pageId, draft, onPatch, onPick, onGo, onClose }: Props) {
  const [prefs, setPrefs] = useState(() => {
    const p = loadPrefs();
    return draft ? { ...p, tab: "flow" as Tab } : p;
  });
  const choose = (patch: Partial<Prefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(live ? next : { ...next, all: loadPrefs().all }));
    } catch {
      // 기억하지 못해도 이번에는 된다
    }
  };
  const all = !live || prefs.all;
  const { timeline, left, edit } = useTimeline(live?.doc, all, onPatch);
  const [only, setOnly] = useState<Region | null>(null);
  const [adding, setAdding] = useState<TimeDraft | null>(draft && !draft.id ? draft : null);
  const [open, setOpen] = useState<string | null>(draft?.id ? `own:${draft.id}` : null);
  /** 원인·결과로 이을 한쪽 */
  const [linking, setLinking] = useState<TimeEvent | null>(null);
  /** 담을지 묻는 참고 사건 */
  const [ghost, setGhost] = useState<TimeEvent | null>(null);
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const peek = (k: string) => setSeen((s) => new Set(s).add(k));

  const events = useMemo(() => (timeline?.events ?? []).filter((e) => !only || e.r.includes(only)), [timeline, only]);
  const links = timeline?.links ?? [];
  const regions = useMemo(() => REGIONS.filter((r) => timeline?.events.some((e) => e.r.includes(r.id))), [timeline]);
  const showDoc = all;

  // 문서를 여닫는 그림 뽑기: 창과 함께 닫는다
  const [snippets, setSnippets] = useState<Snippets | null>(null);
  const liveRef = useRef(live);
  liveRef.current = live;
  useEffect(() => {
    const s = new Snippets(liveRef.current);
    setSnippets(s);
    return () => s.close();
  }, []);

  // 뒤로: 열어 둔 칸부터
  const back = () => {
    if (linking) setLinking(null);
    else if (ghost) setGhost(null);
    else if (adding) setAdding(null);
    else if (open) setOpen(null);
    else onClose();
  };
  const backRef = useRef(back);
  backRef.current = back;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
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

  const go = useCallback((s: Spot) => onGo({ docId: s.docId, pageId: s.pageId, area: s.area }), [onGo]);
  const press = (e: TimeEvent) => {
    if (linking) {
      if (linking.key === e.key) return;
      const [from, to] = byTime(linking, e) <= 0 ? [linking, e] : [e, linking];
      setLinking(null);
      const doc = live && all === false ? live.doc.id : (docsOf(from).find((d) => docsOf(to).includes(d)) ?? docsOf(from)[0]);
      edit([doc], (p) => withLink(p, from.key, to.key, true));
      setOpen(from.key);
      showToast(`‘${from.t}’ → ‘${to.t}’ 이었습니다`, { label: "실행 취소", run: () => edit([doc], (p) => withLink(p, from.key, to.key, false)) });
      return;
    }
    if (e.ghost) setGhost(e);
    else if (e.spots[0]) go(e.spots[0]);
    else {
      choose({ tab: "flow" });
      setOpen(e.key);
    }
  };

  const liveId = live?.doc.id;
  const addOwn = (o: OwnEvent) => {
    if (!liveId) return;
    edit([liveId], (p) => withOwn(p, o));
    setOnly(null);
  };
  const saveNew = (v: FormValue, d: TimeDraft) => {
    addOwn({ id: newId("ev"), ...ownValue(v), ...(d.spot && d.spot.docId === liveId ? { page: d.spot.pageId, ...(d.spot.area ? { area: d.spot.area } : {}) } : {}) });
    setAdding(null);
    showToast(`‘${v.t}’ 연표에 넣었습니다`);
  };
  const saveEdit = (e: TimeEvent, v: FormValue, d: TimeDraft) => {
    if (e.own) {
      const { id, docId } = e.own;
      edit([docId], (p) => withOwn(p, { id, ...ownValue(v), ...(d.spot ? { page: d.spot.pageId, ...(d.spot.area ? { area: d.spot.area } : {}) } : {}) }));
    } else {
      const fix: EventFix = {
        ...(v.t !== e.t ? { t: v.t } : {}),
        ...(v.y !== e.y ? { y: v.y } : {}),
        ...(v.y2 !== e.y2 ? { y2: v.y2 ?? 0 } : {}),
        ...(v.m !== e.m ? { m: v.m ?? 0 } : {}),
        ...(v.d !== e.d ? { d: v.d ?? 0 } : {}),
        ...(v.r.join() !== e.r.join() ? { r: v.r } : {}),
        ...(v.p !== (e.p ?? "") ? { p: v.p } : {}),
      };
      if (Object.keys(fix).length) edit(docsOf(e), (p) => withFix(p, e.key, fix));
    }
    setOpen(null);
  };
  const remove = (e: TimeEvent) => {
    setOpen(null);
    const docs = docsOf(e);
    if (e.own) {
      const { id } = e.own;
      let was: OwnEvent | undefined;
      let cut: [string, string][] = [];
      edit(docs, (p) => {
        was = p.own?.find((o) => o.id === id) ?? was;
        cut = p.links?.filter((l) => l.includes(e.key)) ?? cut;
        return dropOwn(p, id);
      });
      showToast(`‘${e.t}’ 지웠습니다`, { label: "실행 취소", run: () => was && edit(docs, (p) => ({ ...withOwn(p, was!), links: [...(p.links ?? []), ...cut] })) });
      return;
    }
    edit(docs, (p) => withOut(p, e.key, true));
    showToast(`‘${e.t}’ 연표에서 뺐습니다`, { label: "실행 취소", run: () => edit(docs, (p) => withOut(p, e.key, false)) });
  };
  const unlink = (l: TimeLink) => edit(l.docs ?? [], (p) => withLink(p, l.from, l.to, false));

  const tab = prefs.tab;
  const extra = useMemo(() => (prefs.ref && tab === "side" && timeline ? ghosts(timeline.events).filter((g) => !only || g.r.includes(only)) : []), [prefs.ref, tab, timeline, only]);

  const [making, setMaking] = useState(false);
  const toPdf = async () => {
    if (making) return;
    setMaking(true);
    const title = all ? "연표" : `${live!.doc.title} 연표`;
    try {
      const { buildTimelinePaper } = await import("../view/timelinePaper");
      const { bytes, sheets } = await buildTimelinePaper({ title, sub: `사건 ${events.length}개 · ${new Date().toLocaleDateString("ko-KR")}`, tab: tab === "side" ? "side" : "flow", hide: prefs.hide, events, extra, links, showDoc });
      await shareOrDownload(new Blob([bytes as BlobPart], { type: "application/pdf" }), `${safeFileName(title)}${prefs.hide ? " 빈칸" : ""}.pdf`);
      showToast(`연표를 PDF로 만들었습니다 (${sheets}장)`);
    } catch (err) {
      console.error(err);
      showToast("PDF를 만들지 못했습니다");
    }
    setMaking(false);
  };

  // 창을 열면 보던 쪽의 사건부터
  const body = useRef<HTMLDivElement>(null);
  const landed = useRef(false);
  const ready = !!timeline && !left;
  useEffect(() => {
    if (landed.current || !ready) return;
    landed.current = true;
    const at = open ? body.current?.querySelector(`[data-key="${CSS.escape(open)}"]`) : body.current?.querySelector(".tl-ev.here");
    const top = at?.closest(".tl-year") ?? at;
    if (top && body.current) body.current.scrollTop += top.getBoundingClientRect().top - body.current.getBoundingClientRect().top - 40;
  });

  const empty = !!timeline && !left && !timeline.events.length;
  const mask = { hide: prefs.hide, seen, peek };
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal timeline" role="dialog" aria-label="연표" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <strong>
            <GitCommitHorizontal size={19} /> 연표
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
          {left > 0 && <span className="tl-reading">PDF {left}개 읽는 중…</span>}
          <button className="pp-icon" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="tl-bar">
          <div className="sp-tabs" role="tablist" aria-label="보기">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} data-tab={t.id} onClick={() => (choose({ tab: t.id }), setLinking(null))}>
                {t.name}
              </button>
            ))}
          </div>
          {(tab === "flow" || tab === "side") && !empty && (
            <label className="wb-pick">
              <select aria-label="가리기" value={prefs.hide} onChange={(e) => (choose({ hide: e.target.value as Hide }), setSeen(new Set()))}>
                <option value="">가리지 않기</option>
                <option value="y">연도 가리기</option>
                <option value="t">사건 가리기</option>
              </select>
              <ChevronDown size={15} />
            </label>
          )}
        </div>
        {!empty && (regions.length > 1 || tab === "side") && (
          <div className="tl-regions filter" role="group" aria-label="나라로 거르기">
            {regions.map((r) => (
              <button key={r.id} aria-pressed={only === r.id} style={{ "--c": r.color } as CSSProperties} onClick={() => setOnly(only === r.id ? null : r.id)}>
                {r.name}
              </button>
            ))}
            {tab === "side" && (
              <button className="tl-ref" aria-pressed={prefs.ref} onClick={() => choose({ ref: !prefs.ref })}>
                같은 때 다른 나라
              </button>
            )}
          </div>
        )}
        {linking && (
          <p className="tl-banner" role="status">
            <Link2 size={16} /> <span>‘{linking.t}’의 원인이나 결과가 된 사건을 누르세요</span>
            <button onClick={() => setLinking(null)}>취소</button>
          </p>
        )}
        {adding && <TimelineForm draft={adding} own snippets={snippets} onSave={saveNew} onPick={onPick} onCancel={() => setAdding(null)} />}
        <div className={`tl-body ${tab}`} ref={body}>
          {!timeline ? (
            <p className="cl-empty">문서를 훑는 중…</p>
          ) : empty ? (
            <div className="cl-empty">
              <EmptyArt />
              <span>
                글상자나 PDF에 <b>1840년 아편 전쟁</b>처럼 연도와 사건이 적혀 있으면 여기에 저절로 모입니다. 손글씨는 읽지 못하니 직접 넣어 주세요.
              </span>
              {live && !prefs.all && <button onClick={() => choose({ all: true })}>모든 문서에서 보기</button>}
            </div>
          ) : tab === "flow" ? (
            <Flow
              events={events}
              links={links}
              out={only ? [] : timeline.out}
              pageId={pageId}
              liveId={liveId}
              showDoc={showDoc}
              mask={mask}
              open={open}
              linking={linking?.key}
              snippets={snippets}
              onOpen={(k) => setOpen(open === k ? null : k)}
              onPress={press}
              onGo={go}
              panel={(e) => (
                <Panel
                  e={e}
                  draft={draft?.id && draft.id === e.own?.id ? draft : draftOf(e)}
                  names={timeline.events}
                  links={links}
                  snippets={snippets}
                  onSave={(v, d) => saveEdit(e, v, d)}
                  onPick={e.own?.docId === liveId ? onPick : undefined}
                  onCancel={() => setOpen(null)}
                  onLink={() => setLinking(e)}
                  onUnlink={unlink}
                  onRemove={() => remove(e)}
                />
              )}
              onRestore={(o) => edit(o.docs, (p) => withOut(p, o.key, false))}
            />
          ) : tab === "side" ? (
            <Side events={events} extra={extra} links={links} only={only} mask={mask} onPress={press} />
          ) : tab === "map" ? (
            <TimelineMap events={events} links={links} showDoc={showDoc} onPress={press} />
          ) : (
            <TimelineOrder key={`${all}:${only}`} events={events} onPress={press} />
          )}
        </div>
        {ghost && (
          <p className="tl-banner ghost" role="status">
            <span>
              <b>{yearLabel(ghost)}</b> {ghost.t} <small>{ghost.r.map((r) => regionInfo(r)?.name).join(" · ")} · 앱에 든 참고 사건</small>
            </span>
            {live && (
              <button
                onClick={() => {
                  const { y, y2, m, d, t, r, p } = ghost;
                  addOwn({ id: newId("ev"), ...ownValue({ y, y2, m, d, t, r, p: p ?? "" }) });
                  setGhost(null);
                  showToast(`‘${t}’ 내 연표에 담았습니다`);
                }}
              >
                내 연표에 담기
              </button>
            )}
            <button aria-label="닫기" onClick={() => setGhost(null)}>
              <X size={16} />
            </button>
          </p>
        )}
        {(tab === "flow" || tab === "side" || empty) && (
          <footer className="sp-foot">
            {live && !adding && (
              <button
                onClick={() => {
                  setOpen(null);
                  setAdding(NEW);
                }}
              >
                <Plus size={18} /> 사건 넣기
              </button>
            )}
            {events.length > 0 && (
              <button disabled={making} onClick={() => void toPdf()}>
                <FileDown size={18} /> {making ? "PDF 만드는 중…" : prefs.hide ? "빈칸 PDF로" : "PDF로"}
              </button>
            )}
          </footer>
        )}
      </section>
    </div>
  );
}

/** 문서에 적을 값: 빈 것은 빼고 */
const ownValue = ({ y, y2, m, d, t, r, p }: FormValue): Omit<OwnEvent, "id"> => ({ y, ...(y2 ? { y2 } : {}), ...(m ? { m } : {}), ...(d ? { d } : {}), t, ...(r.length ? { r } : {}), ...(p ? { p } : {}) });

function EmptyArt() {
  return (
    <svg className="tl-empty-art" viewBox="0 0 240 88" width="240" aria-hidden="true">
      <path d="M22 44H218" />
      <circle cx="58" cy="44" r="7" />
      <circle cx="120" cy="44" r="7" />
      <circle cx="182" cy="44" r="7" />
      <path className="ink" d="M40 22q6-10 12 0t12 0t12 0M102 68q6-10 12 0t12 0t12 0M164 22q6-10 12 0t12 0t12 0" />
    </svg>
  );
}

interface Mask {
  hide: Hide;
  seen: ReadonlySet<string>;
  peek: (k: string) => void;
}

// ── 흐름 ──

function Flow({ events, links, out, pageId, liveId, showDoc, mask, open, linking, snippets, onOpen, onPress, onGo, panel, onRestore }: { events: readonly TimeEvent[]; links: readonly TimeLink[]; out: { key: string; t: string; y: number; docs: string[] }[]; pageId?: string; liveId?: string; showDoc: boolean; mask: Mask; open: string | null; linking?: string; snippets: Snippets | null; onOpen: (key: string) => void; onPress: (e: TimeEvent) => void; onGo: (s: Spot) => void; panel: (e: TimeEvent) => React.ReactNode; onRestore: (o: { key: string; docs: string[] }) => void }) {
  const groups = useMemo(() => groupYears(events), [events]);
  const [showOut, setShowOut] = useState(false);
  const host = useRef<HTMLOListElement>(null);
  const here = useMemo(() => {
    const at = new Map(events.map((e, i) => [e.key, i]));
    return links.filter((l) => at.has(l.from) && at.has(l.to)).map((l) => ({ key: `${l.from}>${l.to}`, a: at.get(l.from)!, b: at.get(l.to)! }));
  }, [events, links]);
  const lanes = here.length ? Math.min(LANES_MAX, Math.max(...lanesOf(here).values()) + 1) : 0;
  if (!events.length) return <p className="cl-empty">고른 나라의 사건이 없습니다.</p>;
  return (
    <>
      <ol className="tl-flow" ref={host} style={{ paddingRight: lanes ? 18 + lanes * 13 : 0 }}>
        {groups.map((g) => {
          const covered = mask.hide === "y" && !mask.seen.has(g.key);
          return (
            <li key={g.key} className="tl-year">
              {g.gap >= 15 && !mask.hide && <span className="tl-gap">{g.gap}년 뒤</span>}
              <div className="tl-when">
                {covered ? (
                  <button className="tl-mask" aria-label="연도 보기" onClick={() => mask.peek(g.key)}>
                    <Eye size={15} />
                  </button>
                ) : (
                  <b className={g.label.length > 6 ? "long" : undefined}>{g.label}</b>
                )}
              </div>
              <ul>
                {g.events.map((e) => {
                  const shut = mask.hide === "t" && !mask.seen.has(e.key);
                  const own = yearLabel(e);
                  const small = covered ? "" : [own !== g.label ? own : "", dayText(e)].filter(Boolean).join(" · ");
                  const mine = !!pageId && e.spots.some((s) => s.pageId === pageId && s.docId === liveId);
                  return (
                    <li key={e.key} className={`tl-ev${open === e.key ? " open" : ""}${mine ? " here" : ""}${linking === e.key ? " linking" : ""}`} data-key={e.key} style={{ "--c": regionColor(e.r) } as CSSProperties}>
                      <div className="tl-line">
                        {shut ? (
                          <button className="tl-mask name" aria-label="사건 보기" onClick={() => mask.peek(e.key)}>
                            <Eye size={15} />
                          </button>
                        ) : (
                          <button className="tl-name" onClick={() => onPress(e)}>
                            <b>{e.t}</b>
                            {(small || e.p) && (
                              <small>
                                {small}
                                {e.p && (
                                  <span>
                                    <MapPin size={12} /> {e.p}
                                  </span>
                                )}
                              </small>
                            )}
                          </button>
                        )}
                        <RegionDots r={e.r} />
                        <Pages spots={e.spots} showDoc={showDoc} now={mine ? pageId : undefined} onGo={onGo} />
                        <button className="tl-more" aria-label={`${shut ? "가린 사건" : e.t} 고치기`} aria-expanded={open === e.key} onClick={() => onOpen(e.key)}>
                          <MoreHorizontal size={18} />
                        </button>
                      </div>
                      {e.own && e.spots[0]?.area && !shut && <SpotArt spot={e.spots[0]} snippets={snippets} width={480} label={`${e.t} 필기로 가기`} onClick={() => onGo(e.spots[0])} />}
                      {open === e.key && panel(e)}
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
        <LinkLines host={host} links={links} gutter focus={open ?? undefined} sign={events} />
      </ol>
      {out.length > 0 && (
        <div className="tl-out">
          <button className="cl-past" aria-expanded={showOut} onClick={() => setShowOut((v) => !v)}>
            <ChevronDown size={16} /> 연표에서 뺀 것 {out.length}
          </button>
          {showOut && (
            <ul>
              {out.map((o) => (
                <li key={o.key}>
                  <b>{yearLabel({ y: o.y })}</b> {o.t}
                  <button onClick={() => onRestore(o)}>
                    <Undo2 size={15} /> 되돌리기
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}

/** 적힌 쪽들. 많으면 앞의 것만 */
function Pages({ spots, showDoc, now, onGo }: { spots: readonly Spot[]; showDoc: boolean; now?: string; onGo: (s: Spot) => void }) {
  const [more, setMore] = useState(false);
  // 한 쪽에 여러 번 적혔으면 한 번만
  const list = spots.filter((s, i) => spots.findIndex((o) => o.docId === s.docId && o.pageId === s.pageId) === i);
  const most = showDoc ? 2 : 4;
  return (
    <span className={`tl-pages${showDoc ? " doc" : ""}`}>
      {(more ? list : list.slice(0, most)).map((s) => (
        <button key={`${s.docId}${s.pageId}`} className={now && s.pageId === now ? "now" : undefined} onClick={() => onGo(s)} title={spotLabel(s, true)}>
          {spotLabel(s, showDoc)}
        </button>
      ))}
      {!more && list.length > most && <button onClick={() => setMore(true)}>+{list.length - most}</button>}
    </span>
  );
}

function Panel({ e, draft, names, links, snippets, onSave, onPick, onCancel, onLink, onUnlink, onRemove }: { e: TimeEvent; draft: TimeDraft; names: readonly TimeEvent[]; links: readonly TimeLink[]; snippets: Snippets | null; onSave: (v: FormValue, d: TimeDraft) => void; onPick?: (d: TimeDraft) => void; onCancel: () => void; onLink: () => void; onUnlink: (l: TimeLink) => void; onRemove: () => void }) {
  const mine = linkedTo(links, e.key);
  return (
    <div className="tl-panel">
      <TimelineForm draft={draft} own={!!e.own} snippets={snippets} onSave={onSave} onPick={onPick} onCancel={onCancel} />
      <div className="tl-panel-foot">
        <button className="tl-btn" onClick={onLink}>
          <Link2 size={16} /> 원인·결과 잇기
        </button>
        {mine.map((l) => {
          const cause = l.to === e.key;
          const other = names.find((x) => x.key === (cause ? l.from : l.to));
          return (
            <span key={`${l.from}>${l.to}`} className="tl-chip">
              {cause ? (
                <>
                  {other?.t} <ArrowRight size={14} />
                </>
              ) : (
                <>
                  <ArrowRight size={14} /> {other?.t}
                </>
              )}
              {l.docs?.length ? (
                <button aria-label={`${other?.t} 끊기`} onClick={() => onUnlink(l)}>
                  <X size={14} />
                </button>
              ) : (
                <small>노트의 화살표</small>
              )}
            </span>
          );
        })}
        <button className="tl-btn danger" onClick={onRemove}>
          <Trash2 size={16} /> {e.own ? "지우기" : "연표에서 빼기"}
        </button>
      </div>
    </div>
  );
}

// ── 나라별 ──

function Side({ events, extra, links, only, mask, onPress }: { events: readonly TimeEvent[]; extra: readonly TimeEvent[]; links: readonly TimeLink[]; only: Region | null; mask: Mask; onPress: (e: TimeEvent) => void }) {
  const all = useMemo(() => [...events, ...extra].sort(byTime), [events, extra]);
  const groups = useMemo(() => groupYears(all), [all]);
  const cols = useMemo(() => {
    const has = REGIONS.filter((r) => (!only || r.id === only) && all.some((e) => e.r.includes(r.id)));
    return [...has.map((r) => ({ id: r.id as Region | null, name: r.name, color: r.color })), ...(!only && all.some((e) => !e.r.length) ? [{ id: null, name: "그 밖", color: regionColor([]) }] : [])];
  }, [all, only]);
  const host = useRef<HTMLDivElement>(null);
  if (!events.length) return <p className="cl-empty">고른 나라의 사건이 없습니다.</p>;
  return (
    <div className="tl-side" ref={host} style={{ minWidth: 74 + cols.length * 148 }}>
      <table>
        <thead>
          <tr>
            <th aria-label="연도" />
            {cols.map((c) => (
              <th key={c.name} style={{ "--c": c.color } as CSSProperties}>
                {c.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const covered = mask.hide === "y" && !mask.seen.has(g.key);
            return (
              <tr key={g.key}>
                <th scope="row">
                  {covered ? (
                    <button className="tl-mask" aria-label="연도 보기" onClick={() => mask.peek(g.key)}>
                      <Eye size={15} />
                    </button>
                  ) : (
                    yearLabel({ y: g.y })
                  )}
                </th>
                {cols.map((c) => (
                  <td key={c.name}>
                    {g.events.map((e) => {
                      const first = only ? e.r.includes(only) : (e.r[0] ?? null) === c.id;
                      if (!first && !(c.id && e.r.includes(c.id))) return null;
                      const shut = mask.hide === "t" && !e.ghost && !mask.seen.has(e.key);
                      const span = !covered && yearLabel(e) !== yearLabel({ y: g.y }) ? yearLabel(e) : "";
                      return (
                        <button
                          key={e.key}
                          className={`tl-cell${e.ghost ? " ghost" : ""}${first ? "" : " also"}${shut ? " shut" : ""}`}
                          data-key={first && !e.ghost ? e.key : undefined}
                          style={{ "--c": regionColor(c.id ? [c.id] : []) } as CSSProperties}
                          aria-label={shut ? "사건 보기" : undefined}
                          onClick={() => (shut ? mask.peek(e.key) : onPress(e))}
                        >
                          {shut ? <Eye size={15} /> : e.t}
                          {!shut && span && <small>{span}</small>}
                        </button>
                      );
                    })}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <LinkLines host={host} links={links} sign={all} />
    </div>
  );
}

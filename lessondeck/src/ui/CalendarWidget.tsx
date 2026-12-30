import { CalendarDays, CalendarPlus, Check, ChevronLeft, ChevronRight, Clock, ExternalLink, FileText, Folder as FolderIco, Link2, ListFilter, Maximize2, NotebookPen, RefreshCw, Settings, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  clock,
  DAY_NAMES,
  dateLabel,
  dayStart,
  daysFrom,
  eventsOn,
  hourRange,
  monthDays,
  nowAndNext,
  placeDay,
  shownCalendars,
  targetOf,
  timeLabel,
  weekStart,
  type CalEvent,
  type DeviceCalendar,
} from "../lib/calendar";
import { openAppSettings, openCalendarApp, setCalendarPrefs, useCalendar, useCalendarPrefs, type CalendarData } from "../lib/calendarSource";
import { onBackPress } from "../lib/nativeShell";
import { showToast } from "../lib/platform";
import type { DocRecord } from "../store/db";
import { infoOf, numberedPages, pageNumber, rowForTitle } from "../store/docInfo";
import { byName, type EventLink, type LibraryView } from "../store/folders";
import { setEventLink } from "../store/library";
import { Dialog } from "./FolderDialogs";

// 홈 캘린더 위젯 (v0.81, SPEC 6장 "캘린더"): 0.60~0.80의 수업 시간표를 대신한다.
// 한 주 줄 + 고른 날의 일정, 크게 보면 주·달 보기. 일정 제목에 문서를 이어 두면 그 시간에 바로 연다

interface OpenProps {
  docs: DocRecord[];
  view: LibraryView;
  /** 폴더에 이은 일정: 그 폴더에서 가장 최근 작업한 문서 */
  recentIn: (folderId: string) => DocRecord | undefined;
  onOpen: (docId: string, pageId?: string) => void;
  onGo: (folderId: string) => void;
  onInfo: (docId: string, cls?: string) => void;
}

const launch = (options: Parameters<typeof openCalendarApp>[0]) =>
  openCalendarApp(options).catch((e: { message?: string }) => showToast(e?.message || "캘린더 앱을 열지 못했습니다"));

/** 새 일정 시각: 오늘이면 다음 정각, 다른 날이면 9시부터 한 시간 */
function newEventAt(day: number, now: number) {
  const begin = day === dayStart(now) ? Math.min(Math.ceil(now / 3_600_000) * 3_600_000, dayStart(day, 1) - 3_600_000) : day + 9 * 3_600_000;
  return { create: true, begin, end: begin + 3_600_000 };
}

/** 일정이 여는 것: 문서(그 반 진도 쪽부터)나 폴더 */
function useLinked({ docs, view, recentIn, onOpen, onGo }: OpenProps) {
  return (title: string) => {
    const target = targetOf(view.lib, title);
    if (!target) return null;
    const folder = target.type === "folder" ? view.folders.get(target.id) : undefined;
    const doc = target.type === "doc" ? docs.find((d) => d.id === target.id) : folder && recentIn(folder.id);
    if (!doc && !folder) return null;
    const row = doc && rowForTitle(infoOf(view.lib, doc.id).rows, title);
    const page = doc && row ? pageNumber(numberedPages(doc.manifest), row.page) : undefined;
    return {
      target,
      doc,
      folder,
      row,
      page,
      name: folder ? (doc ? `${folder.name} › ${doc.title}` : folder.name) : doc!.title,
      open: () => (doc ? onOpen(doc.id, page ? row!.page : undefined) : onGo(folder!.id)),
    };
  };
}

export function CalendarWidget(props: OpenProps) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const today = dayStart(now);
  const [day, setDay] = useState(today);
  // 자정이 지나면 오늘로 (오늘을 보고 있었으면)
  const wasToday = useRef(today);
  useEffect(() => {
    if (wasToday.current === today) return;
    if (day === wasToday.current) setDay(today);
    wasToday.current = today;
  }, [today, day]);

  const from = weekStart(day);
  const days = useMemo(() => daysFrom(from, 7), [from]);
  const cal = useCalendar(from, dayStart(from, 7), true);
  const linked = useLinked(props);
  const [big, setBig] = useState(false);
  const [picked, setPicked] = useState<CalEvent | null>(null);
  const all = eventsOn(cal.events, day);
  // 종일 일정은 목록을 지금 수업으로 내려도 늘 보이게 위에 따로
  const wholeDay = all.filter((e) => e.allDay);
  const list = all.filter((e) => !e.allDay);
  const at = day === today ? nowAndNext(cal.events, now) : { now: [], next: undefined };
  const ready = cal.state === "ready" || cal.state === "loading";

  // 지금(없으면 다음) 일정이 보이게
  const listRef = useRef<HTMLUListElement>(null);
  const focusKey = (at.now[0] ?? at.next)?.key;
  useEffect(() => {
    const ul = listRef.current;
    const li = ul?.querySelector<HTMLElement>("[data-focus]");
    // 바로 앞 일정이 반쯤 걸치지 않게 줄 머리에 맞춘다
    if (ul) ul.scrollTop = li ? li.offsetTop : 0;
  }, [focusKey, day]);

  return (
    <section className="cal-widget" aria-label="캘린더">
      <header className="cal-head">
        <button type="button" className="cal-title" onClick={() => (ready ? setBig(true) : undefined)}>
          <CalendarDays size={16} /> {new Date(day).getMonth() + 1}월
        </button>
        {ready && (
          <span className="cal-tools">
            {day !== today && (
              <button type="button" className="cal-today" onClick={() => setDay(today)}>
                오늘
              </button>
            )}
            <button type="button" aria-label="지난주" title="지난주" onClick={() => setDay(dayStart(day, -7))}>
              <ChevronLeft size={17} />
            </button>
            <button type="button" aria-label="다음 주" title="다음 주" onClick={() => setDay(dayStart(day, 7))}>
              <ChevronRight size={17} />
            </button>
            <button type="button" aria-label="새 일정" title="새 일정 (구글 캘린더)" onClick={() => void launch(newEventAt(day, now))}>
              <CalendarPlus size={16} />
            </button>
            <button type="button" aria-label="크게 보기" title="크게 보기 (주 · 달)" onClick={() => setBig(true)}>
              <Maximize2 size={15} />
            </button>
          </span>
        )}
      </header>
      {ready ? (
        <>
          <div className="cal-week" role="group" aria-label="날짜">
            {days.map((d) => {
              const evs = eventsOn(cal.events, d);
              return (
                <button key={d} type="button" className={`cal-day${d === day ? " on" : ""}${d === today ? " today" : ""}${dayTone(d)}`} aria-pressed={d === day} aria-label={`${dateLabel(d)}, 일정 ${evs.length}개`} onClick={() => setDay(d)}>
                  <small>{DAY_NAMES[new Date(d).getDay()]}</small>
                  <strong>{new Date(d).getDate()}</strong>
                  <span className="cal-dots" aria-hidden="true">
                    {[...new Set(evs.map((e) => e.color))].slice(0, 3).map((c) => (
                      <i key={c} style={{ background: c }} />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
          {wholeDay.length > 0 && (
            <div className="cal-allday" role="group" aria-label="종일 일정">
              {wholeDay.map((e) => (
                <button key={e.key} type="button" className="ev-bar" style={{ "--ev": e.color } as CSSProperties} onClick={() => setPicked(e)}>
                  {e.title}
                </button>
              ))}
            </div>
          )}
          {list.length ? (
            <ul className="cal-list" ref={listRef}>
              {list.map((e) => {
                const live = at.now.includes(e);
                const next = !at.now.length && at.next === e;
                const l = linked(e.title);
                return (
                  <li key={e.key} className={`cal-row${live ? " now" : ""}${day === today && e.end <= now ? " past" : ""}`} data-focus={live || next ? "" : undefined} style={{ "--ev": e.color } as CSSProperties}>
                    <button type="button" className="cal-item" onClick={() => setPicked(e)}>
                      <span className="cal-when">
                        {clock(Math.max(e.start, day))}
                        {e.end > e.start && <small>{clock(Math.min(e.end, dayStart(day, 1)))}</small>}
                      </span>
                      <span className="cal-what">
                        <strong>
                          {(live || next) && <em>{live ? "지금" : "다음"}</em>}
                          {e.title}
                        </strong>
                        {(l || e.place) && <small>{l ? `${l.name}${l.page ? ` · ${l.page}쪽까지 함` : ""}` : e.place}</small>}
                      </span>
                    </button>
                    {l && (
                      <button type="button" className="cal-open" aria-label={`${e.title}: ${l.name} 열기`} onClick={l.open}>
                        열기
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : wholeDay.length ? null : (
            <p className="cal-none">{cal.state === "loading" ? "일정을 읽는 중…" : `${day === today ? "오늘은" : "이날은"} 일정이 없습니다`}</p>
          )}
        </>
      ) : (
        <CalendarHelp cal={cal} />
      )}
      {big && <CalendarDialog {...props} initial={day} now={now} onPick={setPicked} onClose={() => setBig(false)} />}
      {picked && <EventDialog {...props} event={picked} calendars={cal.calendars} onClose={() => setPicked(null)} onDone={() => (setPicked(null), setBig(false))} />}
    </section>
  );
}

const dayTone = (d: number) => (new Date(d).getDay() === 0 ? " sun" : new Date(d).getDay() === 6 ? " sat" : "");

/** 아직 일정을 볼 수 없을 때: 무엇을 하면 되는지 */
function CalendarHelp({ cal }: { cal: CalendarData }) {
  const { state } = cal;
  return (
    <div className="cal-help">
      <p>
        {state === "ask" && "태블릿에 로그인한 구글 계정의 캘린더 일정을 여기에 보입니다."}
        {state === "blocked" && "캘린더 권한이 꺼져 있습니다. 앱 설정 → 권한 → 캘린더를 ‘허용’으로 바꿔 주세요."}
        {state === "empty" && "이 태블릿에 동기화된 캘린더가 없습니다. 태블릿 설정 → 계정 → 구글 계정 → 계정 동기화에서 ‘캘린더’를 켜 주세요."}
        {state === "error" && "캘린더를 읽지 못했습니다."}
      </p>
      <span>
        {state === "ask" && (
          <button type="button" className="btn primary" onClick={() => void cal.connect()}>
            구글 캘린더 연결
          </button>
        )}
        {state === "blocked" && (
          <button type="button" className="btn primary" onClick={() => void openAppSettings().catch(() => showToast("설정 화면을 열지 못했습니다"))}>
            <Settings size={16} /> 앱 설정 열기
          </button>
        )}
        {state === "empty" && (
          <button type="button" className="btn" onClick={() => void launch({})}>
            <ExternalLink size={16} /> 구글 캘린더 열기
          </button>
        )}
        {(state === "empty" || state === "error") && (
          <button type="button" className="btn" disabled={cal.refreshing} onClick={() => void cal.refresh()}>
            <RefreshCw size={16} /> 다시 읽기
          </button>
        )}
      </span>
    </div>
  );
}

/** 크게 보기: 주(시간표처럼) · 달 */
function CalendarDialog({ initial, now, onPick, onClose }: OpenProps & { initial: number; now: number; onPick: (e: CalEvent) => void; onClose: () => void }) {
  const [mode, setMode] = useState<"week" | "month">("week");
  const [day, setDay] = useState(initial);
  const [choosing, setChoosing] = useState(false);
  const days = useMemo(() => (mode === "week" ? daysFrom(weekStart(day), 7) : monthDays(day)), [mode, day]);
  const cal = useCalendar(days[0], dayStart(days[days.length - 1], 1), true);
  useEffect(() => onBackPress(onClose), [onClose]);
  const d = new Date(day);
  const step = (n: number) => setDay(mode === "week" ? dayStart(day, 7 * n) : new Date(d.getFullYear(), d.getMonth() + n, 1).getTime());

  return (
    <Dialog title="캘린더" icon={<CalendarDays size={18} />} className="cal-dialog" onClose={onClose}>
      <div className="cal-bar">
        <strong>
          {d.getFullYear()}년 {d.getMonth() + 1}월
        </strong>
        <span className="cal-tools">
          <button type="button" className="cal-today" onClick={() => setDay(dayStart(now))}>
            오늘
          </button>
          <button type="button" aria-label="이전" onClick={() => step(-1)}>
            <ChevronLeft size={18} />
          </button>
          <button type="button" aria-label="다음" onClick={() => step(1)}>
            <ChevronRight size={18} />
          </button>
        </span>
        <span className="cal-modes" role="group" aria-label="보기">
          {(["week", "month"] as const).map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>
              {m === "week" ? "주" : "달"}
            </button>
          ))}
        </span>
        <span className="cal-tools end">
          <button type="button" aria-label="새 일정" title="새 일정 (구글 캘린더)" onClick={() => void launch(newEventAt(mode === "week" && days.includes(dayStart(now)) ? dayStart(now) : day, now))}>
            <CalendarPlus size={17} />
          </button>
          <button type="button" aria-label="보일 캘린더 고르기" title="보일 캘린더" aria-pressed={choosing} onClick={() => setChoosing((v) => !v)}>
            <ListFilter size={17} />
          </button>
          <button type="button" aria-label="새로 고침" title="구글에서 새로 받기" className={cal.refreshing ? "spin" : undefined} disabled={cal.refreshing} onClick={() => void cal.refresh()}>
            <RefreshCw size={16} />
          </button>
        </span>
      </div>
      {choosing && <CalendarPicker calendars={cal.calendars} />}
      {mode === "week" ? (
        <WeekGrid days={days} events={cal.events} now={now} onPick={onPick} />
      ) : (
        <MonthGrid
          days={days}
          month={d.getMonth()}
          events={cal.events}
          now={now}
          onPick={onPick}
          onDay={(t) => {
            setDay(t);
            setMode("week");
          }}
        />
      )}
    </Dialog>
  );
}

function CalendarPicker({ calendars }: { calendars: DeviceCalendar[] }) {
  const prefs = useCalendarPrefs();
  const shown = shownCalendars(calendars, prefs);
  return (
    <div className="cal-pick" role="group" aria-label="보일 캘린더">
      {calendars.map((c) => (
        <button key={c.id} type="button" aria-pressed={shown.has(c.id)} title={c.account} style={{ "--ev": c.color } as CSSProperties} onClick={() => setCalendarPrefs({ picks: { ...prefs.picks, [c.id]: !shown.has(c.id) } })}>
          <i>{shown.has(c.id) && <Check size={12} strokeWidth={3} />}</i>
          {c.name || c.account}
          {!c.google && <small>{c.account}</small>}
        </button>
      ))}
    </div>
  );
}

const HOUR_PX = 46;

function WeekGrid({ days, events, now, onPick }: { days: number[]; events: CalEvent[]; now: number; onPick: (e: CalEvent) => void }) {
  const [lo, hi] = hourRange(events, days);
  const hours = Array.from({ length: hi - lo }, (_, i) => lo + i);
  const today = dayStart(now);
  const allDay = days.map((d) => eventsOn(events, d).filter((e) => e.allDay));
  const nowAt = ((now - today) / 3_600_000 - lo) * HOUR_PX;
  const scroller = useRef<HTMLDivElement>(null);
  const first = days[0];
  useEffect(() => {
    // 이번 주면 지금 시각이 보이게
    if (scroller.current && days.includes(today)) scroller.current.scrollTop = Math.max(0, nowAt - 120);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first, lo]);
  return (
    <div className="wk" ref={scroller}>
      <div className="wk-head">
        <span />
        {days.map((d, i) => (
          <div key={d} className={`${d === today ? "today" : ""}${dayTone(d)}`}>
            <small>{DAY_NAMES[i]}</small>
            <strong>{new Date(d).getDate()}</strong>
            {allDay[i].map((e) => (
              <button key={e.key} type="button" className="ev-bar" style={{ "--ev": e.color } as CSSProperties} onClick={() => onPick(e)}>
                {e.title}
              </button>
            ))}
          </div>
        ))}
      </div>
      <div className="wk-body" style={{ height: hours.length * HOUR_PX }}>
        <div className="wk-hours">
          {hours.map((h) => (
            <small key={h} style={{ height: HOUR_PX }}>
              {h}시
            </small>
          ))}
        </div>
        {days.map((d) => (
          <div key={d} className={`wk-day${d === today ? " today" : ""}`} style={{ backgroundSize: `100% ${HOUR_PX}px` }}>
            {placeDay(events, d).map((p) => {
              const height = ((p.to - p.from) / 60) * HOUR_PX - 2;
              // 글자가 반쯤 잘리지 않게: 들어가는 줄 수만. 셋째 줄부터는 장소 대신 제목
              const lines = Math.max(1, Math.floor((height - 5) / 15));
              const sub = lines > 1 && (p.cols === 1 || lines > 2);
              return (
                <button
                  key={p.event.key}
                  type="button"
                  className="ev-box"
                  style={{ "--ev": p.event.color, top: (p.from / 60 - lo) * HOUR_PX, height, left: `${(p.col / p.cols) * 100}%`, width: `${100 / p.cols}%` } as CSSProperties}
                  aria-label={`${dateLabel(d)} ${timeLabel(p.event)} ${p.event.title}`}
                  onClick={() => onPick(p.event)}
                >
                  <strong style={{ WebkitLineClamp: sub ? lines - 1 : lines }}>{p.event.title}</strong>
                  {sub && <small>{p.event.place || clock(p.event.start)}</small>}
                </button>
              );
            })}
            {d === today && nowAt >= 0 && nowAt <= hours.length * HOUR_PX && <i className="wk-now" style={{ top: nowAt }} />}
          </div>
        ))}
      </div>
    </div>
  );
}

const MONTH_ROWS = 3;

function MonthGrid({ days, month, events, now, onPick, onDay }: { days: number[]; month: number; events: CalEvent[]; now: number; onPick: (e: CalEvent) => void; onDay: (d: number) => void }) {
  const today = dayStart(now);
  return (
    <div className="mo">
      {DAY_NAMES.map((n, i) => (
        <small key={n} className={`mo-name${i === 0 ? " sun" : i === 6 ? " sat" : ""}`}>
          {n}
        </small>
      ))}
      {days.map((d) => {
        const list = eventsOn(events, d);
        const show = list.length > MONTH_ROWS ? MONTH_ROWS - 1 : MONTH_ROWS;
        return (
          <div key={d} className={`mo-day${new Date(d).getMonth() === month ? "" : " out"}${d === today ? " today" : ""}${dayTone(d)}`}>
            <button type="button" className="mo-no" aria-label={`${dateLabel(d)} 주 보기`} onClick={() => onDay(d)}>
              {new Date(d).getDate()}
            </button>
            {list.slice(0, show).map((e) => (
              <button key={e.key} type="button" className={e.allDay ? "ev-bar" : "ev-line"} style={{ "--ev": e.color } as CSSProperties} onClick={() => onPick(e)}>
                {e.title}
              </button>
            ))}
            {list.length > show && (
              <button type="button" className="ev-more" onClick={() => onDay(d)}>
                +{list.length - show}개
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** 일정 하나: 내용 · 이은 문서 열기 · 그 반 진도 · 구글 캘린더에서 보기 */
function EventDialog({ event: e, calendars, onClose, onDone, ...props }: OpenProps & { event: CalEvent; calendars: DeviceCalendar[]; onClose: () => void; onDone: () => void }) {
  const { docs, view } = props;
  const l = useLinked(props)(e.title);
  const [linking, setLinking] = useState(false);
  useEffect(() => onBackPress(onClose), [onClose]);
  const cal = calendars.find((c) => c.id === e.calendar);
  const leave = (fn: () => void) => () => {
    onDone();
    fn();
  };
  return (
    <Dialog title={e.title} icon={<i className="ev-dot" style={{ background: e.color }} />} className="doc-dialog event-dialog" onClose={onClose}>
      <p className="event-when">
        <Clock size={15} /> {e.allDay ? "" : `${dateLabel(e.start)} `}
        {e.allDay && timeLabel(e) === "종일" ? `${dateLabel(e.start)} 종일` : timeLabel(e)}
      </p>
      {e.place && <p className="event-place">{e.place}</p>}
      {e.note && <p className="event-note">{e.note}</p>}
      {cal && <p className="event-cal">{cal.name}</p>}
      {linking ? (
        <TargetPicker
          docs={docs}
          view={view}
          target={l?.target}
          onCancel={() => setLinking(false)}
          onPick={(target) => {
            setLinking(false);
            void setEventLink(e.title, target).then(() => showToast(target ? `앞으로 ‘${e.title}’ 일정마다 이 ${target.type === "doc" ? "문서" : "폴더"}를 엽니다` : "연결을 풀었습니다"));
          }}
        />
      ) : l ? (
        <div className="event-link">
          <button type="button" className="event-doc" onClick={leave(l.open)}>
            {l.doc ? <FileText size={18} /> : <FolderIco size={18} />}
            <span>
              <strong>{l.name}</strong>
              <small>{l.page ? `${l.page}쪽부터 열기` : l.doc ? "열기" : "폴더 보기"}</small>
            </span>
            <ChevronRight size={17} />
          </button>
          {l.doc && (
            <button type="button" className="event-progress" onClick={leave(() => props.onInfo(l.doc!.id, l.row?.name))}>
              <NotebookPen size={16} />
              {l.row && (l.page || l.row.note) ? (
                <span>
                  <strong>{l.row.name}</strong> {[l.page && `${l.page}쪽까지`, l.row.note].filter(Boolean).join(" · ")}
                </span>
              ) : (
                <span>학반별 진도 적기</span>
              )}
            </button>
          )}
        </div>
      ) : (
        <p className="dialog-text">
          <small>문서나 폴더를 이어 두면, 제목이 같은 일정마다 홈에서 바로 열 수 있습니다.</small>
        </p>
      )}
      {!linking && (
        <footer className="dialog-actions">
          <button type="button" className="btn left" onClick={() => void launch({ id: e.id, begin: e.start, end: e.end })}>
            <ExternalLink size={17} /> 구글 캘린더에서
          </button>
          <button type="button" className={`btn${l ? "" : " primary"}`} onClick={() => setLinking(true)}>
            <Link2 size={17} /> {l ? "연결 바꾸기" : "문서 연결"}
          </button>
        </footer>
      )}
    </Dialog>
  );
}

/** 열 문서·폴더 고르기 (0.80까지 시간표 칸 고치기에 있던 목록) */
function TargetPicker({ docs, view, target, onPick, onCancel }: { docs: DocRecord[]; view: LibraryView; target: EventLink["target"]; onPick: (t: EventLink["target"]) => void; onCancel: () => void }) {
  const [q, setQ] = useState("");
  const query = q.trim().toLocaleLowerCase("ko");
  const hit = (s: string) => !query || s.toLocaleLowerCase("ko").includes(query);
  const folders = [...view.folders.values()].filter((f) => hit(f.name)).sort((a, b) => byName(a.name, b.name));
  const list = docs.filter((d) => hit(d.title)).sort((a, b) => b.updatedAt - a.updatedAt);
  const isOn = (type: "doc" | "folder", id: string) => target?.type === type && target.id === id;
  return (
    <div className="tt-pick">
      <input type="search" value={q} placeholder="열 문서·폴더 찾기" aria-label="열 문서·폴더 찾기" onChange={(ev) => setQ(ev.target.value)} />
      <ul aria-label="열 문서·폴더">
        {target && (
          <li>
            <button type="button" onClick={() => onPick(undefined)}>
              <X size={15} /> 연결 풀기
            </button>
          </li>
        )}
        {list.map((d) => (
          <li key={d.id}>
            <button type="button" className={isOn("doc", d.id) ? "on" : undefined} onClick={() => onPick({ type: "doc", id: d.id })}>
              <FileText size={15} /> {d.title}
              <small>{d.pageCount}쪽</small>
            </button>
          </li>
        ))}
        {folders.map((f) => (
          <li key={f.id}>
            <button type="button" className={isOn("folder", f.id) ? "on" : undefined} onClick={() => onPick({ type: "folder", id: f.id })}>
              <FolderIco size={15} />{" "}
              {view
                .path(f.id)
                .map((x) => x.name)
                .join(" › ")}
              <small>폴더 · 최근 문서</small>
            </button>
          </li>
        ))}
      </ul>
      <footer className="dialog-actions">
        <button type="button" className="btn" onClick={onCancel}>
          취소
        </button>
      </footer>
    </div>
  );
}

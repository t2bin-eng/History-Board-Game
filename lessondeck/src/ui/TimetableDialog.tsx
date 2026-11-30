import { CalendarDays, Clock, FileText, Folder as FolderIco, Minus, Plus, X } from "lucide-react";
import { useMemo, useState } from "react";
import { badPeriods, DAY_NAMES, nextPeriod, slotKey } from "../lib/timetable";
import type { DocRecord } from "../store/db";
import { DEFAULT_PERIODS, MAX_PERIODS, SLOT_LABEL_MAX, byName, type LibraryView, type Period, type TimetableSlot } from "../store/folders";
import { setPeriods, setSlot } from "../store/library";
import { Dialog } from "./FolderDialogs";

// 수업 시간표 (v0.60, SPEC 5장 timetable · 6장 "수업 시간표"): 월~금 × 교시. 칸마다 이름과 열 문서·폴더.

type Target = TimetableSlot["target"];

interface Props {
  docs: DocRecord[];
  view: LibraryView;
  /** 열자마자 고칠 칸 */
  initialSlot?: string;
  onClose: () => void;
}

export function TimetableDialog({ docs, view, initialSlot, onClose }: Props) {
  const tt = view.lib.timetable;
  const periods = tt?.periods.list ?? DEFAULT_PERIODS;
  const slots = tt?.slots ?? {};
  const docById = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs]);
  const [editing, setEditing] = useState<string | null>(initialSlot ?? null);
  const [times, setTimes] = useState<Period[] | null>(null);

  const targetName = (t: Target): string | null => {
    if (!t) return null;
    if (t.type === "doc") return docById.get(t.id)?.title ?? null;
    return view.folders.get(t.id)?.name ?? null;
  };

  const bad = times ? badPeriods(times) : [];

  return (
    <Dialog title="수업 시간표" icon={<CalendarDays size={18} />} className="doc-dialog timetable-dialog" onClose={onClose}>
      <p className="dialog-text">
        <small>칸을 눌러 반·과목 이름과 열 문서(또는 폴더)를 정하면, 홈에서 그 시간에 "지금 수업"으로 바로 열 수 있습니다. 폴더를 고르면 그 폴더에서 가장 최근에 작업한 문서가 열립니다.</small>
      </p>
      <div className="tt-scroll">
        <table className="tt-grid">
          <thead>
            <tr>
              <th scope="col">
                <button type="button" className="tt-times-btn" onClick={() => setTimes(times ? null : periods.map((p) => ({ ...p })))} aria-pressed={!!times}>
                  <Clock size={14} /> {times ? "시간 닫기" : "시간"}
                </button>
              </th>
              {DAY_NAMES.map((d) => (
                <th key={d} scope="col">
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(times ?? periods).map((p, i) => (
              <tr key={i}>
                <th scope="row" className={bad.includes(i + 1) ? "bad" : undefined}>
                  <strong>{i + 1}교시</strong>
                  {times ? (
                    <span className="tt-time-edit">
                      <input type="time" aria-label={`${i + 1}교시 시작`} value={p.start} onChange={(e) => setTimes(times.map((q, k) => (k === i ? { ...q, start: e.target.value } : q)))} />
                      <input type="time" aria-label={`${i + 1}교시 끝`} value={p.end} onChange={(e) => setTimes(times.map((q, k) => (k === i ? { ...q, end: e.target.value } : q)))} />
                    </span>
                  ) : (
                    <small>
                      {p.start}–{p.end}
                    </small>
                  )}
                </th>
                {DAY_NAMES.map((_, d) => {
                  const key = slotKey(d + 1, i + 1);
                  const s = slots[key];
                  const name = targetName(s?.target);
                  const filled = !!(s?.label || s?.target);
                  return (
                    <td key={key}>
                      <button
                        type="button"
                        className={`tt-cell${filled ? " filled" : ""}${editing === key ? " on" : ""}`}
                        aria-label={`${DAY_NAMES[d]}요일 ${i + 1}교시${filled ? `: ${s?.label ?? ""} ${name ?? ""}` : " 비어 있음"}`}
                        onClick={() => setEditing(key)}
                        disabled={!!times}
                      >
                        {filled ? (
                          <>
                            <strong>{s?.label || name || "(없어진 문서)"}</strong>
                            {s?.label && s.target && <small>{name ?? "(없어진 문서)"}</small>}
                          </>
                        ) : (
                          <Plus size={14} aria-hidden="true" />
                        )}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {times && (
        <div className="tt-times-bar">
          <button type="button" className="btn" disabled={times.length >= MAX_PERIODS} onClick={() => setTimes([...times, nextPeriod(times)])}>
            <Plus size={16} /> 교시 더하기
          </button>
          <button type="button" className="btn" disabled={times.length <= 1} onClick={() => setTimes(times.slice(0, -1))}>
            <Minus size={16} /> 마지막 교시 빼기
          </button>
          {bad.length > 0 && <span className="dialog-error">{bad.join(", ")}교시 시간을 확인해 주세요 (시작 &lt; 끝, 앞 교시와 겹치지 않게)</span>}
          <button
            type="button"
            className="btn primary"
            disabled={bad.length > 0}
            onClick={() => {
              void setPeriods(times);
              setTimes(null);
            }}
          >
            시간 저장
          </button>
        </div>
      )}
      {editing && !times && (
        <SlotEditor
          key={editing}
          title={`${DAY_NAMES[Number(editing.split("-")[0]) - 1]}요일 ${editing.split("-")[1]}교시`}
          slot={slots[editing]}
          docs={docs}
          view={view}
          onCancel={() => setEditing(null)}
          onSave={(next) => {
            void setSlot(editing, next);
            setEditing(null);
          }}
        />
      )}
    </Dialog>
  );
}

function SlotEditor({
  title,
  slot,
  docs,
  view,
  onSave,
  onCancel,
}: {
  title: string;
  slot: TimetableSlot | undefined;
  docs: DocRecord[];
  view: LibraryView;
  onSave: (slot: Omit<TimetableSlot, "updatedAt"> | null) => void;
  onCancel: () => void;
}) {
  const [label, setLabel] = useState(slot?.label ?? "");
  const [target, setTarget] = useState<Target>(slot?.target);
  const [q, setQ] = useState("");
  const query = q.trim().toLocaleLowerCase("ko");
  const hit = (s: string) => !query || s.toLocaleLowerCase("ko").includes(query);
  const folders = [...view.folders.values()].filter((f) => hit(f.name)).sort((a, b) => byName(a.name, b.name));
  const list = docs.filter((d) => hit(d.title)).sort((a, b) => b.updatedAt - a.updatedAt);
  const isOn = (t: Target) => !!target && !!t && target.type === t.type && target.id === t.id;

  return (
    <section className="tt-editor" aria-label={`${title} 고치기`}>
      <header>
        <strong>{title}</strong>
        <button type="button" className="pp-icon" aria-label="닫기" onClick={onCancel}>
          <X size={16} />
        </button>
      </header>
      <div className="name-form">
        <input value={label} maxLength={SLOT_LABEL_MAX} placeholder="이름 (예: 2-3 동아시아사)" aria-label="칸 이름" onChange={(e) => setLabel(e.target.value)} />
      </div>
      <div className="tt-pick">
        <input type="search" value={q} placeholder="열 문서·폴더 찾기" aria-label="열 문서·폴더 찾기" onChange={(e) => setQ(e.target.value)} />
        <ul role="listbox" aria-label="열 문서·폴더">
          <li>
            <button type="button" role="option" aria-selected={!target} className={!target ? "on" : undefined} onClick={() => setTarget(undefined)}>
              <X size={15} /> 연결 없음 (이름만)
            </button>
          </li>
          {folders.map((f) => (
            <li key={f.id}>
              <button type="button" role="option" aria-selected={isOn({ type: "folder", id: f.id })} className={isOn({ type: "folder", id: f.id }) ? "on" : undefined} onClick={() => setTarget({ type: "folder", id: f.id })}>
                <FolderIco size={15} /> {view.path(f.id).map((x) => x.name).join(" › ")}
                <small>폴더 · 최근 문서</small>
              </button>
            </li>
          ))}
          {list.map((d) => (
            <li key={d.id}>
              <button type="button" role="option" aria-selected={isOn({ type: "doc", id: d.id })} className={isOn({ type: "doc", id: d.id }) ? "on" : undefined} onClick={() => setTarget({ type: "doc", id: d.id })}>
                <FileText size={15} /> {d.title}
                <small>{d.pageCount}쪽</small>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <footer className="dialog-actions">
        <button type="button" className="btn left" onClick={() => onSave(null)}>
          칸 비우기
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          취소
        </button>
        <button type="button" className="btn primary" onClick={() => onSave(label.trim() || target ? { ...(label.trim() ? { label: label.trim() } : {}), ...(target ? { target } : {}) } : null)}>
          저장
        </button>
      </footer>
    </section>
  );
}

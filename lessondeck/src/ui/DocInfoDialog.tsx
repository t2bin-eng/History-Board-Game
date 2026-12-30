import { ArrowRight, MapPin, NotebookPen, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { onBackPress } from "../lib/nativeShell";
import { numberedPages, pageNumber, type ClassRow, type InfoDraft } from "../store/docInfo";
import { CLASS_NAME_MAX, CLASS_NOTE_MAX, CLASSES_PER_DOC, cleanClassName, MEMO_MAX } from "../store/folders";
import { saveDocInfo } from "../store/library";
import { Dialog } from "./FolderDialogs";

// 문서 정보 (v0.81, SPEC 5장 info · 6장 "문서 정보"): 짧은 메모와 학반별 진도. 닫으면 저장된다 (저장 단추를 잊어 잃지 않게)

interface Props {
  docId: string;
  title: string;
  manifest: { pages: readonly { id: string }[]; hidden?: readonly string[] };
  createdAt?: number;
  updatedAt?: number;
  initial: InfoDraft;
  /** 다른 문서에서 쓰는 학반 (눌러서 더하기) */
  known: string[];
  /** 편집 화면: 지금 보고 있는 쪽 */
  currentPage?: string;
  /** 처음 볼 학반 (캘린더 일정에서 열었을 때) */
  focusClass?: string;
  onOpenPage: (pageId: string) => void;
  onClose: () => void;
}

/** 줄마다 바뀌지 않는 키 (이름을 고치는 동안 칸이 새로 생기지 않게) */
type Row = ClassRow & { key: number };

const dateText = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
};
const whenText = (t: number, now: number) => {
  const d = new Date(t);
  const n = new Date(now);
  if (d.toDateString() === n.toDateString()) return "오늘";
  return `${d.getFullYear() === n.getFullYear() ? "" : `${d.getFullYear()}. `}${d.getMonth() + 1}/${d.getDate()}`;
};

export function DocInfoDialog({ docId, title, manifest, createdAt, updatedAt, initial, known, currentPage, focusClass, onOpenPage, onClose }: Props) {
  const keys = useRef(0);
  const [memo, setMemo] = useState(initial.memo);
  const [rows, setRows] = useState<Row[]>(() => initial.rows.map((r) => ({ ...r, key: keys.current++ })));
  const [draft, setDraft] = useState("");
  const [now] = useState(Date.now);
  const pages = numberedPages(manifest);
  const here = pageNumber(pages, currentPage);

  // 닫거나(어떤 길로든) 앱을 내리면 저장
  const latest = useRef<InfoDraft>(initial);
  latest.current = {
    memo,
    // 이름을 비운 줄에 진도가 있으면 잃지 않게 이름을 붙인다
    rows: rows.map((r, i) => (cleanClassName(r.name) || !(r.page || r.note.trim()) ? r : { ...r, name: `반 ${i + 1}` })),
  };
  useEffect(() => {
    const save = () => void saveDocInfo(docId, latest.current);
    const hide = () => document.visibilityState === "hidden" && save();
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      save();
    };
  }, [docId]);
  useEffect(() => onBackPress(onClose), [onClose]);

  const edit = (key: number, patch: Partial<ClassRow>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch, at: Date.now() } : r)));
  const add = (names: string[]) =>
    setRows((list) => {
      const next = [...list];
      for (const raw of names) {
        const name = cleanClassName(raw);
        if (name && next.length < CLASSES_PER_DOC && !next.some((r) => cleanClassName(r.name) === name)) next.push({ key: keys.current++, name, note: "" });
      }
      return next;
    });
  const left = known.filter((name) => !rows.some((r) => cleanClassName(r.name) === name));
  const twice = new Set(rows.map((r) => cleanClassName(r.name)).filter((n, i, all) => n && all.indexOf(n) !== i));

  return (
    <Dialog title="문서 정보" icon={<NotebookPen size={18} />} className="doc-dialog info-dialog" onClose={onClose}>
      <p className="info-title">
        <strong>{title}</strong>
        <small>
          {pages.length}쪽{createdAt ? ` · 만든 날 ${dateText(createdAt)}` : ""}
          {updatedAt ? ` · 고친 날 ${dateText(updatedAt)}` : ""}
        </small>
      </p>
      <label className="info-memo">
        <span>메모</span>
        <textarea value={memo} maxLength={MEMO_MAX} rows={3} placeholder="이 문서에 대한 짧은 메모 (예: 3차시 분량, 사료 2번은 시간 남을 때만)" onChange={(e) => setMemo(e.target.value)} />
      </label>

      <section className="info-classes" aria-label="학반별 진도">
        <h3>학반별 진도</h3>
        {rows.length > 0 ? (
          <ul>
            {rows.map((r) => {
              const no = pageNumber(pages, r.page);
              const label = cleanClassName(r.name) || "새 학반";
              return (
                <li key={r.key} className={focusClass && cleanClassName(r.name) === focusClass ? "focus" : undefined}>
                  <input
                    className={`cls-name${twice.has(cleanClassName(r.name)) ? " bad" : ""}`}
                    value={r.name}
                    maxLength={CLASS_NAME_MAX}
                    aria-label={`${label} 이름`}
                    onChange={(e) => setRows((list) => list.map((x) => (x.key === r.key ? { ...x, name: e.target.value } : x)))}
                  />
                  <PageField label={label} value={no} max={pages.length} onChange={(n) => edit(r.key, { page: n ? pages[n - 1] : undefined })} />
                  {currentPage && (
                    <button type="button" className="cls-here" disabled={!here || no === here} title="지금 보는 쪽까지로" aria-label={`${label}: 지금 보는 쪽까지`} onClick={() => edit(r.key, { page: currentPage })}>
                      <MapPin size={15} /> 지금 쪽
                    </button>
                  )}
                  <input className="cls-note" value={r.note} maxLength={CLASS_NOTE_MAX} placeholder="진도 내용" aria-label={`${label} 진도 내용`} onChange={(e) => edit(r.key, { note: e.target.value })} />
                  <small className="cls-when">{r.at && (r.page || r.note) ? whenText(r.at, now) : ""}</small>
                  <button type="button" className="pp-icon" disabled={!no} title="이 쪽 열기" aria-label={`${label}: ${no ?? ""}쪽 열기`} onClick={() => r.page && onOpenPage(r.page)}>
                    <ArrowRight size={17} />
                  </button>
                  <button type="button" className="pp-icon" title="학반 빼기" aria-label={`${label} 빼기`} onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))}>
                    <X size={16} />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="dialog-text">
            <small>학반을 더하면 반마다 어디까지 했는지 쪽과 내용으로 적어 둘 수 있습니다.</small>
          </p>
        )}
        {twice.size > 0 && <p className="dialog-error">같은 학반이 둘입니다: {[...twice].join(", ")} (앞의 것만 저장됩니다)</p>}
        <form
          className="tag-add"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            add(draft.split(/[,\n]/));
            setDraft("");
          }}
        >
          <input value={draft} placeholder="학반 (예: 2-3, 2-4)" aria-label="더할 학반" onChange={(e) => setDraft(e.target.value)} />
          <button type="submit" className="btn" disabled={!cleanClassName(draft.replace(/[,\n]/g, ""))}>
            <Plus size={16} /> 더하기
          </button>
        </form>
        {left.length > 0 && (
          <div className="tag-chips" role="group" aria-label="다른 문서에서 쓰는 학반">
            {left.slice(0, 12).map((name) => (
              <button key={name} type="button" className="tag-chip" onClick={() => add([name])}>
                <Plus size={14} />
                {name}
              </button>
            ))}
            {left.length > 1 && (
              <button type="button" className="tag-chip" onClick={() => add(left)}>
                모두
              </button>
            )}
          </div>
        )}
      </section>
      <footer className="dialog-actions">
        <button type="button" className="btn primary" onClick={onClose}>
          완료
        </button>
      </footer>
    </Dialog>
  );
}

/** 쪽 번호 칸: 고치는 동안은 적는 그대로, 틀린 번호는 벗어날 때 되돌린다 */
function PageField({ label, value, max, onChange }: { label: string; value: number | undefined; max: number; onChange: (n: number | undefined) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <span className="cls-page">
      <input
        inputMode="numeric"
        value={text ?? value ?? ""}
        placeholder="–"
        aria-label={`${label} 쪽`}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const t = e.target.value.replace(/\D/g, "").slice(0, 4);
          setText(t);
          const n = Number(t);
          if (!t) onChange(undefined);
          else if (n >= 1 && n <= max) onChange(n);
        }}
        onBlur={() => setText(null)}
      />
      쪽까지
    </span>
  );
}

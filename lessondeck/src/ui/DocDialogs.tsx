import { ArrowDown, ArrowUp, Check, FileDown, FileUp, FolderPlus, Layers, Minus, Palette, Plus, Settings, Tag } from "lucide-react";
import { cleanTag, TAG_MAX_LEN, TAGS_PER_DOC } from "../store/folders";
import { calendarAvailable, setCalendarPrefs, useCalendarPrefs } from "../lib/calendarSource";
import { onBackPress } from "../lib/nativeShell";
import { setHomeMenuStyle, useHomeMenuStyle } from "../lib/homePrefs";
import { useEffect, useRef, useState } from "react";
import { Dialog, FolderTreePicker } from "./FolderDialogs";

// 문서 창 (v0.58): PDF로 내보내기 · 문서 합치기 (SPEC 5장 "PDF 내보내기"·"문서 합치기", 6장)

export interface PdfChoice {
  includeHidden: boolean;
  veil: "cover" | "lift";
  /** 학생용: 교실 화면에 보이는 레이어만 (v1.6). 레이어를 쓰지 않은 문서는 늘 all */
  layers: "student" | "all";
}

interface PdfDialogProps {
  title: string;
  pageCount: number;
  hiddenCount: number;
  hasVeil: boolean;
  /** 레이어를 쓴 문서인가 (v1.6): 학생용·모두 고르기를 보일지. 필기를 읽어야 아는 홈에서는 찾아보는 일 */
  layers: boolean | (() => Promise<boolean>);
  onClose: () => void;
  /** 만들고 내보내기까지 (진행은 progress로) */
  onExport: (choice: PdfChoice, progress: (done: number, total: number) => void) => Promise<void>;
}

function Choice<T extends string>({ label, value, options, onChange, disabled }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <div className="choice-group" role="radiogroup" aria-label={label}>
      <span className="choice-label">{label}</span>
      <span className="choice-seg">
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={value === o.id} className={value === o.id ? "on" : undefined} disabled={disabled} onClick={() => onChange(o.id)}>
            {o.label}
          </button>
        ))}
      </span>
    </div>
  );
}

/** PDF로 내보내기: 숨긴 페이지·베일 고르기 → 만들기 (몇 쪽째인지) */
export function PdfExportDialog({ title, pageCount, hiddenCount, hasVeil, layers, onClose, onExport }: PdfDialogProps) {
  const [includeHidden, setIncludeHidden] = useState<"skip" | "all">("skip");
  const [veil, setVeil] = useState<PdfChoice["veil"]>("cover");
  // 레이어 (v1.6): 답이 든 레이어를 모르고 나눠 주지 않게 처음은 학생용
  const [who, setWho] = useState<PdfChoice["layers"]>("student");
  const [layered, setLayered] = useState(layers === true);
  const [checking, setChecking] = useState(typeof layers === "function");
  const layersRef = useRef(layers);
  useEffect(() => {
    const look = layersRef.current;
    if (typeof look !== "function") return;
    let off = false;
    look()
      .catch(() => false)
      .then((v) => {
        if (off) return;
        setLayered(v);
        setChecking(false);
      });
    return () => {
      off = true;
    };
  }, []);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = progress !== null;
  const count = includeHidden === "all" ? pageCount : pageCount - hiddenCount;

  const start = async () => {
    setError(null);
    setProgress({ done: 0, total: count });
    try {
      await onExport({ includeHidden: includeHidden === "all", veil, layers: layered ? who : "all" }, (done, total) => setProgress({ done, total }));
      onClose();
    } catch (err) {
      console.error(err);
      setProgress(null);
      setError(err instanceof Error ? err.message : "PDF를 만들지 못했습니다");
    }
  };

  return (
    <Dialog title="PDF로 내보내기" icon={<FileDown size={18} />} className="doc-dialog" onClose={busy ? () => undefined : onClose}>
      <p className="dialog-text">
        <strong>{title}</strong> · {count}쪽
        <br />
        <small>필기·글상자·스티커가 들어갑니다. PDF 쪽의 글자는 원본 그대로 선명하게 남습니다.</small>
      </p>
      {hiddenCount > 0 && (
        <Choice
          label={`숨긴 페이지 ${hiddenCount}쪽`}
          value={includeHidden}
          disabled={busy}
          onChange={setIncludeHidden}
          options={[
            { id: "skip", label: "빼고" },
            { id: "all", label: "넣기" },
          ]}
        />
      )}
      {hasVeil && (
        <Choice
          label="베일"
          value={veil}
          disabled={busy}
          onChange={setVeil}
          options={[
            { id: "cover", label: "덮은 채" },
            { id: "lift", label: "걷어서" },
          ]}
        />
      )}
      {layered && (
        <Choice
          label="필기 레이어"
          value={who}
          disabled={busy}
          onChange={setWho}
          options={[
            { id: "student", label: "학생용" },
            { id: "all", label: "모두" },
          ]}
        />
      )}
      {layered && <p className="dialog-text"><small>{who === "student" ? "학생용: 교실 화면에 보이기로 한 레이어만. 정답·메모는 빠집니다." : "모두: 정답·해설과 교사 메모까지 들어갑니다."}</small></p>}
      {error && (
        <p className="dialog-error" role="alert">
          {error}
        </p>
      )}
      <footer className="dialog-actions">
        {busy ? (
          <span className="dialog-progress" role="status">
            <span className="spinner" aria-hidden="true" /> PDF 만드는 중… {progress.done}/{progress.total}쪽
          </span>
        ) : (
          <>
            <button type="button" className="btn" onClick={onClose}>
              취소
            </button>
            <button type="button" className="btn primary" disabled={count < 1 || checking} onClick={() => void start()}>
              <FileDown size={18} /> 만들기
            </button>
          </>
        )}
      </footer>
    </Dialog>
  );
}

export interface MergeItem {
  id: string;
  title: string;
  pageCount: number;
}

/** 합친 문서 제목 기본값: 둘이면 "가 + 나", 셋 이상이면 "가 외 n개" */
export function mergedTitle(titles: string[]): string {
  if (titles.length <= 1) return titles[0] ?? "합친 문서";
  if (titles.length === 2) return `${titles[0]} + ${titles[1]}`;
  return `${titles[0]} 외 ${titles.length - 1}개`;
}

/** 문서 합치기: 순서 정하기 · 제목 · 원래 문서 지우기(v0.68.2) → 새 문서 */
export function MergeDialog({
  items,
  onClose,
  onMerge,
}: {
  items: MergeItem[];
  onClose: () => void;
  /** removeOriginals: 합친 뒤 고른 문서를 휴지통으로 */
  onMerge: (ids: string[], title: string, removeOriginals: boolean) => void;
}) {
  const [order, setOrder] = useState(items);
  // 원래 문서 지우기 (v0.68.2): 기본은 남김 — 고르면 합친 뒤 휴지통으로(30일 동안 되살릴 수 있음)
  const [removeOriginals, setRemoveOriginals] = useState(false);
  const auto = mergedTitle(order.map((d) => d.title));
  const [title, setTitle] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const move = (i: number, d: -1 | 1) =>
    setOrder((list) => {
      const j = i + d;
      if (j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const total = order.reduce((n, d) => n + d.pageCount, 0);
  const name = (title ?? auto).trim();

  return (
    <Dialog title="문서 합치기" icon={<Layers size={18} />} className="doc-dialog merge-dialog" onClose={onClose}>
      <p className="dialog-text">
        <small>
          이 순서대로 페이지를 이어 붙여 새 문서를 만듭니다. {removeOriginals ? "합친 뒤 고른 문서는 휴지통으로 옮깁니다." : "고른 문서는 그대로 남습니다."}
        </small>
      </p>
      <ol className="merge-list">
        {order.map((d, i) => (
          <li key={d.id}>
            <span className="merge-no">{i + 1}</span>
            <span className="merge-title">
              <strong>{d.title}</strong>
              <small>{d.pageCount}쪽</small>
            </span>
            <button type="button" className="pp-icon" aria-label={`${d.title} 앞으로`} disabled={i === 0} onClick={() => move(i, -1)}>
              <ArrowUp size={16} />
            </button>
            <button type="button" className="pp-icon" aria-label={`${d.title} 뒤로`} disabled={i === order.length - 1} onClick={() => move(i, 1)}>
              <ArrowDown size={16} />
            </button>
          </li>
        ))}
      </ol>
      <form
        className="name-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (name) onMerge(
            order.map((d) => d.id),
            name,
            removeOriginals,
          );
        }}
      >
        <input ref={input} value={title ?? auto} aria-label="합친 문서 이름" maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        <label className={`dialog-check${removeOriginals ? " on" : ""}`}>
          <input type="checkbox" checked={removeOriginals} onChange={(e) => setRemoveOriginals(e.target.checked)} />
          <span>
            원래 문서 지우기
            <small>합친 뒤 고른 문서 {order.length}개를 휴지통으로 (30일 동안 되살릴 수 있음)</small>
          </span>
        </label>
        <footer className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            취소
          </button>
          <button type="submit" className="btn primary" disabled={!name}>
            <Layers size={18} /> 합치기 ({total}쪽)
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

/** 홈 설정 (v0.59): 새 문서 메뉴 모양 · 캘린더 위젯(v0.81) · 테마 */
export function HomeSettingsDialog({ onClose, onTheme }: { onClose: () => void; onTheme: () => void }) {
  const menu = useHomeMenuStyle();
  const calendar = useCalendarPrefs().on;
  return (
    <Dialog title="홈 설정" icon={<Settings size={18} />} className="doc-dialog" onClose={onClose}>
      <Choice
        label="새 문서 메뉴"
        value={menu}
        onChange={setHomeMenuStyle}
        options={[
          { id: "carousel", label: "3D 회전" },
          { id: "cards", label: "카드" },
        ]}
      />
      <p className="dialog-text">
        <small>3D 회전: 끌거나 휠을 굴려 돌리고, 앞 카드를 누르면 시작합니다. 기기에서 "애니메이션 줄이기"를 켜 두면 움직임 없이 바로 바뀝니다.</small>
      </p>
      {/* 구글 캘린더 위젯 (v0.81): 0.80까지의 수업 시간표를 대신한다 */}
      {calendarAvailable ? (
        <Choice
          label="구글 캘린더 위젯"
          value={calendar ? "on" : "off"}
          onChange={(v) => setCalendarPrefs({ on: v === "on" })}
          options={[
            { id: "on", label: "보이기" },
            { id: "off", label: "숨기기" },
          ]}
        />
      ) : (
        <p className="dialog-text">
          <small>구글 캘린더 위젯은 안드로이드 앱에서 보입니다 (태블릿에 동기화된 캘린더를 읽습니다).</small>
        </p>
      )}
      <footer className="dialog-actions">
        <button type="button" className="btn left" onClick={onTheme}>
          <Palette size={18} /> 테마 · 화면 밝기…
        </button>
        <button type="button" className="btn primary" onClick={onClose}>
          닫기
        </button>
      </footer>
    </Dialog>
  );
}

export interface ImportFile {
  key: string;
  name: string;
  size: number;
}

export interface ImportChoice {
  /** 불러올 차례 (key) */
  order: string[];
  /** 하나로 합치기 */
  merge: boolean;
  /** 합친 문서 이름 */
  title: string;
  /** 넣을 폴더 (null = 내 문서) */
  target: string | null;
}

const sizeLabel = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

const withoutExt = (name: string) => name.replace(/\.[a-z0-9]{1,8}$/i, "");
/** PDF가 아닌 것은 무슨 파일인지 함께 (v0.82) */
const extLabel = (name: string) => (/\.pdf$/i.test(name) ? "" : (/\.([a-z0-9]{1,8})$/i.exec(name)?.[1].toUpperCase() ?? ""));

/**
 * 파일 불러오기 (v0.63 PDF, v0.82 다른 형식도, SPEC 6장 "파일 불러오기"): 고른 파일들(드라이브·기기) → 따로 또는 하나로 합치기(순서·이름) · 넣을 곳(이 폴더·다른 폴더)
 */
export function ImportDialog({ files, hereId, hereName, onImport, onClose }: { files: ImportFile[]; hereId: string | null; hereName: string; onImport: (c: ImportChoice) => void; onClose: () => void }) {
  const [order, setOrder] = useState(files);
  const [mode, setMode] = useState<"separate" | "merge">("separate");
  const [place, setPlace] = useState<"here" | "other">("here");
  const [target, setTarget] = useState<string | null | undefined>(undefined);
  const [naming, setNaming] = useState<string | null>(null);
  const [title, setTitle] = useState<string | null>(null);
  const many = files.length > 1;
  const merge = many && mode === "merge";
  const auto = mergedTitle(order.map((f) => withoutExt(f.name)));
  const name = (title ?? auto).trim();
  const move = (i: number, d: -1 | 1) =>
    setOrder((list) => {
      const j = i + d;
      if (j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const dest = place === "here" ? hereId : target;
  const ready = dest !== undefined && (!merge || !!name);

  return (
    <Dialog title={many ? `파일 ${files.length}개 불러오기` : "파일 불러오기"} icon={<FileUp size={18} />} className="doc-dialog import-dialog" onClose={onClose}>
      <ol className="merge-list import-list">
        {order.map((f, i) => (
          <li key={f.key}>
            <span className="merge-no">{i + 1}</span>
            <span className="merge-title">
              <strong>{withoutExt(f.name)}</strong>
              <small>{[extLabel(f.name), sizeLabel(f.size)].filter(Boolean).join(" · ")}</small>
            </span>
            {merge && (
              <>
                <button type="button" className="pp-icon" aria-label={`${f.name} 앞으로`} disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp size={16} />
                </button>
                <button type="button" className="pp-icon" aria-label={`${f.name} 뒤로`} disabled={i === order.length - 1} onClick={() => move(i, 1)}>
                  <ArrowDown size={16} />
                </button>
              </>
            )}
          </li>
        ))}
      </ol>
      {many && (
        <Choice
          label="문서"
          value={mode}
          onChange={setMode}
          options={[
            { id: "separate", label: `따로 ${files.length}개` },
            { id: "merge", label: "하나로 합치기" },
          ]}
        />
      )}
      {merge && (
        <div className="name-form">
          <input value={title ?? auto} aria-label="합친 문서 이름" maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        </div>
      )}
      <Choice
        label="넣을 곳"
        value={place}
        onChange={setPlace}
        options={[
          { id: "here", label: `이 폴더 (${hereName})` },
          { id: "other", label: "다른 폴더" },
        ]}
      />
      {place === "other" && <FolderTreePicker value={target} onChange={setTarget} current={hereId} naming={naming} setNaming={setNaming} label="넣을 폴더" />}
      <footer className="dialog-actions">
        {place === "other" && (
          <button type="button" className="btn ghost left" onClick={() => setNaming(naming == null ? "새 폴더" : null)}>
            <FolderPlus size={18} /> {target ? "고른 폴더 안에 새 폴더" : "새 폴더"}
          </button>
        )}
        <button type="button" className="btn" onClick={onClose}>
          취소
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={!ready}
          onClick={() => onImport({ order: order.map((f) => f.key), merge, title: name, target: dest ?? null })}
        >
          <FileUp size={18} /> {merge ? "합쳐서 불러오기" : many ? `${files.length}개 불러오기` : "불러오기"}
        </button>
      </footer>
    </Dialog>
  );
}

/** 태그 하나의 상태: 모두 붙음 · 일부만 · 안 붙음 */
export type TagState = "all" | "some" | "none";

/**
 * 태그 창 (v0.70, SPEC 6장 "태그")의 처음 상태: 고른 문서들의 태그(붙은 수로) + 쓰는 태그(안 붙음).
 * 순서: 고른 문서에 붙은 것(많이 붙은 것부터, 같으면 처음 나온 순) → 나머지 쓰는 태그(많이 쓴 것부터)
 */
export function initialTagStates(docTags: string[][], known: string[]): { tag: string; state: TagState }[] {
  const n = new Map<string, number>();
  for (const list of docTags) for (const t of list) n.set(t, (n.get(t) ?? 0) + 1);
  const on = [...n].sort((a, b) => b[1] - a[1]).map(([tag, c]) => ({ tag, state: (c === docTags.length ? "all" : "some") as TagState }));
  return [...on, ...known.filter((t) => !n.has(t)).map((tag) => ({ tag, state: "none" as TagState }))];
}

/** 바꾼 상태 → 붙일 것·뗄 것 ("일부만"은 그대로 둠) */
export function tagChanges(before: { tag: string; state: TagState }[], after: { tag: string; state: TagState }[]): { add: string[]; remove: string[] } {
  const was = new Map(before.map((t) => [t.tag, t.state]));
  const add: string[] = [];
  const remove: string[] = [];
  for (const { tag, state } of after) {
    const prev = was.get(tag) ?? "none";
    if (state === prev) continue;
    if (state === "all") add.push(tag);
    else if (state === "none") remove.push(tag);
  }
  return { add, remove };
}

/** 태그 창 (v0.70): 고른 문서들에 태그 붙이고 떼기. 누를 때마다 붙임 ↔ 뗌 (일부만 붙은 것은 누르면 모두에) */
export function TagDialog({
  titles,
  docTags,
  known,
  about,
  onGather,
  onClose,
  onSave,
}: {
  titles: string[];
  /** 고른 문서마다 지금 태그 */
  docTags: string[][];
  /** 다른 문서에서 쓰는 태그 (많이 쓴 것부터) */
  known: string[];
  /** 문서가 아닌 것에 붙일 때 (v1.11 자료 태그)의 말 */
  about?: { lead: string; unit: string; example: string };
  /** 붙어 있는 태그로 모아 보기 */
  onGather?: () => void;
  onClose: () => void;
  onSave: (add: string[], remove: string[]) => void;
}) {
  const [initial] = useState(() => initialTagStates(docTags, known));
  const [states, setStates] = useState(initial);
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => onBackPress(() => closeRef.current()), []);
  const toggle = (tag: string) => setStates((list) => list.map((t) => (t.tag === tag ? { tag, state: t.state === "all" ? "none" : "all" } : t)));
  const addDraft = () => {
    const names = draft.split(/[,\n]/).map(cleanTag).filter(Boolean);
    if (!names.length) return;
    setStates((list) => {
      let next = list;
      for (const tag of names) {
        if (next.some((t) => t.tag === tag)) next = next.map((t) => (t.tag === tag ? { tag, state: "all" } : t));
        else {
          // 붙은 것들 바로 뒤에 (적은 순서대로 — 저장되는 순서)
          const at = next.findIndex((t) => t.state === "none");
          next = at < 0 ? [...next, { tag, state: "all" }] : [...next.slice(0, at), { tag, state: "all" }, ...next.slice(at)];
        }
      }
      return next;
    });
    setDraft("");
  };
  const { add, remove } = tagChanges(initial, states);
  const on = states.filter((t) => t.state !== "none").length;
  const many = titles.length > 1;

  return (
    <Dialog title="태그" icon={<Tag size={18} />} className="doc-dialog tag-dialog" onClose={onClose}>
      <p className="dialog-text">
        <small>
          {about ? (
            about.lead
          ) : (
            <>
              {many ? `문서 ${titles.length}개` : `‘${titles[0]}’`}에 붙일 태그를 누르세요. 같은 태그를 단 문서는 홈 위의 태그로 모아 봅니다.
              {many && " 흐린 태그는 일부 문서에만 붙어 있습니다 (누르면 모두에)."}
            </>
          )}
        </small>
      </p>
      <form
        className="tag-add"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          addDraft();
        }}
      >
        <span className="tag-hash">#</span>
        <input
          ref={input}
          value={draft}
          placeholder={about?.example ?? "새 태그 (예: 2학년, 근대)"}
          aria-label="새 태그"
          maxLength={TAG_MAX_LEN * 3}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="btn" disabled={!cleanTag(draft)}>
          <Plus size={16} /> 더하기
        </button>
      </form>
      {states.length > 0 ? (
        <div className="tag-chips" role="group" aria-label="태그">
          {states.map(({ tag, state }) => (
            <button
              key={tag}
              type="button"
              className={`tag-chip ${state}`}
              aria-pressed={state === "all" ? true : state === "some" ? "mixed" : false}
              onClick={() => toggle(tag)}
            >
              {state === "all" ? <Check size={14} /> : state === "some" ? <Minus size={14} /> : <Plus size={14} />}#{tag}
            </button>
          ))}
        </div>
      ) : (
        <p className="dialog-text tag-none">
          <small>아직 쓰는 태그가 없습니다. 위에 적어 더하세요.</small>
        </p>
      )}
      <p className="dialog-text">
        <small>{about?.unit ?? "문서"} 하나에 {TAGS_PER_DOC}개까지 · 이름은 {TAG_MAX_LEN}자까지</small>
      </p>
      <footer className="dialog-actions">
        {onGather && (
          <button type="button" className="btn tag-gather" onClick={onGather}>
            <Layers size={16} /> 모아 보기
          </button>
        )}
        <button type="button" className="btn" onClick={onClose}>
          취소
        </button>
        <button type="button" className="btn primary" disabled={!add.length && !remove.length} onClick={() => onSave(add, remove)}>
          <Tag size={16} /> 저장{on ? ` (${on}개)` : ""}
        </button>
      </footer>
    </Dialog>
  );
}

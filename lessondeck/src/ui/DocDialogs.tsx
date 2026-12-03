import { ArrowDown, ArrowUp, CalendarDays, FileDown, FileUp, FolderPlus, Layers, Palette, Settings } from "lucide-react";
import { setHomeMenuStyle, useHomeMenuStyle } from "../lib/homePrefs";
import { useEffect, useRef, useState } from "react";
import { Dialog, FolderTreePicker } from "./FolderDialogs";

// 문서 창 (v0.58): PDF로 내보내기 · 문서 합치기 (SPEC 5장 "PDF 내보내기"·"문서 합치기", 6장)

export interface PdfChoice {
  includeHidden: boolean;
  veil: "cover" | "lift";
}

interface PdfDialogProps {
  title: string;
  pageCount: number;
  hiddenCount: number;
  hasVeil: boolean;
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
export function PdfExportDialog({ title, pageCount, hiddenCount, hasVeil, onClose, onExport }: PdfDialogProps) {
  const [includeHidden, setIncludeHidden] = useState<"skip" | "all">("skip");
  const [veil, setVeil] = useState<PdfChoice["veil"]>("cover");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = progress !== null;
  const count = includeHidden === "all" ? pageCount : pageCount - hiddenCount;

  const start = async () => {
    setError(null);
    setProgress({ done: 0, total: count });
    try {
      await onExport({ includeHidden: includeHidden === "all", veil }, (done, total) => setProgress({ done, total }));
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
            <button type="button" className="btn primary" disabled={count < 1} onClick={() => void start()}>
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

/** 홈 설정 (v0.59): 새 문서 메뉴 모양 · 테마 */
export function HomeSettingsDialog({ onClose, onTheme, onTimetable }: { onClose: () => void; onTheme: () => void; onTimetable: () => void }) {
  const menu = useHomeMenuStyle();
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
      <footer className="dialog-actions">
        <button type="button" className="btn left" onClick={onTheme}>
          <Palette size={18} /> 테마…
        </button>
        <button type="button" className="btn" onClick={onTimetable}>
          <CalendarDays size={18} /> 수업 시간표…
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

/**
 * PDF 불러오기 (v0.63, SPEC 6장 "PDF 불러오기"): 고른 파일들(드라이브·기기) → 따로 또는 하나로 합치기(순서·이름) · 넣을 곳(이 폴더·다른 폴더)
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
  const auto = mergedTitle(order.map((f) => f.name.replace(/\.pdf$/i, "")));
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
    <Dialog title={many ? `PDF ${files.length}개 불러오기` : "PDF 불러오기"} icon={<FileUp size={18} />} className="doc-dialog import-dialog" onClose={onClose}>
      <ol className="merge-list import-list">
        {order.map((f, i) => (
          <li key={f.key}>
            <span className="merge-no">{i + 1}</span>
            <span className="merge-title">
              <strong>{f.name.replace(/\.pdf$/i, "")}</strong>
              <small>{sizeLabel(f.size)}</small>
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

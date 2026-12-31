import { Check, Trash2, Undo2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FOLD_COLORS, FOLD_NAME_MAX } from "../doc/folds";
import type { Fold } from "../doc/types";
import { FoldGlyph } from "../view/FoldLayer";
import { useCard } from "./useCard";

// 접히는 필기 아이콘의 작은 창 (v1.8, SPEC 6장): 이름 · 색 · 펼치기/접기 · 풀기 · 지우기

interface Props {
  fold: Fold;
  open: boolean;
  /** 든 획의 수 */
  count: number;
  onPatch: (patch: Partial<Fold>) => void;
  onToggle: () => void;
  onRelease: () => void;
  onDelete: () => void;
  onClose: () => void;
}

export function FoldCard({ fold, open, count, onPatch, onToggle, onRelease, onDelete, onClose }: Props) {
  const ref = useRef<HTMLElement>(null);
  const [name, setName] = useState(fold.name ?? "");
  // 이름은 창을 닫을 때(밖을 눌러도) 적는다
  const save = useRef<() => void>(() => undefined);
  save.current = () => {
    const next = name.trim().slice(0, FOLD_NAME_MAX);
    if (next !== (fold.name ?? "")) onPatch({ name: next || undefined });
  };
  useEffect(() => () => save.current(), []);
  const place = useCard(ref, `.page.current [data-fold="${CSS.escape(fold.id)}"]`, onClose);
  const color = fold.color ?? FOLD_COLORS[0];
  return createPortal(
    <section ref={ref} className="fn-card fold-card" role="dialog" aria-label="접힌 필기" style={place} data-no-gesture>
      <header>
        <span className="fold-badge" style={{ background: color }}>
          <FoldGlyph open={open} px={20} />
        </span>
        <div>
          <strong>접힌 필기</strong>
          <small>{count}획</small>
        </div>
        <button className="pp-icon" aria-label="닫기" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <input
        type="text"
        value={name}
        maxLength={FOLD_NAME_MAX}
        placeholder="이름 (예: 풀이, 배경 설명)"
        aria-label="이름"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter" && !e.nativeEvent.isComposing) onClose();
        }}
      />
      <div className="fold-colors" role="radiogroup" aria-label="아이콘 색">
        {FOLD_COLORS.map((c) => (
          <button key={c} role="radio" aria-checked={c === color} aria-label={`색 ${c}`} style={{ background: c }} onClick={() => onPatch({ color: c })}>
            {c === color && <Check size={15} strokeWidth={3} />}
          </button>
        ))}
      </div>
      <div className="fn-actions">
        <button className="primary" onClick={onToggle}>
          {open ? "접기" : "펼치기"}
        </button>
        <button title="아이콘만 없애고 필기는 제자리에" onClick={onRelease}>
          <Undo2 size={16} />
          풀기
        </button>
        <button className="danger" onClick={onDelete}>
          <Trash2 size={16} />
          필기까지 지우기
        </button>
      </div>
    </section>,
    document.body,
  );
}

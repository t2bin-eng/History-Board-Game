import { Check, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { pageNumberLabel } from "../doc/boxes";
import type { DocState } from "../doc/types";
import type { Stroke } from "../ink/types";
import { onBackPress } from "../lib/nativeShell";
import { TwinGlyph } from "../view/TwinLayer";
import { canHoldTwin, NEW_PAGE } from "../view/useTwins";
import { PageThumb } from "./PageThumb";

// 필기 분신을 둘 쪽 고르기 (v1.9, SPEC 6장): 여러 쪽을 한 번에

interface Props {
  doc: DocState;
  pageId: string;
  inkOf: (pageId: string) => Stroke[];
  /** 이미 있는 쪽 */
  placed: ReadonlySet<string>;
  onPlace: (pageIds: string[]) => void;
  onClose: () => void;
}

export function TwinPicker({ doc, pageId, inkOf, placed, onPlace, onClose }: Props) {
  const [picked, setPicked] = useState<string[]>([]);
  const close = useRef(onClose);
  close.current = onClose;
  const hereRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    hereRef.current?.scrollIntoView({ block: "center" });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close.current();
    };
    window.addEventListener("keydown", onKey, true);
    const off = onBackPress(() => close.current());
    return () => {
      window.removeEventListener("keydown", onKey, true);
      off();
    };
  }, []);
  const toggle = (id: string) => setPicked((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal twin-pick" role="dialog" aria-label="분신을 둘 쪽" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <strong>
            <TwinGlyph px={19} /> 어느 쪽에 둘까요?
          </strong>
          <button className="pp-icon" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="tp-grid">
          {doc.pages.map((p) => {
            const here = p.id === pageId;
            const has = !here && placed.has(p.id);
            const on = picked.includes(p.id);
            const label = pageNumberLabel(doc.pages, doc.hidden, p.id) ?? "";
            const no = has || !canHoldTwin(p);
            return (
              <button key={p.id} ref={here ? hereRef : undefined} className={on ? "on" : ""} disabled={no} aria-pressed={on} aria-label={`${label}${here ? ", 지금 쪽" : has ? ", 이미 있음" : ""}`} onClick={() => toggle(p.id)}>
                <span className="tp-shot">
                  <PageThumb page={p} doc={doc} strokes={inkOf(p.id)} width={112} live={false} />
                  {on && (
                    <i>
                      <Check size={18} strokeWidth={3} />
                    </i>
                  )}
                </span>
                <small>
                  {label}
                  {here ? " · 지금" : has ? " · 있음" : ""}
                </small>
              </button>
            );
          })}
          <button className={`tp-new${picked.includes(NEW_PAGE) ? " on" : ""}`} aria-pressed={picked.includes(NEW_PAGE)} aria-label="새 쪽" onClick={() => toggle(NEW_PAGE)}>
            <span className="tp-shot">
              <Plus size={24} />
              {picked.includes(NEW_PAGE) && (
                <i>
                  <Check size={18} strokeWidth={3} />
                </i>
              )}
            </span>
            <small>새 쪽</small>
          </button>
        </div>
        <footer className="dialog-actions">
          <button className="btn" onClick={onClose}>
            취소
          </button>
          <button className="btn primary" disabled={!picked.length} onClick={() => onPlace(picked)}>
            {picked.length ? `${picked.length}쪽에 두기` : "쪽을 고르세요"}
          </button>
        </footer>
      </section>
    </div>
  );
}

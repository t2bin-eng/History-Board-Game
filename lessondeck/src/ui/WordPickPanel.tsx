import { ArrowLeftRight, BookPlus, GripHorizontal, Link, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { wordKey, type Words } from "../doc/words";
import { onBackPress } from "../lib/nativeShell";
import type { PickState } from "../lib/wordPick";
import { useFloatingDrag } from "../view/useFloatingDrag";

/** 본문에서 고른 낱말들 (v1.14): 쪽을 가리면 끌어서 옮길 수 있는 작은 창 */
export function WordPickPanel({ state, kept, fingerDraw, onDrop, onSwap, onJoin, onKeep, onCancel }: { state: PickState; kept?: Words; fingerDraw: boolean; onDrop: (key: string) => void; onSwap: (key: string) => void; onJoin: () => void; onKeep: () => void; onCancel: () => void }) {
  const float = useFloatingDrag<HTMLElement>({ storageKey: "lessondeck.wordPos", canStart: (t) => !t.closest("button, ul") });
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector(".ctx-menu, .modal-backdrop, .tool-settings")) return;
      e.stopPropagation();
      cancel.current();
    };
    window.addEventListener("keydown", onKey, true);
    const off = onBackPress(() => cancel.current());
    return () => {
      window.removeEventListener("keydown", onKey, true);
      off();
    };
  }, []);
  const n = state.picks.length;
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [n]);
  return (
    <section ref={float.ref} className={`word-pick${float.dragging ? " dragging" : ""}`} style={float.style} {...float.handlers} role="dialog" aria-label="본문에서 낱말 고르기" data-no-gesture>
      <header>
        <GripHorizontal size={18} aria-hidden="true" />
        <strong>낱말 고르기</strong>
        <button className="pp-icon" aria-label="그만두기" onClick={onCancel}>
          <X size={18} />
        </button>
      </header>
      {n ? (
        <ul ref={list}>
          {state.picks.map((p) => {
            const have = kept?.[wordKey(p.w)];
            return (
              <li key={p.key}>
                <span>
                  <b lang="en">{p.w}</b>
                  {have && !have.deleted && <em>{have.done != null ? "외운 단어" : "있음"}</em>}
                  {p.alt && (
                    <button className="wk-alt" title={`${p.alt}(으)로 바꾸기`} aria-label={`${p.w} 대신 ${p.alt}`} onClick={() => onSwap(p.key)}>
                      <ArrowLeftRight size={12} /> <span lang="en">{p.alt}</span>
                    </button>
                  )}
                  <small>{p.m || "사전에 없는 말 — 뜻 없이 담깁니다"}</small>
                </span>
                <button className="pp-icon" aria-label={`${p.w} 빼기`} onClick={() => onDrop(p.key)}>
                  <X size={16} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p>
          본문의 영어 낱말을 톡 누르거나 {fingerDraw ? "" : "펜으로 "}쓸어서 고르세요.
          <small>점선 밑줄은 이미 단어장에 있는 낱말입니다.</small>
        </p>
      )}
      {state.join && (
        <button className="wk-join" onClick={onJoin}>
          <Link size={15} />
          <span>
            <b lang="en">{state.join.text}</b> 한 말로
          </span>
        </button>
      )}
      <button className="btn primary" disabled={!n} onClick={onKeep}>
        <BookPlus size={18} /> {n ? `단어장에 ${n}개 담기` : "단어장에 담기"}
      </button>
    </section>
  );
}

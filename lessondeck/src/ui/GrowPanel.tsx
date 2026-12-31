import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Shrink, Undo2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { baseRect, frameOf, isGrown } from "../doc/pageCut";
import { GROW_MAX, type GrowSide } from "../doc/pageGrow";
import type { Page } from "../doc/types";
import { onBackPress } from "../lib/nativeShell";
import { useFloatingDrag } from "../view/useFloatingDrag";

// 페이지 늘리기 (v1.1, SPEC 6장 "페이지 늘리기"): 지금 페이지의 위·아래·왼쪽·오른쪽에 종이를 붙이는 작은 창.
// 창을 띄운 채로 필기하고, 모자라면 또 누를 수 있게 페이지를 가리지 않는다

interface Props {
  page: Page;
  /** 원래 페이지의 가로÷세로 */
  baseAspect: number;
  canUndo: boolean;
  onGrow: (side: GrowSide, amount: number) => void;
  onTrim: () => void;
  onUndo: () => void;
  onClose: () => void;
}

const AMOUNTS = [
  { v: 0.25, label: "¼쪽" },
  { v: 0.5, label: "반 쪽" },
  { v: 1, label: "한 쪽" },
];

const SIDES: { side: GrowSide; label: string; icon: typeof ArrowUp }[] = [
  { side: "top", label: "위로", icon: ArrowUp },
  { side: "left", label: "왼쪽으로", icon: ArrowLeft },
  { side: "right", label: "오른쪽으로", icon: ArrowRight },
  { side: "bottom", label: "아래로", icon: ArrowDown },
];

/** 작은 그림의 긴 변 (px) */
const MAP = 74;

export function GrowPanel({ page, baseAspect, canUndo, onGrow, onTrim, onUndo, onClose }: Props) {
  const [amount, setAmount] = useState(0.5);
  const float = useFloatingDrag<HTMLElement>({ storageKey: "lessondeck.growPos", canStart: (t) => !t.closest("button") });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector(".ctx-menu, .modal-backdrop, .tool-settings")) return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    const offBack = onBackPress(onClose);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      offBack();
    };
  }, [onClose]);

  const f = frameOf(page);
  const b = baseRect(page.cut);
  const w = f.w * baseAspect;
  const k = MAP / Math.max(w, f.h);
  const full = (side: GrowSide) => (side === "left" || side === "right" ? f.w : f.h) >= GROW_MAX - 0.01;
  return (
    <section ref={float.ref} className={`grow-panel${float.dragging ? " dragging" : ""}`} style={float.style} {...float.handlers} role="dialog" aria-label="페이지 늘리기" data-no-gesture>
      <header>
        <strong>페이지 늘리기</strong>
        <button aria-label="닫기" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div className="gp-pad">
        {SIDES.map(({ side, label, icon: Icon }) => (
          <button key={side} className={`gp-side ${side}`} aria-label={`${label} 늘리기`} title={`${label} 늘리기`} disabled={full(side)} onClick={() => onGrow(side, amount)}>
            <Icon size={20} />
          </button>
        ))}
        <svg className="gp-map" width={MAP} height={MAP} viewBox={`0 0 ${MAP} ${MAP}`} aria-hidden="true">
          <g transform={`translate(${(MAP - w * k) / 2} ${(MAP - f.h * k) / 2})`}>
            <rect className="paper" x={0.5} y={0.5} width={Math.max(1, w * k - 1)} height={Math.max(1, f.h * k - 1)} rx={2} />
            {b && <rect className="base" x={(b.x - f.x) * baseAspect * k + 2} y={(b.y - f.y) * k + 2} width={Math.max(1, b.w * baseAspect * k - 4)} height={Math.max(1, b.h * k - 4)} rx={1} />}
          </g>
        </svg>
      </div>
      <div className="gp-amount" role="radiogroup" aria-label="한 번에 늘릴 크기">
        {AMOUNTS.map((a) => (
          <button key={a.v} role="radio" aria-checked={amount === a.v} className={amount === a.v ? "active" : undefined} onClick={() => setAmount(a.v)}>
            {a.label}
          </button>
        ))}
      </div>
      <div className="gp-actions">
        <button disabled={!canUndo} onClick={onUndo}>
          <Undo2 size={16} /> 되돌리기
        </button>
        <button disabled={!isGrown(page)} title="늘린 곳에서 필기가 없는 쪽을 줄입니다" onClick={onTrim}>
          <Shrink size={16} /> 남는 곳 줄이기
        </button>
      </div>
    </section>
  );
}

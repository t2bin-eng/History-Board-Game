import { Box, ChartSpline, DraftingCompass, Ruler, Sigma, X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { INSTRUMENTS, removeTool, useMathTools, type Instrument } from "../lib/mathTools";

// 수학 도구 창 (v0.80, SPEC 6장 "수학 도구"): 대고 그리는 도구 꺼내기 + 수식·그래프·입체 도형 넣기.
// 도구 막대·강의 모드 바·길게 누르기 메뉴에서 연다.

interface Props {
  anchor: { left: number; top: number };
  pageId: string;
  onTool: (kind: Instrument) => void;
  onFormula: () => void;
  onGraph: () => void;
  onSolid: () => void;
  onClose: () => void;
}

const line = { fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinejoin: "round", strokeLinecap: "round" } as const;
const ICONS: Record<Instrument, ReactNode> = {
  ruler: <Ruler size={26} strokeWidth={1.7} />,
  set45: (
    <svg width={28} height={28} viewBox="0 0 28 28" {...line}>
      <path d="M4 24V5L23 24Z M9 19V14.5L13.5 19Z" />
    </svg>
  ),
  set30: (
    <svg width={28} height={28} viewBox="0 0 28 28" {...line}>
      <path d="M2.5 22V8L26 22Z M7 18.2V14L14 18.2Z" />
    </svg>
  ),
  protractor: (
    <svg width={28} height={28} viewBox="0 0 28 28" {...line}>
      <path d="M2.5 20.5a11.5 11.5 0 0 1 23 0Z M14 9v3.2 M6 12.5l2.3 2 M22 12.5l-2.3 2 M14 20.5l5-7" />
    </svg>
  ),
  compass: <DraftingCompass size={26} strokeWidth={1.7} />,
};

export function MathPanel({ anchor, pageId, onTool, onFormula, onGraph, onSolid, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const { tools, pageId: on } = useMathTools();
  const placed = on === pageId ? tools : [];
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !(e.target as Element).closest?.("[data-math-open]")) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const t = setTimeout(() => window.addEventListener("pointerdown", onDown, true));
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  return (
    <div ref={ref} className="tool-settings math-panel" role="dialog" aria-label="수학 도구" style={{ left: anchor.left, top: anchor.top }}>
      <div className="ts-label">대고 그리기</div>
      <div className="math-panel-tools">
        {INSTRUMENTS.map((i) => {
          const out = placed.some((t) => t.kind === i.kind);
          return (
            <button key={i.kind} className={out ? "on" : undefined} aria-pressed={out} title={i.note} onClick={() => (out ? removeTool(i.kind) : onTool(i.kind))}>
              {ICONS[i.kind]}
              {i.label}
            </button>
          );
        })}
        <button disabled={!placed.length} onClick={() => removeTool()}>
          <X size={24} strokeWidth={1.7} />
          모두 치우기
        </button>
      </div>
      <div className="ts-label">넣기</div>
      <div className="math-panel-tools">
        <button onClick={onFormula}>
          <Sigma size={26} strokeWidth={1.7} />
          수식
        </button>
        <button onClick={onGraph}>
          <ChartSpline size={26} strokeWidth={1.7} />
          함수 그래프
        </button>
        <button onClick={onSolid}>
          <Box size={26} strokeWidth={1.7} />
          입체 도형
        </button>
      </div>
      <p className="ts-note">{placed.length ? "손가락으로 끌어 옮기고 두 손가락으로 돌리기 · 펜을 변에 대고 그으면 곧은 선" : "꺼낸 도구에 펜을 대고 그으면 cm 길이대로 그려집니다"}</p>
    </div>
  );
}

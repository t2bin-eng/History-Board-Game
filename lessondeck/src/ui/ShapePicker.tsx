import { Wand2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SOLID_KINDS, solidAspect } from "../ink/solids";
import { isSolid, pickIconSpec, SHAPE_CORRECTIONS, shapeOutlinePath, shapePathsPx, SHAPE_KINDS, type ShapeCorrection, type ShapePick, type ShapeTool } from "../ink/shapes";

interface Props {
  anchor: { left: number; top: number };
  /** 지금 도형 모드 (없으면 꺼짐) */
  current: ShapeTool | null;
  /** 도형 보정 (v0.68): 0.67까지의 "자동"을 합침 — 펜 설정 창·펜 원형 메뉴와 같은 설정 */
  correction: ShapeCorrection;
  onCorrection: (m: ShapeCorrection) => void;
  onPick: (kind: ShapeTool) => void;
  onOff: () => void;
  onClose: () => void;
  /** 처음 열 칸 (v0.80). 없으면 지금 고른 도형이 있는 칸 */
  solids?: boolean;
}

const ICON = 30;
const ICON_PAGE = { width: ICON, height: ICON };

/** 고르기 단추의 작은 그림 */
function icon(kind: ShapePick): string {
  if (isSolid(kind)) {
    const k = solidAspect(kind);
    const w = 24 / Math.max(1, k);
    return shapeOutlinePath(shapePathsPx(pickIconSpec(kind, w / ICON, (w * k) / ICON), ICON_PAGE, 1.1), 1.1);
  }
  const line = kind === "line" || kind === "arrow" || kind === "arrow2";
  const w = line ? 24 / ICON : 22 / ICON;
  const h = line ? 0 : kind === "rect" || kind === "roundrect" || kind === "parallelogram" || kind === "trapezoid" ? 16 / ICON : kind === "blockarrow" ? 15 / ICON : 22 / ICON;
  return shapeOutlinePath(shapePathsPx(pickIconSpec(kind, w, h), ICON_PAGE, 2), 2);
}

// 도형 모드 고르기: 도형을 고르면 도형 모드가 켜지고, 펜을 대는 곳에서부터 끌어 그린다.
// 맨 위는 도형 보정(그린 획을 도형으로 바꾸기: 끄기 · 멈추면 · 뗄 때마다, v0.68)
export function ShapePicker({ anchor, current, correction, onCorrection, onPick, onOff, onClose, solids }: Props) {
  // 평면 · 입체 (v0.80)
  const [tab, setTab] = useState<"flat" | "solid">((solids ?? (!!current && isSolid(current))) ? "solid" : "flat");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  return (
    <div ref={ref} className="tool-settings shape-picker" style={{ left: anchor.left, top: anchor.top }} role="dialog" aria-label="도형 모드">
      <div className="ts-title">도형</div>
      <div className="shape-correct" role="radiogroup" aria-label="도형 보정">
        <span className="shape-correct-title">
          <Wand2 size={16} aria-hidden="true" /> 그린 획을 도형으로 (도형 보정)
        </span>
        <div className="ts-row ts-targets">
          {SHAPE_CORRECTIONS.map((c) => (
            <button key={c.id} role="radio" aria-checked={correction === c.id} className={`ts-target${correction === c.id ? " active" : ""}`} title={c.hint} onClick={() => onCorrection(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
        <small>{SHAPE_CORRECTIONS.find((c) => c.id === correction)?.hint}</small>
      </div>
      <div className="ts-tabs" role="tablist" aria-label="도형 종류">
        {([["flat", "평면 도형"], ["solid", "입체 도형"]] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : undefined} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="ts-label">끌어서 그리기 · 톡 누르면 기본 크기</div>
      <div className="shape-grid">
        {(tab === "solid" ? SOLID_KINDS : SHAPE_KINDS).map(({ kind, label }) => (
          <button key={kind} className={current === kind ? "on" : undefined} aria-label={label} aria-pressed={current === kind} title={label} onClick={() => onPick(kind)}>
            <svg width={ICON} height={ICON} aria-hidden="true">
              <path d={icon(kind)} fill="currentColor" />
            </svg>
            <span>{label}</span>
          </button>
        ))}
      </div>
      {current && (
        <button className="shape-off" onClick={onOff}>
          <X size={16} /> 도형 모드 끄기 (펜으로)
        </button>
      )}
    </div>
  );
}

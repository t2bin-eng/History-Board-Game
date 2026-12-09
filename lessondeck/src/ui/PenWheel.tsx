import { Activity, Droplet, Gauge, Minus, Shapes, WandSparkles } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { RICH_COLORS, RICH_HIGHLIGHTERS } from "../doc/swatches";
import { HIGHLIGHTER_ALPHA, WIDTH_LEVELS } from "../ink/palette";
import { SHAPE_CORRECTIONS, type ShapeCorrection } from "../ink/shapes";
import { STABILIZE_LEVELS } from "../ink/smoothing";
import type { PenPreset } from "../ink/types";
import { Dial } from "./Dial";
import { PenGlyph, penName } from "./PenPalette";
import { CalibrateRow, HL_DIAL, OPACITY_CHOICES, PEN_DIAL, type StabilizeProps } from "./ToolSettings";

// 펜 원형 메뉴 (v0.67, SPEC 6장 "펜 원형 메뉴"): 쓰던 자리에 지금 펜을 가운데 두고 둘레에 굵기·필압·도형 보정·필기 보정·
// 손떨림 보정·투명도·색. 켜고 끄는 것은 누르면 바로, 값을 고르는 것은 링 아래(자리가 없으면 위)에 작은 창.
// 펜으로 같은 자리를 빠르게 두 번 누르거나 길게 누르기 메뉴의 "펜 메뉴"로 연다. 바깥을 누르면 닫히고 그대로 쓴다

interface Props {
  /** 가운데 자리 (화면 좌표) */
  x: number;
  y: number;
  preset: PenPreset;
  onChange: (patch: Partial<PenPreset>) => void;
  correction: { straighten: boolean; beautify: boolean; onBeautify: (on: boolean) => void; shape: ShapeCorrection; onShape: (m: ShapeCorrection) => void };
  stabilize: StabilizeProps;
  /** 이 도구의 최근 색 */
  recent?: string[];
  /** 가운데 펜을 누르면: 모든 설정 (펜 설정 창) */
  onMore: (anchor: { left: number; top: number }) => void;
  onClose: () => void;
}

type Panel = "width" | "stabilize" | "opacity" | "color" | "shape";

interface Item {
  id: string;
  label: string;
  /** 단추 안 */
  face: ReactNode;
  /** 이름 아래 지금 값 (켬·끔, 2.0, 보통 …) */
  state: string;
  /** 켜고 끄는 것: 켜져 있으면 강조 */
  on?: boolean;
  panel?: Panel;
  act?: () => void;
}

/** 링 반지름 · 단추 지름 · 링 바깥까지 (이름 포함, px) */
export const WHEEL_R = 112;
const ITEM = 56;
const REACH = WHEEL_R + ITEM / 2 + 30;
const MARGIN = 8;
const PANEL_W = 312;

/** 단추 자리: n개를 고르게, 첫 둘이 위 가운데를 사이에 두게 (굵기 왼쪽 위 · 필압 오른쪽 위, 손그림 시안처럼) */
export function wheelAngles(n: number): number[] {
  const step = 360 / n;
  return Array.from({ length: n }, (_, i) => -90 - step / 2 + i * step);
}

/** 가운데 자리를 화면 안으로 (링이 잘리지 않게) */
export function clampCenter(x: number, y: number, w: number, h: number): { x: number; y: number } {
  const fit = (v: number, size: number) => (size < REACH * 2 + MARGIN * 2 ? size / 2 : Math.min(size - REACH - MARGIN, Math.max(REACH + MARGIN, v)));
  return { x: fit(x, w), y: fit(y, h) };
}

/** 투명도 = 1 − 불투명도 (펜 설정 창의 불투명도 100·80·60·40%와 같은 값) */
const transparency = (o: number | undefined) => Math.round((1 - (o ?? 1)) * 100);

export function PenWheel(props: Props) {
  const { preset } = props;
  const hl = preset.tool === "highlighter";
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [view, setView] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const c = clampCenter(props.x, props.y, view.w, view.h);

  // 바깥을 누르면 닫는다 (누른 펜은 그대로 쓴다). Esc도
  const closeRef = useRef(props.onClose);
  closeRef.current = props.onClose;
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || panelRef.current?.contains(t)) return;
      closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    const onResize = () => setView({ w: window.innerWidth, h: window.innerHeight });
    // 연 바로 그 누름이 닫기가 되지 않게 다음 틱에
    const t = setTimeout(() => window.addEventListener("pointerdown", onDown, true));
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  // 값 고르는 창: 링 아래, 자리가 없으면 위 (화면 밖으로 나가지 않게)
  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const h = el.offsetHeight;
    const below = c.y + REACH;
    const above = c.y - REACH - h;
    const top = below + h + MARGIN <= view.h ? below : above >= MARGIN ? above : Math.max(MARGIN, view.h - h - MARGIN);
    el.style.top = `${top}px`;
    el.style.left = `${Math.min(view.w - PANEL_W - MARGIN, Math.max(MARGIN, c.x - PANEL_W / 2))}px`;
  });

  const toggle = (on: boolean) => (on ? "켬" : "끔");
  const level = STABILIZE_LEVELS.find((l) => l.id === props.stabilize.level) ?? STABILIZE_LEVELS[2];
  const shapeState = props.correction.shape === "off" ? "끔" : (SHAPE_CORRECTIONS.find((c) => c.id === props.correction.shape)?.label ?? "");
  const widthFace = (
    <span
      className="pw-width-line"
      style={{ height: Math.max(2, Math.min(14, preset.width * (hl ? 0.4 : 1.4))), background: preset.color, opacity: hl ? HIGHLIGHTER_ALPHA : (preset.opacity ?? 1) }}
    />
  );
  const items: Item[] = hl
    ? [
        { id: "width", label: "굵기", face: widthFace, state: String(Math.round(preset.width)), panel: "width" },
        {
          id: "straight",
          label: "곧게 긋기",
          face: <Minus size={22} />,
          state: toggle(!!preset.straight),
          on: !!preset.straight,
          act: () => props.onChange({ straight: !preset.straight }),
        },
        // 도형 보정 (v0.68): 끄기 · 멈추면 · 뗄 때마다 (0.67까지 도형 목록의 "자동"을 합침)
        { id: "shape", label: "도형 보정", face: <Shapes size={21} />, state: shapeState, on: props.correction.straighten, panel: "shape" },
        { id: "stabilize", label: "손떨림 보정", face: <Activity size={21} />, state: level.label, panel: "stabilize" },
        { id: "color", label: "색", face: <span className="pw-color-dot" style={{ background: preset.color }} />, state: "", panel: "color" },
      ]
    : [
        { id: "width", label: "굵기", face: widthFace, state: preset.width.toFixed(1), panel: "width" },
        {
          id: "pressure",
          label: "필압",
          face: <Gauge size={21} />,
          state: toggle(!preset.fixedWidth),
          on: !preset.fixedWidth,
          act: () => props.onChange({ fixedWidth: !preset.fixedWidth ? true : undefined }),
        },
        // 도형 보정 (v0.68): 끄기 · 멈추면 · 뗄 때마다 (0.67까지 도형 목록의 "자동"을 합침)
        { id: "shape", label: "도형 보정", face: <Shapes size={21} />, state: shapeState, on: props.correction.straighten, panel: "shape" },
        {
          id: "beautify",
          label: "필기 보정",
          face: <WandSparkles size={21} />,
          state: toggle(props.correction.beautify),
          on: props.correction.beautify,
          act: () => props.correction.onBeautify(!props.correction.beautify),
        },
        { id: "stabilize", label: "손떨림 보정", face: <Activity size={21} />, state: level.label, panel: "stabilize" },
        {
          id: "opacity",
          label: "투명도",
          face: <Droplet size={21} style={{ opacity: Math.max(0.35, preset.opacity ?? 1) }} />,
          state: transparency(preset.opacity) ? `${transparency(preset.opacity)}%` : "없음",
          panel: "opacity",
        },
        { id: "color", label: "색", face: <span className="pw-color-dot" style={{ background: preset.color }} />, state: "", panel: "color" },
      ];
  const angles = wheelAngles(items.length);
  const swatches = hl ? RICH_HIGHLIGHTERS : RICH_COLORS;
  const color = preset.color.toLowerCase();

  return (
    <>
      <div
        ref={ref}
        className="pen-wheel"
        role="dialog"
        aria-label="펜 메뉴"
        data-no-gesture
        style={{ left: c.x, top: c.y } as CSSProperties}
      >
        <button
          className="pw-center"
          aria-label={`${hl ? "형광펜" : penName(preset)} — 모든 설정`}
          title="모든 설정 (펜 종류·색 코드·S펜 버튼 …)"
          onClick={() => props.onMore({ left: Math.max(MARGIN, c.x - 150), top: Math.max(MARGIN, c.y - 120) })}
        >
          <span className="pw-glyph">
            <PenGlyph preset={preset} />
          </span>
          <span className="pw-center-name">{hl ? "형광펜" : penName(preset)}</span>
          <span className="pw-center-more">모든 설정</span>
        </button>
        {items.map((it, i) => {
          const a = (angles[i] * Math.PI) / 180;
          const open = it.panel && panel === it.panel;
          return (
            <div
              key={it.id}
              className="pw-item"
              style={{ "--dx": `${Math.cos(a) * WHEEL_R}px`, "--dy": `${Math.sin(a) * WHEEL_R}px`, "--i": i } as CSSProperties}
            >
              <button
                className={`pw-btn${it.on ? " on" : ""}${open ? " open" : ""}`}
                aria-label={`${it.label}${it.state ? ` ${it.state}` : ""}`}
                {...(it.act ? { "aria-pressed": !!it.on } : { "aria-expanded": !!open })}
                onClick={() => {
                  if (it.act) it.act();
                  else setPanel((p) => (p === it.panel ? null : it.panel!));
                }}
              >
                {it.face}
              </button>
              <span className="pw-label">
                {it.label}
                {it.state && <small className={it.on ? "on" : undefined}>{it.state}</small>}
              </span>
            </div>
          );
        })}
      </div>
      {panel && (
        <div ref={panelRef} className="pw-panel" role="group" aria-label={items.find((x) => x.panel === panel)?.label} data-no-gesture style={{ width: PANEL_W }}>
          {panel === "width" && (
            <div className="ts-row ts-width-row">
              <Dial
                value={preset.width}
                {...(hl ? HL_DIAL : PEN_DIAL)}
                scale="log"
                label={hl ? "형광펜 굵기" : "펜 굵기"}
                format={(v) => (hl ? String(Math.round(v)) : v.toFixed(1))}
                color={preset.color}
                size={76}
                onChange={(v) => props.onChange({ width: v })}
              />
              <div className="ts-width-levels" role="radiogroup" aria-label="굵기">
                {WIDTH_LEVELS[preset.tool].map((w, i) => (
                  <button key={w} role="radio" aria-checked={preset.width === w} className={`ts-width${preset.width === w ? " active" : ""}`} onClick={() => props.onChange({ width: w })}>
                    <span className="ts-width-line" style={{ height: hl ? 4 + i * 4 : 2 + i * 2, background: preset.color, opacity: hl ? HIGHLIGHTER_ALPHA : (preset.opacity ?? 1) }} />
                    <span className="ts-width-label">{["가늘게", "보통", "굵게"][i]}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {panel === "shape" && (
            <>
              <div className="ts-row ts-targets" role="radiogroup" aria-label="도형 보정">
                {SHAPE_CORRECTIONS.map((c) => (
                  <button key={c.id} role="radio" aria-checked={props.correction.shape === c.id} className={`ts-target${props.correction.shape === c.id ? " active" : ""}`} onClick={() => props.correction.onShape(c.id)}>
                    {c.label}
                  </button>
                ))}
              </div>
              <small className="pw-hint">{SHAPE_CORRECTIONS.find((c) => c.id === props.correction.shape)?.hint}</small>
            </>
          )}
          {panel === "stabilize" && (
            <>
              <div className="ts-row ts-targets" role="radiogroup" aria-label="손떨림 보정">
                {STABILIZE_LEVELS.map((l) => (
                  <button key={l.id} role="radio" aria-checked={props.stabilize.level === l.id} className={`ts-target${props.stabilize.level === l.id ? " active" : ""}`} onClick={() => props.stabilize.onChange(l.id)}>
                    {l.label}
                  </button>
                ))}
              </div>
              <CalibrateRow stabilize={props.stabilize} />
            </>
          )}
          {panel === "opacity" && (
            <div className="ts-row ts-targets" role="radiogroup" aria-label="투명도">
              {OPACITY_CHOICES.map((o) => {
                const on = Math.abs((preset.opacity ?? 1) - o) < 0.05;
                const t = transparency(o);
                return (
                  <button key={o} role="radio" aria-checked={on} className={`ts-target${on ? " active" : ""}`} onClick={() => props.onChange({ opacity: o < 1 ? o : undefined })}>
                    {t ? `${t}%` : "없음"}
                  </button>
                );
              })}
            </div>
          )}
          {panel === "color" && (
            <>
              <div className="ts-row ts-colors pw-colors" role="radiogroup" aria-label="색상">
                {swatches.map((s) => (
                  <button key={s} role="radio" aria-checked={color === s} aria-label={s} className={`ts-swatch${color === s ? " active" : ""}`} style={{ background: s }} onClick={() => props.onChange({ color: s })} />
                ))}
              </div>
              {!!props.recent?.length && (
                <div className="ts-row ts-colors ts-recent pw-colors" role="radiogroup" aria-label="최근 색">
                  {props.recent.map((s) => (
                    <button key={s} role="radio" aria-checked={color === s} aria-label={`최근 ${s}`} className={`ts-swatch${color === s ? " active" : ""}`} style={{ background: s }} onClick={() => props.onChange({ color: s })} />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}

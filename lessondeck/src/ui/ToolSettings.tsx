import { art } from "./art";
import { Dial } from "./Dial";
import { isNativeApp } from "../lib/platform";
import { useTheme } from "../lib/theme";
import { Check, PenLine, Pipette, Trash2, Volume2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { RICH_COLORS, RICH_HIGHLIGHTERS } from "../doc/swatches";
import { ERASER_MODES, ERASER_TARGETS, isColorTarget, type EraserMode, type EraserTarget } from "../ink/eraser";
import { PEN_BUTTON_ACTIONS, type PenButtonAction } from "../ink/penButton";
import { ERASER_LEVELS, HIGHLIGHTER_ALPHA, WIDTH_LEVELS } from "../ink/palette";
import { normalizeHex } from "../ink/recentColors";
import { previewPenSound, setPenSound, SOUND_LEVELS, usePenSound } from "../ink/penSound";
import { kindOf, type SoundKind } from "../ink/penTexture";
import { STABILIZE_LEVELS, type StabilizeLevel } from "../ink/smoothing";
import { handSummary, type HandProfile } from "../ink/handProfile";
import { TIDY_LABELS, type TidyLevel } from "../ink/handShapes";
import { SHAPE_CORRECTIONS, type ShapeCorrection } from "../ink/shapes";
import type { PenNib, PenPreset } from "../ink/types";

interface Anchor {
  left: number;
  top: number;
}

type Props =
  | {
      kind: "preset";
      anchor: Anchor;
      preset: PenPreset;
      onChange: (patch: Partial<PenPreset>) => void;
      /** 도형 보정·필기 보정 켜고 끄기 (기기 설정) */
      correction: {
        straighten: boolean;
        beautify: boolean;
        onStraighten: (on: boolean) => void;
        onBeautify: (on: boolean) => void;
        /** 도형 보정 하는 때 (v0.68): 끄기 · 멈추면 · 뗄 때마다 */
        shape: ShapeCorrection;
        onShape: (m: ShapeCorrection) => void;
      };
      /** 필압 끄기를 모든 펜·문서에 (v0.78, 기기 설정) */
      pressureAll?: { on: boolean; onChange: (on: boolean) => void };
      /** S펜 버튼을 누른 채 쓸 때 (v0.33, 기기 설정) */
      penButton?: { action: PenButtonAction; onChange: (a: PenButtonAction) => void };
      /** 이 도구의 최근 색 (v0.42) */
      recent?: string[];
      /** 이 형광펜 색의 뜻 (v1.5, 단권화 노트에 모으는 문서에서) */
      meaning?: string;
      /** 스포이트로 화면에서 색 가져오기 (v0.42) */
      onEyedropper?: () => void;
      /** 펜 띄워 미리보기 (v0.69, 기기 설정) */
      penHover?: { on: boolean; onChange: (on: boolean) => void };
      /** 펜 두 번 톡 → 펜 원형 메뉴 (v0.70.1) */
      penDoubleTap?: { on: boolean; onChange: (on: boolean) => void };
      /** 손떨림 보정 세기 (v0.42, 기기 설정) */
      stabilize?: StabilizeProps;
      onClose: () => void;
    }
  | {
      kind: "eraser";
      anchor: Anchor;
      eraserSize: number;
      onEraserSize: (size: number) => void;
      /** 지울 것 (v0.32): 전부 · 펜만 · 형광펜만 */
      eraserTarget: EraserTarget;
      onEraserTarget: (target: EraserTarget) => void;
      /** 이 페이지의 필기에 쓰인 색 (v1.1 색 골라서 지우기) */
      pageColors: { color: `#${string}`; count: number }[];
      /** 지우는 방법 (v0.40): 획 통째로 · 문지른 부분만 · 픽셀 단위 (v1.2) */
      eraserMode: EraserMode;
      onEraserMode: (mode: EraserMode) => void;
      onClearPage: () => void;
      onClose: () => void;
    };

const LEVEL_NAMES = ["가늘게", "보통", "굵게"];
const ERASER_NAMES = ["미세", "작게", "보통", "크게"];

/** 펜 설정 창의 칸 (v0.79) */
type PenTab = "look" | "write" | "spen";
const PEN_TABS: { id: PenTab; label: string }[] = [
  { id: "look", label: "색 · 굵기" },
  { id: "write", label: "필기감 · 보정" },
  { id: "spen", label: "S펜" },
];
/** 마지막으로 본 칸 (앱을 켜 둔 동안) */
let lastTab: PenTab = "look";

/** 굵기 다이얼 범위 (v0.56, 페이지 가로 1000 기준): 펜 0.5~12 (0.1씩), 형광펜 4~50 (1씩) */
export const PEN_DIAL = { min: 0.5, max: 12, step: 0.1 };
export const HL_DIAL = { min: 4, max: 50, step: 1 };

/** 펜 종류 (v0.41): 볼펜은 nib 없음 */
const NIB_CHOICES: { id: PenNib | undefined; label: string; art: string | string[] }[] = [
  { id: undefined, label: "볼펜", art: "editor-tools/fineliner" },
  { id: "fountain", label: "만년필", art: "editor-tools/fountain-pen" },
  // 캘리그래피 펜 그림이 있는 테마(v0.49 수련 정원)는 그 그림, 없으면 스타일러스
  { id: "calligraphy", label: "캘리그래피", art: ["editor-tools/calligraphy-pen", "editor-tools/stylus"] },
  { id: "pencil", label: "연필", art: "editor-tools/mechanical-pencil" },
];
/** 불투명도 (v0.41): 1이면 opacity 없음 */
export const OPACITY_CHOICES = [1, 0.8, 0.6, 0.4];

function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (on: boolean) => void; label: string; hint: string }) {
  return (
    <button role="switch" aria-checked={on} className={`ts-toggle${on ? " on" : ""}`} title={hint} onClick={() => onChange(!on)}>
      <span className="ts-check">{on && <Check size={13} strokeWidth={3} />}</span>
      <span className="ts-toggle-text">
        {label}
        <small>{hint}</small>
      </span>
    </button>
  );
}

/** 16진수 색 입력 (v0.42): 엔터·포커스를 떠나면 적용, 잘못 쓰면 원래대로 */
function HexInput({ color, onColor }: { color: string; onColor: (c: string) => void }) {
  const [text, setText] = useState(color);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setText(color);
    setBad(false);
  }, [color]);
  const apply = () => {
    const c = normalizeHex(text);
    if (!c) {
      setBad(text.trim() !== "" && text.trim() !== color);
      setText(color);
      return;
    }
    setBad(false);
    setText(c);
    if (c !== color.toLowerCase()) onColor(c);
  };
  return (
    <label className={`ts-hex${bad ? " bad" : ""}`} title="16진수 색 (#RRGGBB)">
      <span className="ts-hex-dot" style={{ background: normalizeHex(text) ?? color }} />
      <input
        type="text"
        aria-label="색 코드"
        value={text}
        maxLength={7}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        onChange={(e) => {
          setText(e.target.value);
          setBad(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            apply();
            (e.target as HTMLInputElement).blur();
          }
          // Escape는 창 닫기 (위로 올려 보낸다)
        }}
        onBlur={apply}
      />
    </label>
  );
}

/** 손떨림 보정 세기 (v0.42)와 내 필기에 맞추기 (v0.72) — 펜 설정 창·펜 원형 메뉴가 같이 쓴다 */
export interface StabilizeProps {
  level: StabilizeLevel;
  onChange: (level: StabilizeLevel) => void;
  /** 내 필기에 맞추기 화면 열기 */
  onCalibrate?: () => void;
  /** 지금 기기 필기 프로필 (맞춘 적 없으면 null) */
  profile?: HandProfile | null;
  /** 맞춘 필압 곡선·다듬기·튐 잇기 지우기 (펜이 보낸 그대로 · 보통 · 기본) */
  onResetHand?: () => void;
  /** 내 글씨로 다듬기 세기 (v1.7). 배운 글씨가 없으면 null */
  tidy?: TidyLevel | null;
  onTidy?: (t: TidyLevel) => void;
}

/** 내 글씨로 다듬기 (v1.7): 배운 글씨가 있을 때만 */
function TidyRow({ stabilize: { tidy, onTidy } }: { stabilize: StabilizeProps }) {
  if (tidy === null || tidy === undefined || !onTidy) return null;
  return (
    <>
      <div className="ts-label">내 글씨로 다듬기</div>
      <div className="ts-row ts-targets" role="radiogroup" aria-label="내 글씨로 다듬기">
        {([0, 1, 2, 3] as const).map((t) => (
          <button key={t} role="radio" aria-checked={tidy === t} className={`ts-target${tidy === t ? " active" : ""}`} onClick={() => onTidy(t)}>
            {TIDY_LABELS[t]}
          </button>
        ))}
      </div>
    </>
  );
}

/** 필기구 소리 (v1.10): 켜거나 크기를 고르면 지금 펜의 소리를 들려준다. 펜·지우개 창에 같은 칸 */
function SoundRow({ kind }: { kind: SoundKind }) {
  const { on, level } = usePenSound();
  const change = (patch: Parameters<typeof setPenSound>[0]) => {
    setPenSound(patch);
    if (patch.on !== false) previewPenSound(kind);
  };
  return (
    <>
      <div className="ts-row ts-toggles" aria-label="필기구 소리">
        <Toggle on={on} onChange={(v) => change({ on: v })} label="필기구 소리" hint="도구마다 다르게" />
        {on && (
          <button className="ts-target ts-listen" onClick={() => previewPenSound(kind)}>
            <Volume2 size={16} /> 들어 보기
          </button>
        )}
      </div>
      {on && (
        <>
          <div className="ts-row ts-targets" role="radiogroup" aria-label="소리 크기">
            {SOUND_LEVELS.map((l) => (
              <button key={l.id} role="radio" aria-checked={level === l.id} className={`ts-target${level === l.id ? " active" : ""}`} onClick={() => change({ level: l.id })}>
                {l.label}
              </button>
            ))}
          </div>
          <small className="ts-sound-note">
            강의 모드와 녹음 중에는 나지 않습니다.
            {isNativeApp && " 두 소리가 겹치면 태블릿 설정의 S펜 소리를 끄세요."}
          </small>
        </>
      )}
    </>
  );
}

/** 내 필기에 맞추기 단추 + 맞춘 설정 요약 (v0.72, v0.73: 다듬기·튐 잇기) */
export function CalibrateRow({ stabilize }: { stabilize: StabilizeProps }) {
  if (!stabilize.onCalibrate) return null;
  const parts = stabilize.profile ? handSummary(stabilize.profile) : [];
  return (
    <div className="ts-row hp-row">
      <button className="ts-target hp-open" onClick={stabilize.onCalibrate}>
        <PenLine size={15} /> 내 필기에 맞추기
      </button>
      {parts.length > 0 && (
        <>
          <small className="hp-state">맞춤: {parts.join(" · ")}</small>
          {stabilize.onResetHand && (
            <button className="ts-target" style={{ flex: "0 0 auto", padding: "0 12px" }} onClick={stabilize.onResetHand}>
              되돌리기
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function ToolSettings(props: Props) {
  const theme = useTheme();
  const ref = useRef<HTMLDivElement>(null);
  const [tab, setTabState] = useState<PenTab>(lastTab);
  const setTab = (t: PenTab) => {
    lastTab = t;
    setTabState(t);
  };
  // 고른 색만 지우기 (v1.1)
  const eraserColor = props.kind === "eraser" && isColorTarget(props.eraserTarget) ? props.eraserTarget : null;
  const eraserColorCount = props.kind === "eraser" ? (props.pageColors.find((c) => c.color === eraserColor)?.count ?? 0) : 0;

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) props.onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    // 이 팝오버를 연 바로 그 탭이 닫기로 처리되지 않도록 다음 틱에 등록한다
    const t = setTimeout(() => window.addEventListener("pointerdown", onDown, true));
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [props.onClose]);

  // 화면 안에 들어오게 (v0.41: 펜 종류·불투명도로 길어짐): 아래로 넘치면 위로 올리고, 그래도 길면 스크롤
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const margin = 8;
    const room = window.innerHeight - margin * 2;
    el.style.maxHeight = `${room}px`;
    const h = Math.min(el.scrollHeight, room);
    const top = Math.max(margin, Math.min(props.anchor.top, window.innerHeight - margin - h));
    el.style.top = `${top}px`;
  });

  return (
    <div ref={ref} className="tool-settings" style={{ left: props.anchor.left, top: props.anchor.top }} role="dialog">
      {props.kind === "preset" ? (
        <>
          <div className="ts-title">
            {props.preset.tool === "highlighter" ? "형광펜" : `펜 (${NIB_CHOICES.find((n) => n.id === props.preset.nib)?.label ?? "볼펜"})`}
          </div>
          {/* 칸 (v0.79): 한 줄로 길어진 창을 셋으로 — 태블릿 화면 안에 스크롤 없이 */}
          <div className="ts-tabs" role="tablist" aria-label="펜 설정">
            {PEN_TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : undefined} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          {tab === "look" && (
            <>
          <div className="ts-row ts-colors" role="radiogroup" aria-label="색상">
            {(props.preset.tool === "highlighter" ? RICH_HIGHLIGHTERS : RICH_COLORS).map((c) => (
              <button
                key={c}
                role="radio"
                aria-checked={props.preset.color.toLowerCase() === c}
                aria-label={c}
                className={`ts-swatch${props.preset.color.toLowerCase() === c ? " active" : ""}`}
                style={{ background: c }}
                onClick={() => props.onChange({ color: c })}
              />
            ))}
            {/* 다른 색: 기기의 색 고르기 창 (목록에 없는 색이면 그 색으로 보여 준다) */}
            <label
              className={`ts-swatch ts-custom${(props.preset.tool === "highlighter" ? RICH_HIGHLIGHTERS : RICH_COLORS).includes(props.preset.color.toLowerCase()) ? "" : " active"}`}
              title="다른 색"
              style={
                (props.preset.tool === "highlighter" ? RICH_HIGHLIGHTERS : RICH_COLORS).includes(props.preset.color.toLowerCase())
                  ? undefined
                  : { background: props.preset.color }
              }
            >
              <input type="color" aria-label="다른 색" value={props.preset.color} onChange={(e) => props.onChange({ color: e.target.value })} />
            </label>
          </div>
          {props.meaning && <p className="ts-meaning">{props.meaning}</p>}
          {/* 최근 색 (v0.42): 이 도구로 고른 색, 최근 것부터 10개 */}
          {!!props.recent?.length && (
            <>
              <div className="ts-label">최근 색</div>
              <div className="ts-row ts-colors ts-recent" role="radiogroup" aria-label="최근 색">
                {props.recent.map((c) => (
                  <button
                    key={c}
                    role="radio"
                    aria-checked={props.preset.color.toLowerCase() === c}
                    aria-label={`최근 ${c}`}
                    className={`ts-swatch${props.preset.color.toLowerCase() === c ? " active" : ""}`}
                    style={{ background: c }}
                    onClick={() => props.onChange({ color: c })}
                  />
                ))}
              </div>
            </>
          )}
          {/* 스포이트 · 색 코드 (v0.42) */}
          <div className="ts-row ts-colortools">
            {props.onEyedropper && (
              <button className="ts-target ts-eyedrop" onClick={props.onEyedropper} title="화면을 눌러 그 자리 색 가져오기">
                <Pipette size={15} /> 스포이트
              </button>
            )}
            <HexInput color={props.preset.color} onColor={(c) => props.onChange({ color: c })} />
          </div>
          {/* 굵기 (v0.56): 돌리는 다이얼로 아무 굵기나 + 세 단계 */}
          <div className="ts-row ts-width-row">
            <Dial
              value={props.preset.width}
              {...(props.preset.tool === "highlighter" ? HL_DIAL : PEN_DIAL)}
              scale="log"
              label={props.preset.tool === "highlighter" ? "형광펜 굵기" : "펜 굵기"}
              format={(v) => (props.preset.tool === "highlighter" ? String(Math.round(v)) : v.toFixed(1))}
              color={props.preset.color}
              size={76}
              onChange={(v) => props.onChange({ width: v })}
            />
          <div className="ts-width-levels" role="radiogroup" aria-label="굵기">
            {WIDTH_LEVELS[props.preset.tool].map((w, i) => (
              <button
                key={w}
                role="radio"
                aria-checked={props.preset.width === w}
                className={`ts-width${props.preset.width === w ? " active" : ""}`}
                onClick={() => props.onChange({ width: w })}
              >
                <span
                  className="ts-width-line"
                  style={{
                    height: props.preset.tool === "highlighter" ? 4 + i * 4 : 2 + i * 2,
                    background: props.preset.color,
                    opacity: props.preset.tool === "highlighter" ? HIGHLIGHTER_ALPHA : (props.preset.opacity ?? 1),
                  }}
                />
                <span className="ts-width-label">{LEVEL_NAMES[i]}</span>
              </button>
            ))}
          </div>
          </div>
          {props.preset.tool === "pen" && (
            <>
              <div className="ts-row ts-targets" role="radiogroup" aria-label="펜 종류">
                {NIB_CHOICES.map((n) => (
                  <button
                    key={n.label}
                    role="radio"
                    aria-checked={props.preset.nib === n.id}
                    className={`ts-target ts-nib${props.preset.nib === n.id ? " active" : ""}`}
                    onClick={() => props.onChange({ nib: n.id })}
                  >
                    {/* v0.47 디자인: 판서 도구 그림 */}
                    <img src={art(n.art, theme)} alt="" draggable={false} />
                    {n.label}
                  </button>
                ))}
              </div>
              <div className="ts-row ts-targets" role="radiogroup" aria-label="불투명도">
                {OPACITY_CHOICES.map((o) => {
                  const on = Math.abs((props.preset.opacity ?? 1) - o) < 0.05;
                  return (
                    <button
                      key={o}
                      role="radio"
                      aria-checked={on}
                      className={`ts-target${on ? " active" : ""}`}
                      onClick={() => props.onChange({ opacity: o < 1 ? o : undefined })}
                    >
                      {Math.round(o * 100)}%
                    </button>
                  );
                })}
              </div>
            </>
          )}
            </>
          )}
          {tab === "write" && (
            <>
          {/* 이 펜의 설정 (v0.33): 형광펜 곧게 긋기 · 펜 필압 */}
          <div className="ts-row ts-toggles" aria-label="이 펜">
            {props.preset.tool === "highlighter" ? (
              <Toggle on={!!props.preset.straight} onChange={(on) => props.onChange({ straight: on })} label="곧게 긋기" hint="늘 곧은 밑줄" />
            ) : (
              <Toggle on={!props.preset.fixedWidth} onChange={(on) => props.onChange({ fixedWidth: !on })} label="필압" hint={props.preset.fixedWidth ? "고른 굵기" : "누르는 힘으로 굵기"} />
            )}
          </div>
          {props.preset.tool === "pen" && props.preset.fixedWidth && props.pressureAll && (
            <div className="ts-row ts-targets" role="radiogroup" aria-label="필압을 끌 펜">
              {[
                { all: false, label: "이 펜만", hint: "이 문서의 이 펜만 고른 굵기로" },
                { all: true, label: "모든 펜", hint: "이 기기의 모든 펜·모든 문서에서 고른 굵기로" },
              ].map((c) => (
                <button key={c.label} role="radio" aria-checked={props.pressureAll!.on === c.all} className={`ts-target${props.pressureAll!.on === c.all ? " active" : ""}`} title={c.hint} onClick={() => props.pressureAll!.onChange(c.all)}>
                  필압 끄기: {c.label}
                </button>
              ))}
            </div>
          )}
          <div className="ts-row ts-toggles" aria-label="보정">
            <Toggle on={props.correction.straighten} onChange={props.correction.onStraighten} label="도형 보정" hint={props.correction.shape === "lift" ? "뗄 때마다 도형·곡선" : "멈추면 도형·직선"} />
            {props.preset.tool === "pen" && (
              <Toggle on={props.correction.beautify} onChange={props.correction.onBeautify} label="필기 보정" hint="글씨를 반듯하게" />
            )}
          </div>
          {props.correction.straighten && (
            <div className="ts-row ts-targets" role="radiogroup" aria-label="도형 보정 하는 때">
              {SHAPE_CORRECTIONS.filter((c) => c.id !== "off").map((c) => (
                <button key={c.id} role="radio" aria-checked={props.correction.shape === c.id} className={`ts-target${props.correction.shape === c.id ? " active" : ""}`} title={c.hint} onClick={() => props.correction.onShape(c.id)}>
                  도형 보정: {c.label}
                </button>
              ))}
            </div>
          )}
          {props.stabilize && (
            <>
              <div className="ts-label">손떨림 보정</div>
              <div className="ts-row ts-targets" role="radiogroup" aria-label="손떨림 보정">
                {STABILIZE_LEVELS.map((l) => (
                  <button
                    key={l.id}
                    role="radio"
                    aria-checked={props.stabilize!.level === l.id}
                    className={`ts-target${props.stabilize!.level === l.id ? " active" : ""}`}
                    onClick={() => props.stabilize!.onChange(l.id)}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
              <CalibrateRow stabilize={props.stabilize} />
              <TidyRow stabilize={props.stabilize} />
            </>
          )}
          <SoundRow kind={kindOf(props.preset.tool, props.preset.nib)} />
            </>
          )}
          {tab === "spen" && (
            <>
          {props.penButton && (
            <>
              <div className="ts-label">S펜 버튼을 누른 채 쓰면</div>
              <div className="ts-row ts-targets" role="radiogroup" aria-label="S펜 버튼">
                {PEN_BUTTON_ACTIONS.map((a) => (
                  <button
                    key={a.id}
                    role="radio"
                    aria-checked={props.penButton!.action === a.id}
                    className={`ts-target${props.penButton!.action === a.id ? " active" : ""}`}
                    onClick={() => props.penButton!.onChange(a.id)}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </>
          )}
          {(props.penHover || props.penDoubleTap) && (
            <div className="ts-row ts-toggles" aria-label="S펜">
              {props.penHover && <Toggle on={props.penHover.on} onChange={props.penHover.onChange} label="펜 띄워 미리보기" hint="S펜을 띄우면 단추 이름·문서 정보" />}
              {props.penDoubleTap && (
                <Toggle on={props.penDoubleTap.on} onChange={props.penDoubleTap.onChange} label="펜 두 번 톡: 펜 메뉴" hint="같은 자리를 빠르게 두 번 · 끄면 길게 누르기 메뉴로" />
              )}
            </div>
          )}
            </>
          )}
        </>
      ) : (
        <>
          <div className="ts-title">지우개 ({ERASER_MODES.find((m) => m.id === props.eraserMode)?.label})</div>
          <div className="ts-row ts-targets ts-fit" role="radiogroup" aria-label="지우는 방법">
            {ERASER_MODES.map((m) => (
              <button
                key={m.id}
                role="radio"
                aria-checked={props.eraserMode === m.id}
                className={`ts-target${props.eraserMode === m.id ? " active" : ""}`}
                onClick={() => props.onEraserMode(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="ts-row" role="radiogroup" aria-label="지우개 크기">
            {ERASER_LEVELS.map((s, i) => (
              <button
                key={s}
                role="radio"
                aria-checked={props.eraserSize === s}
                className={`ts-width${props.eraserSize === s ? " active" : ""}`}
                onClick={() => props.onEraserSize(s)}
              >
                <span className="ts-eraser-dot" style={{ width: 5 + i * 6.5, height: 5 + i * 6.5 }} />
                <span className="ts-width-label">{ERASER_NAMES[i]}</span>
              </button>
            ))}
          </div>
          <div className="ts-row ts-targets ts-two" role="radiogroup" aria-label="지울 것">
            {ERASER_TARGETS.map((t) => (
              <button
                key={t.id}
                role="radio"
                aria-checked={props.eraserTarget === t.id}
                className={`ts-target${props.eraserTarget === t.id ? " active" : ""}`}
                onClick={() => props.onEraserTarget(t.id)}
              >
                {t.label}
              </button>
            ))}
            {/* 고른 색만 (v1.1): 이 페이지에 쓰인 색에서 */}
            <button
              role="radio"
              aria-checked={!!eraserColor}
              className={`ts-target${eraserColor ? " active" : ""}`}
              disabled={!eraserColor && !props.pageColors.length}
              onClick={() => !eraserColor && props.onEraserTarget(props.pageColors[0].color)}
            >
              색 골라서
            </button>
          </div>
          {eraserColor && (
            <div className="ts-row ts-ink-colors" role="radiogroup" aria-label="지울 색">
              {(props.pageColors.some((c) => c.color === eraserColor) ? props.pageColors : [{ color: eraserColor, count: 0 }, ...props.pageColors]).slice(0, 14).map((c) => (
                <button
                  key={c.color}
                  role="radio"
                  aria-checked={c.color === eraserColor}
                  aria-label={`${c.color} (${c.count}획)`}
                  title={`이 페이지에 ${c.count}획`}
                  className={c.color === eraserColor ? "active" : undefined}
                  onClick={() => props.onEraserTarget(c.color)}
                >
                  <span style={{ background: c.color }} />
                </button>
              ))}
            </div>
          )}
          <SoundRow kind="eraser" />
          <button className="ts-danger" disabled={!!eraserColor && !eraserColorCount} onClick={props.onClearPage}>
            <Trash2 size={16} /> {eraserColor ? (eraserColorCount ? `이 색 모두 지우기 (${eraserColorCount}획)` : "이 페이지에는 이 색이 없습니다") : (ERASER_TARGETS.find((t) => t.id === props.eraserTarget)?.clearLabel ?? "필기 지우기")}
          </button>
        </>
      )}
    </div>
  );
}

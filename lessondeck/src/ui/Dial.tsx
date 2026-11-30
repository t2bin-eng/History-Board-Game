import { useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type WheelEvent } from "react";

// 돌리는 다이얼 (v0.56, SPEC 6장 "돌리는 다이얼"): 오디오 볼륨 노브처럼 둘레를 따라 돌려 값을 바꾼다.
// 글상자 글자 크기·펜 굵기. 아래 왼쪽(최소)에서 위를 지나 아래 오른쪽(최대)까지 270°.
// - 손가락·S펜·마우스로 노브를 잡고 둘레를 따라 돌린다 (가운데 가까이에서는 위·아래로 끌기)
// - 마우스 휠·키보드(화살표·Page Up/Down·Home/End)도
// - 값이 한 칸 바뀔 때마다 짧게 진동 (기기가 되면)

/** 최소 → 최대까지 도는 각도 */
const SWEEP_DEG = 270;
/** 최소 자리: 오른쪽(+x)에서 시계 방향으로 135° (아래 왼쪽) */
const START_DEG = 135;
/** 가운데에서 이만큼(px) 안이면 각도가 흔들리므로 위·아래로 끈 거리로 */
const CENTER_PX = 12;
/** 위·아래로 끌 때 최소 → 최대 거리 (px) */
const DRAG_RANGE_PX = 240;
const TICKS = 9;

export interface DialProps {
  value: number;
  min: number;
  max: number;
  /** 값의 한 칸 (반올림 단위) */
  step: number;
  /** 돌리는 자리와 값: 작은 값일수록 섬세하게(log) 또는 고르게(linear) */
  scale?: "log" | "linear";
  /** 돌리는 동안 바뀔 때마다 */
  onChange: (value: number) => void;
  /** 손을 뗐을 때 (마지막 값) */
  onCommit?: (value: number) => void;
  label: string;
  /** 가운데 글자 (없으면 값) */
  format?: (value: number) => string;
  /** 가운데에 그릴 것 (값 글자 대신, 예: 펜 굵기 점) */
  center?: ReactNode;
  /** 지름 (px) */
  size?: number;
  /** 채운 호의 색 (없으면 포인트 색) */
  color?: string;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** 값 → 0~1 자리 */
export function dialPos(v: number, min: number, max: number, scale: "log" | "linear" = "linear"): number {
  if (scale === "log") return clamp(Math.log(v / min) / Math.log(max / min), 0, 1);
  return clamp((v - min) / (max - min), 0, 1);
}

/** 0~1 자리 → 값 (step 단위로 반올림, min~max 안) */
export function dialValue(t: number, min: number, max: number, step: number, scale: "log" | "linear" = "linear"): number {
  const u = clamp(t, 0, 1);
  const raw = scale === "log" ? min * Math.pow(max / min, u) : min + (max - min) * u;
  const q = Math.round(raw / step) * step;
  return clamp(Number(q.toFixed(4)), min, max);
}

/** 각도 차이를 -π~π로 */
function wrap(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a <= -Math.PI) a += 2 * Math.PI;
  return a;
}

function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

function arcPath(cx: number, cy: number, r: number, from: number, to: number): string {
  if (to - from < 0.01) return "";
  const [x0, y0] = polar(cx, cy, r, from);
  const [x1, y1] = polar(cx, cy, r, to);
  return `M${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1.toFixed(2)},${y1.toFixed(2)}`;
}

export function Dial(props: DialProps) {
  const { value, min, max, step, scale = "linear", size = 84 } = props;
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; cx: number; cy: number; angle: number; y: number; t: number; last: number; buzzAt: number } | null>(null);
  const [turning, setTurning] = useState(false);
  const t = dialPos(value, min, max, scale);
  const deg = START_DEG + SWEEP_DEG * t;

  const set = (next: number) => {
    if (next === value) return;
    props.onChange(next);
    const d = drag.current;
    const now = performance.now();
    if (!d || now - d.buzzAt > 35) {
      navigator.vibrate?.(4);
      if (d) d.buzzAt = now;
    }
  };

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button > 0) return;
    e.preventDefault();
    e.stopPropagation();
    const r = ref.current!.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    drag.current = { pointer: e.pointerId, cx, cy, angle: Math.atan2(e.clientY - cy, e.clientX - cx), y: e.clientY, t, last: value, buzzAt: 0 };
    setTurning(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 잡을 수 없는 포인터면 그냥 둔다
    }
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    e.preventDefault();
    const dx = e.clientX - d.cx;
    const dy = e.clientY - d.cy;
    let dt: number;
    if (Math.hypot(dx, dy) >= CENTER_PX) {
      // 둘레를 따라 돈 각도만큼 (시계 방향이 커짐)
      const a = Math.atan2(dy, dx);
      dt = wrap(a - d.angle) / ((SWEEP_DEG * Math.PI) / 180);
      d.angle = a;
    } else {
      // 가운데 가까이: 위로 끌면 커짐
      dt = (d.y - e.clientY) / DRAG_RANGE_PX;
      d.angle = Math.atan2(dy, dx);
    }
    d.y = e.clientY;
    d.t = clamp(d.t + dt, 0, 1);
    const next = dialValue(d.t, min, max, step, scale);
    if (next !== d.last) {
      d.last = next;
      set(next);
    }
  };
  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    setTurning(false);
    props.onCommit?.(d.last);
  };
  // 한 칸씩 (휠·키보드): 값이 바로 다음 칸으로 바뀔 때까지 자리를 조금씩 옮긴다
  const nudge = (dir: 1 | -1, times = 1) => {
    let v = value;
    for (let i = 0; i < times; i++) {
      let u = dialPos(v, min, max, scale);
      let next = v;
      for (let k = 0; k < 400 && next === v && u >= 0 && u <= 1; k++) {
        u += dir * 0.0025;
        next = dialValue(u, min, max, step, scale);
      }
      v = next;
    }
    if (v !== value) {
      set(v);
      props.onCommit?.(v);
    }
  };
  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    nudge(e.deltaY < 0 ? 1 : -1);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const k = e.key;
    if (k === "ArrowUp" || k === "ArrowRight") nudge(1);
    else if (k === "ArrowDown" || k === "ArrowLeft") nudge(-1);
    else if (k === "PageUp") nudge(1, 5);
    else if (k === "PageDown") nudge(-1, 5);
    else if (k === "Home") set(min);
    else if (k === "End") set(max);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const c = size / 2;
  const trackR = c - 7;
  const knobR = c - 14;
  const [nx0, ny0] = polar(c, c, knobR * 0.6, deg);
  const [nx1, ny1] = polar(c, c, knobR * 0.88, deg);
  const text = props.format ? props.format(value) : String(value);
  return (
    <div
      ref={ref}
      className={`dial${turning ? " turning" : ""}`}
      role="slider"
      tabIndex={0}
      aria-label={props.label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={text}
      title={`${props.label}: 둘레를 따라 돌려서 (휠·화살표 키도)`}
      style={{ width: size, height: size }}
      data-no-gesture
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onWheel={onWheel}
      onKeyDown={onKey}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <defs>
          <radialGradient id="dial-knob" cx="38%" cy="32%" r="75%">
            <stop offset="0%" style={{ stopColor: "var(--dial-hi)" }} />
            <stop offset="100%" style={{ stopColor: "var(--dial-lo)" }} />
          </radialGradient>
        </defs>
        {/* 눈금 */}
        {Array.from({ length: TICKS }, (_, i) => {
          const d = START_DEG + (SWEEP_DEG * i) / (TICKS - 1);
          const [x0, y0] = polar(c, c, c - 2.5, d);
          const [x1, y1] = polar(c, c, c - 0.5, d);
          return <line key={i} className="dial-tick" x1={x0} y1={y0} x2={x1} y2={y1} />;
        })}
        {/* 길 · 채운 호 */}
        <path className="dial-track" d={arcPath(c, c, trackR, START_DEG, START_DEG + SWEEP_DEG)} />
        <path className="dial-fill" d={arcPath(c, c, trackR, START_DEG, deg)} style={props.color ? { stroke: props.color } : undefined} />
        {/* 노브 */}
        <circle className="dial-knob" cx={c} cy={c} r={knobR} fill="url(#dial-knob)" />
        <circle className="dial-knob-ring" cx={c} cy={c} r={knobR - 3} />
        <line className="dial-notch" x1={nx0} y1={ny0} x2={nx1} y2={ny1} />
      </svg>
      <div className="dial-center">{props.center ?? <span className="dial-value">{text}</span>}</div>
    </div>
  );
}

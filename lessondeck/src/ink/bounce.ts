import type { InkPoint, Stroke } from "./types";

// 펜이 잠깐 튄 자국 잇기 (v0.53, SPEC 5장 "펜이 잠깐 튄 획 잇기")
// 빠르게 쓰면 S펜 끝이 화면에서 아주 잠깐(수십 ms) 떨어졌다 다시 닿아, 한 획이 둘로 끊기고 그 사이(펜이 떠서 간 자리)가 빠졌다.
// 닿는 순간 튀면 첫 획은 점 하나로 남아 다음 획 시작에 점처럼 붙었다.
// 그래서 획을 마무리할 때: 바로 앞 펜 획이 아주 짧은 사이를 두고 끝났고, 이번 획이 그 끝에서 움직이던 방향으로 이어지면 하나로 잇고,
// 바로 앞 획이 점이고 이번 획이 그 자리에서 시작하면 점을 버린다.

/** 펜을 뗀 뒤 이 시간(ms) 안에 다시 닿아야 이어 쓴 것으로 본다 (손으로 들었다 놓는 데는 이보다 오래 걸린다) */
export const BOUNCE_JOIN_MS = 40;
/** 닿는 순간 튄 점: 이 시간(ms) 안에 다시 닿으면 (v0.71.4: 80 → 150 — 확대해 쓸 때 100ms 넘게 떴다 닿은 점이 시작에 남았다.
 *  그 자리(굵기 1.5배 안)에서 다시 시작해야 하므로 일부러 찍은 점 뒤 다른 자리 획은 그대로) */
export const BOUNCE_DOT_MS = 150;
/**
 * 잇는 시간 (v0.73, 내 필기에 맞추기 — 기기 필기 프로필 `bounce`): 0 기본 · 1 길게 · 2 더 길게.
 * BOUNCE_JOIN_MS를 넘는 잇기는 앞 획을 힘이 빠지지 않은 채 뗐을 때만 (PenLift.abrupt)
 */
export type BounceLevel = 0 | 1 | 2;
export interface BounceWindow {
  joinMs: number;
  dotMs: number;
}
export const BOUNCE_WINDOWS: readonly BounceWindow[] = [
  { joinMs: BOUNCE_JOIN_MS, dotMs: BOUNCE_DOT_MS },
  { joinMs: 80, dotMs: 200 },
  { joinMs: 120, dotMs: 250 },
];
/** 힘이 빠지지 않은 채 뗌: 마지막 점 필압(필압 곡선 전)이 그 획 필압 가운데값의 이 비율 이상 */
export const ABRUPT_RATIO = 0.5;

/**
 * 이 시간(ms) 안에 다시 닿았으면 손으로 들었다 놓은 것일 수 없다 (v0.78): 앞 획이 점보다 조금 길게(굵기의 1.8배, 3.5px) 미끄러졌고
 * 다시 닿은 자리가 조금 더 멀어도(굵기의 2배, 4px) 튄 점으로 — 시작에 점이 하나 찍히고 써지던 것
 */
const QUICK_DOT_MS = 50;

/**
 * 작은 글씨를 쓰는 중 (v0.79): 점·짧은 획과 다음 획이 원래 1~3px 안에 붙어 있어 자리로는 가르지 못한다 → 손으로 하기 어려운
 * 짧은 시간만 튄 것으로. 0.78까지는 휘갈겨 쓴 ㅎ·ㅊ의 윗점, ㅐ의 가운데 획(8px 글씨면 3px)이 튄 점으로 보여 사라졌다(ㅐ → ㅣㅣ)
 */
const SMALL_WINDOW: BounceWindow = { joinMs: 30, dotMs: 40 };
const SMALL_QUICK_MS = 30;

/** 뗄 때 이만큼(화면 px/ms) 넘게 움직이고 있었어야 (멈춰서 뗀 것은 일부러 뗀 것) */
const MIN_SPEED = 0.25;
/** 다시 닿은 자리가 움직이던 방향에서 벗어나도 되는 각 */
const MAX_TURN_DEG = 40;

/** 뗀 획의 기록 (화면 px, ms) */
export interface PenLift {
  id: string;
  /** 갈고리 자르기 등 하기 전의 점 */
  raw: InkPoint[];
  t: number;
  end: [number, number];
  /** 뗄 때 속도 (화면 px/ms) */
  vel: [number, number];
  /** 획 길이 (화면 px) */
  len: number;
  /** 같은 펜인지 */
  style: string;
  /** 힘이 빠지지 않은 채 뗐는지 (v0.73): 튀어 떨어진 펜은 누르던 힘 그대로 — BOUNCE_JOIN_MS 넘게 떴다 닿은 것을 이으려면 */
  abrupt?: boolean;
}

/**
 * 힘이 빠지지 않은 채 뗐는지 (v0.73): 마지막 점의 필압이 그 획 필압 가운데값의 ABRUPT_RATIO 이상.
 * 점 필압은 필압 곡선(p^gamma)을 지난 값이라 1/gamma제곱으로 펜이 보낸 값의 비율로 되돌린다
 */
export function abruptLift(points: InkPoint[], gamma = 1): boolean {
  const n = points.length;
  if (n < 3) return false;
  const sorted = points.map((p) => p[2]).sort((a, b) => a - b);
  const median = sorted[Math.floor(n / 2)];
  if (!(median > 0)) return false;
  const ratio = points[n - 1][2] / median;
  return (gamma === 1 ? ratio : Math.pow(ratio, 1 / gamma)) >= ABRUPT_RATIO;
}

/** 이을 수 있는 같은 펜 */
export function penStyleKey(s: Stroke): string {
  return [s.tool, s.color, s.width, s.fixedWidth ? 1 : 0, s.nib ?? "", s.opacity ?? 1, s.simulatePressure ? 1 : 0].join("|");
}

/**
 * 이번 획(시작 시각 t, 첫 자리 first — 화면 px)과 바로 앞 획(prev)의 관계.
 * "join": 앞 획에 이어 하나로, "dropDot": 앞의 점을 버림, null: 따로.
 * window: 잇는 시간 (v0.73, 기본 BOUNCE_WINDOWS[0] = 0.72까지 그대로). smallWriting (v0.79): 작은 글씨를 쓰는 중이면 더 짧게
 */
export function bounceRelation(
  prev: PenLift | null,
  t: number,
  first: [number, number],
  style: string,
  widthPx: number,
  window: BounceWindow = BOUNCE_WINDOWS[0],
  smallWriting = false,
): "join" | "dropDot" | null {
  if (!prev || prev.style !== style) return null;
  const win = smallWriting ? SMALL_WINDOW : window;
  const dt = t - prev.t;
  if (dt < 0) return null;
  const gx = first[0] - prev.end[0];
  const gy = first[1] - prev.end[1];
  const gap = Math.hypot(gx, gy);
  // 닿는 순간 튄 점: 아주 짧은 앞 획이 이번 시작 자리 가까이
  if (dt <= win.dotMs && prev.len <= Math.max(2, widthPx * 1.2) && gap <= Math.max(3, widthPx * 1.5)) return "dropDot";
  if (joins(prev, dt, gap, [gx, gy], first, win)) return "join";
  // 이어지지 않는 짧은 자국 (v0.78): 이어지면 잇는 것이 먼저 — 획 윗부분이 사라지지 않게
  return dt <= (smallWriting ? SMALL_QUICK_MS : QUICK_DOT_MS) && prev.len <= Math.max(3.5, widthPx * 1.8) && gap <= Math.max(4, widthPx * 2) ? "dropDot" : null;
}

/** 앞 획이 움직이던 대로 이어진 획인지 */
function joins(prev: PenLift, dt: number, gap: number, [gx, gy]: [number, number], first: [number, number], win: BounceWindow): boolean {
  if (dt > win.joinMs) return false;
  // 기본보다 오래 떴으면 앞 획을 힘이 빠지지 않은 채 뗐어야 (손으로 들어 같은 방향으로 이어 쓴 것은 잇지 않게, v0.73)
  if (dt > BOUNCE_JOIN_MS && !prev.abrupt) return false;
  const speed = Math.hypot(prev.vel[0], prev.vel[1]);
  if (speed < MIN_SPEED) return false;
  // 그동안 움직였을 자리에서 가까워야
  const ex = prev.end[0] + prev.vel[0] * dt;
  const ey = prev.end[1] + prev.vel[1] * dt;
  if (Math.hypot(first[0] - ex, first[1] - ey) > Math.max(4, 0.5 * speed * dt + 2)) return false;
  // 움직이던 방향으로
  if (gap > 2) {
    const cos = (gx * prev.vel[0] + gy * prev.vel[1]) / (gap * speed);
    if (cos < Math.cos((MAX_TURN_DEG * Math.PI) / 180)) return false;
  }
  return true;
}

/** 최근 표본(화면 px, ms)으로 끝 속도: 마지막 표본에서 window ms 안의 첫 표본까지 */
export function endVelocity(samples: { x: number; y: number; t: number }[], window = 12): [number, number] {
  if (samples.length < 2) return [0, 0];
  const last = samples[samples.length - 1];
  let first = samples[samples.length - 2];
  for (let i = samples.length - 2; i >= 0; i--) {
    first = samples[i];
    if (last.t - samples[i].t >= window) break;
  }
  const dt = last.t - first.t;
  return dt > 0 ? [(last.x - first.x) / dt, (last.y - first.y) / dt] : [0, 0];
}

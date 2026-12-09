import { DEFAULT_PALM, suspectSize, type PalmTuning } from "../lib/palmWatch";
import { PALM_RANGE, SMALL_MAX_PX, SMALL_PX, type RawStroke } from "./handProfile";

// 내 필기에 맞추기 3단계 (v0.74, SPEC 5장 기기 설정 `palm`·`small`, 6장 "3단계 — 손바닥 · 작은 획"):
// 따라 쓰는 동안 닿은 손바닥과 "손가락으로 끌어 보기"에서 닿은 손가락의 크기·커지는 시간으로 손바닥 기준을,
// 따라 쓴 글씨 획의 크기로 작은 획 기준을 고른다. 접촉 기록도 화면 안에서만 쓰고 저장하지 않는다.

/** 손 접촉 하나: dur 닿아 있던 시간(ms), pts 이벤트마다 [닿은 뒤 ms, 접촉 긴 쪽, 짧은 쪽(모르면 0)] — CSS px */
export interface TouchTrace {
  dur: number;
  pts: [number, number, number][];
}

/** 이만큼(ms) 넘게 닿아 있던 접촉만 손바닥으로 잰다 (새끼손가락 끝이 잠깐 스친 것은 빼고) */
export const PALM_MIN_MS = 150;
/** 손바닥·손가락을 믿으려면 접촉이 이만큼 */
export const PALM_MIN_CONTACTS = 2;
export const FINGER_MIN_CONTACTS = 2;
/** 손가락에서 이만큼(px) 떨어져야 손바닥 (재는 값의 떨림) */
const FINGER_MARGIN = 6;
/** 손바닥 쪽 여유 (px) */
const PALM_MARGIN = 2;
/** 손가락을 못 쟀으면 손바닥 기준을 이 아래로 내리지 않는다 (손가락이 손바닥이 되지 않게) */
const PALM_FLOOR_NO_FINGER = 52;

const maxSize = (t: TouchTrace) => t.pts.reduce((m, p) => Math.max(m, p[1]), 0);

/** 정렬한 값의 q 분위 (0~1) — 값이 적을 때 아래 분위는 더 작은 쪽, 위 분위는 더 큰 쪽으로 (조심스럽게) */
function quantile(sorted: number[], q: number): number {
  const at = q * (sorted.length - 1);
  const i = q < 0.5 ? Math.floor(at) : q > 0.5 ? Math.ceil(at) : Math.round(at);
  return sorted[Math.min(sorted.length - 1, Math.max(0, i))];
}

/** 이 접촉이 손바닥(긴 쪽 size 넘고, 짧은 쪽을 알면 그 절반 넘게)이 된 때 (ms, 안 되면 null) — inputState.checkPalm과 같게 */
export function palmAt(t: TouchTrace, size: number): number | null {
  for (const [ms, s, minor] of t.pts) if (s >= size && (minor === 0 || minor >= size / 2)) return ms;
  return null;
}

/** 지금까지 가장 큰 접촉이 size가 된 때 (ms, 안 되면 null) — 손바닥일지 몰라 지켜보기 시작 (palmWatchOf) */
export function grownAt(t: TouchTrace, size: number): number | null {
  let m = 0;
  for (const [ms, s] of t.pts) {
    m = Math.max(m, s);
    if (m >= size) return ms;
  }
  return null;
}

export interface PalmReading {
  /** 잰 손바닥 접촉 수 · 가장 클 때 크기의 가운데 값(px) */
  palms: number;
  palmMax: number | null;
  /** 추천 손바닥 크기가 되기까지 걸린 시간 (ms, 90%) */
  growMs: number | null;
  /** 잰 손가락 접촉 수 · 가장 큰 손가락(px) */
  fingers: number;
  fingerMax: number | null;
  /** 손가락과 손바닥 크기가 겹쳐 크기로 가를 수 없음 (손가락을 먼저 — 손가락이 손바닥이 되지 않게) */
  overlap: boolean;
  /** 추천 (기본과 같거나 못 쟀으면 null) */
  tune: PalmTuning | null;
}

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));
const ceilTo = (v: number, step: number) => Math.ceil(v / step) * step;

/**
 * 손바닥 기준 추천. 크기: 기본 64px를 [가장 큰 손가락 + 6, 손바닥 크기의 아래 1/4 − 2] 안으로 옮긴다
 * (겹치면 손가락 쪽 — 손가락 스크롤이 막히지 않게, 손가락을 못 쟀으면 52px 아래로는 내리지 않고 올리지도 않는다).
 * 시간: 손바닥 90%가 그 크기가 되는 때 + 50ms(0.3~0.6초), 지켜보기 시작할 크기(75%)가 되는 때 + 10ms(0.1~0.2초)
 */
export function readPalm(palms: TouchTrace[], fingers: TouchTrace[]): PalmReading {
  const pal = palms.filter((t) => t.dur >= PALM_MIN_MS && t.pts.length > 0);
  const fin = fingers.filter((t) => t.pts.length > 0);
  const palmSizes = pal.map(maxSize).sort((a, b) => a - b);
  const okPalm = pal.length >= PALM_MIN_CONTACTS;
  const okFinger = fin.length >= FINGER_MIN_CONTACTS;
  const fingerMax = okFinger ? Math.max(...fin.map(maxSize)) : null;
  const lo = fingerMax !== null ? fingerMax + FINGER_MARGIN : null;
  const hi = okPalm ? quantile(palmSizes, 0.25) - PALM_MARGIN : null;
  let size = DEFAULT_PALM.size;
  let overlap = false;
  if (lo !== null && hi !== null) {
    if (hi >= lo) size = Math.min(hi, Math.max(lo, size));
    else {
      overlap = true;
      size = Math.max(size, lo);
    }
  } else if (lo !== null) size = Math.max(size, lo);
  else if (hi !== null) size = Math.min(size, Math.max(PALM_FLOOR_NO_FINGER, hi));
  size = Math.round(clamp(size, PALM_RANGE.size));
  let young: number = DEFAULT_PALM.young;
  let watch: number = DEFAULT_PALM.watch;
  let growMs: number | null = null;
  if (okPalm) {
    const reached = pal.map((t) => palmAt(t, size)).filter((v): v is number => v !== null).sort((a, b) => a - b);
    if (reached.length) {
      growMs = Math.round(quantile(reached, 0.9));
      watch = clamp(ceilTo(growMs + 50, 50), PALM_RANGE.watch);
    }
    const susp = suspectSize({ size, young, watch });
    const watched = pal.filter((t) => palmAt(t, size) !== null).map((t) => grownAt(t, susp) ?? 0).sort((a, b) => a - b);
    if (watched.length) young = clamp(ceilTo(quantile(watched, 0.9) + 10, 10), PALM_RANGE.young);
  }
  const same = size === DEFAULT_PALM.size && young === DEFAULT_PALM.young && watch === DEFAULT_PALM.watch;
  return {
    palms: pal.length,
    palmMax: okPalm ? quantile(palmSizes, 0.5) : null,
    growMs,
    fingers: fin.length,
    fingerMax,
    overlap,
    tune: (okPalm || okFinger) && !same ? { size, young, watch } : null,
  };
}

// ── 작은 획 기준 ──

/** 이보다 작은 획(점·톡)은 글씨 크기로 세지 않는다 (InkCanvas TINY_PX) */
const SIZE_MIN_PX = 7;
/** 글씨 크기를 믿으려면 획이 이만큼 */
export const SIZE_MIN_STROKES = 15;
/** 글씨 획 대부분(이 분위) */
const SIZE_Q = 0.85;
/** 그보다 이만큼 크게 잡는다 */
const SIZE_SLACK = 1.15;

export interface SizeReading {
  /** 잰 펜 획 수 */
  strokes: number;
  /** 획 대부분(85%)이 들어가는 크기 (가로·세로 중 긴 쪽, px) */
  common: number | null;
  /** 추천 작은 획 기준 (28px로 충분하거나 못 쟀으면 null) */
  small: number | null;
}

/** 따라 쓴 펜 획의 크기 → 작은 획 기준: 획 대부분의 1.15배 (28~60px) — 이보다 큰 글씨를 쓰는 손만 올린다 */
export function readWritingSize(strokes: RawStroke[]): SizeReading {
  const sizes: number[] = [];
  for (const st of strokes) {
    if (st.pointerType !== "pen" || !st.samples.length) continue;
    const xs = st.samples.map((q) => q.x);
    const ys = st.samples.map((q) => q.y);
    const long = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    if (long >= SIZE_MIN_PX) sizes.push(long);
  }
  if (sizes.length < SIZE_MIN_STROKES) return { strokes: sizes.length, common: null, small: null };
  sizes.sort((a, b) => a - b);
  const common = Math.round(quantile(sizes, SIZE_Q));
  const rec = Math.min(SMALL_MAX_PX, Math.round(common * SIZE_SLACK));
  return { strokes: sizes.length, common, small: rec > SMALL_PX ? rec : null };
}

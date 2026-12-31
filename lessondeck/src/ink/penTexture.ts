import type { PenNib } from "./types";

// 필기구 소리의 결 (v1.10, SPEC 6장 "필기구 소리"): 종이에 스치는 소리를 셈해서 만든다 (녹음한 소리·받은 파일 없음).
// 스치는 소리 = 잡음 × 종이 결(빠르게 떨리는 크기) + 가끔 걸리는 알갱이 → 필기구마다 다른 소리띠.
// 여기서는 고르게 이어 도는 토막만 만들고, 쓰는 빠르기·누르는 힘에 따른 크기와 밝기는 penSound가 그때그때 바꾼다.

export type SoundKind = "ball" | "fountain" | "calligraphy" | "pencil" | "highlighter" | "eraser";
export const SOUND_KINDS: readonly SoundKind[] = ["ball", "fountain", "calligraphy", "pencil", "highlighter", "eraser"];

export const kindOf = (tool: "pen" | "highlighter" | "eraser", nib?: PenNib): SoundKind => (tool === "pen" ? (nib ?? "ball") : tool);

interface Recipe {
  /** 소리띠: [가운데 Hz, 날카로움, 크기] */
  bands: [number, number, number][];
  /** 종이 결: 떨리는 빠르기(Hz) · 깊이(0~1) */
  tooth: [number, number];
  /** 걸리는 알갱이: 1초에 몇 번 · 크기 */
  grain: [number, number];
  /** 닿을 때 톡: 낮은 울림 Hz · 울림 크기 · 잡음 크기 · 사그라드는 시간(초) */
  tap: [number, number, number, number];
}

const RECIPES: Record<SoundKind, Recipe> = {
  // 볼펜: 구슬이 구르는 낮고 고른 소리에 작은 틱틱
  ball: { bands: [[480, 0.8, 0.5], [1700, 0.9, 1], [3800, 0.9, 0.28]], tooth: [90, 0.5], grain: [130, 0.5], tap: [230, 0.8, 0.5, 0.011] },
  // 만년필: 얇고 높은 사각
  fountain: { bands: [[900, 0.7, 0.18], [2600, 0.9, 0.6], [5200, 1.3, 1]], tooth: [300, 0.55], grain: [320, 0.6], tap: [420, 0.4, 0.5, 0.007] },
  // 캘리그래피: 넓은 촉이 쓸고 가는 소리
  calligraphy: { bands: [[850, 0.7, 0.6], [2500, 0.8, 1], [4800, 0.9, 0.4]], tooth: [150, 0.6], grain: [180, 0.5], tap: [300, 0.5, 0.5, 0.01] },
  // 연필: 거친 결에 알갱이가 많은 사각사각
  pencil: { bands: [[1200, 0.7, 0.35], [3300, 0.8, 1], [6400, 0.8, 0.7]], tooth: [220, 0.85], grain: [900, 0.9], tap: [330, 0.45, 0.6, 0.009] },
  // 형광펜: 펠트가 미끄러지는 부드러운 쓱
  highlighter: { bands: [[430, 0.7, 0.45], [1250, 0.8, 1], [2700, 0.8, 0.45]], tooth: [45, 0.25], grain: [0, 0], tap: [170, 0.5, 0.25, 0.014] },
  // 지우개: 고무가 걸렸다 풀리는 낮은 문지름
  eraser: { bands: [[210, 0.7, 0.7], [600, 0.8, 1], [1500, 0.9, 0.35]], tooth: [36, 0.75], grain: [60, 0.35], tap: [130, 0.7, 0.2, 0.018] },
};

/** 늘 같은 소리가 나오는 난수 (시험할 수 있게) */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 한 소리띠만 남긴다 (RBJ bandpass) */
function band(src: Float32Array, rate: number, hz: number, q: number): Float32Array {
  const w = (2 * Math.PI * Math.min(hz, rate * 0.45)) / rate;
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  const b0 = alpha / a0;
  const a1 = (-2 * Math.cos(w)) / a0;
  const a2 = (1 - alpha) / a0;
  const out = new Float32Array(src.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < src.length; i++) {
    const x = src[i];
    const y = b0 * (x - x2) - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    out[i] = y;
  }
  return out;
}

export const rms = (x: Float32Array, from = 0, to = x.length) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += x[i] * x[i];
  return Math.sqrt(sum / Math.max(1, to - from));
};

/** 토막의 고른 크기 (RMS) */
export const TEXTURE_RMS = 0.16;
/** 앞뒤를 겹쳐 잇는 길이 (초) */
const SEAM = 0.08;

/** 이어 도는 스침 소리 한 토막 */
export function frictionLoop(kind: SoundKind, rate: number, seconds = 1.5): Float32Array {
  const r = RECIPES[kind];
  const rand = rng(SOUND_KINDS.indexOf(kind) * 7919 + 17);
  const seam = Math.round(rate * SEAM);
  const n = Math.round(rate * seconds) + seam;
  const src = new Float32Array(n);
  // 종이 결: 낮은 데만 남긴 잡음의 크기 → 고르지 않게 떨리는 크기
  const [toothHz, depth] = r.tooth;
  const k = 1 - Math.exp((-2 * Math.PI * toothHz) / rate);
  let a = 0;
  let b = 0;
  // 두 번 거른 잡음의 대강 크기 (평균 1 근처로)
  const unit = 1 / Math.sqrt(k / 4 / 3);
  const [perSec, grainSize] = r.grain;
  let left = 0;
  let grain = 0;
  for (let i = 0; i < n; i++) {
    a += k * (rand() * 2 - 1 - a);
    b += k * (a - b);
    const env = Math.min(2.6, Math.abs(b) * unit * 1.25);
    if (perSec && rand() < perSec / rate) {
      // 알갱이 하나: 크기는 저마다, 0.2~1ms
      grain = grainSize * (0.3 + 1.4 * rand() * rand());
      left = Math.round(rate * (0.0002 + 0.0008 * rand()));
    }
    const white = rand() * 2 - 1;
    src[i] = white * (1 - depth + depth * env) + (left > 0 ? (left--, white * grain * 3) : 0);
  }
  const wet = new Float32Array(n);
  for (const [hz, q, gain] of r.bands) {
    const out = band(src, rate, hz, q);
    const g = gain / (rms(out) || 1);
    for (let i = 0; i < n; i++) wet[i] += out[i] * g;
  }
  // 끝의 seam만큼을 앞에 겹쳐, 돌아갈 때 끊기지 않게
  const len = n - seam;
  const loop = wet.slice(0, len);
  for (let i = 0; i < seam; i++) {
    const t = (i + 0.5) / seam;
    loop[i] = wet[i] * Math.sqrt(t) + wet[len + i] * Math.sqrt(1 - t);
  }
  const g = TEXTURE_RMS / (rms(loop) || 1);
  // 튀는 곳은 둥글게 눌러 찌직거리지 않게
  for (let i = 0; i < len; i++) loop[i] = Math.tanh(loop[i] * g * 1.15) / 1.15;
  return loop;
}

/** 펜 끝이 종이에 닿는 톡 (한 번) */
export function tapSound(kind: SoundKind, rate: number): Float32Array {
  const [hz, body, noise, tau] = RECIPES[kind].tap;
  const rand = rng(SOUND_KINDS.indexOf(kind) * 104729 + 5);
  const n = Math.round(rate * tau * 7);
  const out = new Float32Array(n);
  const k = 1 - Math.exp((-2 * Math.PI * hz * 9) / rate);
  let soft = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    soft += k * (rand() * 2 - 1 - soft);
    // 앞 0.6ms는 서서히 (딱 소리가 튀지 않게), 끝은 0으로
    const rise = Math.min(1, t / 0.0006);
    const fall = Math.exp(-t / tau) * Math.min(1, (n - 1 - i) / (rate * tau));
    out[i] = (body * Math.sin(2 * Math.PI * hz * t) + noise * soft) * rise * fall * 0.6;
  }
  return out;
}

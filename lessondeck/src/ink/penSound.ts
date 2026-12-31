import { useSyncExternalStore } from "react";
import { frictionLoop, tapSound, type SoundKind } from "./penTexture";

// 필기구 소리 (v1.10, SPEC 5장 lessondeck.penSound · 6장 "필기구 소리"): 쓰는 동안 종이에 스치는 소리를 낸다.
// 획마다 목소리(Voice) 하나 — 이어 도는 토막에 빠르기·누르는 힘에 따라 크기·밝기·높이를 바꾼다.
// 필기가 느려지지 않게: 소리 셈은 브라우저의 소리 쓰레드가 하고, 여기서는 움직일 때마다 값 몇 개만 건넨다.

export type SoundLevel = "soft" | "mid" | "loud";
export interface PenSoundPrefs {
  on: boolean;
  level: SoundLevel;
}
export const SOUND_LEVELS: { id: SoundLevel; label: string }[] = [
  { id: "soft", label: "작게" },
  { id: "mid", label: "보통" },
  { id: "loud", label: "크게" },
];
const KEY = "lessondeck.penSound";
const MASTER: Record<SoundLevel, number> = { soft: 0.42, mid: 0.95, loud: 1.8 };

export function readPenSound(raw: string | null): PenSoundPrefs {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<PenSoundPrefs> | null;
    return { on: v?.on === true, level: SOUND_LEVELS.some((l) => l.id === v?.level) ? (v!.level as SoundLevel) : "mid" };
  } catch {
    return { on: false, level: "mid" };
  }
}

// ── 빠르기·힘 → 소리 (순수 셈) ──

/** 화면 px/초 → 0~1.5. 태블릿 글씨는 1초에 200~500px(4~9cm)쯤이라 1이면 빠른 글씨·줄 긋기 */
export const paceOf = (pxPerSec: number) => Math.min(1.5, Math.max(0, pxPerSec) / 700);

/** 필기구마다의 기본 크기 · 느릴 때와 빠를 때의 밝기(Hz) · 톡의 크기 */
const TONE: Record<SoundKind, { gain: number; low: number; high: number; tap: number }> = {
  ball: { gain: 0.34, low: 1500, high: 4800, tap: 0.18 },
  fountain: { gain: 0.3, low: 3200, high: 9000, tap: 0.16 },
  calligraphy: { gain: 0.42, low: 1900, high: 6500, tap: 0.2 },
  pencil: { gain: 0.5, low: 2800, high: 10000, tap: 0.22 },
  highlighter: { gain: 0.36, low: 1100, high: 3400, tap: 0.14 },
  eraser: { gain: 0.72, low: 700, high: 2300, tap: 0.2 },
};

export interface Tone {
  gain: number;
  cutoff: number;
  rate: number;
}

/** 멈추면 소리가 없고, 빠르고 세게 쓸수록 크고 밝게. 힘을 모르는 펜(마우스·손가락)은 0.5 */
export function toneOf(kind: SoundKind, pxPerSec: number, pressure: number): Tone {
  const v = paceOf(pxPerSec);
  const p = Math.min(1, Math.max(0, pressure || 0.5));
  const t = TONE[kind];
  // 아주 느리면(멈춘 채 떨림) 없는 것과 같게
  const slow = Math.min(1, v / 0.04);
  return {
    gain: t.gain * Math.pow(v / 1.5, 0.62) * (0.5 + 0.5 * Math.pow(p, 0.8)) * slow,
    cutoff: t.low + (t.high - t.low) * Math.pow(v / 1.5, 0.6),
    rate: 0.78 + 0.36 * v,
  };
}

/** 획 하나의 소리. 시각은 모두 ctx 시각(초) — 들어 보기는 앞일까지 미리 적는다 */
export class Voice {
  private src: AudioBufferSourceNode;
  private filter: BiquadFilterNode;
  private gain: GainNode;
  private kind: SoundKind;
  constructor(ctx: BaseAudioContext, out: AudioNode, kind: SoundKind, loop: AudioBuffer, at: number, offset = Math.random()) {
    this.kind = kind;
    this.src = ctx.createBufferSource();
    this.src.buffer = loop;
    this.src.loop = true;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.Q.value = 0.4;
    this.filter.frequency.value = TONE[kind].low;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.src.connect(this.filter).connect(this.gain).connect(out);
    this.src.start(at, offset * loop.duration);
  }
  move(at: number, pxPerSec: number, pressure: number) {
    const t = toneOf(this.kind, pxPerSec, pressure);
    const g = this.gain.gain;
    g.cancelScheduledValues(at);
    g.setTargetAtTime(t.gain, at, 0.014);
    // 다음 움직임이 오지 않으면(펜이 멈추면) 저절로 잦아든다
    g.setTargetAtTime(0, at + HOLD, 0.03);
    this.filter.frequency.setTargetAtTime(t.cutoff, at, 0.03);
    this.src.playbackRate.setTargetAtTime(t.rate, at, 0.04);
  }
  end(at: number) {
    this.gain.gain.cancelScheduledValues(at);
    this.gain.gain.setTargetAtTime(0, at, 0.016);
    this.src.stop(at + 0.14);
  }
}
/** 움직임이 이만큼(초) 끊기면 잦아들기 시작 (화면이 잠깐 바빠도 끊기지 않을 만큼) */
const HOLD = 0.07;

/** 닿는 톡 */
export function playTap(ctx: BaseAudioContext, out: AudioNode, kind: SoundKind, tap: AudioBuffer, at: number, wobble = Math.random()) {
  const src = ctx.createBufferSource();
  src.buffer = tap;
  src.playbackRate.value = 0.93 + 0.14 * wobble;
  const g = ctx.createGain();
  g.gain.value = TONE[kind].tap * (0.75 + 0.5 * wobble);
  src.connect(g).connect(out);
  src.start(at);
}

export function soundBuffer(ctx: BaseAudioContext, data: Float32Array): AudioBuffer {
  const b = ctx.createBuffer(1, data.length, ctx.sampleRate);
  b.getChannelData(0).set(data);
  return b;
}

// ── 앱에 하나뿐인 소리 ──

let prefs = readPenSound(typeof localStorage === "undefined" ? null : localStorage.getItem(KEY));
const listeners = new Set<() => void>();
/** 소리를 내지 않는 까닭들 (강의 모드 · 녹음 중 · 교실 화면) */
const quiet = new Set<string>();
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const loops = new Map<SoundKind, AudioBuffer>();
const taps = new Map<SoundKind, AudioBuffer>();
let voice: Voice | null = null;
let last = { x: 0, y: 0, t: 0, v: 0 };
let sleep: ReturnType<typeof setTimeout> | undefined;
/** 쓰지 않으면 이만큼 뒤에 소리 장치를 쉬게 한다 (배터리) */
const SLEEP_MS = 12_000;

export const usePenSound = () =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => prefs,
  );

function wake(): AudioContext | null {
  try {
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: "interactive" });
      master = ctx.createGain();
      master.connect(ctx.destination);
    }
    master!.gain.value = MASTER[prefs.level];
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    clearTimeout(sleep);
    sleep = setTimeout(() => {
      if (ctx?.state === "running") void ctx.suspend().catch(() => {});
    }, SLEEP_MS);
    return ctx;
  } catch {
    // 소리를 낼 수 없는 기기 — 조용히 쓴다
    return null;
  }
}

function buffers(c: AudioContext, kind: SoundKind): [AudioBuffer, AudioBuffer] {
  let loop = loops.get(kind);
  if (!loop) loops.set(kind, (loop = soundBuffer(c, frictionLoop(kind, c.sampleRate))));
  let tap = taps.get(kind);
  if (!tap) taps.set(kind, (tap = soundBuffer(c, tapSound(kind, c.sampleRate))));
  return [loop, tap];
}

export function setPenSound(patch: Partial<PenSoundPrefs>) {
  prefs = { ...prefs, ...patch };
  localStorage.setItem(KEY, JSON.stringify(prefs));
  if (!prefs.on) penSoundUp();
  for (const fn of listeners) fn();
}

/** 이 까닭으로 소리를 끄거나(true) 다시 낸다 */
export function quietPenSound(why: string, on: boolean) {
  if (on) quiet.add(why);
  else quiet.delete(why);
  if (on) penSoundUp();
}

/** 소리 토막을 미리 만들어 둔다 (첫 획이 늦지 않게): 화면이 한가할 때 */
export function preparePenSound(kind: SoundKind) {
  if (!prefs.on || (loops.has(kind) && taps.has(kind))) return;
  const run = () => {
    const c = wake();
    if (c) buffers(c, kind);
  };
  if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 1500 });
  else setTimeout(run, 200);
}

export function penSoundDown(kind: SoundKind, x: number, y: number, t: number) {
  if (!prefs.on || quiet.size) return;
  penSoundUp();
  const c = wake();
  if (!c) return;
  const [loop, tap] = buffers(c, kind);
  voice = new Voice(c, master!, kind, loop, c.currentTime);
  last = { x, y, t, v: 0 };
  playTap(c, master!, kind, tap, c.currentTime);
}

export function penSoundMove(x: number, y: number, t: number, pressure: number) {
  if (!voice || !ctx) return;
  const dt = t - last.t;
  if (dt < 4) return;
  const v = (Math.hypot(x - last.x, y - last.y) / dt) * 1000;
  // 점 하나하나의 떨림이 소리 떨림이 되지 않게 앞 값과 섞는다
  last = { x, y, t, v: last.v * 0.4 + v * 0.6 };
  voice.move(ctx.currentTime, last.v, pressure);
}

export function penSoundUp() {
  if (!voice || !ctx) return;
  voice.end(ctx.currentTime);
  voice = null;
}

/** 들어 보기: "가나"를 쓰듯 짧은 획 몇 개 (형광펜·지우개는 길게 문지르기). [시작, 길이(초), 빠르기, 힘] */
export const SAMPLE: Record<"write" | "rub", [number, number, number, number][]> = {
  write: [[0, 0.2, 480, 0.5], [0.3, 0.17, 560, 0.6], [0.53, 0.09, 380, 0.5], [0.78, 0.24, 500, 0.55], [1.12, 0.16, 620, 0.6], [1.35, 0.1, 380, 0.5]],
  rub: [[0, 0.42, 700, 0.5], [0.62, 0.5, 900, 0.6]],
};
export function sample(c: BaseAudioContext, out: AudioNode, kind: SoundKind, loop: AudioBuffer, tap: AudioBuffer, at: number) {
  const rub = kind === "highlighter" || kind === "eraser";
  for (const [start, len, speed, force] of SAMPLE[rub ? "rub" : "write"]) {
    const v = new Voice(c, out, kind, loop, at + start);
    playTap(c, out, kind, tap, at + start);
    const n = Math.round(len / 0.016);
    // 획의 처음과 끝은 느리고, 지우개는 오가는 곳마다 잠깐 멈춘다
    for (let i = 0; i <= n; i++) {
      const swing = kind === "eraser" ? Math.abs(Math.sin((i / n) * Math.PI * 3)) : Math.sin((i / n) * Math.PI);
      v.move(at + start + i * 0.016, speed * Math.pow(swing, 0.6), force);
    }
    v.end(at + start + len);
  }
}
let sampling: GainNode | null = null;
export function previewPenSound(kind: SoundKind) {
  const c = wake();
  if (!c) return;
  sampling?.disconnect();
  sampling = c.createGain();
  sampling.connect(master!);
  sample(c, sampling, kind, ...buffers(c, kind), c.currentTime + 0.03);
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return;
    penSoundUp();
    if (ctx?.state === "running") void ctx.suspend().catch(() => {});
  });
}

import { GAMMA_MAX, GAMMA_MIN, gammaFor, loadHandProfile, saveHandProfile, strokeBodyPressure, type HandProfile } from "./handProfile";
import { absorbStroke, letterSize, loadLetters, longSide, saveLetters, type HandLetters } from "./handShapes";
import type { InkPoint } from "./types";

// 평소 필기로 조금씩 맞추기 (v0.74, SPEC 5장 기기 설정 `lessondeck.handLearn`, 6장 "3단계"):
// 필기 프로필에 `learn`이 있으면 노트에 쓴 펜 획마다 몸통 필압(필압 곡선 전) 숫자 하나만 모아,
// 40획마다 그 가운데 값으로 구한 감마 쪽으로 지금 감마를 1/4씩 옮긴다 — 따라 쓰지 않아도 펜·손이 바뀌면 천천히 따라간다.
// 자리·시각은 모으지 않는다(획의 평균 모양은 v1.7부터 — 아래). 손떨림·갈고리·손바닥·글씨 크기는 평소 필기로 맞추지 않는다(그림·도형이 섞이고, 손바닥은 이미 판정된 것만 보여서).

export const HAND_LEARN_KEY = "lessondeck.handLearn";
/** 최근 이만큼 획의 값만 둔다 */
export const LEARN_KEEP = 200;
/** 이만큼 모일 때마다 맞춘다 */
export const LEARN_EVERY = 40;
/** 값이 이만큼은 있어야 맞춘다 */
export const LEARN_MIN = 60;
/** 한 번에 추천 감마 쪽으로 이만큼만 옮긴다 */
export const LEARN_STEP = 0.25;
/** 추천과 이만큼 안이면 그대로 */
const LEARN_TOL = 0.02;

interface LearnState {
  p: number[];
  n: number;
}

export function parseLearn(raw: unknown): LearnState {
  const o = raw as Partial<LearnState> | null;
  if (!o || typeof o !== "object" || !Array.isArray(o.p) || typeof o.n !== "number" || !Number.isFinite(o.n)) return { p: [], n: 0 };
  return { p: o.p.filter((v): v is number => typeof v === "number" && v > 0 && v <= 1).slice(-LEARN_KEEP), n: Math.max(0, Math.floor(o.n)) };
}

function loadLearn(): LearnState {
  try {
    const raw = localStorage.getItem(HAND_LEARN_KEY);
    return raw ? parseLearn(JSON.parse(raw)) : { p: [], n: 0 };
  } catch {
    return { p: [], n: 0 };
  }
}

function saveLearn(s: LearnState) {
  try {
    localStorage.setItem(HAND_LEARN_KEY, JSON.stringify(s));
  } catch {
    // 못 저장하면 이번 값은 버린다
  }
}

/** 모은 값 지우기 (맞추기를 끄거나 되돌릴 때) */
export function clearLearn() {
  try {
    localStorage.removeItem(HAND_LEARN_KEY);
  } catch {
    // 없음
  }
}

/** 모은 획 수 (설정 창에 보여 주기) */
export function learnedCount(): number {
  return loadLearn().p.length;
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];

/**
 * 노트에 쓴 펜 획 하나 (점 필압은 필압 곡선 γ를 지난 값, toScreen: 점 → 화면 px).
 * 맞추기가 켜져 있으면 몸통 필압을 모으고, 40획마다 감마를 옮긴다 — 옮겼으면 새 프로필 (저장까지 함), 아니면 null
 */
export function learnStroke(points: InkPoint[], toScreen: (p: InkPoint) => [number, number], gamma: number): HandProfile | null {
  const prof = loadHandProfile();
  if (!prof?.learn || points.length < 3) return null;
  const body = strokeBodyPressure(
    points.map((q) => {
      const [x, y] = toScreen(q);
      return { x, y, t: 0, p: gamma === 1 ? q[2] : Math.pow(q[2], 1 / gamma) };
    }),
  );
  if (body === null) return null;
  const st = loadLearn();
  st.p.push(Math.round(body * 1000) / 1000);
  if (st.p.length > LEARN_KEEP) st.p.splice(0, st.p.length - LEARN_KEEP);
  st.n++;
  let next: HandProfile | null = null;
  if (st.n >= LEARN_EVERY && st.p.length >= LEARN_MIN) {
    st.n = 0;
    const m = median(st.p);
    const target = gammaFor(m);
    if (Math.abs(target - prof.gamma) >= LEARN_TOL) {
      const g = Math.min(GAMMA_MAX, Math.max(GAMMA_MIN, Math.round((prof.gamma + (target - prof.gamma) * LEARN_STEP) * 100) / 100));
      if (g !== prof.gamma) {
        next = { ...prof, gamma: g, median: m };
        saveHandProfile(next);
      }
    }
  }
  saveLearn(st);
  return next;
}

// ── 평소 필기로 글씨 모양도 더 배우기 (v1.7, SPEC 6장 "내 글씨 배우기") ──
// 배운 획 본의 평균만 조금 옮긴다. 쓴 획·차례·자리·시각은 어디에도 남기지 않는다.

/** 이만큼 쉬면 저장한다 (획마다 40KB를 쓰지 않게) */
const LETTERS_SAVE_MS = 3000;
/** 글씨 획 크기의 이 배보다 크면 글씨로 배우지 않는다 */
const LEARN_WIDE = 2.2;

let dirty: HandLetters | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

/** 미뤄 둔 저장을 지금 (앱이 뒤로 갈 때) */
export function flushLetters() {
  clearTimeout(timer);
  timer = undefined;
  // 그사이 지우거나 다시 맞췄으면 버린다
  if (dirty && dirty === loadLetters()) saveLetters(dirty);
  dirty = null;
}

if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flushLetters());

/**
 * 노트에 쓴 글씨 획 하나(화면 px, 다듬기 전 모양)를 배운다. 평소 필기로 맞추기가 켜져 있고 배운 글씨가 있을 때만.
 * recent: 최근 글씨 획들의 크기 — 글씨를 쓰는 중(셋 넘게)이 아니면 그림일 수 있어 배우지 않는다
 */
export function learnShape(pts: readonly (readonly [number, number])[], recent: readonly number[]): boolean {
  if (!loadHandProfile()?.learn || recent.length < 3) return false;
  const letters = loadLetters();
  if (!letters) return false;
  if (longSide(pts as [number, number][]) > letterSize(letters, recent) * LEARN_WIDE) return false;
  if (!absorbStroke(letters, pts as [number, number][])) return false;
  dirty = letters;
  clearTimeout(timer);
  timer = setTimeout(flushLetters, LETTERS_SAVE_MS);
  return true;
}

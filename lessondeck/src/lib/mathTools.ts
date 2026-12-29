import { useSyncExternalStore } from "react";

// 수학 도구 (v0.80): 종이 위에 올려놓은 자·삼각자·각도기·컴퍼스.
// 놓은 자리는 저장하지 않고 앱이 켜져 있는 동안만. 크기는 기기 설정에 기억한다 (SPEC 5장 `lessondeck.mathTools`).

export type Instrument = "ruler" | "set45" | "set30" | "protractor" | "compass";

export const INSTRUMENTS: { kind: Instrument; label: string; note: string }[] = [
  { kind: "ruler", label: "자", note: "변에 대고 곧은 선" },
  { kind: "set45", label: "삼각자 45°", note: "직각이등변" },
  { kind: "set30", label: "삼각자 30·60°", note: "직각" },
  { kind: "protractor", label: "각도기", note: "각 재기·그리기" },
  { kind: "compass", label: "컴퍼스", note: "원과 호" },
];

/** 크기 [처음, 최소, 최대] cm: 자 길이 · 삼각자 가장 긴 변 · 각도기·컴퍼스 반지름 */
export const TOOL_SIZES: Record<Instrument, [number, number, number]> = {
  ruler: [15, 5, 30],
  set45: [12, 6, 25],
  set30: [14, 6, 25],
  protractor: [5, 3, 10],
  compass: [3, 0.5, 15],
};
export type ToolSizes = Record<Instrument, number>;
const SIZE_KEY = "lessondeck.mathTools";

export function parseSizes(raw: string | null): ToolSizes {
  let v: Record<string, unknown> = {};
  try {
    const p: unknown = JSON.parse(raw ?? "null");
    if (p && typeof p === "object") v = p as Record<string, unknown>;
  } catch {
    // 읽을 수 없으면 처음 값
  }
  return Object.fromEntries(
    Object.entries(TOOL_SIZES).map(([k, [first, min, max]]) => {
      const n = v[k];
      return [k, typeof n === "number" && n >= min && n <= max ? n : first];
    }),
  ) as ToolSizes;
}

/** 놓은 도구 하나. x·y: 기준점 (페이지 px가 아니라 cm) */
export interface Placed {
  kind: Instrument;
  /** 자: 눈금 변의 가운데 · 삼각자: 무게중심 · 각도기: 중심 · 컴퍼스: 바늘 */
  x: number;
  y: number;
  /** 돌린 각 (도, 시계 방향) */
  rot: number;
  size: number;
  /** 각도기: 팔의 각 (밑변에서 시계 반대 방향 0~180) */
  arm?: number;
  /** 삼각자: 뒤집음 */
  flip?: true;
}

export interface MathToolsState {
  /** 놓은 도구가 있는 페이지 */
  pageId: string | null;
  tools: Placed[];
}

let state: MathToolsState = { pageId: null, tools: [] };
const listeners = new Set<() => void>();

export const getMathTools = () => state;
export function setMathTools(patch: Partial<MathToolsState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
export function useMathTools(): MathToolsState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export const placedTool = (kind: Instrument) => state.tools.find((t) => t.kind === kind);

/** 도구를 (x, y cm)에 꺼내 놓는다. 이미 있으면 그리로 옮긴다. 만진 도구가 맨 위 */
export function placeTool(kind: Instrument, pageId: string, x: number, y: number) {
  const old = pageId === state.pageId ? placedTool(kind) : undefined;
  let size: number;
  try {
    size = parseSizes(localStorage.getItem(SIZE_KEY))[kind];
  } catch {
    size = TOOL_SIZES[kind][0];
  }
  const tool: Placed = old ? { ...old, x, y } : { kind, x, y, rot: 0, size, ...(kind === "protractor" ? { arm: 60 } : {}) };
  // 다른 페이지에 있던 도구들은 그 페이지에 두고 오지 않는다 (한 번에 한 페이지)
  setMathTools({ pageId, tools: [...(pageId === state.pageId ? state.tools.filter((t) => t.kind !== kind) : []), tool] });
}

export function changeTool(kind: Instrument, patch: Partial<Placed>) {
  setMathTools({ tools: state.tools.map((t) => (t.kind === kind ? { ...t, ...patch } : t)) });
}

export function removeTool(kind?: Instrument) {
  setMathTools({ tools: kind ? state.tools.filter((t) => t.kind !== kind) : [] });
}

/** 바꾼 크기 기억하기 */
export function rememberSize(kind: Instrument, size: number) {
  try {
    localStorage.setItem(SIZE_KEY, JSON.stringify({ ...parseSizes(localStorage.getItem(SIZE_KEY)), [kind]: size }));
  } catch {
    // 저장이 막혀 있어도 이번에는 그대로 쓴다
  }
}

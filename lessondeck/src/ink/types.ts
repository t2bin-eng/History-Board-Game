// 필기 데이터 구조 (SPEC.md 5장)
// - 좌표는 페이지 크기 대비 0~1 비율: x = 가로 비율, y = 세로 비율
// - width는 "페이지 가로 = 1000" 기준 단위라서 화면 크기가 바뀌어도 굵기 비율이 유지된다

import type { SolidKind } from "./solids";

export type InkTool = "pen" | "highlighter";
/** laser (v0.33): 레이저 펜 — 그리고 잠깐 뒤 사라짐, 저장 안 함. lasso (v0.43): 올가미 — 둘러싼 필기를 고름. scissors (v0.77): 가위 — 둘러싼 자리를 자름 */
export type Tool = InkTool | "eraser" | "laser" | "lasso" | "scissors";

/** [x, y, pressure] — x·y는 0~1 비율, pressure는 0~1 */
export type InkPoint = [number, number, number];

export interface Stroke {
  id: string;
  tool: InkTool;
  color: string;
  width: number;
  points: InkPoint[];
  /** 펜이 아닌 입력(마우스·손가락)은 실제 필압이 없어서 속도로 필압을 흉내 낸다 */
  simulatePressure?: boolean;
  /** 도형 획 (v0.18): 이 모양에서 다시 만든 선으로 그린다. points에는 그 선의 꼭짓점 */
  shape?: ShapeSpec;
  /** 2 (v0.32): 떨림을 거른 점 — 그릴 때 앞뒤 점으로 고르게 다듬고(끝으로 갈수록 덜) streamline을 낮춘다. 없으면 0.31까지 방식 */
  smooth?: 2;
  /** 고른 굵기 (v0.33): 필압·속도와 상관없이 width 그대로 */
  fixedWidth?: true;
  /** 손떨림 보정 세기 (v0.42, smooth: 2 획만): 그릴 때 다듬는 폭 1~8. 없으면 2 */
  smoothR?: number;
  /** 획 길이로 다듬는 폭 (v0.64, smooth: 2 획만): 가우스 σ, 페이지 단위(페이지 너비 1000). 있으면 smoothR 대신 이것으로 */
  smoothSigma?: number;
  /** 펜 종류 (v0.41, 펜만): 만년필 · 캘리그래피 펜 · 연필. 없으면 볼펜 */
  nib?: PenNib;
  /** 불투명도 (v0.41, 펜만): 0.2~1. 없으면 1 */
  opacity?: number;
  /** 녹음 중에 쓴 획 (v0.63): 펜을 댄 시각 (에포크 ms) — 그 녹음 자리 찾기 (SPEC 5장 "녹음") */
  t?: number;
  /** 픽셀 지우개로 깎인 획 (v1.2): 남은 잉크의 고리들 [x0, y0, x1, y1, …] — 있으면 points·width 대신 이 모양을 채운다 (SPEC 5장) */
  rings?: number[][];
  /** 필기 레이어 (v1.6, doc/layers): 2~5. 없으면 1 기본 판서 */
  layer?: number;
  /** 접히는 필기 (v1.8, doc/folds): 이 획이 든 묶음 — 페이지 folds의 id */
  fold?: string;
  /** 필기 분신 (v1.9, doc/twins): 여러 자리에 둔 같은 필기 */
  twin?: TwinMark;
}

/** 분신의 표시 (v1.9, SPEC 5장): g 같은 내용의 묶음, at 이 자리, n 다른 자리의 같은 획과 짝짓는 이름 */
export interface TwinMark {
  g: string;
  at: string;
  n: string;
}

/** 펜 종류 (v0.41, SPEC 5장 "펜 종류·불투명도") */
export type PenNib = "fountain" | "calligraphy" | "pencil";
export const PEN_NIBS: readonly PenNib[] = ["fountain", "calligraphy", "pencil"];

/** 화살촉 모양 (v0.30): 열린 V · 채운 삼각형 · 동그라미 · 마름모 · 가로 막대 · 없음 */
export type ArrowHead = "open" | "tri" | "dot" | "diamond" | "bar" | "none";

export type ShapeKind =
  | "line"
  | "arrow"
  | "arrow2"
  | "ellipse"
  | "rect"
  | "roundrect"
  | "triangle"
  | "rtriangle"
  | "diamond"
  | "pentagon"
  | "hexagon"
  | "star"
  | "heart"
  | "polygon"
  // v0.80: 호 · 부채꼴 · 입체 도형 (ShapeSpec.arc · solid)
  | "arc"
  | "sector"
  | "solid";

/** 도형 (SPEC 5장 "도형 획") */
export interface ShapeSpec {
  kind: ShapeKind;
  /** 중심 — 점과 같은 0~1 비율 좌표 */
  cx: number;
  cy: number;
  /** 크기 — 둘 다 페이지 가로 대비 비율. 선·화살표는 w = 길이, h = 0 */
  w: number;
  h: number;
  /** 시계 방향 회전 (도) */
  rot: number;
  /** polygon의 꼭짓점: w×h 상자 안의 -0.5~0.5 좌표 */
  pts?: [number, number][];
  /** 선·화살표 곡선 (v0.24): 3차 베지어 조절점 [u1, v1, u2, v2] — 두 끝을 잇는 곧은 선이 x축(-0.5~0.5), 길이 1 */
  curve?: [number, number, number, number];
  /** 화살촉 모양 (v0.30, arrow·arrow2만). 없으면 열린 V */
  head?: ArrowHead;
  /** 호·부채꼴 (v0.80): [시작, 벌어진 각] 도 — 오른쪽 0°, 시계 방향 + */
  arc?: [number, number];
  /** 입체 도형 (v0.80) */
  solid?: SolidKind;
  /** 입체 도형: "none"이면 가려진 모서리를 그리지 않음 */
  back?: "none";
}

export interface PenPreset {
  id: string;
  tool: InkTool;
  color: string;
  width: number;
  /** 형광펜: 곧게 긋기 (v0.33) — 댄 곳에서 지금 자리까지 늘 곧은 선 */
  straight?: boolean;
  /** 펜: 필압 안 씀 (v0.33) — 고른 굵기 */
  fixedWidth?: boolean;
  /** 펜: 펜 종류 (v0.41). 없으면 볼펜 */
  nib?: PenNib;
  /** 펜: 불투명도 (v0.41) 0.2~1. 없으면 1 */
  opacity?: number;
}

/** 페이지 가로 1000 기준 굵기 단위를 CSS 픽셀로 바꾼다 */
export const PAGE_UNITS = 1000;

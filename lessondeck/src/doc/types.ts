import type { TimelinePrefs } from "./timelinePrefs";
import type { MathSpecFormula } from "../math/formula";
import type { GraphSpec } from "../math/graph";
import type { ArrowHead, Stroke } from "../ink/types";
import type { PDFDocumentProxy } from "../pdf/pdfjs";

// 문서 = 원본 파일(assets) + 페이지 목록 (SPEC.md 2장·5장)
// 페이지 추가·삭제·순서 변경은 목록만 바꾸고 원본 PDF·HTML은 건드리지 않는다.

export interface PdfAsset {
  kind: "pdf";
  id: string;
  name: string;
  doc: PDFDocumentProxy;
  pageCount: number;
  /** 쪽별 가로/세로 비율 */
  aspects: number[];
}

export interface HtmlAsset {
  kind: "html";
  id: string;
  name: string;
  /** 파일 내용 그대로 (iframe srcdoc으로 실행) */
  html: string;
  /** 오프라인·sandbox에서 문제가 될 수 있는 점 (외부 파일, localStorage 등) */
  warnings: string[];
}

/** 이미지·동영상 원본. 기기 안(IndexedDB)의 Blob을 object URL로 보여 준다 */
export interface MediaAsset {
  kind: "image" | "video";
  id: string;
  name: string;
  mime: string;
  width: number;
  height: number;
  /** 동영상 길이(초) */
  duration?: number;
  /** 동영상 첫 장면 (작은 JPEG data URL) */
  poster?: string;
  url: string;
}

/** 녹음 (v0.63): 기기 안 Blob을 object URL로 재생한다. duration은 밀리초 */
export interface AudioAsset {
  kind: "audio";
  id: string;
  name: string;
  mime: string;
  duration: number;
  url: string;
}

export type Asset = PdfAsset | HtmlAsset | MediaAsset | AudioAsset;

/**
 * 필기와 함께 녹음 (v0.63, SPEC 5장 "녹음"): 문서에 붙는 녹음 하나. parts는 녹음한 구간들(일시정지로 나뉨) —
 * [시작 시각(에포크 ms), 길이(ms)]. 녹음 파일은 구간을 이어 붙인 것
 */
export interface Recording {
  id: string;
  asset: string;
  title: string;
  parts: [number, number][];
}

/** 빈 페이지 바탕 (v0.45 템플릿: 줄·점·코넬 노트, SPEC 5장) */
export type BlankBackground = "plain" | "grid" | "lined" | "dot" | "cornell";

/** HTML·URL 페이지 화면 비율 (SPEC R8) */
export type AspectPreset = "16:9" | "4:3" | "A4";

export const ASPECT_PRESETS: AspectPreset[] = ["16:9", "4:3", "A4"];

/** 웹앱을 그릴 가상 화면 크기. 페이지 크기에 맞춰 통째로 축소·확대한다. */
export const VIRTUAL_SCREEN: Record<AspectPreset, { width: number; height: number }> = {
  "16:9": { width: 1280, height: 720 },
  "4:3": { width: 1024, height: 768 },
  A4: { width: 794, height: 1123 },
};

/** 텍스트 상자의 하이퍼링크: 이 문서의 다른 페이지 또는 외부 웹 주소 */
export type BoxLink = { type: "page"; pageId: string } | { type: "url"; url: string };

/** 페이지 위 텍스트 상자 (SPEC 5장). 위치는 페이지 대비 0~1, 글자 크기는 "페이지 가로 = 1000" 단위 */
export interface TextBox {
  id: string;
  x: number;
  y: number;
  /** 상자 크기 (페이지 가로·세로 대비). 있으면 글자 크기를 상자에 맞게 자동으로 정한다 */
  w?: number;
  h?: number;
  text: string;
  size: number;
  color: string;
  /** 글자 일부 색 (v0.48, SPEC 5장 "글자 일부 색"): text의 [start, end) 글자를 color로. 나머지는 color(상자 글자색) */
  spans?: TextSpan[];
  /** 배경색 (v0.19): 없으면 배경 없음, "auto"면 글자색에 맞춰 잘 보이는 색, "#rrggbb"면 그 색. 링크 상자는 쓰지 않는다 */
  bg?: string;
  /** 테두리 (v0.20): color "auto"면 글자색, w는 굵기 단계 1·2·3. 링크 상자는 쓰지 않는다 */
  border?: BoxBorder;
  /** 글꼴 (v0.25): 없으면 기본(고딕) */
  font?: BoxFont;
  /** 굵게 · 기울임 · 밑줄 (v0.25) */
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** 줄 맞춤 (v0.25): 없으면 왼쪽. justify (v0.66): 기본 맞춤 — 한글은 줄 끝에서 글자 단위로 이어 쓰고 양쪽 끝을 맞춤 */
  align?: "center" | "right" | "justify";
  /** 세로 맞춤 (v0.29): 크기가 정해진 상자에서 없으면 가운데, 위 · 아래 */
  valign?: "top" | "bottom";
  /** 애니메이션 (v0.26, 쪽지·강조 v0.28): 강의 모드에서 어떻게 나타나고 강조되는지. 없으면 늘 보임 */
  anim?: BoxAnim;
  /** 베일 (v0.28): 글상자가 아니라 이 자리를 덮는 천. 강의 모드에서 누르면 걷힌다. text는 베일 위 짧은 글 */
  veil?: { color: string };
  link?: BoxLink;
  /** 페이지 링크를 걸 때 연결한 페이지에 자동으로 생긴 "돌아가기" 링크 */
  role?: "back";
  /** 이 돌아가기 링크를 만든 원래 링크 상자 id (원래 링크를 지우면 같이 지운다) */
  backOf?: string;
  /** 잠금 (v0.57): 옮기기·크기·고치기·지우기를 하지 않는다 (링크·화살표·강의 모드 동작은 그대로) */
  locked?: true;
  /** 필기 레이어 (v1.6, doc/layers): 2~5. 없으면 1 기본 판서. 베일에는 붙이지 않는다 */
  layer?: number;
  /** 자료 태그 (v1.11, doc/objectTags): # 없이. 화면에는 보이지 않는다 */
  tags?: string[];
}

/** 글자 일부 색 구간 (v0.48): text의 start번째부터 end번째 앞까지 (UTF-16 위치) */
export interface TextSpan {
  start: number;
  end: number;
  color: string;
}

/** 글상자 애니메이션 (v0.26, SPEC 5장 boxes "애니메이션") */
export interface BoxAnim {
  /** "fold": 강의 모드에서 쪽지(포스트잇)로 접혀 있다가 누르면 펼쳐진다 */
  reveal?: "fold";
  /** 펼친 뒤 글자가 한 자씩 입력되듯 (한글은 자모가 조합되며). 없으면 한 번에 */
  typing?: boolean;
  /** 접힌 쪽지 (v0.28): 한 변(페이지 가로 대비) · 색 · 손글씨 글 */
  note?: { w?: number; color?: string; label?: string };
  /** 강조 (v0.28): 형광펜 · 통통 · 반짝 */
  emphasis?: BoxEmphasis;
}

export type BoxEmphasis = "highlight" | "bounce" | "glow";

/** 글상자 글꼴 (v0.25): 명조 · 손글씨 · 둥근 · 제목 (없으면 기본 고딕) */
export type BoxFont = "serif" | "hand" | "round" | "title";

export interface BoxBorder {
  color: string;
  w: 1 | 2 | 3;
}

/** 상자 화살표 (v0.20, SPEC 5장 arrows). from은 같은 페이지의 상자 id, 끝은 to(상자) 또는 at(아무 곳, v0.24) */
export interface BoxArrow {
  id: string;
  from: string;
  /** 이어진 상자 */
  to?: string;
  /** 화살 끝이 가리키는 곳 [x, y] (페이지 대비 0~1, v0.24) */
  at?: [number, number];
  /** 휜 정도 (v0.24): 곡선 가운데가 곧은 선에서 비켜난 거리 ÷ 곧은 선 길이, +는 가는 방향의 오른쪽 */
  bend?: number;
  color: string;
  /** 양쪽 화살표 */
  both?: boolean;
  /** 촉이 시작 상자 쪽에만 (v0.30: 가리키는 곳 → 상자. at 화살표의 방향 바꾸기) */
  rev?: boolean;
  /** 촉 모양 (v0.30). 없으면 채운 삼각형 */
  head?: ArrowHead;
}

/** 이미지 스티커 꾸미기: 모양 */
export type StickerShape = "rect" | "rounded" | "circle";

/**
 * 페이지 위 이미지 스티커 (SPEC 5장). 위치·폭은 페이지 대비 0~1, 높이는 보이는 부분의 그림 비율로 정해진다.
 * 배열 뒤에 있을수록 위에 그린다.
 */
export interface Sticker {
  id: string;
  /** 이 문서의 image 원본 id */
  asset: string;
  /** 돌리기 전 틀의 왼쪽 위 */
  x: number;
  y: number;
  /** 틀 폭 (페이지 가로 대비) */
  w: number;
  /** 가운데를 축으로 시계 방향 (도) */
  rotation?: number;
  /** 그림에서 보일 부분 (그림 대비 0~1). 없으면 전체 */
  crop?: { x: number; y: number; w: number; h: number };
  shape?: StickerShape;
  /** 테두리. 굵기는 "페이지 가로 = 1000" 단위 */
  border?: { color: string; width: number };
  shadow?: boolean;
  /** 0.2~1 (기본 1) */
  opacity?: number;
  flipX?: boolean;
  flipY?: boolean;
  /** 팝업 그림 (v0.27): 페이지에는 폭 w(페이지 가로 대비)의 정사각형 아이콘, 누르면 크게. x·y는 아이콘 왼쪽 위 */
  popup?: { w: number };
  /** 잠금 (v0.57): 옮기기·크기·돌리기·꾸미기·지우기를 하지 않는다 (팝업 크게 보기·화살표는 그대로) */
  locked?: true;
  /** 크게 본 그림 위 판서 (v0.64): 그림 전체 기준 좌표(0~1, 자르기·뒤집기 전), 굵기는 그림 가로 1000. 팝업을 꺼도 남는다 */
  ink?: Stroke[];
  /** 수식·함수 그래프 (v0.80): 그림을 만든 내용 — 있으면 "고치기"로 다시 연다 */
  math?: MathSpec;
  /** 동영상 스티커 (v0.82): asset은 장면 그림, 누르면 이것을 크게 재생한다 (popup이 없어도 눌린다) */
  video?: StickerVideo;
  /** 필기 스티커 묶음에서 고른 것 (v0.82): 어느 도안의 무슨 색인지 — 색을 다시 고를 수 있게 */
  pack?: PackRef;
  /** 스티커의 기능 (v1.4) */
  fn?: StickerFn;
  /** 필기 레이어 (v1.6, doc/layers): 2~5. 없으면 1 기본 판서 */
  layer?: number;
  /** 자료 태그 (v1.11, doc/objectTags): # 없이. 화면에는 보이지 않는다 */
  tags?: string[];
}

export type FnKind = "star" | "question" | "exam" | "done" | "review" | "wrong" | "idea" | "clock" | "link" | "voice" | "hide" | "pin";

/** 기능 스티커 (v1.4, SPEC 5장 stickers "기능 스티커") */
export interface StickerFn {
  kind: FnKind;
  /** 붙인 시각 (에포크 ms) */
  at: number;
  /** 모을 자리 (페이지 0~1). 없으면 쪽 전체 */
  area?: { x: number; y: number; w: number; h: number };
  note?: string;
  /** 해결함·다 봤음·다시 맞힘 (시각) */
  done?: number;
  review?: { start: number; n: number; last?: number };
  alarm?: number;
  to?: BoxLink;
  toArea?: { x: number; y: number; w: number; h: number };
  /** 음성 메모인 녹음 id */
  rec?: string;
}

/** 필기 스티커의 도안과 색 (수채화는 색 없음) */
export interface PackRef {
  id: string;
  color?: string;
}

/** 동영상 스티커가 재생할 것 (v0.82): 이 문서의 video 원본(동영상·소리 파일) 또는 인터넷 영상의 원래 주소 */
export type StickerVideo = { asset: string } | { url: string };

/** 수식·함수 그래프 (v0.80, SPEC 5장 stickers "수식·함수 그래프") */
export type MathSpec = MathSpecFormula | ({ kind: "graph" } & GraphSpec);

/**
 * 접히는 필기 (v1.8, SPEC 5장): 획(Stroke.fold)의 묶음 하나와 그 아이콘. 획은 페이지 필기에 그대로 있고, 접혀 있으면 화면에서 빠진다.
 * 이 id를 가진 획이 하나도 없으면 없는 것으로 본다 (접기를 실행 취소한 것)
 */
export interface Fold {
  id: string;
  /** 아이콘의 왼쪽 위 (페이지 0~1) */
  x: number;
  y: number;
  /** 아이콘 옆 짧은 이름 */
  name?: string;
  color?: string;
  /** 펼쳐 둠. 없으면 접힘 */
  open?: true;
}

/** 자른 고리 (v0.77): 자르기 전 원래 페이지의 0~1 점들, 닫는 점은 적지 않는다 */
export type CutRing = [number, number][];

/**
 * 자른 페이지 (v0.77 가위, SPEC 5장 "자른 페이지"): 좌표는 모두 자르기 전 원래 페이지의 0~1.
 * 보이는 곳 = frame ∩ (keep의 모든 고리 안) − (holes의 모든 고리 안). frame이 이 페이지의 종이 네모다.
 * 늘린 페이지 (v1.1)는 frame이 0~1 밖으로 나간다 — 원래 페이지 밖은 흰 종이
 */
export interface PageCut {
  frame: { x: number; y: number; w: number; h: number };
  keep?: CutRing[];
  holes?: CutRing[];
  /** 자른 뒤 늘린 페이지 (v1.1): 바탕(PDF 쪽·그림)이 보이는 네모. 그 밖은 흰 종이. 없으면 틀 안의 바탕이 모두 보인다 */
  sheet?: { x: number; y: number; w: number; h: number };
}

export type Page = (
  | { id: string; kind: "pdf"; asset: string; pageIndex: number }
  | { id: string; kind: "blank"; background: BlankBackground; aspect: number }
  | { id: string; kind: "html"; asset: string; aspect: AspectPreset }
  | { id: string; kind: "url"; url: string; aspect: AspectPreset }
  | { id: string; kind: "youtube"; videoId?: string; list?: string; start?: number; aspect: AspectPreset }
  | { id: string; kind: "image"; asset: string }
  | { id: string; kind: "video"; asset: string }
) & {
  /** 텍스트 상자·하이퍼링크 */
  boxes?: TextBox[];
  /** 상자 잇는 화살표 (v0.20) */
  arrows?: BoxArrow[];
  /** 이미지 스티커 */
  stickers?: Sticker[];
  /** 가위로 자른 모양 (v0.77, pdf·image·blank만) */
  cut?: PageCut;
  /** 접히는 필기 (v1.8, doc/folds) */
  folds?: Fold[];
  /** 개념 관계도로 만든 쪽 (v1.9): 여기로 옮겨 넣은 글상자·스티커 id → 원래 것의 id (같은 개념으로 보게) */
  map?: Record<string, string>;
};

/** iframe으로 띄우는 페이지 (화면 비율을 고를 수 있음) */
export type WebPage = Extract<Page, { kind: "html" | "url" | "youtube" }>;
/** 판서/조작 모드가 있는 페이지 (웹앱·동영상) */
export type InteractivePage = Extract<Page, { kind: "html" | "url" | "youtube" | "video" }>;

export interface DocState {
  /** 기기 안 저장소(IndexedDB)의 문서 id */
  id: string;
  title: string;
  assets: Record<string, Asset>;
  pages: Page[];
  /** 숨긴 페이지 id (SPEC F3) */
  hidden: string[];
  /** 필기와 함께 녹음 (v0.63) */
  recordings?: Recording[];
  /** 교실 화면에 보일 레이어 (v1.6). 없으면 기본 판서만 */
  classLayers?: number[];
  /** 선 연결 마인드맵 (v1.9, doc/mindmap) */
  map?: MapPrefs;
  /** 살아 있는 연표에서 손댄 것 (v1.13, doc/timeline) */
  timeline?: TimelinePrefs;
}

/** 개념 관계도에서 손댄 것 (v1.9, SPEC 5장 "선 연결 마인드맵"). 관계 자체는 저장하지 않고 필기에서 찾는다 */
export interface MapPrefs {
  /** 옮긴 덩어리들의 가운데 (관계도 좌표) */
  at?: Record<string, [number, number]>;
  /** 관계도에서 뺀 선·화살표의 id */
  cut?: string[];
}

export const A4_PORTRAIT = 210 / 297;

export function isWebPage(page: Page | undefined): page is WebPage {
  return page?.kind === "html" || page?.kind === "url" || page?.kind === "youtube";
}

export function isInteractivePage(page: Page | undefined): page is InteractivePage {
  return isWebPage(page) || page?.kind === "video";
}

/** 페이지의 가로÷세로. 가위로 자른 페이지(v0.77)는 남은 틀의 비율 */
export function pageAspect(page: Page, assets: Record<string, Asset>): number {
  const base = basePageAspect(page, assets);
  return page.cut ? (base * page.cut.frame.w) / page.cut.frame.h : base;
}

/** 자르기 전 원래 페이지의 가로÷세로 (옆에 새 빈 페이지를 넣을 때도 이 비율로) */
export function basePageAspect(page: Page, assets: Record<string, Asset>): number {
  switch (page.kind) {
    case "blank":
      return page.aspect;
    case "html":
    case "url":
    case "youtube": {
      const v = VIRTUAL_SCREEN[page.aspect];
      return v.width / v.height;
    }
    case "pdf": {
      const asset = assets[page.asset];
      return asset?.kind === "pdf" ? (asset.aspects[page.pageIndex] ?? A4_PORTRAIT) : A4_PORTRAIT;
    }
    case "image":
    case "video": {
      const asset = mediaAsset(assets, page.asset);
      return asset && asset.width > 0 && asset.height > 0 ? asset.width / asset.height : 16 / 9;
    }
  }
}

export function mediaAsset(assets: Record<string, Asset>, id: string): MediaAsset | undefined {
  const a = assets[id];
  return a?.kind === "image" || a?.kind === "video" ? a : undefined;
}

export function pdfAsset(assets: Record<string, Asset>, id: string): PdfAsset | undefined {
  const a = assets[id];
  return a?.kind === "pdf" ? a : undefined;
}

export function htmlAsset(assets: Record<string, Asset>, id: string): HtmlAsset | undefined {
  const a = assets[id];
  return a?.kind === "html" ? a : undefined;
}

export function newId(prefix: string): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? `${prefix}-${crypto.randomUUID()}`
    : `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function newPageId(): string {
  return newId("p");
}

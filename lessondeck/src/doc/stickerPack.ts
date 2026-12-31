import type { PackRef, Sticker } from "./types";

// 필기 스티커 묶음 (v0.82, SPEC 5장 "필기 스티커"): 도안 216가지 × 7색(SVG) + 수채화 그림 16장(WebP).
// 도안에는 색 자리표({p} 종이 {i} 선 {s} 연한 색 {a} 강조색 {d} 진한 색)가 있고, 고른 색을 채워 그림을 만든다.

export interface PackColor {
  id: string;
  name: string;
  p: string;
  i: string;
  s: string;
  a: string;
  d: string;
}

export interface PackDesign {
  id: string;
  name: string;
  w: number;
  h: number;
  svg: string;
}

export interface StickerPack {
  colors: PackColor[];
  categories: { id: string; name: string; about: string }[];
  designs: PackDesign[];
  /** 수채화 (색 없음) */
  pictures: { id: string; name: string }[];
}

export const PICTURES = "watercolor";
export const DEFAULT_PACK_COLOR = "coral";
export const RECENT_MAX = 12;

const PICTURE_URLS = import.meta.glob("../assets/stickers/watercolor/*.webp", { query: "?url", import: "default", eager: true }) as Record<string, string>;

let loading: Promise<StickerPack> | null = null;
/** 창을 처음 열 때 읽는다 (앱을 켤 때 느려지지 않게) */
export function loadStickerPack(): Promise<StickerPack> {
  loading ??= import("../assets/stickers/pack.json").then((m) => m.default as StickerPack);
  loading.catch(() => (loading = null));
  return loading;
}

export function pictureUrl(id: string): string | undefined {
  return PICTURE_URLS[`../assets/stickers/${id}.webp`];
}

/** 도안 + 색 → 완성된 SVG */
export function packSvg(design: PackDesign, color: PackColor): string {
  return design.svg.replace(/\{([pisad])\}/g, (_, k: "p" | "i" | "s" | "a" | "d") => color[k]);
}

export function svgUrl(svg: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** 갈래마다 처음 붙는 폭 (페이지 가로 대비): 메모지는 글을 쓸 만큼, 기호는 글 옆에 놓을 만큼 */
const WIDTHS: Record<string, number> = {
  memos: 0.3,
  tabs: 0.22,
  arrows: 0.16,
  marks: 0.24,
  tape: 0.26,
  frames: 0.34,
  tasks: 0.08,
  planner: 0.1,
  stamps: 0.15,
  numbers: 0.055,
  [PICTURES]: 0.2,
};

/** 처음 폭. 가로로 긴 페이지에서는 세로로 너무 커지지 않게 (세로 40%까지) */
export function packWidth(id: string, w: number, h: number, pageAspect: number): number {
  const [category, name] = id.split("/");
  let width = WIDTHS[category] ?? 0.11;
  // 같은 갈래라도 납작한 것(진행 막대·연표·목록)은 길게
  if (category === "tasks" && w > 120) width = 0.2;
  if (name === "timeline") width = 0.26;
  if (name.startsWith("weekday")) width = 0.06;
  // 가로 페이지(칠판)에서는 같은 폭이 더 커 보인다
  if (pageAspect > 1) width *= 0.75;
  return Math.min(width, (0.4 * w) / h / pageAspect);
}

/** 문서에 이미 있는 같은 도안·같은 색의 그림 원본 (여러 번 붙여도 원본은 하나) */
export function packAssetIn(pages: { stickers?: Sticker[] }[], ref: PackRef, exists: (asset: string) => boolean): string | undefined {
  for (const p of pages) for (const s of p.stickers ?? []) if (s.pack?.id === ref.id && s.pack.color === ref.color && exists(s.asset)) return s.asset;
  return undefined;
}

/** 최근 쓴 것 (기기 설정): 최근 것부터, 같은 것은 하나로 */
export function addRecent(list: PackRef[], ref: PackRef): PackRef[] {
  return [ref, ...list.filter((r) => r.id !== ref.id || r.color !== ref.color)].slice(0, RECENT_MAX);
}

export function parseRecent(raw: string | null): PackRef[] {
  try {
    const v: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(v)) return [];
    return v
      .filter((r): r is PackRef => !!r && typeof r.id === "string" && (r.color === undefined || typeof r.color === "string"))
      .slice(0, RECENT_MAX)
      .map((r) => (r.color ? { id: r.id, color: r.color } : { id: r.id }));
  } catch {
    return [];
  }
}

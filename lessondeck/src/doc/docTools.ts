import { loadEraserMode, loadEraserTarget, type EraserMode, type EraserTarget } from "../ink/eraser";
import { DEFAULT_PRESETS, ERASER_LEVELS } from "../ink/palette";
import { loadPresets, parsePresets } from "../ink/presets";
import type { InkTool, PenPreset } from "../ink/types";
import { cleanToolFormat, type BoxFormat } from "./boxFonts";
import { BOX_COLORS, DEFAULT_BOX_SIZE } from "./boxes";
import type { BoxBorder } from "./types";

// 문서 기본 서식 (v0.58, SPEC 5장 docs `tools`): 이 문서에서 마지막으로 쓴 펜 바의 펜들 · 고른 펜 · 지우개 · 새 글상자 서식.
// 문서를 열면 되살리고, 바꾸면 그 문서 기록에 저장한다. 내용이 아니므로 updatedAt·동기화와 상관없다.
// 이 기기에서 마지막으로 쓴 서식(lessondeck.lastTools)은 서식이 없는 문서(0.57까지·새 문서)를 열 때 쓴다.

/** 새 글상자에 쓰는 서식 (지난번에 고른 것) */
export interface BoxDefaults {
  color: string;
  /** "페이지 가로 = 1000" 단위 */
  size: number;
  /** "auto" · "#rrggbb" · 없으면 배경 없음 */
  bg?: string;
  border?: BoxBorder;
  format?: BoxFormat;
}

export interface DocTools {
  version: 1;
  presets: PenPreset[];
  /** 고른 펜 id */
  active: string;
  /** 도구별 마지막 펜 id */
  last: Record<InkTool, string>;
  eraser: { size: number; target: EraserTarget; mode: EraserMode };
  box: BoxDefaults;
}

export const LAST_TOOLS_KEY = "lessondeck.lastTools";

/** 새 글상자 기본 (0.57까지 편집 화면을 열 때마다 이 값) */
export const DEFAULT_BOX: BoxDefaults = { color: BOX_COLORS[0], size: DEFAULT_BOX_SIZE, bg: "auto" };
const BOX_SIZE_MIN = 8;
const BOX_SIZE_MAX = 120;

const HEX6 = /^#[0-9a-fA-F]{6}$/;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** 그 도구의 첫 펜 (없으면 첫 펜) */
function firstOf(presets: PenPreset[], tool: InkTool): string {
  return (presets.find((p) => p.tool === tool) ?? presets[0]).id;
}

/** id가 그 도구의 펜이면 그대로, 아니면 그 도구의 첫 펜 */
function penOf(presets: PenPreset[], id: unknown, tool?: InkTool): string {
  const hit = typeof id === "string" ? presets.find((p) => p.id === id) : undefined;
  if (hit && (!tool || hit.tool === tool)) return hit.id;
  return firstOf(presets, tool ?? "pen");
}

function cleanBorder(v: unknown): BoxBorder | undefined {
  if (!isObj(v)) return undefined;
  const color = v.color === "auto" || (typeof v.color === "string" && HEX6.test(v.color)) ? (v.color as string) : null;
  const w = v.w === 1 || v.w === 2 || v.w === 3 ? v.w : null;
  return color && w ? { color, w } : undefined;
}

function cleanBox(v: unknown): BoxDefaults {
  if (!isObj(v)) return { ...DEFAULT_BOX };
  const out: BoxDefaults = {
    color: typeof v.color === "string" && HEX6.test(v.color) ? v.color : DEFAULT_BOX.color,
    size: typeof v.size === "number" && Number.isFinite(v.size) && v.size >= BOX_SIZE_MIN && v.size <= BOX_SIZE_MAX ? v.size : DEFAULT_BOX.size,
  };
  if (v.bg === "auto" || (typeof v.bg === "string" && HEX6.test(v.bg))) out.bg = v.bg as string;
  const border = cleanBorder(v.border);
  if (border) out.border = border;
  if (isObj(v.format)) {
    const f = cleanToolFormat(v.format as BoxFormat);
    if (Object.keys(f).length) out.format = f;
  }
  return out;
}

/**
 * 저장된 서식을 읽는다 (하나하나 확인, SPEC 5장): 틀린 펜은 버리고(남는 게 없으면 처음 펜), 없는 펜을 가리키면 그 도구의 첫 펜,
 * 지우개·글상자 값이 틀리면 그 항목만 기본값. 서식 모양이 아니면 undefined
 */
export function readTools(raw: unknown): DocTools | undefined {
  if (!isObj(raw) || raw.version !== 1) return undefined;
  const presets = parsePresets(raw.presets) ?? DEFAULT_PRESETS;
  const last = isObj(raw.last) ? raw.last : {};
  const e = isObj(raw.eraser) ? raw.eraser : {};
  return {
    version: 1,
    presets,
    active: penOf(presets, raw.active),
    last: { pen: penOf(presets, last.pen, "pen"), highlighter: penOf(presets, last.highlighter, "highlighter") },
    eraser: {
      size: typeof e.size === "number" && ERASER_LEVELS.includes(e.size) ? e.size : ERASER_LEVELS[1],
      target: e.target === "pen" || e.target === "highlighter" ? e.target : "all",
      mode: e.mode === "area" ? "area" : "stroke",
    },
    box: cleanBox(raw.box),
  };
}

/** 이 기기에서 마지막으로 쓴 서식. 없으면 0.57까지의 기기 설정(펜 바·지우개)과 기본값으로 */
export function defaultTools(): DocTools {
  try {
    const raw = localStorage.getItem(LAST_TOOLS_KEY);
    const t = raw ? readTools(JSON.parse(raw)) : undefined;
    if (t) return t;
  } catch {
    // 읽지 못하면 아래 기본값
  }
  const presets = loadPresets();
  return {
    version: 1,
    presets,
    active: firstOf(presets, "pen"),
    last: { pen: firstOf(presets, "pen"), highlighter: firstOf(presets, "highlighter") },
    eraser: { size: ERASER_LEVELS[1], target: loadEraserTarget(), mode: loadEraserMode() },
    box: { ...DEFAULT_BOX },
  };
}

export function saveLastTools(t: DocTools) {
  try {
    localStorage.setItem(LAST_TOOLS_KEY, JSON.stringify(t));
  } catch {
    // 기억하지 못해도 이 문서에는 저장된다
  }
}

/** 편집 화면의 상태로 서식을 만든다 (저장할 모양: 꺼진 값은 뺀다) */
export function makeTools(input: {
  presets: PenPreset[];
  active: string;
  last: Record<InkTool, string>;
  eraser: DocTools["eraser"];
  box: { color: string; size: number; bg?: string; border?: BoxBorder; format?: BoxFormat };
}): DocTools {
  const box: BoxDefaults = { color: input.box.color, size: input.box.size };
  if (input.box.bg) box.bg = input.box.bg;
  if (input.box.border) box.border = { color: input.box.border.color, w: input.box.border.w };
  const format = input.box.format ? cleanToolFormat(input.box.format) : {};
  if (Object.keys(format).length) box.format = format;
  return { version: 1, presets: input.presets, active: input.active, last: { ...input.last }, eraser: { ...input.eraser }, box };
}

/** 저장할 필요가 있나 (같은 서식이면 다시 쓰지 않는다) */
export function sameTools(a: DocTools | undefined, b: DocTools | undefined): boolean {
  return !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
}

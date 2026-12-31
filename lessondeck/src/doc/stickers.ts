import { dropArrowsOf } from "./arrows";
import { newId, type Page, type Sticker } from "./types";

// 이미지 스티커 (SPEC 5장 stickers). 페이지 목록을 받아 새 목록을 돌려주는 순수 함수와 크기 계산만 둔다.

export const FULL_CROP = { x: 0, y: 0, w: 1, h: 1 };
/** 가장 작은 스티커 폭 (페이지 가로 대비) */
export const MIN_STICKER_W = 0.03;
/** 가장 작게 자를 수 있는 부분 (그림 대비) */
export const MIN_CROP = 0.05;

/** 꾸미기 고르기 */
export const STICKER_BORDER_COLORS = ["#ffffff", "#1a1a1a", "#d32f2f", "#1565c0", "#f9a825", "#2e7d32"];
export const STICKER_BORDER_WIDTHS = [4, 10, 18];

export function stickersOf(page: Page | undefined): Sticker[] {
  return page?.stickers ?? [];
}

/** 누르면 크게 보이는 스티커: 팝업 그림(v0.27)과 동영상(v0.82). 누름을 받아야 해서 필기 위에 그린다 */
export function opensBig(s: Sticker): boolean {
  return !!s.popup || !!s.video;
}

/** 스티커가 쓰는 원본들: 그림(장면) + 기기에서 넣은 동영상 (v0.82) */
export function stickerAssetIds(s: Sticker): string[] {
  return s.video && "asset" in s.video ? [s.asset, s.video.asset] : [s.asset];
}

/** 다른 문서로 옮길 때: 스티커가 쓰는 원본 id를 모두 바꾼다 */
export function remapStickerAssets(s: Sticker, to: (id: string) => string | undefined): Sticker {
  const next: Sticker = { ...s, asset: to(s.asset) ?? s.asset };
  if (s.video && "asset" in s.video) next.video = { asset: to(s.video.asset) ?? s.video.asset };
  return next;
}

/** 크게 볼 때의 모양: 동영상은 자르기·뒤집기 없이 장면 전체 (v0.82) */
export function bigSticker(s: Sticker): Sticker {
  if (!s.video || (!s.crop && !s.flipX && !s.flipY)) return s;
  const { crop: _crop, flipX: _x, flipY: _y, ...rest } = s;
  return rest;
}

export function cropOf(s: Sticker) {
  return s.crop ?? FULL_CROP;
}

/** 보이는 부분의 가로÷세로 (그림 원래 크기와 자른 부분으로) */
export function visibleAspect(s: Sticker, imgW: number, imgH: number): number {
  const c = cropOf(s);
  const w = Math.max(1, imgW) * c.w;
  const h = Math.max(1, imgH) * c.h;
  return w / h;
}

/** 스티커 틀 높이 (페이지 세로 대비). pageAspect = 페이지 가로÷세로 */
export function stickerHeight(s: Sticker, imgW: number, imgH: number, pageAspect: number): number {
  return (s.w * pageAspect) / visibleAspect(s, imgW, imgH);
}

/**
 * 새 스티커: 페이지 가로·세로의 40% 안에 들어가는 크기, at이 있으면 그 점이 가운데, 없으면 페이지 가운데.
 * index: 여러 장을 한 번에 넣을 때 조금씩 비켜 놓는다
 */
export function newSticker(asset: string, imgW: number, imgH: number, pageAspect: number, at?: { x: number; y: number }, index = 0, width?: number): Sticker {
  const ia = Math.max(1, imgW) / Math.max(1, imgH);
  // 폭 w일 때 높이(세로 대비) = w * pageAspect / ia
  let w = 0.4;
  const h = (w * pageAspect) / ia;
  if (h > 0.4) w = (0.4 * ia) / pageAspect;
  // width: 정해 둔 폭 (필기 스티커는 갈래마다, v0.82)
  w = Math.max(MIN_STICKER_W, Math.min(0.9, width ?? w));
  const hh = (w * pageAspect) / ia;
  const cx = (at?.x ?? 0.5) + index * 0.04;
  const cy = (at?.y ?? 0.5) + index * 0.04;
  return {
    id: newId("s"),
    asset,
    x: clamp(cx - w / 2, 0, 1 - w),
    y: clamp(cy - hh / 2, 0, Math.max(0, 1 - hh)),
    w,
  };
}

/**
 * 새 수식·그래프를 놓을 자리 (v0.80): 원하는 자리에 다른 스티커가 있으면 그 아래로, 아래가 차면 위로 비킨다.
 * 비킬 자리가 없으면 원하는 자리. taken: 이미 있는 것들의 네모, w·h: 놓을 크기 (모두 페이지 대비)
 */
export function freeSpot(want: { x: number; y: number }, w: number, h: number, taken: { x: number; y: number; w: number; h: number }[]): { x: number; y: number } {
  const gap = 0.015;
  const over = (y: number) => taken.find((r) => want.x < r.x + r.w && want.x + w > r.x && y < r.y + r.h && y + h > r.y);
  for (const down of [true, false]) {
    let y = want.y;
    for (let i = 0; i <= taken.length; i++) {
      const r = over(y);
      if (!r) return { x: want.x, y };
      y = down ? r.y + r.h + gap : r.y - h - gap;
      if (y < 0 || y + h > 1) break;
    }
  }
  return want;
}

// ── 팝업 그림 (v0.27, SPEC 5장 stickers "팝업 그림") ──

/** 처음 아이콘 폭 · 가장 큰 아이콘 폭 (페이지 가로 대비) */
export const POPUP_ICON_W = 0.07;
export const MAX_POPUP_ICON_W = 0.5;
/** 동영상 아이콘은 장면이 보이게 조금 크게 (v0.82) */
export const VIDEO_ICON_W = 0.1;
/** 아이콘 기본 흰 테두리 굵기 ("페이지 가로 = 1000" 단위) */
export const POPUP_ICON_BORDER = 4;

/**
 * 페이지에 보이는 모양: 팝업 그림이면 아이콘(보이는 부분 가운데 정사각형, 폭 popup.w, 기본 둥근 모서리·흰 테두리·그림자),
 * 아니면 그대로. 자리·크기 계산(stickerBox)·썸네일·고르기가 이것을 쓴다.
 * 꾸미기로 고른 것은 그대로 따른다 (v0.28.4): 네모는 shape "rect", 테두리 없음은 굵기 0, 그림자 끔은 shadow false, 투명도도.
 */
export function shownSticker(s: Sticker, imgW: number, imgH: number): Sticker {
  if (!s.popup) return s;
  const c = cropOf(s);
  const iw = Math.max(1, imgW);
  const ih = Math.max(1, imgH);
  const side = Math.min(c.w * iw, c.h * ih);
  const cw = side / iw;
  const ch = side / ih;
  return {
    ...s,
    w: s.popup.w,
    crop: { x: c.x + (c.w - cw) / 2, y: c.y + (c.h - ch) / 2, w: cw, h: ch },
    shape: s.shape ?? "rounded",
    border: s.border ?? { color: "#ffffff", width: POPUP_ICON_BORDER },
    shadow: s.shadow !== false,
  };
}

/** 팝업 켜고 끄기: 아이콘 ↔ 원래 크기 스티커, 가운데는 같은 자리. pageAspect = 페이지 가로÷세로 */
export function togglePopup(s: Sticker, on: boolean, imgW: number, imgH: number, pageAspect: number): Sticker {
  if (on === !!s.popup) return s;
  const fullH = stickerHeight(s, imgW, imgH, pageAspect);
  if (on) {
    const w = s.video ? VIDEO_ICON_W : POPUP_ICON_W;
    const h = w * pageAspect;
    const cx = s.x + s.w / 2;
    const cy = s.y + fullH / 2;
    return { ...s, popup: { w }, x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, Math.max(0, 1 - h)) };
  }
  const iw = s.popup!.w;
  const cx = s.x + iw / 2;
  const cy = s.y + (iw * pageAspect) / 2;
  const { popup: _icon, ...rest } = s;
  return { ...rest, x: clamp(cx - s.w / 2, -s.w * 0.8, 1 - s.w * 0.2), y: clamp(cy - fullH / 2, -0.1, 0.95) };
}

/** 틀 고치기(옮기기·크기·돌리기)의 바뀐 값: 팝업 그림이면 크기는 아이콘 폭(popup.w)으로 */
export function framePatch(s: Sticker, frame: Pick<Sticker, "x" | "y" | "w" | "rotation">): Partial<Omit<Sticker, "id">> {
  if (!s.popup) return frame;
  return { x: frame.x, y: frame.y, rotation: frame.rotation, popup: { w: clamp(frame.w, MIN_STICKER_W, MAX_POPUP_ICON_W) } };
}

/** 크게 본 그림 위에 비워 두는 자리 (화면 px, v0.79): 닫기·판서 되돌리기 단추 줄이 그림을 가리지 않게 */
export const POPUP_BAR_ROOM = 60;

/**
 * 크게 볼 때의 자리 (화면 px): 보이는 부분 비율 그대로 화면 가로 92%·세로 88% 안에 가장 크게, 가운데.
 * bar: 위에 비워 둘 높이 (v0.79) — 그만큼 작아지고, 모자라면 아래로 내려간다.
 * side: 왼쪽·오른쪽에 비워 둘 폭 (v0.80, 펜 바) — 가운데 두어도 겹치지 않으면 그대로
 */
export function popupRect(s: Sticker, imgW: number, imgH: number, page: { width: number; height: number }, bar = 0, side = { left: 0, right: 0 }) {
  const a = visibleAspect(s, imgW, imgH);
  const maxH = Math.min(page.height * 0.88, bar ? Math.max(40, page.height - bar - 8) : Infinity);
  const room = side.left || side.right ? page.width - Math.max(8, side.left) - Math.max(8, side.right) : Infinity;
  const w = Math.min(page.width * 0.92, room, maxH * a);
  const h = w / a;
  return { left: Math.max(side.left, Math.min((page.width - w) / 2, page.width - side.right - w)), top: Math.max(bar, (page.height - h) / 2), width: w, height: h };
}

function mapStickers(pages: Page[], pageId: string, fn: (list: Sticker[]) => Sticker[]): Page[] {
  return pages.map((p) => (p.id === pageId ? { ...p, stickers: fn(p.stickers ?? []) } : p));
}

export function addStickers(pages: Page[], pageId: string, added: Sticker[]): Page[] {
  return mapStickers(pages, pageId, (list) => [...list, ...added]);
}

export function patchSticker(pages: Page[], pageId: string, id: string, patch: Partial<Omit<Sticker, "id">>): Page[] {
  return mapStickers(pages, pageId, (list) => list.map((s) => (s.id === id ? { ...s, ...patch } : s)));
}

/** 스티커 하나를 통째로 바꾼다 (값을 빼야 할 때: 팝업 끄기 등) */
export function replaceSticker(pages: Page[], pageId: string, next: Sticker): Page[] {
  return mapStickers(pages, pageId, (list) => list.map((s) => (s.id === next.id ? next : s)));
}

/** 스티커를 지운다. 팝업 그림이면 그 아이콘에 닿은 화살표도 (v0.52) */
export function removeSticker(pages: Page[], pageId: string, id: string): Page[] {
  return mapStickers(pages, pageId, (list) => list.filter((s) => s.id !== id)).map((p) => (p.id === pageId ? dropArrowsOf(p, id) : p));
}

/** 팝업 아이콘의 자리 (페이지 px, v0.52 화살표 끝): 왼쪽 위 x·y, 정사각형 폭 popup.w (돌리기는 빼고) */
export function popupIconRectPx(s: Sticker, size: { width: number; height: number }): { x: number; y: number; w: number; h: number } | null {
  if (!s.popup) return null;
  const w = s.popup.w * size.width;
  return { x: s.x * size.width, y: s.y * size.height, w, h: w };
}

/** 맨 앞(위)으로 / 맨 뒤(아래)로 */
export function reorderSticker(pages: Page[], pageId: string, id: string, to: "front" | "back"): Page[] {
  return mapStickers(pages, pageId, (list) => {
    const s = list.find((x) => x.id === id);
    if (!s) return list;
    const rest = list.filter((x) => x.id !== id);
    return to === "front" ? [...rest, s] : [s, ...rest];
  });
}

/** 연결 스티커(v1.4)가 가리키는 쪽을 새 id로 (갈 곳이 없어지면 연결을 뺀다) */
export function relinkFn(s: Sticker, to: (pageId: string) => string | undefined): Sticker {
  if (s.fn?.to?.type !== "page") return s;
  const pageId = to(s.fn.to.pageId);
  if (pageId === s.fn.to.pageId) return s;
  const { to: _to, toArea, ...fn } = s.fn;
  return { ...s, fn: pageId ? { ...fn, to: { type: "page", pageId }, ...(toArea ? { toArea } : {}) } : fn };
}

/** 페이지를 복제할 때: 새 id로. idMap을 주면 옛 id → 새 id를 적는다 (화살표를 함께 옮기려고, v0.52) */
export function copyStickers(list: Sticker[] | undefined, assetMap: Record<string, string> = {}, idMap?: Map<string, string>): Sticker[] | undefined {
  return list?.map((s) => {
    const id = newId("s");
    idMap?.set(s.id, id);
    return { ...remapStickerAssets(s, (a) => assetMap[a]), id };
  });
}

/**
 * 붙이기: 새 id, 같은 자리(이미 스티커가 있으면 조금씩 비켜서). at이 있으면 첫 스티커의 가운데를 그 점에.
 * assetMap: 다른 문서에 붙일 때 바뀐 원본 id
 */
export function placePasted(
  existing: Sticker[],
  clip: Sticker[],
  assetMap: Record<string, string>,
  at?: { x: number; y: number },
  heights?: number[],
): Sticker[] {
  const first = clip[0];
  const dx = at && first ? at.x - (first.x + first.w / 2) : 0;
  const dy = at && first ? at.y - (first.y + (heights?.[0] ?? 0) / 2) : 0;
  const placed: Sticker[] = [];
  // 잠금은 풀린 채로 붙는다 (v0.57: 스티커만 붙이면 바로 옮기고 고치려는 것이므로). 페이지 복제(copyStickers)는 그대로
  for (const { locked: _locked, ...src } of clip) {
    let x = clamp(src.x + dx, -src.w / 2, 1 - src.w / 2);
    let y = clamp(src.y + dy, -0.1, 0.95);
    const taken = [...existing, ...placed];
    for (let k = 0; k < 30 && taken.some((t) => Math.abs(t.x - x) < 0.01 && Math.abs(t.y - y) < 0.01); k++) {
      x = Math.min(0.9, x + 0.03);
      y = Math.min(0.92, y + 0.03);
    }
    placed.push({
      ...remapStickerAssets(src, (a) => assetMap[a]),
      id: newId("s"),
      x,
      y,
    });
  }
  return placed;
}

/**
 * 자르기를 끝낼 때: 그림이 화면에서 제자리에 남도록 새 틀 위치·폭을 구한다 (돌린 스티커 포함).
 * 모든 길이는 화면 px. 돌려주는 x·y·w는 페이지 대비.
 */
export function applyCrop(
  s: Sticker,
  next: { x: number; y: number; w: number; h: number },
  page: { width: number; height: number },
  imgW: number,
  imgH: number,
): Pick<Sticker, "x" | "y" | "w" | "crop"> {
  const c = cropOf(s);
  const fw = s.w * page.width;
  const fh = fw / visibleAspect(s, imgW, imgH);
  // 그림 전체 크기 (화면 px)
  const FW = fw / c.w;
  const FH = fh / c.h;
  // 틀 가운데를 원점으로 한 (돌리기 전) 좌표에서 새 부분의 가운데
  const lx = -fw / 2 - c.x * FW + (next.x + next.w / 2) * FW;
  const ly = -fh / 2 - c.y * FH + (next.y + next.h / 2) * FH;
  const t = ((s.rotation ?? 0) * Math.PI) / 180;
  const cx = s.x * page.width + fw / 2 + lx * Math.cos(t) - ly * Math.sin(t);
  const cy = s.y * page.height + fh / 2 + lx * Math.sin(t) + ly * Math.cos(t);
  const nw = next.w * FW;
  const nh = next.h * FH;
  const full = next.x <= 0 && next.y <= 0 && next.w >= 1 && next.h >= 1;
  return {
    x: (cx - nw / 2) / page.width,
    y: (cy - nh / 2) / page.height,
    w: Math.max(MIN_STICKER_W, nw / page.width),
    crop: full ? undefined : next,
  };
}

/** 자르는 부분을 그림 안에, 최소 크기 이상으로 */
export function clampCrop(c: { x: number; y: number; w: number; h: number }) {
  const w = clamp(c.w, MIN_CROP, 1);
  const h = clamp(c.h, MIN_CROP, 1);
  return { x: clamp(c.x, 0, 1 - w), y: clamp(c.y, 0, 1 - h), w, h };
}

/** 돌리기: 15° 단위 가까이면 붙인다. -180~180 */
export function snapAngle(deg: number): number {
  let a = ((((deg + 180) % 360) + 360) % 360) - 180;
  const near = Math.round(a / 15) * 15;
  if (Math.abs(a - near) < 4) a = near;
  return a === -180 ? 180 : a;
}

export function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

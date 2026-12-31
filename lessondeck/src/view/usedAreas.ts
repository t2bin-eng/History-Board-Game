import { boxesOf, boxLabel } from "../doc/boxes";
import { foldIconPx, foldsOf } from "../doc/folds";
import { stickerHeight, stickersOf } from "../doc/stickers";
import type { Box } from "../doc/twins";
import { mediaAsset, type DocState, type Page } from "../doc/types";
import type { PageSize } from "../ink/geometry";
import { strokesBounds } from "../ink/selection";
import type { Stroke } from "../ink/types";
import { boxRectPx } from "./boxGeometry";

/** 이 쪽에서 이미 무엇이 있는 자리들 (size 좌표): 필기 · 글상자 · 스티커 · 접은 필기 아이콘. 새로 넣을 빈 곳을 찾을 때 */
export function usedAreas(page: Page, doc: DocState, strokes: Stroke[], size: PageSize): Box[] {
  const out: Box[] = [];
  const rect = (x: number, y: number, w: number, h: number) => out.push({ x0: x, y0: y, x1: x + w, y1: y + h });
  for (const s of strokes) {
    const b = strokesBounds([s], size, 0);
    if (b) out.push(b);
  }
  for (const b of boxesOf(page)) {
    const r = boxRectPx(b, boxLabel(b, doc.pages, doc.hidden), size, true);
    rect(r.x, r.y, r.w, r.h);
  }
  for (const s of stickersOf(page)) {
    const a = mediaAsset(doc.assets, s.asset);
    if (a) rect(s.x * size.width, s.y * size.height, s.w * size.width, stickerHeight(s, a.width, a.height, size.width / size.height) * size.height);
  }
  const icon = foldIconPx(size);
  for (const f of foldsOf(page)) rect(f.x * size.width, f.y * size.height, icon, icon);
  return out;
}

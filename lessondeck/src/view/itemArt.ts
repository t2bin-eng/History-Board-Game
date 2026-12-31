import { boxesOf, boxLabel } from "../doc/boxes";
import { inkToFrame } from "../doc/popupInk";
import { areaInPage, padArea, type Area } from "../doc/stickerFn";
import { bigSticker, cropOf } from "../doc/stickers";
import { mediaAsset, pageAspect, type Asset, type DocState, type Page, type Sticker } from "../doc/types";
import { paintInk } from "../ink/inkPaint";
import { boxRectPx } from "./boxGeometry";
import { rotatedExtent, shownBox } from "./stickerGeometry";
import { loadImage, paintPlayBadge } from "./stickerPaint";
import { loadBoxFonts } from "./textMeasure";

// 태그로 모은 글상자·스티커 하나의 자리와 그림 (v1.11)

/** 페이지에 보이는 자리 (0~1, 조금 넉넉히). 없거나 종이 밖이면 null */
export async function itemArea(page: Page, id: string, doc: Pick<DocState, "assets" | "pages" | "hidden">): Promise<Area | null> {
  const aspect = pageAspect(page, doc.assets);
  const size = { width: 1000, height: 1000 / aspect };
  const box = boxesOf(page).find((b) => b.id === id);
  if (box) {
    await loadBoxFonts([box]);
    const r = boxRectPx(box, boxLabel(box, doc.pages, doc.hidden), size, true);
    return padArea({ x: r.x / size.width, y: r.y / size.height, w: r.w / size.width, h: r.h / size.height }, aspect, 0.018);
  }
  const s = page.stickers?.find((x) => x.id === id);
  if (!s) return null;
  const b = shownBox(s, mediaAsset(doc.assets, s.asset), size);
  const { ex, ey } = rotatedExtent(b);
  return areaInPage({ x: (b.cx - ex) / size.width - 0.004, y: (b.cy - ey) / size.height - 0.004 * aspect, w: (ex * 2) / size.width + 0.008, h: (ey * 2) / size.height + 0.008 * aspect });
}

/** 팝업 그림을 크게 연 모습: 자르기·뒤집기와 그 위에 쓴 판서까지 */
export async function popupCanvas(sticker: Sticker, assets: Record<string, Asset>, width: number): Promise<HTMLCanvasElement | null> {
  const asset = mediaAsset(assets, sticker.asset);
  if (!asset) return null;
  const s = bigSticker(sticker);
  const img = await loadImage(asset.url).catch(() => null);
  if (!img) return null;
  const iw = img.naturalWidth || asset.width || 4;
  const ih = img.naturalHeight || asset.height || 3;
  const c = cropOf(s);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(8, Math.round(width));
  // 아주 긴 그림도 캔버스 한도 안에서
  canvas.height = Math.max(8, Math.min(8000, Math.round((canvas.width * c.h * ih) / (c.w * iw))));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  if (s.flipX) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }
  if (s.flipY) {
    ctx.translate(0, canvas.height);
    ctx.scale(1, -1);
  }
  ctx.drawImage(img, c.x * iw, c.y * ih, c.w * iw, c.h * ih, 0, 0, canvas.width, canvas.height);
  ctx.restore();
  if (s.ink?.length) paintInk(ctx, inkToFrame(s.ink, s, asset.width || 4, asset.height || 3), canvas);
  if (s.video) paintPlayBadge(ctx, canvas.width / 2, canvas.height / 2, Math.min(canvas.width, canvas.height) * 0.28);
  return canvas;
}

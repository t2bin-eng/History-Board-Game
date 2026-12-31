import { newPaper, PAPER_FONT as FONT, PAPER_H as H, PAPER_M as M, PAPER_W as W } from "./paper";
import type { Snippets, SnippetSpot } from "./snippets";

// 단권화 노트를 A4 PDF로 (v1.5, SPEC 6장 "단권화 노트"): 묶음 제목 아래에 칠한 자리를 원래 크기로, 옆이나 아래에 출처

export interface PaperGroup {
  title: string;
  /** 묶음 제목 띠의 색 */
  color?: string;
  items: { spot: SnippetSpot; color: string; source: string }[];
}

const GAP = 22;
const SIDE = 24;

export async function buildBookPaper(
  groups: readonly PaperGroup[],
  snippets: Snippets,
  opt: { title: string; sub: string; onProgress?: (done: number, total: number) => void },
): Promise<{ bytes: Uint8Array; sheets: number }> {
  const paper = await newPaper(opt.title);
  const width = W - 2 * M;
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  let ctx = await paper.sheet();
  ctx.font = `700 50px ${FONT}`;
  ctx.fillText(opt.title, M, M + 44, width);
  ctx.font = `400 28px ${FONT}`;
  ctx.fillStyle = "#555555";
  ctx.fillText(opt.sub, M, M + 90, width);
  let y = M + 130;

  const heading = (g: PaperGroup, more: boolean) => {
    const text = `${g.title}${more ? " (이어서)" : ""}`;
    ctx.font = `700 34px ${FONT}`;
    const w = Math.min(width, ctx.measureText(text).width + 44);
    ctx.fillStyle = g.color ?? "#3b3f46";
    ctx.beginPath();
    ctx.roundRect(M, y, w, 56, 14);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(text, M + 22, y + 40, width - 44);
    y += 56 + GAP;
  };

  const COL = (width - GAP) / 2;
  type Cell = { it: PaperGroup["items"][number]; art: HTMLCanvasElement | null; w: number; h: number; beside: boolean; tall: number };
  const cellOf = async (it: Cell["it"]): Promise<Cell> => {
    // 종이 폭 = 원래 쪽 폭: 글자가 원본과 같은 크기로 나온다
    let w = Math.min(width - SIDE, Math.max(60, it.spot.area.w * W));
    const art = await snippets.canvas(it.spot, w);
    let h = art ? (w * art.height) / Math.max(1, art.width) : 0;
    const most = H - 2 * M - 180;
    if (h > most) {
      w *= most / h;
      h = most;
    }
    ctx.font = `400 22px ${FONT}`;
    // 출처는 옆에 자리가 있으면 옆, 없으면 아래. 짧은 것은 반 칸
    const box = w + SIDE > COL ? width : COL;
    const beside = box - SIDE - w - 24 >= Math.min(ctx.measureText(it.source).width, 240);
    return { it, art, w, h, beside, tall: Math.max(h, 34) + (beside ? 0 : 32) };
  };
  const draw = (c: Cell, x: number, box: number) => {
    ctx.fillStyle = c.it.color;
    ctx.beginPath();
    ctx.roundRect(x, y, 8, c.tall, 4);
    ctx.fill();
    if (c.art) {
      ctx.drawImage(c.art, x + SIDE, y, c.w, c.h);
      c.art.width = c.art.height = 0;
    }
    ctx.fillStyle = "#6b6f76";
    ctx.font = `400 22px ${FONT}`;
    ctx.textAlign = "right";
    ctx.fillText(c.it.source, x + box, c.beside ? y + Math.max(c.h, 34) / 2 + 8 : y + c.h + 26, c.beside ? box - SIDE - c.w - 24 : box - SIDE);
    ctx.textAlign = "left";
  };

  let done = 0;
  for (const g of groups) {
    if (!g.items.length) continue;
    let titled = false;
    let left: Cell | null = null;
    const row = async (cells: Cell[]) => {
      const need = Math.max(...cells.map((c) => c.tall));
      if (y + (titled ? 0 : 56 + GAP) + need > H - M) {
        ctx = await paper.sheet();
        y = M;
        heading(g, titled);
      } else if (!titled) heading(g, false);
      titled = true;
      cells.forEach((c, i) => draw(c, M + i * (COL + GAP), c.w + SIDE > COL ? width : COL));
      y += need + GAP;
    };
    for (const it of g.items) {
      const c = await cellOf(it);
      if (c.w + SIDE > COL) {
        if (left) await row([left]);
        left = null;
        await row([c]);
      } else if (left) {
        await row([left, c]);
        left = null;
      } else left = c;
      opt.onProgress?.(++done, total);
    }
    if (left) await row([left]);
    y += GAP;
  }
  return paper.save();
}

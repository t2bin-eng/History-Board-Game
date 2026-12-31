import { newPaper, PAPER_FONT as FONT, PAPER_H as H, PAPER_M as M, PAPER_W as W } from "./paper";
import type { AnySpot, Snippets } from "./snippets";

// 모아 보기를 A4 PDF로 (v1.4, SPEC 6장 "모아 보기"): 조각마다 출처(문서 · 쪽)와 메모를 함께

const GAP = 40;
const HEAD = 44;

/** 폭에 맞춰 줄바꿈 (낱말이 길면 글자에서) */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const ch of para) {
      if (line && ctx.measureText(line + ch).width > width) {
        const cut = line.lastIndexOf(" ");
        const keep = cut > line.length * 0.5 ? line.slice(0, cut) : line;
        lines.push(keep);
        line = line.slice(keep.length).trimStart();
      }
      line += ch;
    }
    lines.push(line);
  }
  return lines;
}

/** 한 조각: 그릴 자리 · 출처 · 메모, 페이지에서 차지하는 폭을 다르게 볼 것(팝업 그림)은 w */
export interface PaperPiece {
  spot: AnySpot;
  source: string;
  note?: string;
  w?: number;
}

export async function buildCollectPaper(
  items: readonly PaperPiece[],
  snippets: Snippets,
  opt: { title: string; sub: string; color: string; onProgress?: (done: number, total: number) => void },
): Promise<{ bytes: Uint8Array; sheets: number }> {
  const paper = await newPaper(opt.title);
  const width = W - 2 * M;
  let ctx = await paper.sheet();
  ctx.font = `700 50px ${FONT}`;
  ctx.fillText(opt.title, M, M + 44, width);
  ctx.font = `400 30px ${FONT}`;
  ctx.fillStyle = "#555555";
  ctx.fillText(opt.sub, M, M + 92, width);
  ctx.fillStyle = opt.color;
  ctx.fillRect(M, M + 122, width, 5);
  let y = M + 124 + GAP;
  const room = H - 2 * M;

  let done = 0;
  for (const it of items) {
    // 원래 쪽에서와 같은 크기로 (작은 조각은 조금 키워서), 폭을 넘지 않게
    const own = it.w ?? (await snippets.area(it.spot))?.w ?? 0.42;
    let w = Math.min(width, Math.max(width * 0.42, own * width));
    const art = await snippets.canvas(it.spot, w);
    let h = art ? (w * art.height) / Math.max(1, art.width) : 0;
    ctx.font = `400 30px ${FONT}`;
    const note = it.note ? wrap(ctx, it.note, width - 28) : [];
    const noteH = note.length ? note.length * 42 + 12 : 0;
    const most = room - HEAD - noteH - 8;
    if (h > most) {
      w *= most / h;
      h = most;
    }
    if (y + HEAD + noteH + h > H - M) {
      ctx = await paper.sheet();
      y = M;
    }
    ctx.fillStyle = opt.color;
    ctx.beginPath();
    ctx.arc(M + 11, y + 17, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#333333";
    ctx.font = `600 27px ${FONT}`;
    ctx.fillText(it.source, M + 34, y + 27, width - 34);
    y += HEAD;
    if (note.length) {
      ctx.fillStyle = "#111111";
      ctx.font = `400 30px ${FONT}`;
      note.forEach((line, i) => ctx.fillText(line, M + 14, y + 30 + i * 42));
      y += noteH;
    }
    if (art) {
      ctx.drawImage(art, M, y, w, h);
      art.width = art.height = 0;
      ctx.strokeStyle = "#cfd4da";
      ctx.lineWidth = 2;
      ctx.strokeRect(M, y, w, h);
    }
    y += h + GAP;
    opt.onProgress?.(++done, items.length);
  }
  return paper.save();
}

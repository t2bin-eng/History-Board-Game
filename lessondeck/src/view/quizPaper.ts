import { paperFigures, rectIn, type QuizItem } from "../doc/veilQuiz";
import { pageAspect, type DocState } from "../doc/types";
import type { Stroke } from "../ink/types";
import { regionCanvas } from "./pageSnapshot";

// 베일 형성평가 시험지 (v1.1, SPEC 6장 "베일 형성평가"): 베일 둘레를 오려 빈칸에 번호를 매긴 A4 시험지와, 마지막 장의 정답지.
// 한글 글꼴을 PDF에 넣지 않도록 한 장씩 그림으로 그려 넣는다 (200dpi)

const W = 1654;
const H = 2339;
const M = 96;
const GAP = 44;
const FONT = '"Pretendard", "Noto Sans KR", sans-serif';

interface PaperOptions {
  title: string;
  onProgress?: (done: number, total: number) => void;
}

/** 동그라미 번호 (글꼴마다 ⑩ 같은 글자의 크기가 달라 직접 그린다) */
function badge(ctx: CanvasRenderingContext2D, no: number, x: number, y: number, size: number) {
  ctx.fillStyle = "#111111";
  ctx.beginPath();
  ctx.arc(x, y, size / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 ${Math.round(size * (no < 10 ? 0.66 : no < 100 ? 0.56 : 0.42))}px ${FONT}`;
  ctx.fillText(String(no), x, y + size * 0.03);
}

export async function buildQuizPaper(doc: DocState, items: readonly QuizItem[], inkOf: (pageId: string) => Stroke[], { title, onProgress }: PaperOptions): Promise<{ bytes: Uint8Array; sheets: number }> {
  const lib = await import("pdf-lib");
  const out = await lib.PDFDocument.create();
  out.setTitle(title);
  out.setCreator("레슨덱");
  await Promise.all([document.fonts.load(`700 40px ${FONT}`), document.fonts.load(`400 30px ${FONT}`)]).catch(() => undefined);

  let sheets = 0;
  let canvas: HTMLCanvasElement | null = null;
  let ctx!: CanvasRenderingContext2D;
  let y = 0;
  const flush = async () => {
    const c = canvas;
    if (!c) return;
    canvas = null;
    try {
      const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.9));
      if (!blob) throw new Error("시험지 그림을 만들지 못했습니다");
      const img = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));
      const page = out.addPage([595.28, 841.89]);
      page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
      sheets++;
    } finally {
      c.width = 0;
      c.height = 0;
    }
  };
  const sheet = async (head: string, first: boolean) => {
    await flush();
    canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext("2d");
    if (!c) throw new Error("시험지를 그릴 수 없습니다");
    ctx = c;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#111111";
    ctx.textBaseline = "alphabetic";
    if (first) {
      ctx.textAlign = "left";
      ctx.font = `700 50px ${FONT}`;
      ctx.fillText(head, M, M + 44, W - 2 * M - 620);
      ctx.font = `400 30px ${FONT}`;
      ctx.fillStyle = "#555555";
      ctx.fillText(title, M, M + 92, W - 2 * M - 620);
      if (head !== "정답") {
        ctx.fillStyle = "#111111";
        ctx.textAlign = "right";
        ctx.font = `400 32px ${FONT}`;
        ctx.fillText("학번 ____________  이름 ____________", W - M, M + 60);
      }
      y = M + 124;
      ctx.fillStyle = "#111111";
      ctx.fillRect(M, y, W - 2 * M, 3);
      y += GAP;
    } else y = M;
  };

  const aspectOf = new Map(doc.pages.map((p) => [p.id, pageAspect(p, doc.assets)]));
  const figures = paperFigures(items, (id) => aspectOf.get(id) ?? 1);
  const width = W - 2 * M;
  const total = figures.length + items.length;
  let done = 0;

  await sheet("형성평가", true);
  for (const f of figures) {
    const page = doc.pages.find((p) => p.id === f.pageId);
    const aspect = aspectOf.get(f.pageId) ?? 1;
    // 폭에 맞추되 한 장보다 길면 줄인다
    let w = width;
    let h = (w * f.view.h) / (f.view.w * aspect);
    const room = H - 2 * M;
    if (h > room) {
      w *= room / h;
      h = room;
    }
    if (y + h > H - M) await sheet("형성평가", false);
    const x = M + (width - w) / 2;
    const art = page && (await regionCanvas(page, doc, inkOf(page.id), f.view, w));
    if (art) {
      ctx.drawImage(art, x, y, w, h);
      art.width = 0;
      art.height = 0;
    }
    ctx.strokeStyle = "#cfd4da";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    // 이 그림에 걸친 베일은 모두 가린다 (고르지 않은 쪽의 문제가 아니면 번호와 함께)
    const no = new Map(f.blanks.map((b) => [b.item.id, b.no]));
    for (const b of page?.boxes ?? []) {
      if (!b.veil) continue;
      const r = rectIn(f.view, { x: b.x, y: b.y, w: b.w ?? 0.16, h: b.h ?? 0.05 });
      if (!r) continue;
      const bx = x + r.x * w;
      const by = y + r.y * h;
      const bw = r.w * w;
      const bh = r.h * h;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = "#111111";
      ctx.lineWidth = 2.5;
      ctx.strokeRect(bx, by, bw, bh);
      const n = no.get(b.id);
      if (!n) continue;
      const size = Math.max(22, Math.min(42, bh * 0.76));
      badge(ctx, n, bx + 6 + size / 2, by + bh / 2, size);
    }
    ctx.restore();
    ctx.textBaseline = "alphabetic";
    y += h + GAP;
    onProgress?.(++done, total);
  }

  // 정답지: 베일 밑에 있던 것을 그대로 오려 번호와 함께, 두 줄로
  await sheet("정답", true);
  const cols = 2;
  const cw = (width - GAP) / cols;
  let col = 0;
  let rowH = 0;
  let no = 0;
  for (const it of items) {
    no++;
    const page = doc.pages.find((p) => p.id === it.pageId);
    const aspect = aspectOf.get(it.pageId) ?? 1;
    const r = it.rect;
    const x0 = Math.max(0, r.x);
    const y0 = Math.max(0, r.y);
    const view = { x: x0, y: y0, w: Math.min(1, r.x + r.w) - x0, h: Math.min(1, r.y + r.h) - y0 };
    // 시험지에서와 같은 크기로, 칸보다 크면 줄인다
    let w = view.w * width;
    let h = (w * view.h) / (view.w * aspect);
    const k = Math.min(1, (cw - 76) / w, 520 / h);
    w *= k;
    h *= k;
    const cell = Math.max(h, 50) + 26;
    if (col === cols) {
      col = 0;
      y += rowH;
      rowH = 0;
    }
    if (y + cell > H - M) {
      await sheet("정답", false);
      col = 0;
      rowH = 0;
    }
    const x = M + col * (cw + GAP);
    badge(ctx, no, x + 24, y + (cell - 26) / 2, 46);
    const art = page && view.w > 0 && view.h > 0 && (await regionCanvas(page, doc, inkOf(page.id), view, w));
    if (art) {
      ctx.drawImage(art, x + 76, y + (cell - 26 - h) / 2, w, h);
      art.width = 0;
      art.height = 0;
    }
    rowH = Math.max(rowH, cell);
    col++;
    onProgress?.(++done, total);
  }
  await flush();
  return { bytes: await out.save(), sheets };
}

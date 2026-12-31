// 그림으로 그려 넣는 A4 PDF (v1.1 시험지, v1.4 모아 보기): 한글 글꼴을 PDF에 넣지 않도록 한 장씩 그림으로 (200dpi)

export const PAPER_W = 1654;
export const PAPER_H = 2339;
export const PAPER_M = 96;
export const PAPER_FONT = '"Pretendard", "Noto Sans KR", sans-serif';

export interface Paper {
  /** 새 장을 시작한다 (앞 장은 PDF에 넣고) */
  sheet: () => Promise<CanvasRenderingContext2D>;
  /** 마지막 장까지 넣고 PDF로 */
  save: () => Promise<{ bytes: Uint8Array; sheets: number }>;
}

export async function newPaper(title: string): Promise<Paper> {
  const lib = await import("pdf-lib");
  const out = await lib.PDFDocument.create();
  out.setTitle(title);
  out.setCreator("레슨덱");
  await Promise.all([document.fonts.load(`700 40px ${PAPER_FONT}`), document.fonts.load(`400 30px ${PAPER_FONT}`)]).catch(() => undefined);
  let sheets = 0;
  let canvas: HTMLCanvasElement | null = null;
  const flush = async () => {
    const c = canvas;
    if (!c) return;
    canvas = null;
    try {
      const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.9));
      if (!blob) throw new Error("종이 그림을 만들지 못했습니다");
      const img = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));
      const page = out.addPage([595.28, 841.89]);
      page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
      sheets++;
    } finally {
      c.width = 0;
      c.height = 0;
    }
  };
  return {
    sheet: async () => {
      await flush();
      canvas = document.createElement("canvas");
      canvas.width = PAPER_W;
      canvas.height = PAPER_H;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("종이를 그릴 수 없습니다");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, PAPER_W, PAPER_H);
      ctx.fillStyle = "#111111";
      ctx.textBaseline = "alphabetic";
      return ctx;
    },
    save: async () => {
      await flush();
      return { bytes: await out.save(), sheets };
    },
  };
}

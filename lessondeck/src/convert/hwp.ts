import type { HwpReply } from "./hwp.worker";
import { PagePdf } from "./pagePdf";
import { drawSvg, encodeSheet, makeSheet } from "./raster";
import { ConvertError, MAX_PAGES, PAGE_PX, type Converted, type ConvertJob } from "./types";

export async function hwpToPdf(file: Blob, name: string, job: ConvertJob): Promise<Converted> {
  const data = await file.arrayBuffer();
  const pdf = await PagePdf.create(name);
  const sheet = makeSheet();
  const worker = new Worker(new URL("./hwp.worker.ts", import.meta.url), { type: "module" });
  let total = 0;
  try {
    await new Promise<void>((resolve, reject) => {
      const stop = () => reject(new DOMException("취소", "AbortError"));
      if (job.signal.aborted) return stop();
      job.signal.addEventListener("abort", stop, { once: true });
      worker.onerror = (e) => reject(new Error(e.message || "한글 문서를 읽는 부분을 시작하지 못했습니다"));
      worker.onmessage = (e: MessageEvent<HwpReply>) => {
        const m = e.data;
        if (m.type === "open") {
          total = m.total;
          job.onProgress(0, Math.min(total, MAX_PAGES));
        } else if (m.type === "page") {
          void (async () => {
            await drawSvg(sheet, m.svg, PAGE_PX, Math.round((PAGE_PX * m.height) / m.width));
            pdf.add(await encodeSheet(sheet), m.width, m.height, m.runs);
            job.onProgress(pdf.pages, Math.min(total, MAX_PAGES));
            worker.postMessage("next");
          })().catch(reject);
        } else if (m.type === "done") resolve();
        else reject(hwpError(m.message));
      };
      worker.postMessage({ data, max: MAX_PAGES }, [data]);
    });
  } finally {
    worker.terminate();
  }
  if (!pdf.pages) throw new ConvertError("빈 한글 문서입니다");
  return { pdf: await pdf.finish(), pages: pdf.pages, total, hidden: [] };
}

function hwpError(message: string): Error {
  if (/비밀번호|암호|password|encrypt/i.test(message)) return new ConvertError("비밀번호가 걸린 한글 문서입니다. 한글에서 암호를 풀고 저장한 뒤 넣어 주세요.");
  if (/배포용|distribution/i.test(message)) return new ConvertError("배포용(읽기 전용) 한글 문서라 열 수 없습니다. PDF로 저장해 넣어 주세요.");
  console.warn("한글 문서를 읽지 못함", message);
  return new ConvertError("한글 문서를 읽지 못했습니다. 한글에서 PDF로 저장해 넣어 주세요.");
}

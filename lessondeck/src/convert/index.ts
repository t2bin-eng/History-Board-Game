import type { DocKind } from "../doc/importKinds";
import type { Converted, ConvertJob } from "./types";

export { ConvertError, MAX_PAGES, type Converted } from "./types";

/** 문서 파일을 PDF로 바꾼다. 형식마다 필요한 부분만 그때 불러온다 */
export async function convertToPdf(file: File, kind: DocKind, job: ConvertJob): Promise<Converted> {
  switch (kind) {
    case "hwp":
      return (await import("./hwp")).hwpToPdf(file, file.name, job);
    case "pptx":
      return (await import("./pptx")).pptxToPdf(file, file.name, job);
    case "docx":
      return (await import("./docx")).docxToPdf(file, file.name, job);
    case "xlsx":
      return (await import("./xlsx")).xlsxToPdf(file, file.name, job);
    case "csv":
      return (await import("./text")).csvToPdf(file, file.name, job);
    case "md":
      return (await import("./text")).markdownToPdf(file, file.name, job);
    case "text":
      return (await import("./text")).textToPdf(file, file.name, job);
  }
}

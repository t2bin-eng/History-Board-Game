import type { PDFDocument, PDFRef } from "pdf-lib";
import type { PageImage } from "./raster";
import type { TextRun } from "./types";

// 쪽 그림 + 보이지 않는 글자 → PDF (SPEC 5장). 그림을 다시 압축하지 않으려고 PDF 부품을 직접 만든다

type Lib = typeof import("pdf-lib");

export class PagePdf {
  private constructor(
    private lib: Lib,
    private doc: PDFDocument,
    private font: PDFRef,
  ) {}

  pages = 0;

  static async create(title: string): Promise<PagePdf> {
    const lib = await import("pdf-lib");
    const doc = await lib.PDFDocument.create();
    doc.setTitle(title);
    doc.setProducer("레슨덱 (pdf-lib)");
    const { context } = doc;
    // 글자 번호 = 유니코드(UTF-16)인 글꼴. 그리지 않으므로 글꼴 파일은 없다
    const cmap = context.register(context.flateStream(unicodeMap(), {}));
    const descriptor = context.register(
      context.obj({ Type: "FontDescriptor", FontName: "LessonDeckText", Flags: 4, FontBBox: [0, -200, 1000, 900], ItalicAngle: 0, Ascent: 880, Descent: -120, CapHeight: 700, StemV: 80 }),
    );
    const cid = context.register(
      context.obj({
        Type: "Font",
        Subtype: "CIDFontType2",
        BaseFont: "LessonDeckText",
        CIDSystemInfo: { Registry: lib.PDFString.of("Adobe"), Ordering: lib.PDFString.of("Identity"), Supplement: 0 },
        FontDescriptor: descriptor,
        DW: 1000,
        CIDToGIDMap: "Identity",
      }),
    );
    const font = context.register(context.obj({ Type: "Font", Subtype: "Type0", BaseFont: "LessonDeckText", Encoding: "Identity-H", DescendantFonts: [cid], ToUnicode: cmap }));
    return new PagePdf(lib, doc, font);
  }

  /** 한 쪽 더하기. width·height는 화면 단위(CSS px, 96dpi) */
  add(image: PageImage, width: number, height: number, runs: TextRun[]): void {
    const { context } = this.doc;
    const base = { Type: "XObject", Subtype: "Image", Width: image.width, Height: image.height, BitsPerComponent: 8 };
    const x =
      image.kind === "indexed"
        ? context.stream(image.data, {
            ...base,
            ColorSpace: ["Indexed", "DeviceRGB", image.palette.length / 3 - 1, this.lib.PDFHexString.of(hex(image.palette))],
            Filter: "FlateDecode",
          })
        : context.stream(image.data, { ...base, ColorSpace: "DeviceRGB", Filter: "DCTDecode" });
    const im = context.register(x);
    const k = 72 / 96;
    const [W, H] = [width * k, height * k];
    const page = this.doc.addPage([W, H]);
    const content = context.register(context.flateStream(`q ${n(W)} 0 0 ${n(H)} 0 0 cm /Im Do Q\n${textOps(runs, k, H)}`, {}));
    page.node.set(this.lib.PDFName.of("Resources"), context.obj({ XObject: { Im: im }, Font: { T: this.font } }));
    page.node.set(this.lib.PDFName.of("Contents"), content);
    this.pages++;
  }

  async finish(): Promise<Blob> {
    return new Blob([(await this.doc.save()) as BlobPart], { type: "application/pdf" });
  }
}

const n = (v: number) => String(Math.round(v * 100) / 100);

function hex(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return s;
}

/** 글자를 그 자리에 보이지 않게 (그리기 방식 3), 가로 배율로 실제 폭에 맞춘다 */
export function textOps(runs: TextRun[], k: number, pageH: number): string {
  let out = "";
  for (const r of runs) {
    // eslint-disable-next-line no-control-regex
    const text = r.text.replace(/[\u0000-\u001f]+/g, " ");
    if (!text.trim() || !(r.size > 0) || !(r.w > 0)) continue;
    const stretch = Math.min(1000, Math.max(5, (r.w / (text.length * r.size)) * 100));
    let codes = "";
    for (let i = 0; i < text.length; i++) codes += text.charCodeAt(i).toString(16).padStart(4, "0");
    out += `/T ${n(r.size * k)} Tf ${n(stretch)} Tz 1 0 0 1 ${n(r.x * k)} ${n(pageH - r.y * k)} Tm <${codes}> Tj\n`;
  }
  return out ? `BT 3 Tr\n${out}ET` : "";
}

/** 글자 번호 → 유니코드 (그대로) */
function unicodeMap(): string {
  const rows: string[] = [];
  for (let hi = 0; hi < 256; hi++) {
    const h = hi.toString(16).padStart(2, "0");
    rows.push(`<${h}00> <${h}ff> <${h}00>`);
  }
  let body = "";
  for (let i = 0; i < rows.length; i += 100) {
    const part = rows.slice(i, i + 100);
    body += `${part.length} beginbfrange\n${part.join("\n")}\nendbfrange\n`;
  }
  return `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <ffff>
endcodespacerange
${body}endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
}

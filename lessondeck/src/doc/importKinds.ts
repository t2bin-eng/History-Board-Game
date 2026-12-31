// 넣을 파일이 무엇인지 (v0.82, SPEC 6장 "파일 넣기"). 안드로이드의 파일 고르기 창은 .hwp 같은 형식을 몰라 회색으로 막으므로,
// 모든 파일을 고를 수 있게 열고 여기서 이름(확장자)을 먼저, 없으면 형식(mime)을 보고 가른다.

/** 기기 안에서 PDF로 바꿔 넣는 문서 */
export type DocKind = "hwp" | "pptx" | "docx" | "xlsx" | "csv" | "md" | "text";
export type ImportKind = "pdf" | "html" | "image" | "video" | "zip" | "project" | DocKind;

export type Classified = { kind: ImportKind } | { kind: null; why: string };

const BY_EXT: Record<string, ImportKind> = {
  pdf: "pdf",
  html: "html",
  htm: "html",
  hwp: "hwp",
  hwpx: "hwp",
  pptx: "pptx",
  ppsx: "pptx",
  pptm: "pptx",
  potx: "pptx",
  docx: "docx",
  docm: "docx",
  dotx: "docx",
  xlsx: "xlsx",
  xlsm: "xlsx",
  csv: "csv",
  tsv: "csv",
  md: "md",
  markdown: "md",
  zip: "zip",
  lessondeck: "project",
};
for (const e of "jpg jpeg jfif png gif webp svg bmp avif ico heic heif hif tif tiff".split(" ")) BY_EXT[e] = "image";
for (const e of "mp4 m4v mov webm mkv 3gp ogv mp3 m4a aac wav ogg oga opus flac amr".split(" ")) BY_EXT[e] = "video";
for (const e of "txt text log srt vtt json xml yaml yml ini py js ts java c h cpp cs css sql r".split(" ")) BY_EXT[e] = "text";

/** 열 수 없지만 어떻게 하면 되는지 아는 것 */
const HOW: Record<string, string> = {
  doc: "예전 워드 파일(.doc)은 열 수 없습니다. 워드에서 .docx나 PDF로 저장해 넣어 주세요.",
  ppt: "예전 파워포인트 파일(.ppt)은 열 수 없습니다. 파워포인트에서 .pptx나 PDF로 저장해 넣어 주세요.",
  pps: "예전 파워포인트 파일(.pps)은 열 수 없습니다. 파워포인트에서 .pptx나 PDF로 저장해 넣어 주세요.",
  xls: "예전 엑셀 파일(.xls)은 열 수 없습니다. 엑셀에서 .xlsx나 PDF로 저장해 넣어 주세요.",
  show: "한쇼 파일(.show)은 열 수 없습니다. 한쇼에서 .pptx나 PDF로 저장해 넣어 주세요.",
  cell: "한셀 파일(.cell)은 열 수 없습니다. 한셀에서 .xlsx나 PDF로 저장해 넣어 주세요.",
  key: "키노트 파일은 열 수 없습니다. .pptx나 PDF로 내보내 넣어 주세요.",
  pages: "페이지스 파일은 열 수 없습니다. .docx나 PDF로 내보내 넣어 주세요.",
  numbers: "넘버스 파일은 열 수 없습니다. .xlsx나 PDF로 내보내 넣어 주세요.",
  odt: "오픈도큐먼트(.odt)는 열 수 없습니다. .docx나 PDF로 저장해 넣어 주세요.",
  odp: "오픈도큐먼트(.odp)는 열 수 없습니다. .pptx나 PDF로 저장해 넣어 주세요.",
  ods: "오픈도큐먼트(.ods)는 열 수 없습니다. .xlsx나 PDF로 저장해 넣어 주세요.",
  rtf: "서식 있는 글(.rtf)은 열 수 없습니다. .docx나 PDF로 저장해 넣어 주세요.",
  epub: "전자책(.epub)은 열 수 없습니다. PDF로 바꿔 넣어 주세요.",
  sdocx: "삼성 노트 파일은 열 수 없습니다. 삼성 노트에서 PDF로 저장해 넣어 주세요.",
  "7z": "압축 파일은 .zip만 열 수 있습니다.",
  rar: "압축 파일은 .zip만 열 수 있습니다.",
  egg: "압축 파일은 .zip만 열 수 있습니다.",
  alz: "압축 파일은 .zip만 열 수 있습니다.",
};

const BY_MIME: [RegExp, ImportKind][] = [
  [/^application\/pdf$/, "pdf"],
  [/^text\/html$/, "html"],
  [/^image\//, "image"],
  [/^(?:video|audio)\//, "video"],
  [/hwp/, "hwp"],
  [/presentationml/, "pptx"],
  [/wordprocessingml/, "docx"],
  [/spreadsheetml/, "xlsx"],
  [/^text\/(?:csv|tab-separated-values)$/, "csv"],
  [/^text\/markdown$/, "md"],
  [/^text\//, "text"],
  [/zip/, "zip"],
];

export function extOf(name: string): string {
  const m = name.match(/\.([^.\s/\\]+)$/);
  return m ? m[1].toLowerCase() : "";
}

export function classifyFile(file: { name: string; type?: string }): Classified {
  const ext = extOf(file.name);
  if (ext in BY_EXT) return { kind: BY_EXT[ext] };
  if (ext in HOW) return { kind: null, why: HOW[ext] };
  const mime = (file.type ?? "").toLowerCase();
  for (const [re, kind] of BY_MIME) if (re.test(mime)) return { kind };
  return { kind: null, why: ext ? `.${ext} 파일은 페이지로 넣을 수 없습니다.` : "무슨 파일인지 알 수 없어 넣지 못했습니다." };
}

const DOC_KINDS: ReadonlySet<string> = new Set<DocKind>(["hwp", "pptx", "docx", "xlsx", "csv", "md", "text"]);
/** 기기 안에서 PDF로 바꿔야 하는 문서인지 */
export function isDocKind(kind: ImportKind): kind is DocKind {
  return DOC_KINDS.has(kind);
}

/** 파일 이름을 사람이 세는 순서로 (2쪽.png 다음에 10쪽.png) */
export function byName(a: string, b: string): number {
  return a.localeCompare(b, "ko", { numeric: true, sensitivity: "base" });
}

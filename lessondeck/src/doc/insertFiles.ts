import type { PageClip } from "./clipboard";
import { classifyFile, isDocKind } from "./importKinds";
import { loadHtmlAsset, loadPdfAsset, pagesForAsset } from "./load";
import { projectClip } from "../store/projectFile";
import { isAudioFile, isVideoFile, prepareImage, prepareVideo } from "./media";
import { newId, newPageId, type Asset, type Page } from "./types";

// 파일을 종류에 맞게 페이지로 넣기 (v0.82, SPEC 6장 "파일 넣기"): PDF·HTML·그림·동영상·소리는 그대로,
// 한글·PPT·워드·엑셀·글은 PDF로 바꿔서, 압축 파일은 풀어서, 레슨덱 파일은 그 페이지들을

export interface InsertHost {
  docId: string;
  store: (docId: string, id: string, blob: Blob) => Promise<void>;
  /** index 자리에 넣는다. hidden: 숨겨 둘 페이지 */
  add: (asset: Asset, index: number, pages: Page[], hidden: string[]) => void;
  /** 레슨덱 파일의 페이지들. 넣은 쪽수 */
  paste: (clip: PageClip, index: number) => Promise<number>;
  progress: (p: ImportProgress | null) => void;
  signal: AbortSignal;
}

export interface ImportProgress {
  name: string;
  /** 몇 번째 파일 / 모두 */
  file: number;
  files: number;
  /** 바꾸는 중인 쪽 */
  done?: number;
  total?: number;
  what: string;
}

export interface InsertResult {
  pages: number;
  /** 넣은 파일 이름 */
  names: string[];
  /** 못 넣은 파일과 까닭 */
  failed: { name: string; why: string }[];
  /** 알려 줄 것 (앞 300쪽만 등) */
  notes: string[];
  canceled: boolean;
}

export async function insertFiles(files: File[], index: number, host: InsertHost): Promise<InsertResult> {
  const out: InsertResult = { pages: 0, names: [], failed: [], notes: [], canceled: false };
  try {
    await insertAll(files, index, host, out);
  } catch (err) {
    if (!isAbort(err)) throw err;
    out.canceled = true;
  } finally {
    host.progress(null);
  }
  return out;
}

const isAbort = (err: unknown) => err instanceof DOMException && err.name === "AbortError";

async function insertAll(files: File[], index: number, host: InsertHost, out: InsertResult): Promise<void> {
  for (const [i, file] of files.entries()) {
    if (host.signal.aborted) throw new DOMException("취소", "AbortError");
    const step = (what: string, done?: number, total?: number) => host.progress({ name: file.name, file: i + 1, files: files.length, what, done, total });
    try {
      const got = await insertOne(file, index + out.pages, host, out, step);
      if (got) out.names.push(file.name);
      out.pages += got;
    } catch (err) {
      if (isAbort(err)) throw err;
      console.error(file.name, err);
      out.failed.push({ name: file.name, why: err instanceof Error && /[가-힣]/.test(err.message) ? err.message : "넣지 못했습니다" });
    }
  }
}

/** 넣은 쪽수. 압축 파일은 안의 것을 바로 더하고 0 */
async function insertOne(file: File, index: number, host: InsertHost, out: InsertResult, step: (what: string, done?: number, total?: number) => void): Promise<number> {
  const c = classifyFile(file);
  if (!c.kind) throw new Error(c.why);
  if (c.kind === "pdf") {
    step("여는 중");
    let asset;
    try {
      asset = await loadPdfAsset(await file.arrayBuffer(), file.name);
    } catch (err) {
      console.error(err);
      throw new Error("PDF를 열지 못했습니다");
    }
    await host.store(host.docId, asset.id, file.type ? file : new Blob([file], { type: "application/pdf" }));
    const pages = pagesForAsset(asset);
    host.add(asset, index, pages, []);
    return pages.length;
  }
  if (isDocKind(c.kind)) {
    step("페이지로 바꾸는 중");
    const { convertToPdf, MAX_PAGES } = await import("../convert");
    const got = await convertToPdf(file, c.kind, { signal: host.signal, onProgress: (done, total) => step("페이지로 바꾸는 중", done, total) });
    const asset = await loadPdfAsset(await got.pdf.arrayBuffer(), file.name);
    await host.store(host.docId, asset.id, got.pdf);
    const pages = pagesForAsset(asset);
    host.add(asset, index, pages, got.hidden.flatMap((i) => (pages[i] ? [pages[i].id] : [])));
    if (got.total > got.pages) out.notes.push(`${file.name}: ${got.total}쪽 가운데 앞 ${MAX_PAGES}쪽만 넣었습니다`);
    if (got.hidden.length) out.notes.push(`숨긴 슬라이드 ${got.hidden.length}장은 숨긴 페이지로 넣었습니다`);
    return pages.length;
  }
  if (c.kind === "html") {
    const asset = loadHtmlAsset(await file.arrayBuffer(), file.name);
    await host.store(host.docId, asset.id, new Blob([asset.html], { type: "text/html;charset=utf-8" }));
    host.add(asset, index, [{ id: newPageId(), kind: "html", asset: asset.id, aspect: "16:9" }], []);
    if (asset.warnings.length) out.notes.push(`${asset.name}: ${asset.warnings[0]}`);
    return 1;
  }
  if (c.kind === "zip") {
    step("압축을 푸는 중");
    const { readZip } = await import("./zipImport");
    const got = await readZip(file, file.name);
    await insertAll("web" in got ? [got.web] : got.files, index - out.pages, host, out);
    return 0;
  }
  if (c.kind === "project") {
    step("페이지를 꺼내는 중");
    return host.paste(await projectClip(file), index);
  }
  // 그림·동영상·소리
  const video = c.kind === "video" || isVideoFile(file) || isAudioFile(file);
  step(video ? "여는 중" : /hei[cf]|tiff?$/i.test(file.name) ? "변환 중" : "여는 중");
  const prep = video ? await prepareVideo(file) : await prepareImage(file);
  const id = newId(video ? "video" : "img");
  await host.store(host.docId, id, prep.blob);
  const asset: Asset = {
    kind: video ? "video" : "image",
    id,
    name: prep.name,
    mime: prep.mime,
    width: prep.width,
    height: prep.height,
    duration: prep.duration,
    poster: prep.poster,
    url: URL.createObjectURL(prep.blob),
  };
  host.add(asset, index, [{ id: newPageId(), kind: video ? "video" : "image", asset: id }], []);
  return 1;
}

/** 넣은 뒤 알림 한 줄 */
export function insertSummary(r: InsertResult): string {
  const parts: string[] = [];
  if (r.canceled) parts.push(r.pages ? `취소했습니다 (${r.pages}쪽은 이미 넣음)` : "취소했습니다");
  else if (r.pages) parts.push(r.names.length === 1 ? `${r.names[0]} ${r.pages}쪽을 넣었습니다` : `${r.pages}쪽을 넣었습니다`);
  if (r.failed.length === 1) parts.push(r.pages || r.canceled ? `못 넣음 — ${r.failed[0].name}: ${r.failed[0].why}` : `${r.failed[0].name}: ${r.failed[0].why}`);
  else if (r.failed.length > 1) parts.push(`${r.failed.length}개는 못 넣음 — ${r.failed[0].name}: ${r.failed[0].why}`);
  return [...parts, ...r.notes].join(" · ");
}

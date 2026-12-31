import { readTools } from "../doc/docTools";
import { loadPdfAsset, pagesForAsset } from "../doc/load";
import { copyTitle, planMerge, type MergeSource } from "../doc/merge";
import { insertFiles, type InsertHost, type InsertResult } from "../doc/insertFiles";
import { A4_PORTRAIT, newId, newPageId, type Asset, type BlankBackground, type Page } from "../doc/types";
import { getMeta, setMeta } from "./db";
import { assetMeta, getAsset, getDoc, listDocs, loadInk, writeDoc } from "./docStore";
import { copyOrganization } from "./library";

// 새 문서 만들기 (문서 목록 화면)

/** PDF 파일로 새 수업 문서 */
export async function createDocFromPdf(file: Blob, fileName: string): Promise<string> {
  const asset = await loadPdfAsset(await file.arrayBuffer(), fileName);
  try {
    const id = newId("doc");
    await writeDoc({
      id,
      manifest: {
        version: 1,
        title: asset.name,
        assets: { [asset.id]: assetMeta(asset) },
        pages: pagesForAsset(asset),
        hidden: [],
      },
      assets: { [asset.id]: file.type ? file : new Blob([file], { type: "application/pdf" }) },
    });
    return id;
  } finally {
    asset.doc.loadingTask.destroy();
  }
}

/**
 * 고른 파일들로 새 문서 하나 (v0.82, v0.63의 "하나로 합치기"를 넓힘): 편집 화면의 파일 넣기와 같은 방법으로
 * PDF·한글·PPT·워드·엑셀·HTML·그림·동영상·압축 파일을 고른 순서대로. title이 없으면 첫 파일 이름.
 * 하나도 못 넣으면 id 없이 결과(까닭)만
 */
export async function createDocFromFiles(
  files: File[],
  title: string | null,
  job: { progress: InsertHost["progress"]; signal: AbortSignal },
): Promise<{ id: string | null; result: InsertResult }> {
  const id = newId("doc");
  const blobs: Record<string, Blob> = {};
  const meta: Record<string, ReturnType<typeof assetMeta>> = {};
  const pages: Page[] = [];
  const hidden: string[] = [];
  const opened: Asset[] = [];
  try {
    const result = await insertFiles(files, 0, {
      docId: id,
      store: async (_doc, assetId, blob) => {
        blobs[assetId] = blob;
      },
      add: (asset, at, more, hide) => {
        opened.push(asset);
        meta[asset.id] = assetMeta(asset);
        pages.splice(at, 0, ...more);
        hidden.push(...hide);
      },
      paste: async () => {
        throw new Error("레슨덱 파일은 따로 불러와 주세요");
      },
      ...job,
    });
    if (!pages.length || result.canceled) return { id: null, result };
    const first = files[0].name.replace(/\.[a-z0-9]{1,8}$/i, "").trim();
    await writeDoc({ id, manifest: { version: 1, title: title || first || "새 문서", assets: meta, pages, hidden }, assets: blobs });
    return { id, result };
  } finally {
    // 문서를 열 때 저장된 원본에서 다시 만든다
    for (const a of opened) {
      if (a.kind === "pdf") a.doc.loadingTask.destroy();
      else if ("url" in a) URL.revokeObjectURL(a.url);
    }
  }
}

/** 빈 노트 (A4 세로 한 장). background: 백지 · 줄 · 모눈 · 점 · 코넬 (v0.60 템플릿으로 새 노트) */
export async function createBlankDoc(title = "새 노트", background: BlankBackground = "plain"): Promise<string> {
  const id = newId("doc");
  await writeDoc({
    id,
    manifest: {
      version: 1,
      title,
      assets: {},
      pages: [{ id: newPageId(), kind: "blank", background, aspect: A4_PORTRAIT }],
      hidden: [],
    },
    assets: {},
  });
  return id;
}

/** 필기감 시험지(앱에 들어 있는 샘플 PDF) */
export async function createSampleDoc(): Promise<string> {
  const res = await fetch(`${import.meta.env.BASE_URL}sample.pdf`);
  if (!res.ok) throw new Error(`샘플 PDF를 불러오지 못했습니다 (${res.status})`);
  const blob = await res.blob();
  return createDocFromPdf(new Blob([blob], { type: "application/pdf" }), "필기감 시험지.pdf");
}

/**
 * 문서 합치기 (v0.58, SPEC 5장): docIds 순서대로 페이지를 이어 붙인 새 문서. 고른 문서는 그대로 둔다.
 * 원본을 아직 다 받지 못한 문서(드라이브)는 합치지 않는다 — 새 문서는 드라이브에서 그 원본을 받을 수 없으므로
 */
export async function mergeDocs(docIds: string[], title: string): Promise<string> {
  return combineDocs(docIds, title, "합칠");
}

/**
 * 문서 복제 (v0.70, SPEC 5장 "문서 복제"): 사본을 새 문서로 — 페이지·필기·녹음·원본 모두, 제목 "(사본)",
 * 원래 문서의 폴더·표지·태그도. 새 문서 id
 */
export async function duplicateDoc(docId: string): Promise<string> {
  const rec = await getDoc(docId);
  if (!rec) throw new Error("복제할 문서를 찾을 수 없습니다");
  const title = copyTitle(rec.manifest.title, (await listDocs()).map((d) => d.title));
  const id = await combineDocs([docId], title, "복제할");
  await copyOrganization(docId, id);
  return id;
}

async function combineDocs(docIds: string[], title: string, verb: "합칠" | "복제할"): Promise<string> {
  const sources: MergeSource[] = [];
  let tools;
  for (const [i, docId] of docIds.entries()) {
    const rec = await getDoc(docId);
    if (!rec) throw new Error(`${verb} 문서를 찾을 수 없습니다`);
    if (i === 0) tools = readTools(rec.tools);
    sources.push({ docId, manifest: rec.manifest, ink: await loadInk(docId) });
  }
  const plan = planMerge(sources, title);
  const assets: Record<string, Blob> = {};
  for (const a of plan.assets) {
    const blob = await getAsset(a.docId, a.assetId);
    if (!blob) {
      const name = sources.find((s) => s.docId === a.docId)?.manifest.title ?? "문서";
      throw new Error(`‘${name}’의 원본을 아직 다 받지 못했습니다. 동기화가 끝난 뒤 ${verb === "합칠" ? "합쳐" : "복제해"} 주세요`);
    }
    assets[a.id] = blob;
  }
  const id = newId("doc");
  await writeDoc({ id, manifest: plan.manifest, assets, ink: plan.ink, tools });
  // 주소 페이지 미리보기 (기기마다 둔 그림)
  for (const p of plan.pages) {
    if (plan.manifest.pages.find((q) => q.id === p.id)?.kind !== "url") continue;
    const shot = await getMeta<string>(`preview:${p.docId}:${p.pageId}`).catch(() => undefined);
    if (shot) await setMeta(`preview:${id}:${p.id}`, shot);
  }
  return id;
}

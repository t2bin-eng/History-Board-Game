import { planAlarms, type FnItem, type FnSource } from "../doc/stickerFn";
import { collectFns } from "../doc/stickerFn";
import type { StickerFn } from "../doc/types";
import { isTrashed } from "./folders";
import { loadLibrary } from "./library";
import { getDoc, listDocs, saveManifest } from "./docStore";

// 기능 스티커 (v1.4): 이 기기의 문서들을 훑어 모으고, 열려 있지 않은 문서의 스티커를 고친다

/** 휴지통에 있는 것은 뺀 모든 문서 (최근에 고친 순) */
export async function fnSources(): Promise<FnSource[]> {
  const [docs, lib] = await Promise.all([listDocs(), loadLibrary()]);
  return docs.filter((d) => !isTrashed(lib, d.id)).map((d) => ({ id: d.id, title: d.title, pages: d.manifest.pages, hidden: d.manifest.hidden }));
}

export async function saveFn(item: Pick<FnItem, "docId" | "page" | "sticker">, fn: StickerFn): Promise<void> {
  const rec = await getDoc(item.docId);
  if (!rec) return;
  const pages = rec.manifest.pages.map((p) => (p.id === item.page.id ? { ...p, stickers: p.stickers?.map((s) => (s.id === item.sticker.id ? { ...s, fn } : s)) } : p));
  await saveManifest(item.docId, { ...rec.manifest, pages });
}

export async function alarmPlan(now = Date.now()) {
  return planAlarms(collectFns(await fnSources()), now);
}

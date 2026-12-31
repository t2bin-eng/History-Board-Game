import { makeClip, type BoxClip } from "../doc/boxes";
import type { StickerClip } from "../doc/clipboard";
import { retag, tagCounts, collectTagged, type TagItem } from "../doc/objectTags";
import { stickerAssetIds, stickerHeight } from "../doc/stickers";
import { mediaAsset, pageAspect, type DocState } from "../doc/types";
import { collectAssets } from "./assetTransfer";
import { getDoc, openDoc, releaseDoc, saveManifest } from "./docStore";
import { fnSources } from "./fnStore";

// 자료 태그 (v1.11): 열려 있지 않은 문서의 태그를 고치고, 모은 자료를 지금 쪽에 넣을 수 있게 꺼내 온다

/** 이 기기의 모든 문서에서 쓰는 자료 태그 (많이 쓴 것부터) */
export async function usedTags(): Promise<string[]> {
  return tagCounts(collectTagged(await fnSources())).map((t) => t.tag);
}

export async function saveTags(docId: string, ids: ReadonlySet<string>, add: readonly string[], remove: readonly string[]): Promise<void> {
  const rec = await getDoc(docId);
  if (!rec) return;
  const pages = retag(rec.manifest.pages, ids, add, remove);
  if (pages !== rec.manifest.pages) await saveManifest(docId, { ...rec.manifest, pages });
}

export type TaggedClip = { box: BoxClip } | { sticker: StickerClip };

/** 모은 자료 하나를 붙여넣을 수 있는 모양으로 (다른 문서면 열어서 원본까지) */
export async function takeTagged(it: Pick<TagItem, "docId" | "id">, live: DocState): Promise<TaggedClip | null> {
  const opened = it.docId === live.id ? null : await openDoc(it.docId);
  const doc = it.docId === live.id ? live : opened?.doc;
  if (!doc) return null;
  try {
    for (const page of doc.pages) {
      const box = page.boxes?.find((b) => b.id === it.id);
      if (box) return { box: makeClip(doc.id, [box], doc.pages, doc.hidden) };
      const sticker = page.stickers?.find((s) => s.id === it.id);
      if (!sticker) continue;
      const asset = mediaAsset(doc.assets, sticker.asset);
      const aspect = pageAspect(page, doc.assets);
      const assets = await collectAssets(doc.id, stickerAssetIds(sticker), doc.assets);
      if (!assets[sticker.asset]) return null;
      return { sticker: { docId: doc.id, stickers: [sticker], assets, heights: [asset ? stickerHeight(sticker, asset.width, asset.height, aspect) : sticker.w * aspect] } };
    }
    return null;
  } finally {
    if (opened) releaseDoc(opened.doc);
  }
}

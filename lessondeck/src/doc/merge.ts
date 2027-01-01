import type { Manifest } from "../store/db";
import { regroupTwins } from "./twins";
import type { Stroke } from "../ink/types";
import { relinkFn, remapStickerAssets } from "./stickers";
import { joinTimeline, moveTimeline, readTimeline } from "./timelinePrefs";
import { newId, newPageId, type Page } from "./types";

// 문서 합치기 (v0.58, SPEC 5장 "문서 합치기"): 여러 문서의 페이지를 순서대로 이어 붙인 새 문서.
// 같은 파일을 두 번 가져온 문서처럼 페이지·원본 id가 겹칠 수 있으므로, 앞 문서에서 이미 쓴 id는 새 id로 바꾸고
// 그 문서 안에서 그것을 가리키는 곳(페이지·스티커의 원본, 글상자 페이지 링크, 숨긴 목록, 필기)을 함께 바꾼다.

export interface MergeSource {
  docId: string;
  manifest: Manifest;
  ink: Record<string, Stroke[]>;
}

export interface MergePlan {
  manifest: Manifest;
  ink: Record<string, Stroke[]>;
  /** 새 원본 id ← 어느 문서의 어느 원본 */
  assets: { id: string; docId: string; assetId: string }[];
  /** 새 페이지 id ← 어느 문서의 어느 페이지 (주소 페이지 미리보기 복사용) */
  pages: { id: string; docId: string; pageId: string }[];
}

/** 한 문서의 페이지를 새 id로 (그 문서 안 참조도 함께) */
function remapPage(page: Page, pageIds: Map<string, string>, assetIds: Map<string, string>): Page {
  const out = { ...page, id: pageIds.get(page.id) ?? page.id } as Page;
  if ("asset" in out) (out as { asset: string }).asset = assetIds.get(out.asset) ?? out.asset;
  if (page.stickers) out.stickers = page.stickers.map((s) => relinkFn(remapStickerAssets(s, (a) => assetIds.get(a)), (id) => pageIds.get(id)));
  if (page.boxes)
    out.boxes = page.boxes.map((b) =>
      b.link?.type === "page" && pageIds.has(b.link.pageId) ? { ...b, link: { type: "page", pageId: pageIds.get(b.link.pageId)! } } : b,
    );
  return out;
}

/** 합칠 계획: sources 순서대로 페이지를 잇는다 */
export function planMerge(sources: MergeSource[], title: string, ids = { page: newPageId, asset: () => newId("a") }): MergePlan {
  const usedPages = new Set<string>();
  const usedAssets = new Set<string>();
  const manifest: Manifest = { version: 1, title, assets: {}, pages: [], hidden: [] };
  const ink: Record<string, Stroke[]> = {};
  const assets: MergePlan["assets"] = [];
  const pages: MergePlan["pages"] = [];
  const fresh = (used: Set<string>, id: string, make: () => string) => {
    let next = id;
    while (used.has(next)) next = make();
    used.add(next);
    return next;
  };
  for (const src of sources) {
    const assetIds = new Map<string, string>();
    for (const [assetId, meta] of Object.entries(src.manifest.assets)) {
      const id = fresh(usedAssets, assetId, ids.asset);
      assetIds.set(assetId, id);
      manifest.assets[id] = meta;
      assets.push({ id, docId: src.docId, assetId });
    }
    const pageIds = new Map<string, string>();
    for (const p of src.manifest.pages) pageIds.set(p.id, fresh(usedPages, p.id, ids.page));
    // 필기 분신 (v1.9): 문서마다 묶음을 새로 (같은 문서의 사본끼리 함께 고쳐지지 않게)
    const twinGroups = new Map<string, string>();
    const hidden = new Set(src.manifest.hidden ?? []);
    for (const p of src.manifest.pages) {
      const page = remapPage(p, pageIds, assetIds);
      manifest.pages.push(page);
      pages.push({ id: page.id, docId: src.docId, pageId: p.id });
      if (hidden.has(p.id)) manifest.hidden.push(page.id);
      const strokes = src.ink[p.id];
      if (strokes?.length) ink[page.id] = regroupTwins(strokes, twinGroups);
    }
    // 교실 화면에 보일 레이어 (v1.6): 모든 문서가 보이기로 한 것만 (가려 둔 답이 합치면서 드러나지 않게)
    const shown = src.manifest.classLayers ?? [1];
    manifest.classLayers = manifest.classLayers ? manifest.classLayers.filter((n) => shown.includes(n)) : [...shown];
    // 개념 관계도 (v1.9): 뺀 선은 그대로 빼 두고, 옮긴 자리는 한 문서일 때만 (여러 문서면 서로 겹친다)
    const map = src.manifest.map;
    if (map?.cut?.length) (manifest.map ??= {}).cut = [...(manifest.map.cut ?? []), ...map.cut];
    if (map?.at && sources.length === 1) (manifest.map ??= {}).at = Object.fromEntries(Object.entries(map.at).map(([k, v]) => [twinGroups.get(k) ?? k, v]));
    // 연표 (v1.13): 고친 것·뺀 것은 모으고, 직접 넣은 사건은 id를 새로 붙여 쪽을 따라간다
    const timeline = joinTimeline(manifest.timeline, moveTimeline(readTimeline(src.manifest.timeline), (id) => pageIds.get(id), () => newId("ev")));
    if (timeline) manifest.timeline = timeline;
    // 녹음 (v0.63): 원본 id만 바꿔 그대로 (획의 시각 t는 그대로라 합친 문서에서도 맞는다)
    for (const r of src.manifest.recordings ?? []) {
      const asset = assetIds.get(r.asset);
      if (!asset) continue;
      (manifest.recordings ??= []).push({ ...r, asset });
    }
  }
  if (manifest.classLayers?.length === 1 && manifest.classLayers[0] === 1) delete manifest.classLayers;
  return { manifest, ink, assets, pages };
}

/**
 * 문서 복제 (v0.70, SPEC 5장 "문서 복제"): 사본 제목 — "제목 (사본)", 같은 이름이 있으면 "(사본 2)"·"(사본 3)"…
 * 사본을 다시 복제하면 "(사본)"을 겹쳐 붙이지 않고 그 뒤 번호로
 */
export function copyTitle(title: string, existing: Iterable<string>): string {
  const taken = new Set(existing);
  const base = title.replace(/ \(사본(?: \d+)?\)$/, "").trim() || "문서";
  if (!taken.has(`${base} (사본)`)) return `${base} (사본)`;
  for (let n = 2; ; n++) if (!taken.has(`${base} (사본 ${n})`)) return `${base} (사본 ${n})`;
}

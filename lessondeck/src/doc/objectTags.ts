import { editTagList, cleanTags } from "../store/folders";
import { boxesOf } from "./boxes";
import { isFnArt } from "./stickerFn";
import { stickersOf } from "./stickers";
import type { Page, Sticker, TextBox } from "./types";

// 자료 태그 (v1.11, SPEC 5장 "자료 태그"·6장 "태그로 모아 보기"): 글상자·스티커에 붙인 이름과, 그 이름으로 모으기. 순수 계산만.

export type TaggedKind = "box" | "art" | "popup" | "video" | "math";

export const TAGGED_KINDS: { kind: TaggedKind; name: string }[] = [
  { kind: "box", name: "글상자" },
  { kind: "art", name: "그림" },
  { kind: "popup", name: "팝업 그림" },
  { kind: "video", name: "동영상" },
  { kind: "math", name: "수식·그래프" },
];

/** 태그를 하나도 쓰지 않을 때 권하는 이름 */
export const STARTER_TAGS = ["사료", "지도", "인물", "사진", "도표", "용어", "문제"];

export interface TagSource {
  id: string;
  title: string;
  pages: Page[];
  hidden?: string[];
}

export interface TagItem {
  docId: string;
  title: string;
  page: Page;
  /** 보이는 쪽 번호 (숨긴 쪽이면 null) */
  pageNo: number | null;
  id: string;
  kind: TaggedKind;
  tags: string[];
  box?: TextBox;
  sticker?: Sticker;
}

export const tagsIn = (o: Pick<TextBox, "tags">): string[] => (Array.isArray(o.tags) ? cleanTags(o.tags) : []);

export const boxTaggable = (b: TextBox) => !b.veil && b.role !== "back";
export const stickerTaggable = (s: Sticker) => !isFnArt(s);

export const stickerKind = (s: Sticker): TaggedKind => (s.video ? "video" : s.math ? "math" : s.popup ? "popup" : "art");

/** 태그가 없을 때도 "태그 없는 것"에 보일 만한 자료인지: 빈 상자와 꾸미는 스티커는 아니다 */
const worthTagging = (o: { box?: TextBox; sticker?: Sticker }) => (o.box ? !!o.box.text.trim() : !o.sticker!.pack);

/** 문서들의 자료 (문서 순서 → 쪽 순서 → 위에서 아래로). 같은 것(문서 복제)은 앞 문서의 것만 */
export function collectTagged(sources: readonly TagSource[]): TagItem[] {
  const seen = new Set<string>();
  const out: TagItem[] = [];
  for (const src of sources) {
    const hidden = new Set(src.hidden);
    let no = 0;
    for (const page of src.pages) {
      const pageNo = hidden.has(page.id) ? null : ++no;
      const here: (TagItem & { x: number; y: number })[] = [];
      const put = (o: TextBox | Sticker, kind: TaggedKind, own: { box?: TextBox; sticker?: Sticker }) => {
        const tags = tagsIn(o);
        if (seen.has(o.id) || (!tags.length && !worthTagging(own))) return;
        seen.add(o.id);
        here.push({ docId: src.id, title: src.title, page, pageNo, id: o.id, kind, tags, ...own, x: o.x, y: o.y });
      };
      for (const b of boxesOf(page)) if (boxTaggable(b)) put(b, "box", { box: b });
      for (const s of stickersOf(page)) if (stickerTaggable(s)) put(s, stickerKind(s), { sticker: s });
      out.push(...here.sort((a, b) => a.y - b.y || a.x - b.x).map(({ x: _x, y: _y, ...it }) => it));
    }
  }
  return out;
}

/** 쓰는 태그와 붙은 곳 수: 많이 쓴 것부터, 같으면 이름 순 */
export function tagCounts(items: readonly Pick<TagItem, "tags">[]): { tag: string; count: number }[] {
  const n = new Map<string, number>();
  for (const it of items) for (const t of it.tags) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, "ko"));
}

export interface TagPick {
  /** 고른 태그: 모두 붙은 것만 */
  tags: readonly string[];
  /** 태그 없는 것 */
  bare?: boolean;
  kind?: TaggedKind | null;
}

export function pickTagged(items: readonly TagItem[], pick: TagPick): TagItem[] {
  return items.filter((it) => (pick.bare ? !it.tags.length : it.tags.length > 0 && pick.tags.every((t) => it.tags.includes(t))) && (!pick.kind || it.kind === pick.kind));
}

/** 고른 상자·스티커에 태그를 붙이고 뗀다. 바뀐 쪽만 새로 만들고, 바뀐 것이 없으면 받은 목록 그대로 */
export function retag(pages: Page[], ids: ReadonlySet<string>, add: readonly string[], remove: readonly string[]): Page[] {
  const fix = <T extends TextBox | Sticker>(o: T): T => {
    if (!ids.has(o.id)) return o;
    const next = editTagList(tagsIn(o), add, remove);
    if (!next) return o;
    const { tags: _old, ...rest } = o;
    return (next.length ? { ...rest, tags: next } : rest) as T;
  };
  const mapped = <T extends TextBox | Sticker>(list: T[] | undefined, can: (o: T) => boolean): T[] | undefined => {
    if (!list) return list;
    const next = list.map((o) => (can(o) ? fix(o) : o));
    return next.some((o, i) => o !== list[i]) ? next : list;
  };
  const out = pages.map((p) => {
    const boxes = mapped(p.boxes, boxTaggable);
    const stickers = mapped(p.stickers, stickerTaggable);
    return boxes === p.boxes && stickers === p.stickers ? p : { ...p, ...(boxes ? { boxes } : {}), ...(stickers ? { stickers } : {}) };
  });
  return out.some((p, i) => p !== pages[i]) ? out : pages;
}

/** 태그를 뺀 페이지 (교실 화면으로 보낼 때). 태그가 없으면 받은 그대로 */
export function withoutTags(page: Page): Page {
  const bare = <T extends { tags?: string[] }>(list: T[]): T[] => list.map((o) => (o.tags ? (({ tags: _t, ...rest }) => rest as T)(o) : o));
  if (!page.boxes?.some((b) => b.tags) && !page.stickers?.some((s) => s.tags)) return page;
  return { ...page, ...(page.boxes ? { boxes: bare(page.boxes) } : {}), ...(page.stickers ? { stickers: bare(page.stickers) } : {}) };
}

/** "태그 #사료 #근대 붙임 · #지도 뗌" */
export const tagsToast = (add: readonly string[], remove: readonly string[]) =>
  [add.length && `태그 ${add.map((t) => `#${t}`).join(" ")} 붙임`, remove.length && `${remove.map((t) => `#${t}`).join(" ")} 뗌`].filter(Boolean).join(" · ");

/** 태그 창에 보일 이름: 쓰는 태그가 적으면 자주 쓸 만한 이름도 권한다 */
export const knownTags = (used: string[]) => (used.length < 4 ? [...new Set([...used, ...STARTER_TAGS])] : used);

export const objectTagText = (what: string, many = false) => ({
  lead: `${what}에 붙일 태그를 누르세요. 모아 보기의 ‘태그’에서 이름별로 모입니다.${many ? " 흐린 태그는 일부에만 붙어 있습니다 (누르면 모두에)." : ""}`,
  unit: "자료",
  example: "새 태그 (예: 사료, 근대)",
});

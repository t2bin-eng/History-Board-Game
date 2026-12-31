import { boxesOf, boxLabel } from "../doc/boxes";
import { around, CARD_PAD, linkEnds, type Placed } from "../doc/mapLayout";
import type { ConceptMap, PageParts } from "../doc/mindmap";
import { stickerHeight, stickersOf } from "../doc/stickers";
import { liveTwins, markPlan, remark, twinCopy, untwin } from "../doc/twins";
import { mediaAsset, newId, newPageId, pageAspect, type DocState, type Page, type Sticker, type TextBox } from "../doc/types";
import type { PageSize } from "../ink/geometry";
import type { InkBook } from "../ink/history";
import { transformStrokes, type Affine } from "../ink/selection";
import { lineSpec, makeShapeStroke } from "../ink/shapes";
import type { Stroke } from "../ink/types";
import { boxRectPx } from "./boxGeometry";
import { canHoldTwin } from "./useTwins";

export const mapSize = (page: Page, doc: Pick<DocState, "assets">): PageSize => ({ width: 1000, height: 1000 / pageAspect(page, doc.assets) });

/** 관계도에서 덩어리가 될 글상자·스티커의 자리 (베일·돌아가기 링크·기능 스티커는 빼고) */
export function mapItems(page: Page, doc: DocState, size: PageSize, hidden: (layer: number | undefined) => boolean): PageParts["items"] {
  return [
    ...boxesOf(page).flatMap((b) => {
      if (b.veil || b.role === "back" || hidden(b.layer)) return [];
      const r = boxRectPx(b, boxLabel(b, doc.pages, doc.hidden), size, true);
      return [{ id: b.id, kind: "box" as const, box: { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h } }];
    }),
    ...stickersOf(page).flatMap((s) => {
      const a = mediaAsset(doc.assets, s.asset);
      if (!a || s.fn || hidden(s.layer)) return [];
      const [x, y, w] = [s.x * size.width, s.y * size.height, s.w * size.width];
      return [{ id: s.id, kind: "art" as const, box: { x0: x, y0: y, x1: x + w, y1: y + stickerHeight(s, a.width, a.height, size.width / size.height) * size.height } }];
    }),
  ];
}

/** 관계도로 만든 쪽: 필기는 분신으로, 글상자·스티커는 사본으로, 관계는 선·화살표로 */
export interface MapPage {
  page: Page;
  strokes: Stroke[];
  /** 분신 표시를 붙인 원래 필기 */
  ink: InkBook;
  /** 덩어리의 이름이 바뀐 것 (첫 획 id → 분신 묶음) */
  renamed: Map<string, string>;
}

export function buildMapPage(doc: DocState, ink: InkBook, map: ConceptMap, at: ReadonlyMap<string, Placed>): MapPage | null {
  const b = around(map.nodes.flatMap((n) => at.get(n.key) ?? []));
  if (!b) return null;
  const [w, h] = [b.x1 - b.x0, b.y1 - b.y0];
  const aspect = w > h * 1.05 ? 297 / 210 : 210 / 297;
  const to: PageSize = { width: 1000, height: 1000 / aspect };
  const edge = 46;
  const k = Math.min(1.15, (to.width - edge * 2) / w, (to.height - edge * 2) / h);
  const [ox, oy] = [(to.width - w * k) / 2 - b.x0 * k, (to.height - h * k) / 2 - b.y0 * k];

  const live = liveTwins(doc.pages, ink);
  let book = ink;
  const strokes: Stroke[] = [];
  const boxes: TextBox[] = [];
  const stickers: Sticker[] = [];
  const alias: Record<string, string> = {};
  const renamed = new Map<string, string>();
  for (const n of map.nodes) {
    const p = at.get(n.key);
    if (!p) continue;
    const spot = n.spots.find((s) => canHoldTwin(doc.pages.find((x) => x.id === s.pageId))) ?? n.spots[0];
    const page = doc.pages.find((x) => x.id === spot.pageId);
    if (!page) continue;
    const from = mapSize(page, doc);
    // 다른 자리의 분신은 크기가 다를 수 있어, 이 자리의 둘레에 맞춘다
    const s = Math.min((p.w - CARD_PAD * 2) / Math.max(8, spot.box.x1 - spot.box.x0), (p.h - CARD_PAD * 2) / Math.max(8, spot.box.y1 - spot.box.y0)) * k;
    const m: Affine = [s, 0, 0, s, p.x * k + ox - ((spot.box.x0 + spot.box.x1) / 2) * s, p.y * k + oy - ((spot.box.y0 + spot.box.y1) / 2) * s];
    const place = (x: number, y: number) => ({ x: (x * from.width * s + m[4]) / to.width, y: (y * from.height * s + m[5]) / to.height });
    const ids = new Set(spot.ids);
    if (n.kind === "ink") {
      const present = book[page.id]?.present ?? [];
      const mine = present.filter((x) => ids.has(x.id));
      const known = mine.filter((x) => x.twin && live.has(x.twin.g));
      if (!canHoldTwin(page)) {
        strokes.push(...plainCopy(mine, m, from, to));
        continue;
      }
      // 분신에 다른 획이 섞였으면(두른 동그라미 등) 그 획은 사본으로: 원래 분신에 넣으면 다른 쪽에도 생긴다
      const as = known.length ? known.filter((x) => x.twin!.at === known[0].twin!.at) : mine;
      const plan = markPlan(present, new Set(as.map((x) => x.id)), live);
      if (!plan) continue;
      if (plan.marks.size) book = { ...book, [page.id]: remark(book[page.id], (x) => (plan.marks.has(x.id) ? { ...x, twin: plan.marks.get(x.id)! } : x)) };
      strokes.push(...twinCopy((book[page.id]?.present ?? []).filter((x) => x.twin?.at === plan.at), m, from, to));
      const rest = mine.filter((x) => !as.includes(x));
      strokes.push(...plainCopy(rest, m, from, to));
      if (n.key !== plan.g && as.length >= mine.length * 0.6) renamed.set(n.key, plan.g);
    } else if (n.kind === "box") {
      const o = boxesOf(page).find((x) => ids.has(x.id));
      if (!o) continue;
      const { layer: _l, locked: _k, anim: _a, backOf: _b, tags: _t, ...rest } = o;
      const c: TextBox = { ...rest, id: newId("t"), ...place(o.x, o.y), size: o.size * s };
      if (o.w !== undefined) c.w = (o.w * from.width * s) / to.width;
      if (o.h !== undefined) c.h = (o.h * from.height * s) / to.height;
      boxes.push(c);
      alias[c.id] = n.key;
    } else {
      const o = stickersOf(page).find((x) => ids.has(x.id));
      if (!o) continue;
      const { layer: _l, locked: _k, tags: _t, ...rest } = o;
      const c: Sticker = { ...rest, id: newId("st"), ...place(o.x, o.y), w: (o.w * from.width * s) / to.width, ...(o.popup ? { popup: { w: o.popup.w * s } } : {}) };
      stickers.push(c);
      alias[c.id] = n.key;
    }
  }
  const inner = (p: Placed) => ({ x: p.x * k + ox, y: p.y * k + oy, w: (p.w - CARD_PAD * 2) * k, h: (p.h - CARD_PAD * 2) * k });
  for (const e of map.edges) {
    const [a, z] = [at.get(e.a), at.get(e.b)];
    const ends = a && z && linkEnds(inner(a), inner(z), 13);
    if (!ends) continue;
    const back = e.toA && !e.toB;
    const [p, q] = back ? [ends[1], ends[0]] : ends;
    strokes.push(makeShapeStroke(newId("s"), lineSpec(e.toA && e.toB ? "arrow2" : e.toA || e.toB ? "arrow" : "line", p, q, to), { tool: "pen", color: e.color, width: 2.6 }, to));
  }
  const page: Page = { id: newPageId(), kind: "blank", background: "plain", aspect, ...(boxes.length ? { boxes } : {}), ...(stickers.length ? { stickers } : {}), ...(Object.keys(alias).length ? { map: alias } : {}) };
  return { page, strokes, ink: book, renamed };
}

const plainCopy = (list: Stroke[], m: Affine, from: PageSize, to: PageSize): Stroke[] =>
  transformStrokes(list, m, from, to).map((s) => {
    const { fold: _f, ...rest } = untwin(s);
    return { ...rest, id: newId("s") };
  });

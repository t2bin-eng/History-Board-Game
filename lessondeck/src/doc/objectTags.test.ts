import { describe, expect, it } from "vitest";
import { boxTaggable, collectTagged, knownTags, pickTagged, retag, STARTER_TAGS, tagCounts, tagsIn, tagsToast, withoutTags, type TagSource } from "./objectTags";
import type { Page, Sticker, TextBox } from "./types";

const box = (id: string, y: number, more: Partial<TextBox> = {}): TextBox => ({ id, x: 0.1, y, text: `글 ${id}`, size: 30, color: "#111", ...more });
const art = (id: string, y: number, more: Partial<Sticker> = {}): Sticker => ({ id, asset: `a-${id}`, x: 0.5, y, w: 0.3, ...more });
const page = (id: string, boxes: TextBox[], stickers: Sticker[] = []): Page => ({ id, kind: "blank", background: "plain", aspect: 0.7, boxes, stickers });

const docs: TagSource[] = [
  {
    id: "d1",
    title: "근대사",
    hidden: ["p2"],
    pages: [
      page(
        "p1",
        [box("b1", 0.5, { tags: ["사료", "근대"] }), box("b2", 0.2), box("b3", 0.3, { text: "  " }), box("v1", 0.1, { veil: { color: "#ccc" } }), box("r1", 0.9, { role: "back", tags: ["사료"] })],
        [art("s1", 0.1, { tags: ["지도", "근대"] }), art("s2", 0.8, { popup: { w: 0.07 }, tags: ["사료"] })],
      ),
      page("p2", [], [art("s3", 0.1, { video: { url: "https://youtu.be/x" }, tags: ["영상"] })]),
      page("p3", [], [art("deco", 0.1, { pack: { id: "star" } }), art("fn", 0.2, { pack: { id: "fn/star" }, fn: { kind: "star", at: 1 }, tags: ["사료"] }), art("m1", 0.3, { math: { kind: "formula", tex: "x", color: "#111111" } })]),
    ],
  },
  { id: "d2", title: "복제", pages: [page("q1", [box("b1", 0.5, { tags: ["사료"] }), box("c1", 0.1, { tags: ["사료", " #사료 ", "", "근대"] })])] },
];

describe("자료 태그 (v1.11)", () => {
  it("글상자·그림·팝업·동영상·수식을 쪽 순서 → 위에서 아래로 모으고, 베일·돌아가기·꾸밈·기능 스티커·빈 상자는 뺀다", () => {
    const items = collectTagged(docs);
    expect(items.map((i) => [i.id, i.kind, i.docId, i.pageNo])).toEqual([
      ["s1", "art", "d1", 1],
      ["b2", "box", "d1", 1],
      ["b1", "box", "d1", 1],
      ["s2", "popup", "d1", 1],
      ["s3", "video", "d1", null],
      ["m1", "math", "d1", 2],
      ["c1", "box", "d2", 1],
    ]);
  });

  it("태그가 붙은 꾸밈 스티커는 모은다", () => {
    const items = collectTagged([{ id: "d", title: "", pages: [page("p", [], [art("deco", 0, { pack: { id: "star" }, tags: ["장식"] })])] }]);
    expect(items.map((i) => i.id)).toEqual(["deco"]);
  });

  it("망가진 태그 값을 다듬는다", () => {
    expect(tagsIn({ tags: ["#사료", " 사료 ", "", 3 as unknown as string, "  근대   개화  "] })).toEqual(["사료", "근대 개화"]);
    expect(tagsIn({ tags: "사료" as unknown as string[] })).toEqual([]);
    expect(tagsIn({})).toEqual([]);
  });

  it("많이 쓴 태그부터, 고른 태그가 모두 붙은 것만", () => {
    const items = collectTagged(docs);
    expect(tagCounts(items)).toEqual([
      { tag: "근대", count: 3 },
      { tag: "사료", count: 3 },
      { tag: "영상", count: 1 },
      { tag: "지도", count: 1 },
    ]);
    const ids = (p: Parameters<typeof pickTagged>[1]) => pickTagged(items, p).map((i) => i.id);
    expect(ids({ tags: [] })).toEqual(["s1", "b1", "s2", "s3", "c1"]);
    expect(ids({ tags: ["사료", "근대"] })).toEqual(["b1", "c1"]);
    expect(ids({ tags: ["사료"], kind: "popup" })).toEqual(["s2"]);
    expect(ids({ tags: [], bare: true })).toEqual(["b2", "m1"]);
  });

  it("붙이고 뗀다: 바뀐 쪽만 새로, 다 떼면 값을 남기지 않는다", () => {
    const pages = docs[0].pages;
    const next = retag(pages, new Set(["b2", "s1", "v1", "fn"]), ["사료"], ["지도", "근대"]);
    expect(next[0].boxes!.find((b) => b.id === "b2")!.tags).toEqual(["사료"]);
    expect(next[0].stickers!.find((s) => s.id === "s1")!.tags).toEqual(["사료"]);
    expect(next[0].boxes!.find((b) => b.id === "v1")).not.toHaveProperty("tags");
    expect(next[0].boxes!.find((b) => b.id === "b1")).toBe(pages[0].boxes!.find((b) => b.id === "b1"));
    expect(next[1]).toBe(pages[1]);
    expect(next[2]).toBe(pages[2]);
    const bare = retag(next, new Set(["b2"]), [], ["사료"]);
    expect(bare[0].boxes!.find((b) => b.id === "b2")).not.toHaveProperty("tags");
    expect(retag(pages, new Set(["b1"]), ["사료"], ["없는 것"])).toBe(pages);
    expect(retag(pages, new Set(["없음"]), ["사료"], [])).toBe(pages);
  });

  it("하나에 10개까지", () => {
    const many = Array.from({ length: 14 }, (_, i) => `t${i}`);
    const [p] = retag([page("p", [box("b", 0)])], new Set(["b"]), many, []);
    expect(p.boxes![0].tags).toEqual(many.slice(0, 10));
  });

  it("교실 화면으로는 태그를 빼고 보낸다", () => {
    const p = docs[0].pages[0];
    const sent = withoutTags(p);
    expect(JSON.stringify(sent)).not.toContain("tags");
    expect(sent.boxes!.map((b) => b.id)).toEqual(p.boxes!.map((b) => b.id));
    expect(p.boxes![0].tags).toEqual(["사료", "근대"]);
    const plain = page("x", [box("a", 0)]);
    expect(withoutTags(plain)).toBe(plain);
  });

  it("베일과 돌아가기 링크에는 붙이지 않는다", () => {
    expect(boxTaggable(box("a", 0))).toBe(true);
    expect(boxTaggable(box("a", 0, { link: { type: "url", url: "https://a.b" } }))).toBe(true);
    expect(boxTaggable(box("a", 0, { veil: { color: "#fff" } }))).toBe(false);
    expect(boxTaggable(box("a", 0, { role: "back" }))).toBe(false);
  });

  it("쓰는 태그가 적을 때만 이름을 권한다 · 알림 말", () => {
    expect(knownTags([])).toEqual(STARTER_TAGS);
    expect(knownTags(["지도", "내 것"]).slice(0, 3)).toEqual(["지도", "내 것", "사료"]);
    expect(knownTags(["a", "b", "c", "d"])).toEqual(["a", "b", "c", "d"]);
    expect(tagsToast(["사료", "근대"], ["지도"])).toBe("태그 #사료 #근대 붙임 · #지도 뗌");
    expect(tagsToast([], ["지도"])).toBe("#지도 뗌");
  });
});

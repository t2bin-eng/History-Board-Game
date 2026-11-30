import { describe, expect, it } from "vitest";
import type { DocRecord } from "../store/db";
import { syncBadge } from "./syncBadge";
import { queryPattern, searchText, textKey } from "./textSearch";

// 문서 안 글자 찾기 · 동기화 상태 (v0.60)
const doc = (id: string): DocRecord => ({
  id,
  title: id,
  createdAt: 0,
  updatedAt: 0,
  pageCount: 3,
  manifest: {
    version: 1,
    title: id,
    assets: { "pdf-a": { type: "pdf", name: "a.pdf", pageCount: 2, aspects: [0.7, 0.7] } },
    pages: [
      { id: "p1", kind: "pdf", asset: "pdf-a", pageIndex: 0 },
      { id: "p2", kind: "blank", background: "plain", aspect: 0.7, boxes: [{ id: "b1", x: 0, y: 0, text: "임진왜란의 전개 과정", size: 24, color: "#000000" }] },
      { id: "p3", kind: "pdf", asset: "pdf-a", pageIndex: 1 },
    ],
    hidden: ["p3"],
  },
});

describe("문서 안 글자 찾기 (v0.60)", () => {
  const index = new Map([[textKey("d1", "pdf-a"), ["조선 전기의 정치\n세종 대왕과 훈민 정음 창제", "임 진 왜 란 이 일어나다"]]]);

  it("띄어쓰기·줄바꿈·대소문자를 무시하고 글상자·PDF에서 찾는다", () => {
    const hits = searchText([doc("d1")], "임진왜란", index);
    expect(hits.map((h) => [h.pageId, h.source, h.page])).toEqual([
      ["p2", "box", "2쪽"],
      ["p3", "pdf", "숨긴 쪽"],
    ]);
    expect(hits[0]).toMatchObject({ before: "", match: "임진왜란", after: "의 전개 과정" });
    expect(searchText([doc("d1")], "훈민정음", index)[0]).toMatchObject({ pageId: "p1", match: "훈민 정음", before: "조선 전기의 정치 세종 대왕과 " });
    expect(queryPattern("Text a")!.test("my TEXTA")).toBe(true);
  });

  it("한 글자·빈 말은 찾지 않고, 특수 문자도 그대로 찾는다, 문서마다 3곳까지", () => {
    expect(searchText([doc("d1")], "임", index)).toEqual([]);
    expect(searchText([doc("d1")], "   ", index)).toEqual([]);
    const d = doc("d2");
    d.manifest.pages = Array.from({ length: 6 }, (_, i) => ({ id: `q${i}`, kind: "blank" as const, background: "plain" as const, aspect: 0.7, boxes: [{ id: "b", x: 0, y: 0, text: "(1+2)=3", size: 24, color: "#000000" }] }));
    d.manifest.hidden = [];
    expect(searchText([d], "(1+2)", index)).toHaveLength(3);
    expect(searchText([d], "(1+2)", index, 10)).toHaveLength(6);
  });

  it("색인이 없는 PDF는 글상자만", () => {
    expect(searchText([doc("d9")], "임진왜란", new Map()).map((h) => h.source)).toEqual(["box"]);
  });
});

describe("동기화 상태 (v0.60)", () => {
  it("연결 안 함 · 백업됨 · 올릴 것 · 올리는 중 · 안 됨 · 못 올림", () => {
    expect(syncBadge(5, undefined, "off")).toBeNull();
    expect(syncBadge(5, { docFileId: "f", syncedLocalUpdatedAt: 5 }, "idle")).toBe("ok");
    expect(syncBadge(5, { docFileId: "f", syncedLocalUpdatedAt: 5 }, "error")).toBe("ok");
    expect(syncBadge(9, { docFileId: "f", syncedLocalUpdatedAt: 5 }, "idle")).toBe("pending");
    expect(syncBadge(9, { docFileId: "f", syncedLocalUpdatedAt: 5 }, "syncing")).toBe("uploading");
    expect(syncBadge(9, undefined, "idle")).toBe("never");
    expect(syncBadge(9, undefined, "offline")).toBe("failed");
    expect(syncBadge(9, { docFileId: "f", syncedLocalUpdatedAt: 5 }, "needs-auth")).toBe("failed");
  });
});

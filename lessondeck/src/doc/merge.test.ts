import { describe, expect, it } from "vitest";
import type { Manifest } from "../store/db";
import type { Stroke } from "../ink/types";
import { copyTitle, planMerge, type MergeSource } from "./merge";
import { mergedTitle } from "../ui/DocDialogs";

// 문서 합치기 (v0.58, SPEC 5장 "문서 합치기")
const stroke = (id: string): Stroke => ({ id, tool: "pen", color: "#000000", width: 2, points: [[0.1, 0.1, 0.5]] });

const source = (docId: string, title: string): MergeSource => {
  const manifest: Manifest = {
    version: 1,
    title,
    assets: {
      "pdf-a": { type: "pdf", name: `${title}.pdf`, pageCount: 2, aspects: [0.7, 0.7] },
      "img-1": { type: "image", name: "그림.png", mime: "image/png", width: 10, height: 10 },
    },
    pages: [
      { id: "p1", kind: "pdf", asset: "pdf-a", pageIndex: 0, boxes: [{ id: "b1", x: 0, y: 0, text: "가기", size: 24, color: "#000000", link: { type: "page", pageId: "p2" } }] },
      { id: "p2", kind: "pdf", asset: "pdf-a", pageIndex: 1, stickers: [{ id: "s1", asset: "img-1", x: 0, y: 0, w: 0.2 }] },
      { id: "p3", kind: "blank", background: "lined", aspect: 0.7, boxes: [{ id: "b2", x: 0, y: 0, text: "밖", size: 24, color: "#000000", link: { type: "page", pageId: "gone" } }] },
    ],
    hidden: ["p3"],
  };
  return { docId, manifest, ink: { p1: [stroke("k1")], p3: [stroke("k3")] } };
};

let n = 0;
const ids = { page: () => `np${++n}`, asset: () => `na${++n}` };

describe("문서 합치기 (v0.58)", () => {
  it("겹치지 않는 문서는 id를 그대로 두고 순서대로 잇는다", () => {
    const a = source("A", "가");
    const b = source("B", "나");
    b.manifest.pages = b.manifest.pages.map((p) => ({ ...p, id: `b-${p.id}` }));
    b.manifest.hidden = [];
    b.ink = {};
    const plan = planMerge([a, b], "합본", ids);
    expect(plan.manifest.pages.map((p) => p.id)).toEqual(["p1", "p2", "p3", "b-p1", "b-p2", "b-p3"]);
    expect(plan.manifest.title).toBe("합본");
    expect(plan.manifest.hidden).toEqual(["p3"]);
    expect(Object.keys(plan.ink)).toEqual(["p1", "p3"]);
  });

  it("같은 파일을 두 번 가져온 문서: 둘째 문서의 페이지·원본 id를 바꾸고 그 안 참조도 함께", () => {
    n = 0;
    const plan = planMerge([source("A", "가"), source("B", "나")], "합본", ids);
    const pages = plan.manifest.pages;
    expect(new Set(pages.map((p) => p.id)).size).toBe(6);
    const [, , , q1, q2, q3] = pages;
    // 원본
    expect(Object.keys(plan.manifest.assets)).toHaveLength(4);
    expect(q1.kind === "pdf" && q1.asset).not.toBe("pdf-a");
    expect(q1.kind === "pdf" && plan.manifest.assets[q1.asset]?.type).toBe("pdf");
    expect(q2.stickers?.[0].asset).not.toBe("img-1");
    expect(plan.manifest.assets[q2.stickers![0].asset]?.type).toBe("image");
    expect(plan.assets.filter((a) => a.docId === "B").map((a) => a.assetId)).toEqual(["pdf-a", "img-1"]);
    // 그 문서 안 페이지 링크는 새 id로, 없는 페이지 링크는 그대로
    expect(q1.boxes?.[0].link).toEqual({ type: "page", pageId: q2.id });
    expect(pages[0].boxes?.[0].link).toEqual({ type: "page", pageId: "p2" });
    expect(q3.boxes?.[0].link).toEqual({ type: "page", pageId: "gone" });
    // 숨긴 페이지·필기
    expect(plan.manifest.hidden).toEqual(["p3", q3.id]);
    expect(plan.ink[q1.id]?.[0].id).toBe("k1");
    expect(plan.ink[q3.id]?.[0].id).toBe("k3");
    expect(plan.ink.p1?.[0].id).toBe("k1");
    // 미리보기 복사용 표
    expect(plan.pages.find((p) => p.id === q3.id)).toEqual({ id: q3.id, docId: "B", pageId: "p3" });
  });

  it("원래 문서는 바꾸지 않는다", () => {
    const b = source("B", "나");
    const before = JSON.stringify(b);
    planMerge([source("A", "가"), b], "합본", ids);
    expect(JSON.stringify(b)).toBe(before);
  });

  it("합친 문서 제목 기본값", () => {
    expect(mergedTitle(["3단원", "4단원"])).toBe("3단원 + 4단원");
    expect(mergedTitle(["3단원", "4단원", "5단원"])).toBe("3단원 외 2개");
  });
});

// 문서 복제 (v0.70, SPEC 5장 "문서 복제")
describe("문서 복제", () => {
  it("한 문서로 계획하면 id를 그대로 두고 모두 옮긴다", () => {
    const src = source("d1", "원본");
    src.manifest.recordings = [{ id: "rec-1", asset: "img-1", parts: [[1, 2]] } as never];
    const plan = planMerge([src], "원본 (사본)", { page: () => "NEW", asset: () => "NEW" });
    expect(plan.manifest.title).toBe("원본 (사본)");
    expect(plan.manifest.pages).toEqual(src.manifest.pages);
    expect(plan.manifest.hidden).toEqual(["p3"]);
    expect(plan.manifest.assets).toEqual(src.manifest.assets);
    expect(plan.manifest.recordings).toEqual(src.manifest.recordings);
    expect(plan.ink).toEqual(src.ink);
    expect(plan.assets.map((a) => [a.id, a.docId, a.assetId])).toEqual([
      ["pdf-a", "d1", "pdf-a"],
      ["img-1", "d1", "img-1"],
    ]);
  });

  it("개념 관계도(v1.9): 뺀 선은 합쳐도 빼 두고, 옮긴 자리는 한 문서일 때만 — 분신 묶음은 새 이름으로", () => {
    const a = source("A", "가");
    a.manifest.map = { at: { k1: [10, 20], g1: [30, 40] }, cut: ["l1"] };
    a.ink.p1 = [{ ...stroke("k1"), twin: { g: "g1", at: "t1", n: "k1" } }];
    const b = source("B", "나");
    b.manifest.map = { cut: ["l2"] };
    const one = planMerge([a], "가 (사본)", ids);
    const g = one.ink.p1[0].twin!.g;
    expect(g).not.toBe("g1");
    expect(one.manifest.map).toEqual({ at: { k1: [10, 20], [g]: [30, 40] }, cut: ["l1"] });
    expect(planMerge([a, b], "합본", ids).manifest.map).toEqual({ cut: ["l1", "l2"] });
    expect(planMerge([source("C", "다")], "다", ids).manifest.map).toBeUndefined();
  });

  it("연표에서 고친 것은 바뀐 쪽 id를 따라가고, 직접 넣은 사건은 서로 겹치지 않는다 (v1.13)", () => {
    const own = (id: string, t: string) => ({ id, y: 1884, t, page: "p1", area: { x: 0.1, y: 0.1, w: 0.2, h: 0.1 } });
    const a = source("A", "가");
    a.manifest.timeline = { out: ["1911:신해혁명"], own: [own("ev-1", "갑신정변")], links: [["own:ev-1", "1894:청일전쟁"]] };
    const b = source("B", "나");
    b.manifest.timeline = { out: ["1911:신해혁명"], fix: { "1876:강화도조약": { p: "인천" } }, own: [own("ev-1", "한성 조약")], links: [["1876:강화도조약", "own:ev-1"]] };
    // 하나만(복제)이면 그대로
    expect(planMerge([a], "가", ids).manifest.timeline).toMatchObject({ out: ["1911:신해혁명"], own: [{ t: "갑신정변", page: "p1" }] });
    const plan = planMerge([a, b], "합본", ids);
    const t = plan.manifest.timeline!;
    expect(t.out).toEqual(["1911:신해혁명"]);
    expect(t.fix).toEqual({ "1876:강화도조약": { p: "인천" } });
    expect(t.own?.map((o) => o.t)).toEqual(["갑신정변", "한성 조약"]);
    expect(t.own?.[0].id).not.toBe(t.own?.[1].id);
    expect(t.own?.[0].page).toBe(plan.manifest.pages[0].id);
    expect(t.own?.[1].page).toBe(plan.manifest.pages[3].id);
    expect(t.links).toEqual([[`own:${t.own?.[0].id}`, "1894:청일전쟁"], ["1876:강화도조약", `own:${t.own?.[1].id}`]]);
    expect(planMerge([source("C", "다")], "다", ids).manifest.timeline).toBeUndefined();
  });

  it("사본 제목: (사본) → (사본 2) …, 사본의 사본은 겹치지 않게", () => {
    expect(copyTitle("수업", ["수업"])).toBe("수업 (사본)");
    expect(copyTitle("수업", ["수업", "수업 (사본)"])).toBe("수업 (사본 2)");
    expect(copyTitle("수업 (사본)", ["수업", "수업 (사본)", "수업 (사본 2)"])).toBe("수업 (사본 3)");
    expect(copyTitle("수업 (사본 2)", ["수업 (사본 2)"])).toBe("수업 (사본)");
    expect(copyTitle("  ", [])).toBe("문서 (사본)");
  });
});
